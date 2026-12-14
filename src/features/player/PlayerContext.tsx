import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Song } from "../../lib/subsonic/client";
import { coverArtUrl, streamUrl, type AuthConfig } from "../../lib/subsonic/client";
import { isDownloaded, isOnline, offlineAudioUrl, offlineCoverUrl, offlineStore } from "../../lib/offline";
import { buildSources, pickAutoplaySongs } from "./autoplay";
import { useSettings } from "../settings/SettingsContext";
import { useMediaSession } from "./useMediaSession";
import { AudioEngine, type EngineTrack } from "./audioEngine";

export interface PlayerTrack extends Song {
  coverUrl?: string;
  /** Set for internet radio: the station's stream, played as-is. */
  radioUrl?: string;
  /** Added by autoplay after the queue ran out (for play history). */
  autoplay?: boolean;
}

export interface PlaybackSource {
  kind: "playlist" | "album" | "search" | "queue" | "genre" | "radio";
  id?: string;
  name?: string;
}

export type RepeatMode = "off" | "all" | "one";
export type LyricsMode = "off" | "side" | "full";
export type AutoDjMode = "similar" | "genre" | "random";

const AUTO_DJ_KEY = "drift.autoplay";

interface AutoDjPrefs {
  enabled: boolean;
  mode: AutoDjMode;
  count: number;
  trigger: number;
}

const AUTO_DJ_DEFAULTS: AutoDjPrefs = { enabled: true, mode: "similar", count: 10, trigger: 2 };

function loadAutoDjPrefs(): AutoDjPrefs {
  try {
    const raw = localStorage.getItem(AUTO_DJ_KEY);
    if (!raw) return AUTO_DJ_DEFAULTS;
    return { ...AUTO_DJ_DEFAULTS, ...(JSON.parse(raw) as Partial<AutoDjPrefs>) };
  } catch {
    return AUTO_DJ_DEFAULTS;
  }
}

export type ReplayGainMode = "off" | "track" | "album" | "auto";

export interface PlaybackPrefs {
  /** Start the next track exactly as the current one ends. */
  gapless: boolean;
  /** Seconds of overlap between tracks; 0 turns crossfade off. */
  crossfadeSec: number;
  /** Keep albums gapless even with crossfade on (live albums, DJ mixes). */
  crossfadeSkipAlbum: boolean;
  replayGain: ReplayGainMode;
  /** Extra gain in dB applied on top of ReplayGain. */
  replayGainPreamp: number;
  /** Lower the gain when the peak would clip. */
  replayGainClipGuard: boolean;
}

const PLAYBACK_KEY = "drift.playback";

const PLAYBACK_DEFAULTS: PlaybackPrefs = {
  gapless: true,
  crossfadeSec: 0,
  crossfadeSkipAlbum: true,
  replayGain: "auto",
  replayGainPreamp: 0,
  replayGainClipGuard: true,
};

function loadPlaybackPrefs(): PlaybackPrefs {
  try {
    const raw = localStorage.getItem(PLAYBACK_KEY);
    if (!raw) return PLAYBACK_DEFAULTS;
    return { ...PLAYBACK_DEFAULTS, ...(JSON.parse(raw) as Partial<PlaybackPrefs>) };
  } catch {
    return PLAYBACK_DEFAULTS;
  }
}

/**
 * Linear gain for a track. "auto" uses album gain while an album plays in order, track
 * gain otherwise, which is what most players do.
 */
export function replayGainFactor(
  track: PlayerTrack,
  prefs: PlaybackPrefs,
  source: PlaybackSource | null,
  shuffled: boolean,
): number {
  if (prefs.replayGain === "off") return 1;
  const rg = track.replayGain;
  const useAlbum =
    prefs.replayGain === "album" ||
    (prefs.replayGain === "auto" && source?.kind === "album" && !shuffled);
  const gainDb = useAlbum ? rg?.albumGain ?? rg?.trackGain : rg?.trackGain ?? rg?.albumGain;
  const peak = useAlbum ? rg?.albumPeak ?? rg?.trackPeak : rg?.trackPeak ?? rg?.albumPeak;
  const db = (gainDb ?? rg?.fallbackGain ?? 0) + prefs.replayGainPreamp;
  let factor = Math.pow(10, db / 20);
  if (prefs.replayGainClipGuard && peak && peak > 0) factor = Math.min(factor, 1 / peak);
  return Number.isFinite(factor) && factor > 0 ? factor : 1;
}

/** Radio stream, local file when downloaded, else the server stream. */
async function resolveSource(auth: AuthConfig, track: PlayerTrack) {
  if (track.radioUrl) return { url: track.radioUrl };
  const id = track.id;
  if (isDownloaded(id)) {
    try {
      return await offlineAudioUrl(id);
    } catch {
      /* file missing on disk: fall back to streaming */
    }
  }
  return { url: await streamUrl(auth, id) };
}

