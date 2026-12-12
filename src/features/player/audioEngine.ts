/**
 * Two-deck audio engine: gapless playback, crossfade and ReplayGain.
 *
 * One <audio> element plays (the active deck) while the other quietly buffers the next
 * track. Near the end of the active track the engine starts the other deck, either right
 * at the boundary (gapless) or a few seconds early while ramping the volumes (crossfade),
 * then tells the player it moved on via `onAdvance`.
 *
 * Gain is applied through `element.volume` (user volume × ReplayGain × fade) rather than
 * Web Audio, so streams from servers without CORS headers keep working. Positive
 * ReplayGain therefore tops out at full volume, which is also the safe choice for clipping.
 */

export interface EngineTrack {
  id: string;
  /** Linear gain from ReplayGain, 1 = unchanged. */
  gain: number;
  /** Duration from the server, used when the stream does not report one. */
  durationHint: number;
  /** Resolves the playable URL (stream or local blob); `revoke` runs when it is unloaded. */
  resolve: () => Promise<{ url: string; revoke?: () => void }>;
}

export interface EngineCallbacks {
  onTime: (ms: number) => void;
  onDuration: (ms: number) => void;
  onPlayState: (playing: boolean) => void;
  /** The active track finished and there was nothing to move on to. */
  onEnded: () => void;
  /** The engine started the preloaded track; it is now the active one. */
  onAdvance: (id: string) => void;
  onError: (id: string) => void;
  /** Checked before moving on by itself (e.g. the sleep timer stops it). */
  canAdvance: () => boolean;
}

interface Deck {
  el: HTMLAudioElement;
  track: EngineTrack | null;
  revoke?: () => void;
  /** Bumped on every (un)load so a slow `resolve()` cannot land on a reused deck. */
  token: number;
}

interface PendingNext {
  track: EngineTrack;
  crossfade: boolean;
  loaded: boolean;
}

/** Start buffering the next track this long before the current one ends. */
const PRELOAD_LEAD_S = 30;
/** How early the gapless switch fires, covering the time play() takes to produce sound. */
const GAPLESS_LEAD_S = 0.04;
const TICK_MS = 50;

export class AudioEngine {
  private decks: [Deck, Deck];
  private active = 0;
  private next: PendingNext | null = null;
  private fade: { from: Deck; start: number; dur: number } | null = null;
  /** A preload requested mid-fade; applied once the fade finishes. */
  private deferred: { track: EngineTrack | null; crossfade: boolean } | null = null;
  private volume = 0.85;
  private crossfadeMs = 0;
  private gapless = true;
  private timer: number | null = null;
  private gaplessTimer: number | null = null;
  private destroyed = false;

  constructor(private cb: EngineCallbacks) {
    this.decks = [this.makeDeck(), this.makeDeck()];
  }

  // ---------------------------------------------------------------- setup

  private makeDeck(): Deck {
    const el = new Audio();
    el.preload = "metadata";
    const deck: Deck = { el, track: null, token: 0 };
    const isActive = () => this.decks[this.active] === deck;
    el.addEventListener("timeupdate", () => {
      if (isActive()) this.cb.onTime((el.currentTime || 0) * 1000);
    });
    el.addEventListener("durationchange", () => {
      if (isActive()) this.cb.onDuration(this.durationOf(deck) * 1000);
    });
    el.addEventListener("play", () => {
      if (!isActive()) return;
      this.cb.onPlayState(true);
      this.startTicking();
    });
    el.addEventListener("pause", () => {
      if (!isActive() || el.ended) return;
      this.cb.onPlayState(false);
    });
    el.addEventListener("ended", () => {
      if (!isActive()) return;
      if (this.next?.loaded && this.cb.canAdvance()) {
        this.transition(0);
        return;
      }
      this.cb.onPlayState(false);
      this.cb.onEnded();
    });
    el.addEventListener("error", () => {
      const id = deck.track?.id;
      if (!id) return;
      if (isActive()) {
        this.cb.onError(id);
      } else if (this.next?.track.id === id) {
        // A broken preload just means no early start; the player loads it normally.
        this.unload(deck);
        this.next = null;
      }
    });
    return deck;
  }

  private get activeDeck(): Deck {
    return this.decks[this.active];
  }

  private get spareDeck(): Deck {
    return this.decks[1 - this.active];
  }

  private durationOf(deck: Deck): number {
    const d = deck.el.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return deck.track?.durationHint ?? 0;
  }

  private unload(deck: Deck) {
    deck.token++;
    deck.el.pause();
    deck.el.removeAttribute("src");
    deck.el.load();
    deck.revoke?.();
    deck.revoke = undefined;
    deck.track = null;
  }