export const VOLUME_STEP = 0.01;

function snapVolume(v: number): number {
  const clamped = Math.min(1, Math.max(0, v));
  return Math.round(clamped * 100) / 100;
}

interface PlaybackSessionPayload {
  queue: PlayerTrack[];
  currentIndex: number;
  positionMs: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  queuePanelOpen: boolean;
  wasPlaying: boolean;
  source: PlaybackSource | null;
  lastPath: string;
}

function artistKey(track: PlayerTrack): string {
  return (track.artistId || track.artist || "").toLowerCase();
}

function albumKey(track: PlayerTrack): string {
  return (track.albumId || track.album || "").toLowerCase();
}

/** Score a candidate so the same artist/album are spaced out, with entropy so it still feels shuffled. */
function scoreTrack(track: PlayerTrack, recent: PlayerTrack[], picked: PlayerTrack[]): number {
  let score = Math.random() * 1.4;
  const artist = artistKey(track);
  const album = albumKey(track);
  const last = recent[recent.length - 1];

  if (last) {
    if (artist && artist === artistKey(last)) score -= 2.4;
    if (album && album === albumKey(last)) score -= 1.8;
  }

  for (let i = 0; i < recent.length; i++) {
    const weight = (i + 1) / recent.length;
    if (artist && artist === artistKey(recent[i])) score -= 0.55 * weight;
    if (album && album === albumKey(recent[i])) score -= 0.3 * weight;
  }

  if (artist) {
    const times = picked.filter((t) => artistKey(t) === artist).length;
    score -= times * 0.45;
  }

  return score;
}