  private async attach(deck: Deck, track: EngineTrack): Promise<boolean> {
    this.unload(deck);
    const token = deck.token;
    deck.track = track;
    let source: { url: string; revoke?: () => void };
    try {
      source = await track.resolve();
    } catch {
      if (deck.token === token) this.cb.onError(track.id);
      return false;
    }
    if (deck.token !== token || this.destroyed) {
      source.revoke?.();
      return false;
    }
    deck.revoke = source.revoke;
    deck.el.src = source.url;
    return true;
  }

  // ---------------------------------------------------------------- gain

  private applyVolumes() {
    const fade = this.fade;
    let p = 1;
    if (fade) p = Math.min(1, Math.max(0, (performance.now() - fade.start) / fade.dur));
    for (const deck of this.decks) {
      if (!deck.track) continue;
      let mul = 1;
      if (fade && deck === fade.from) mul = Math.cos((p * Math.PI) / 2);
      else if (fade && deck === this.activeDeck) mul = Math.sin((p * Math.PI) / 2);
      else if (deck !== this.activeDeck) mul = deck.el.paused ? 0 : 1; // draining tail plays out
      deck.el.volume = Math.min(1, Math.max(0, this.volume * deck.track.gain * mul));
    }
  }

  setVolume(v: number) {
    this.volume = v;
    this.applyVolumes();
  }

  /** Re-reads ReplayGain for loaded tracks after the settings change. */
  refreshGains(gainFor: (id: string) => number | undefined) {
    for (const deck of this.decks) {
      if (!deck.track) continue;
      const g = gainFor(deck.track.id);
      if (g != null) deck.track = { ...deck.track, gain: g };
    }
    if (this.next) {
      const g = gainFor(this.next.track.id);
      if (g != null) this.next.track = { ...this.next.track, gain: g };
    }
    this.applyVolumes();
  }

  setOptions(opts: { crossfadeMs: number; gapless: boolean }) {
    this.crossfadeMs = Math.max(0, opts.crossfadeMs);
    this.gapless = opts.gapless;
  }

  // ---------------------------------------------------------------- transport

  get paused(): boolean {
    return this.activeDeck.el.paused;
  }

  get currentTimeMs(): number {
    return (this.activeDeck.el.currentTime || 0) * 1000;
  }

  get durationMs(): number {
    return this.durationOf(this.activeDeck) * 1000;
  }

  get hasTrack(): boolean {
    return this.activeDeck.track != null;
  }

  /**
   * Plays `track` right away (a skip, a new queue, or a restore). Reuses the buffered
   * deck when it already holds this track, so Next is instant.
   */
  async load(track: EngineTrack, opts: { autoplay: boolean; seekMs?: number | null }) {
    this.finishFade();
    let deck: Deck;
    if (this.spareDeck.track?.id === track.id && this.next?.loaded) {
      const old = this.activeDeck;
      this.active = 1 - this.active;
      this.unload(old);
      deck = this.activeDeck;
      deck.track = { ...track };
      this.next = null;
    } else {
      // Keep a pending next track (the player sets it before loading); drop it only if
      // it is the very track being loaded now.
      if (this.next?.track.id === track.id) {
        this.next = null;
        this.unload(this.spareDeck);
      }
      deck = this.activeDeck;
      const ok = await this.attach(deck, track);
      if (!ok) return;
    }

    this.applyVolumes();
    this.cb.onDuration(this.durationOf(deck) * 1000);
    const seekMs = opts.seekMs ?? 0;
    if (seekMs > 0) {
      await new Promise<void>((resolve) => {
        const ready = () => {
          deck.el.removeEventListener("loadedmetadata", ready);
          resolve();
        };
        if (deck.el.readyState >= 1) resolve();
        else deck.el.addEventListener("loadedmetadata", ready);
      });
      try {
        deck.el.currentTime = seekMs / 1000;
      } catch {
        /* not seekable yet */
      }
    } else if (deck.el.currentTime > 0) {
      deck.el.currentTime = 0;
    }
    this.cb.onTime(seekMs);

    if (opts.autoplay) {
      try {
        await deck.el.play();
      } catch {
        /* autoplay can be blocked right after a restore */
      }
    } else {
      deck.el.pause();
    }
  }

  /** Sets what plays after the current track (or nothing). Cheap to call repeatedly. */
  preload(track: EngineTrack | null, crossfade: boolean) {
    if (this.fade) {
      this.deferred = { track, crossfade };
      return;
    }
    if (!track) {
      if (this.next) this.unload(this.spareDeck);
      this.next = null;
      return;
    }
    if (this.next?.track.id === track.id) {
      this.next.crossfade = crossfade;
      this.next.track = { ...this.next.track, gain: track.gain };
      return;
    }
    if (this.next) this.unload(this.spareDeck);
    this.next = { track, crossfade, loaded: false };
    this.tick();
  }

  play() {
    if (!this.activeDeck.track) return;
    void this.activeDeck.el.play().catch(() => undefined);
    if (this.fade) void this.fade.from.el.play().catch(() => undefined);
  }

  pause() {
    this.activeDeck.el.pause();
    if (this.fade) this.fade.from.el.pause();
  }

  seek(ms: number) {
    this.finishFade();
    if (this.gaplessTimer != null) window.clearTimeout(this.gaplessTimer);
    this.gaplessTimer = null;
    const el = this.activeDeck.el;
    try {
      el.currentTime = ms / 1000;
    } catch {
      /* ignore */
    }
    this.cb.onTime(ms);
  }

  stop() {
    this.fade = null;
    this.next = null;
    this.deferred = null;
    this.decks.forEach((d) => this.unload(d));
    this.stopTicking();
    this.cb.onPlayState(false);
  }

  destroy() {
    this.destroyed = true;
    this.stop();
  }

  // ---------------------------------------------------------------- transitions

  private startTicking() {
    if (this.timer != null) return;
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  private stopTicking() {
    if (this.timer != null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.gaplessTimer != null) window.clearTimeout(this.gaplessTimer);
    this.gaplessTimer = null;
  }

  private tick() {
    if (this.fade) {
      if (performance.now() - this.fade.start >= this.fade.dur) this.finishFade();
      else this.applyVolumes();
      return;
    }
    const deck = this.activeDeck;
    if (!deck.track) return;
    if (deck.el.paused) {
      if (this.next && !this.next.loaded) this.maybeBuffer(deck);
      this.stopTicking();
      return;
    }
    this.maybeBuffer(deck);
    const next = this.next;
    if (!next?.loaded || !this.cb.canAdvance()) return;

    const remaining = this.durationOf(deck) - deck.el.currentTime;
    if (!(remaining > 0)) return;
    const fadeS = this.crossfadeMs / 1000;
    if (next.crossfade && fadeS > 0 && remaining <= fadeS) {
      this.transition(Math.max(remaining * 1000, 200));
      return;
    }
    if (this.gapless && remaining <= 0.3 && this.gaplessTimer == null) {
      const wait = Math.max(0, (remaining - GAPLESS_LEAD_S) * 1000);
      this.gaplessTimer = window.setTimeout(() => {
        this.gaplessTimer = null;
        if (this.next?.loaded && !this.activeDeck.el.paused && this.cb.canAdvance()) this.transition(0);
      }, wait);
    }
  }

  private maybeBuffer(deck: Deck) {
    const next = this.next;
    if (!next || next.loaded) return;
    const remaining = this.durationOf(deck) - (deck.el.currentTime || 0);
    const lead = Math.max(PRELOAD_LEAD_S, this.crossfadeMs / 1000 + 10);
    if (remaining > lead) return;
    next.loaded = true; // claimed; attach() resolves asynchronously
    const spare = this.spareDeck;
    void this.attach(spare, next.track).then((ok) => {
      if (!ok) {
        if (this.next === next) this.next = null;
        return;
      }
      spare.el.preload = "auto";
      spare.el.volume = 0;
      spare.el.load();
    });
  }

  private transition(fadeMs: number) {
    const next = this.next;
    if (!next) return;
    if (this.gaplessTimer != null) window.clearTimeout(this.gaplessTimer);
    this.gaplessTimer = null;
    const from = this.activeDeck;
    this.active = 1 - this.active;
    const to = this.activeDeck;
    this.next = null;

    if (fadeMs > 0) {
      this.fade = { from, start: performance.now(), dur: fadeMs };
    } else {
      // Let the last few milliseconds of the old track play out under the new one,
      // then release it (unless the deck was reused in the meantime).
      const token = from.token;
      window.setTimeout(() => {
        if (from.token === token && from !== this.activeDeck) this.unload(from);
      }, 1000);
    }
    this.applyVolumes();
    if (to.el.currentTime > 0) to.el.currentTime = 0;
    void to.el.play().catch(() => this.cb.onError(next.track.id));
    this.cb.onAdvance(next.track.id);
    this.cb.onDuration(this.durationOf(to) * 1000);
    this.cb.onTime(0);
    this.startTicking();
  }

  private finishFade() {
    const fade = this.fade;
    if (!fade) return;
    this.fade = null;
    this.unload(fade.from);
    this.applyVolumes();
    const deferred = this.deferred;
    this.deferred = null;
    if (deferred) this.preload(deferred.track, deferred.crossfade);
  }
}