function pickBestIndex(pool: PlayerTrack[], recent: PlayerTrack[], picked: PlayerTrack[]): number {
  let bestIdx = 0;
  let bestScore = -Infinity;
  for (let i = 0; i < pool.length; i++) {
    const score = scoreTrack(pool[i], recent, picked);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Build a play order by repeatedly picking the best-scoring remaining track. */
function smartShuffle(tracks: PlayerTrack[], history: PlayerTrack[] = []): PlayerTrack[] {
  if (tracks.length <= 1) return [...tracks];
  const pool = [...tracks];
  const result: PlayerTrack[] = [];
  let recent = [...history].slice(-6);

  while (pool.length > 0) {
    const idx = pickBestIndex(pool, recent, result);
    const [chosen] = pool.splice(idx, 1);
    result.push(chosen);
    recent = [...recent, chosen].slice(-6);
  }

  return result;
}

function toSessionTrack(track: PlayerTrack): PlayerTrack {
  return {
    id: track.id,
    title: track.title,
    album: track.album,
    albumId: track.albumId,
    artist: track.artist,
    artistId: track.artistId,
    coverArt: track.coverArt,
    track: track.track,
    duration: track.duration,
    year: track.year,
    genre: track.genre,
    size: track.size,
    suffix: track.suffix,
    replayGain: track.replayGain,
    autoplay: track.autoplay,
    radioUrl: track.radioUrl,
  };
}

interface PlayerContextValue {
  queue: PlayerTrack[];
  upcoming: PlayerTrack[];
  current: PlayerTrack | null;
  currentIndex: number;
  playing: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  queuePanelOpen: boolean;
  lyricsMode: LyricsMode;
  volume: number;
  /** Bumped on every user-driven volume change so the on-screen readout can flash. */
  volumeNudge: number;
  muted: boolean;
  source: PlaybackSource | null;
  sessionReady: boolean;
  lastPath: string;
  playTracks: (
    tracks: PlayerTrack[],
    startIndex?: number,
    opts?: { shuffle?: boolean; source?: PlaybackSource },
  ) => Promise<void>;
  playQueueIndex: (index: number) => void;
  playNext: (tracks: PlayerTrack[]) => void;
  addToQueue: (tracks: PlayerTrack[]) => void;
  removeFromQueue: (index: number) => void;
  removeCurrentFromQueue: () => void;
  toggle: () => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  prev: () => void;
  seek: (ms: number) => void;
  seekBy: (deltaMs: number) => void;
  setVolume: (v: number) => void;
  adjustVolume: (steps: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  toggleQueuePanel: () => void;
  setQueuePanelOpen: (open: boolean) => void;
  cycleLyricsMode: () => void;
  setLyricsMode: (mode: LyricsMode) => void;
  setLastPath: (path: string) => void;
  sleepTimerEndsAt: number | null;
  setSleepTimer: (minutes: number | null) => void;
  autoDjEnabled: boolean;
  autoDjMode: AutoDjMode;
  autoDjCount: number;
  autoDjTrigger: number;
  setAutoDjEnabled: (enabled: boolean) => void;
  setAutoDjMode: (mode: AutoDjMode) => void;
  setAutoDjCount: (count: number) => void;
  setAutoDjTrigger: (count: number) => void;
  playbackPrefs: PlaybackPrefs;
  setPlaybackPrefs: (patch: Partial<PlaybackPrefs>) => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

/**
 * Playback position lives in its own context. It changes several times a
 * second, and keeping it out of PlayerContext means pages, the sidebar and the
 * title bar don't re-render on every tick while music plays.
 */
export interface PlayerPositionValue {
  positionMs: number;
  durationMs: number;
}

const PlayerPositionContext = createContext<PlayerPositionValue>({ positionMs: 0, durationMs: 0 });

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { auth } = useSettings();
  const engineRef = useRef<AudioEngine | null>(null);
  const queueRef = useRef<PlayerTrack[]>([]);
  const currentIndexRef = useRef(-1);
  const queueLenRef = useRef(0);
  const shuffleRef = useRef(false);
  const repeatRef = useRef<RepeatMode>("off");
  const volumeRef = useRef(0.85);
  const preMuteVolumeRef = useRef(0.85);
  const positionRef = useRef(0);
  const playingRef = useRef(false);
  const sourceRef = useRef<PlaybackSource | null>(null);
  const queuePanelOpenRef = useRef(false);
  const lyricsModeRef = useRef<LyricsMode>("off");
  const lastPathRef = useRef("");
  const sessionReadyRef = useRef(false);
  const restoreSeekRef = useRef<number | null>(null);
  const restorePlayRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const loadedTrackIdRef = useRef<string | null>(null);

  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [queuePanelOpen, setQueuePanelOpenState] = useState(false);
  const [lyricsMode, setLyricsModeState] = useState<LyricsMode>("off");
  const [positionMs, setPositionMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [volumeNudge, setVolumeNudge] = useState(0);
  const [source, setSourceState] = useState<PlaybackSource | null>(null);
  const [lastPath, setLastPathState] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [artworkUrl, setArtworkUrl] = useState<string | undefined>();
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const sleepTimerEndsAtRef = useRef<number | null>(null);
  const [autoDjPrefs] = useState(loadAutoDjPrefs);
  const [autoDjEnabled, setAutoDjEnabledState] = useState(autoDjPrefs.enabled);
  const [autoDjMode, setAutoDjModeState] = useState<AutoDjMode>(autoDjPrefs.mode);
  const [autoDjCount, setAutoDjCountState] = useState(autoDjPrefs.count);
  const [autoDjTrigger, setAutoDjTriggerState] = useState(autoDjPrefs.trigger);
  const autoDjLoadingRef = useRef(false);
  const [playbackPrefs, setPlaybackPrefsState] = useState<PlaybackPrefs>(loadPlaybackPrefs);
  const playbackPrefsRef = useRef(playbackPrefs);
  playbackPrefsRef.current = playbackPrefs;
  sleepTimerEndsAtRef.current = sleepTimerEndsAt;

  const current = currentIndex >= 0 ? queue[currentIndex] ?? null : null;
  const upcoming = currentIndex >= 0 ? queue.slice(currentIndex + 1) : [];
  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  queueLenRef.current = queue.length;
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  volumeRef.current = volume;
  positionRef.current = positionMs;
  playingRef.current = playing;
  sourceRef.current = source;
  queuePanelOpenRef.current = queuePanelOpen;
  lyricsModeRef.current = lyricsMode;
  lastPathRef.current = lastPath;
  sessionReadyRef.current = sessionReady;

  const buildPayload = useCallback((): PlaybackSessionPayload => {
    const idx = currentIndexRef.current;
    return {
      queue: queueRef.current.map(toSessionTrack),
      currentIndex: idx,
      positionMs: positionRef.current,
      volume: volumeRef.current,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      queuePanelOpen: queuePanelOpenRef.current,
      wasPlaying: playingRef.current,
      source: sourceRef.current,
      lastPath: lastPathRef.current,
    };
  }, []);

  const persistSession = useCallback(
    async (immediate = false) => {
      if (!sessionReadyRef.current) return;
      const write = async () => {
        try {
          await invoke("session_set", { payload: buildPayload() });
        } catch {
          /* ignore disk errors while playing */
        }
      };
      if (immediate) {
        if (saveTimerRef.current != null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        await write();
        return;
      }
      if (saveTimerRef.current != null) return;
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void write();
      }, 800);
    },
    [buildPayload],
  );

  const advanceFrom = useCallback((idx: number) => {
    const q = queueRef.current;
    if (idx < 0 || q.length === 0) return;

    // Repeat one is handled on track end; Next always advances. Shuffle order is decided
    // up front (playTracks / toggleShuffle), so the next track is known early enough to
    // preload it for gapless playback and crossfade.
    if (idx < q.length - 1) {
      setCurrentIndex(idx + 1);
      return;
    }
    if (repeatRef.current !== "all" || q.length === 0) return;
    if (shuffleRef.current && q.length > 1) {
      const currentTrack = q[idx];
      const others = smartShuffle(
        q.filter((_, i) => i !== idx),
        [currentTrack],
      );
      setQueue([currentTrack, ...others]);
      setCurrentIndex(1);
      return;
    }
    setCurrentIndex(0);
  }, []);

  const trackGain = useCallback(
    (track: PlayerTrack) =>
      replayGainFactor(track, playbackPrefsRef.current, sourceRef.current, shuffleRef.current),
    [],
  );

  const engineTrack = useCallback(
    (track: PlayerTrack): EngineTrack | null => {
      if (!auth) return null;
      return {
        id: track.id,
        gain: trackGain(track),
        durationHint: track.duration ?? 0,
        resolve: () => resolveSource(auth, track),
      };
    },
    [auth, trackGain],
  );

  useEffect(() => {
    const engine = new AudioEngine({
      onTime: (ms) => {
        positionRef.current = ms;
        setPositionMs(ms);
      },
      onDuration: (ms) => setDurationMs(ms),
      onPlayState: (isPlaying) => {
        playingRef.current = isPlaying;
        setPlaying(isPlaying);
        void persistSession(true);
      },
      onEnded: () => {
        if (sleepTimerEndsAtRef.current != null && Date.now() >= sleepTimerEndsAtRef.current) {
          sleepTimerEndsAtRef.current = null;
          setSleepTimerEndsAt(null);
          return;
        }
        if (repeatRef.current === "one") {
          engine.seek(0);
          engine.play();
          return;
        }
        advanceFrom(currentIndexRef.current);
      },
      onAdvance: (id) => {
        // The engine already started this track; make the queue point at it without reloading.
        loadedTrackIdRef.current = id;
        const q = queueRef.current;
        const idx = currentIndexRef.current;
        let target = q.findIndex((t, i) => i > idx && t.id === id);
        if (target < 0 && q[0]?.id === id) target = 0;
        if (target >= 0) {
          currentIndexRef.current = target;
          setCurrentIndex(target);
        }
      },
      onError: (id) => {
        console.warn("[player] could not play", id);
        playingRef.current = false;
        setPlaying(false);
      },
      canAdvance: () =>
        !(sleepTimerEndsAtRef.current != null && Date.now() >= sleepTimerEndsAtRef.current),
    });
    engine.setVolume(volumeRef.current);
    engine.setOptions({
      crossfadeMs: playbackPrefsRef.current.crossfadeSec * 1000,
      gapless: playbackPrefsRef.current.gapless,
    });
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [advanceFrom, persistSession]);

  useEffect(() => {
    if (sleepTimerEndsAt == null) return;
    const remaining = Math.max(0, sleepTimerEndsAt - Date.now());
    const timer = window.setTimeout(() => {
      engineRef.current?.pause();
      sleepTimerEndsAtRef.current = null;
      setSleepTimerEndsAt(null);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [sleepTimerEndsAt]);

  useEffect(() => {
    engineRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYBACK_KEY, JSON.stringify(playbackPrefs));
    } catch {
      /* prefs just won't persist */
    }
    const engine = engineRef.current;
    if (!engine) return;
    engine.setOptions({ crossfadeMs: playbackPrefs.crossfadeSec * 1000, gapless: playbackPrefs.gapless });
    const byId = new Map(queueRef.current.map((t) => [t.id, t]));
    engine.refreshGains((id) => {
      const t = byId.get(id);
      return t ? trackGain(t) : undefined;
    });
  }, [playbackPrefs, source, shuffle, trackGain]);

  // Restore saved session once auth is ready.
  useEffect(() => {
    if (!auth || sessionReady) return;
    let cancelled = false;

    (async () => {
      try {
        const saved = await invoke<PlaybackSessionPayload>("session_get");
        if (cancelled) return;

        const nextVolume = snapVolume(saved.volume ?? 0.85);
        const nextRepeat: RepeatMode =
          saved.repeat === "all" || saved.repeat === "one" ? saved.repeat : "off";
        const nextPath = saved.lastPath ?? "";
        const nextSource = saved.source ?? null;
        const rawQueue = Array.isArray(saved.queue) ? saved.queue : [];

        setVolumeState(nextVolume);
        volumeRef.current = nextVolume;
        setShuffle(Boolean(saved.shuffle));
        shuffleRef.current = Boolean(saved.shuffle);
        setRepeat(nextRepeat);
        repeatRef.current = nextRepeat;
        setQueuePanelOpenState(Boolean(saved.queuePanelOpen));
        queuePanelOpenRef.current = Boolean(saved.queuePanelOpen);
        setLastPathState(nextPath);
        lastPathRef.current = nextPath;
        setSourceState(nextSource);
        sourceRef.current = nextSource;

        if (rawQueue.length > 0) {
          const refreshed = await Promise.all(
            rawQueue.map(async (t) => ({
              ...t,
              coverUrl: await coverArtUrl(auth, t.coverArt, 300),
            })),
          );
          if (cancelled) return;

          let idx = Number.isFinite(saved.currentIndex) ? Math.floor(saved.currentIndex) : 0;
          if (idx < 0) idx = 0;
          if (idx >= refreshed.length) idx = refreshed.length - 1;

          restoreSeekRef.current = Math.max(0, saved.positionMs || 0);
          restorePlayRef.current = Boolean(saved.wasPlaying);
          loadedTrackIdRef.current = null;
          setQueue(refreshed);
          setCurrentIndex(idx);
          setDurationMs((refreshed[idx]?.duration ?? 0) * 1000);
          setPositionMs(Math.max(0, saved.positionMs || 0));
          positionRef.current = Math.max(0, saved.positionMs || 0);
        }
      } catch {
        /* fresh install / missing session */
      } finally {
        if (!cancelled) {
          setSessionReady(true);
          sessionReadyRef.current = true;
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [auth, sessionReady]);

  // Persist when queue / controls change.
  useEffect(() => {
    if (!sessionReady) return;
    void persistSession(true);
  }, [queue, currentIndex, shuffle, repeat, queuePanelOpen, source, lastPath, volume, sessionReady, persistSession]);

  // Periodic position checkpoint while playing.
  useEffect(() => {
    if (!sessionReady || !playing) return;
    const id = window.setInterval(() => {
      void persistSession(true);
    }, 4000);
    return () => window.clearInterval(id);
  }, [sessionReady, playing, persistSession]);

  // Flush on tab/app hide.
  useEffect(() => {
    const flush = () => {
      void persistSession(true);
    };
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", flush);
      flush();
    };
  }, [persistSession]);

  const loadAndPlay = useCallback(
    async (track: PlayerTrack) => {
      const engine = engineRef.current;
      const et = engineTrack(track);
      if (!engine || !et) return;
      // A live stream can't resume mid-way; it starts from "now".
      const seekTo = track.radioUrl ? null : restoreSeekRef.current;
      const shouldPlay = restoreSeekRef.current != null ? restorePlayRef.current : true;
      restoreSeekRef.current = null;
      restorePlayRef.current = false;

      setDurationMs((track.duration ?? 0) * 1000);
      positionRef.current = seekTo ?? 0;
      setPositionMs(seekTo ?? 0);
      await engine.load(et, { autoplay: shouldPlay, seekMs: seekTo });
    },
    [engineTrack],
  );

  // Tell the engine what comes next so it can buffer it for gapless playback / crossfade.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || currentIndex < 0) return;
    const cur = queue[currentIndex];
    let nextTrack: PlayerTrack | null = null;
    // Live radio never ends on its own, so there's nothing to line up.
    if (repeat !== "one" && !cur?.radioUrl) {
      if (currentIndex < queue.length - 1) nextTrack = queue[currentIndex + 1];
      else if (repeat === "all" && !shuffle && queue.length > 1) nextTrack = queue[0];
    }
    const prefs = playbackPrefs;
    const sameAlbum = Boolean(nextTrack && cur?.albumId && nextTrack.albumId === cur.albumId);
    const crossfade = prefs.crossfadeSec > 0 && !(prefs.crossfadeSkipAlbum && sameAlbum);
    engine.preload(nextTrack ? engineTrack(nextTrack) : null, crossfade);
  }, [queue, currentIndex, repeat, shuffle, playbackPrefs, engineTrack]);

  const setSleepTimer = useCallback((minutes: number | null) => {
    const endsAt = minutes == null ? null : Date.now() + minutes * 60_000;
    sleepTimerEndsAtRef.current = endsAt;
    setSleepTimerEndsAt(endsAt);
  }, []);

  const appendAutoDj = useCallback(async () => {
    if (!auth || !autoDjEnabled || autoDjLoadingRef.current || queueRef.current.length === 0) return;
    // Repeat means the listener wants this queue looped, not extended.
    if (repeatRef.current !== "off") return;
    if (queueRef.current.length - currentIndexRef.current - 1 > autoDjTrigger) return;
    const track = queueRef.current[currentIndexRef.current];
    if (!track || track.radioUrl) return;
    autoDjLoadingRef.current = true;
    try {
      const recent = queueRef.current.slice(Math.max(0, currentIndexRef.current - 9), currentIndexRef.current + 1);
      const songs: Song[] = await pickAutoplaySongs(
        autoDjMode,
        buildSources(auth, track, recent, autoDjCount * 3),
      );
      const existing = new Set(queueRef.current.map((item) => item.id));
      const additions = await Promise.all(songs
        .filter((song) => !existing.has(song.id))
        .slice(0, autoDjCount)
        .map(async (song) => ({
          ...song,
          autoplay: true,
          coverUrl: await coverArtUrl(auth, song.coverArt, 300),
        })));
      if (additions.length) setQueue((previous) => [...previous, ...additions]);
    } catch {
      // Auto DJ is deliberately silent when a server lacks recommendation support.
    } finally {
      autoDjLoadingRef.current = false;
    }
  }, [auth, autoDjEnabled, autoDjMode, autoDjCount, autoDjTrigger, repeat]);

  useEffect(() => {
    try {
      const prefs: AutoDjPrefs = { enabled: autoDjEnabled, mode: autoDjMode, count: autoDjCount, trigger: autoDjTrigger };
      localStorage.setItem(AUTO_DJ_KEY, JSON.stringify(prefs));
    } catch {
      /* storage unavailable: prefs just won't persist */
    }
  }, [autoDjEnabled, autoDjMode, autoDjCount, autoDjTrigger]);

  useEffect(() => {
    void appendAutoDj();
  }, [appendAutoDj, currentIndex, queue.length]);

  useEffect(() => {
    if (currentIndex < 0 || !queue[currentIndex]) return;
    const track = queue[currentIndex];
    if (loadedTrackIdRef.current === track.id) return;
    loadedTrackIdRef.current = track.id;
    void loadAndPlay(track);
  }, [currentIndex, queue, loadAndPlay]);

  const playTracks = useCallback(
    async (
      tracks: PlayerTrack[],
      startIndex = 0,
      opts?: { shuffle?: boolean; source?: PlaybackSource },
    ) => {
      if (!isOnline()) {
        // Without the server only downloaded songs can play.
        const picked = tracks[startIndex];
        tracks = tracks.filter((t) => isDownloaded(t.id));
        startIndex = picked ? Math.max(0, tracks.findIndex((t) => t.id === picked.id)) : 0;
        // Server cover URLs won't load either; use the art saved with the download.
        const entries = offlineStore.get().entries;
        tracks = await Promise.all(
          tracks.map(async (t) => ({
            ...t,
            coverUrl: (await offlineCoverUrl(entries.get(t.id)?.coverKey)) ?? t.coverUrl,
          })),
        );
      }
      if (!tracks.length) return;
      const explicitShuffle = opts?.shuffle === true;
      const shouldShuffle = explicitShuffle || shuffleRef.current;
      if (explicitShuffle) {
        shuffleRef.current = true;
        setShuffle(true);
      }

      let ordered = [...tracks];
      let index = Math.max(0, Math.min(startIndex, ordered.length - 1));

      if (shouldShuffle) {
        if (explicitShuffle) {
          ordered = smartShuffle(ordered);
          index = 0;
        } else {
          const selected = ordered[index];
          const rest = smartShuffle(
            ordered.filter((_, i) => i !== index),
            [selected],
          );
          ordered = [selected, ...rest];
          index = 0;
        }
      }

      if (opts?.source) {
        sourceRef.current = opts.source;
        setSourceState(opts.source);
      }

      restoreSeekRef.current = null;
      restorePlayRef.current = true;
      loadedTrackIdRef.current = null;
      setQueue(ordered);
      setCurrentIndex(index);
    },
    [],
  );

  /** Inserts tracks right after the current one (or starts playing them). */
  const playNext = useCallback(
    (tracks: PlayerTrack[]) => {
      if (!tracks.length) return;
      const q = queueRef.current;
      const idx = currentIndexRef.current;
      if (!q.length || idx < 0) {
        void playTracks(tracks, 0);
        return;
      }
      setQueue([...q.slice(0, idx + 1), ...tracks, ...q.slice(idx + 1)]);
    },
    [playTracks],
  );

  /** Appends tracks to the end of the queue (or starts playing them). */
  const addToQueue = useCallback(
    (tracks: PlayerTrack[]) => {
      if (!tracks.length) return;
      const q = queueRef.current;
      if (!q.length || currentIndexRef.current < 0) {
        void playTracks(tracks, 0);
        return;
      }
      setQueue([...q, ...tracks]);
    },
    [playTracks],
  );

  const playQueueIndex = useCallback((index: number) => {
    setCurrentIndex((idx) => {
      if (index < 0 || index >= queueLenRef.current) return idx;
      return index;
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    const q = queueRef.current;
    if (index < 0 || index >= q.length) return;
    const nextQueue = q.filter((_, i) => i !== index);
    const current = currentIndexRef.current;
    let nextIndex = current;
    if (index < current) nextIndex = current - 1;
    else if (index === current) {
      nextIndex = Math.min(current, nextQueue.length - 1);
      loadedTrackIdRef.current = null;
    }
    setQueue(nextQueue);
    setCurrentIndex(nextIndex);
    if (nextQueue.length === 0) {
      engineRef.current?.stop();
      setPlaying(false);
      setPositionMs(0);
      setDurationMs(0);
    }
  }, []);

  const removeCurrentFromQueue = useCallback(() => {
    const idx = currentIndexRef.current;
    if (idx < 0) return;
    removeFromQueue(idx);
  }, [removeFromQueue]);

  const toggle = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !current) return;
    if (engine.paused) engine.play();
    else engine.pause();
  }, [current]);

  const play = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !current) return;
    if (engine.paused) engine.play();
  }, [current]);

  const pause = useCallback(() => {
    engineRef.current?.pause();
  }, []);

  const next = useCallback(() => {
    advanceFrom(currentIndexRef.current);
  }, [advanceFrom]);

  const prev = useCallback(() => {
    const engine = engineRef.current;
    if (engine && engine.currentTimeMs > 3000) {
      engine.seek(0);
      return;
    }
    setCurrentIndex((idx) => (idx > 0 ? idx - 1 : idx));
  }, []);

  const seek = useCallback(
    (ms: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.seek(ms);
      positionRef.current = ms;
      setPositionMs(ms);
      void persistSession(true);
    },
    [persistSession],
  );

  const seekBy = useCallback(
    (deltaMs: number) => {
      const engine = engineRef.current;
      if (!engine || !current) return;
      const totalMs = engine.durationMs;
      const target = Math.max(0, positionRef.current + deltaMs);
      seek(totalMs > 0 ? Math.min(totalMs, target) : target);
    },
    [current, seek],
  );

  const setVolume = useCallback(
    (v: number) => {
      const next = snapVolume(v);
      volumeRef.current = next;
      setVolumeState(next);
      setVolumeNudge((n) => n + 1);
      void persistSession();
    },
    [persistSession],
  );

  const adjustVolume = useCallback(
    (steps: number) => {
      setVolume(volumeRef.current + steps * VOLUME_STEP);
    },
    [setVolume],
  );

  const toggleMute = useCallback(() => {
    if (volumeRef.current > 0) {
      preMuteVolumeRef.current = volumeRef.current;
      setVolume(0);
      return;
    }
    setVolume(preMuteVolumeRef.current || 0.5);
  }, [setVolume]);

  const toggleShuffle = useCallback(() => {
    setShuffle((on) => {
      const nextOn = !on;
      shuffleRef.current = nextOn;
      if (nextOn) {
        const idx = currentIndexRef.current;
        const q = queueRef.current;
        if (idx >= 0 && q.length > 1) {
          const currentTrack = q[idx];
          const rest = smartShuffle(
            q.filter((_, i) => i !== idx),
            [currentTrack],
          );
          setQueue([currentTrack, ...rest]);
          setCurrentIndex(0);
        }
      }
      return nextOn;
    });
  }, []);

  const toggleQueuePanel = useCallback(() => {
    setQueuePanelOpenState((open) => {
      const next = !open;
      queuePanelOpenRef.current = next;
      if (next && lyricsModeRef.current === "side") {
        lyricsModeRef.current = "off";
        setLyricsModeState("off");
      }
      return next;
    });
  }, []);

  const setQueuePanelOpen = useCallback((open: boolean) => {
    queuePanelOpenRef.current = open;
    setQueuePanelOpenState(open);
    if (open && lyricsModeRef.current === "side") {
      lyricsModeRef.current = "off";
      setLyricsModeState("off");
    }
  }, []);

  const setLyricsMode = useCallback((mode: LyricsMode) => {
    lyricsModeRef.current = mode;
    setLyricsModeState(mode);
    if (mode === "side") {
      queuePanelOpenRef.current = false;
      setQueuePanelOpenState(false);
    }
  }, []);

  /** off → side panel → fullscreen → off */
  const cycleLyricsMode = useCallback(() => {
    setLyricsModeState((mode) => {
      const next: LyricsMode = mode === "off" ? "side" : mode === "side" ? "full" : "off";
      lyricsModeRef.current = next;
      if (next === "side") {
        queuePanelOpenRef.current = false;
        setQueuePanelOpenState(false);
      }
      return next;
    });
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((mode) => {
      const nextMode: RepeatMode = mode === "off" ? "all" : mode === "all" ? "one" : "off";
      repeatRef.current = nextMode;
      return nextMode;
    });
  }, []);

  const setLastPath = useCallback((path: string) => {
    if (!path || path === lastPathRef.current) return;
    lastPathRef.current = path;
    setLastPathState(path);
  }, []);

  const setPlaybackPrefs = useCallback((patch: Partial<PlaybackPrefs>) => {
    setPlaybackPrefsState((prev) => {
      const next = { ...prev, ...patch };
      next.crossfadeSec = Math.max(0, Math.min(12, Math.round(next.crossfadeSec)));
      next.replayGainPreamp = Math.max(-15, Math.min(15, next.replayGainPreamp));
      return next;
    });
  }, []);

  const setAutoDjEnabled = useCallback((enabled: boolean) => setAutoDjEnabledState(enabled), []);
  const setAutoDjMode = useCallback((mode: AutoDjMode) => setAutoDjModeState(mode), []);
  const setAutoDjCount = useCallback((count: number) => setAutoDjCountState(Math.max(1, Math.min(20, count))), []);
  const setAutoDjTrigger = useCallback((count: number) => setAutoDjTriggerState(Math.max(1, Math.min(5, count))), []);

  // Larger art than the player bar uses, for the Windows media flyout.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!auth || !current?.coverArt) {
        setArtworkUrl(undefined);
        return;
      }
      const url = await coverArtUrl(auth, current.coverArt, 600);
      if (!cancelled) setArtworkUrl(url);
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, current?.coverArt]);

  useMediaSession({
    track: current,
    artworkUrl,
    playing,
    positionMs,
    durationMs,
    play,
    pause,
    next,
    prev,
    seek,
    seekBy,
  });

  const value = useMemo(
    () => ({
      queue,
      upcoming,
      current,
      currentIndex,
      playing,
      shuffle,
      repeat,
      queuePanelOpen,
      lyricsMode,
      volume,
      volumeNudge,
      muted: volume === 0,
      source,
      sessionReady,
      lastPath,
      playTracks,
      playQueueIndex,
      playNext,
      addToQueue,
      removeFromQueue,
      removeCurrentFromQueue,
      toggle,
      play,
      pause,
      next,
      prev,
      seek,
      seekBy,
      setVolume,
      adjustVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      toggleQueuePanel,
      setQueuePanelOpen,
      cycleLyricsMode,
      setLyricsMode,
      setLastPath,
      sleepTimerEndsAt,
      setSleepTimer,
      autoDjEnabled,
      autoDjMode,
      autoDjCount,
      autoDjTrigger,
      setAutoDjEnabled,
      setAutoDjMode,
      setAutoDjCount,
      setAutoDjTrigger,
      playbackPrefs,
      setPlaybackPrefs,
    }),
    [
      queue,
      upcoming,
      current,
      currentIndex,
      playing,
      shuffle,
      repeat,
      queuePanelOpen,
      lyricsMode,
      volume,
      volumeNudge,
      source,
      sessionReady,
      lastPath,
      playTracks,
      playQueueIndex,
      playNext,
      addToQueue,
      removeFromQueue,
      removeCurrentFromQueue,
      toggle,
      play,
      pause,
      next,
      prev,
      seek,
      seekBy,
      setVolume,
      adjustVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeat,
      toggleQueuePanel,
      setQueuePanelOpen,
      cycleLyricsMode,
      setLyricsMode,
      setLastPath,
      sleepTimerEndsAt,
      setSleepTimer,
      autoDjEnabled,
      autoDjMode,
      autoDjCount,
      autoDjTrigger,
      setAutoDjEnabled,
      setAutoDjMode,
      setAutoDjCount,
      setAutoDjTrigger,
      playbackPrefs,
      setPlaybackPrefs,
    ],
  );

  const positionValue = useMemo(() => ({ positionMs, durationMs }), [positionMs, durationMs]);

  return (
    <PlayerContext.Provider value={value}>
      <PlayerPositionContext.Provider value={positionValue}>{children}</PlayerPositionContext.Provider>
    </PlayerContext.Provider>
  );
}

/** Current playback position. Only components that draw it should use this. */
export function usePlayerPosition() {
  return useContext(PlayerPositionContext);
}

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used within PlayerProvider");
  return ctx;
}
