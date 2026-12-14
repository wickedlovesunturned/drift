import { useEffect, useRef } from "react";
import { scrobble } from "../../lib/subsonic/client";
import { scrobbleThresholdMs } from "../../lib/lastfm";
import { submitListen, submitPlayingNow, type ListenTrack } from "../../lib/listenbrainz";
import { offlineStore } from "../../lib/offline";
import { usePlayer, usePlayerPosition } from "../player/PlayerContext";
import { useSettings } from "../settings/SettingsContext";

/**
 * Reports plays to the Navidrome server (play counts, "recently played") and to
 * ListenBrainz. Finished listens that fail to send, e.g. while offline, wait in
 * localStorage and are retried when the connection comes back.
 */

const PENDING_KEY = "drift.scrobble.pending";
const MAX_PENDING = 500;

type Pending =
  | { kind: "server"; id: string; time: number }
  | { kind: "listenbrainz"; track: ListenTrack; listenedAt: number };

function loadPending(): Pending[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as Pending[]) : [];
  } catch {
    return [];
  }
}

function savePending(items: Pending[]) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(items.slice(-MAX_PENDING)));
  } catch {
    /* storage full: drop */
  }
}

interface TrackState {
  id: string;
  startedAt: number;
  nowPlayingSent: boolean;
  submitted: boolean;
}

export function useScrobbling() {
  const { auth, settings } = useSettings();
  const { current, playing } = usePlayer();
  const { positionMs, durationMs } = usePlayerPosition();
  const stateRef = useRef<TrackState | null>(null);
  const flushingRef = useRef(false);

  const serverOn = settings.serverScrobbleEnabled && Boolean(auth);
  const lbToken = settings.listenBrainzEnabled ? settings.listenBrainzToken.trim() : "";

  // Keep the latest config reachable from the retry loop.
  const cfgRef = useRef({ auth, serverOn, lbToken });
  cfgRef.current = { auth, serverOn, lbToken };

  async function send(item: Pending): Promise<void> {
    const { auth: a, lbToken: token } = cfgRef.current;
    if (item.kind === "server") {
      if (!a) throw new Error("No server");
      await scrobble(a, item.id, true, item.time);
    } else {
      if (!token) return; // turned off since: drop it
      await submitListen(token, item.track, item.listenedAt);
    }
  }

  async function flushPending() {
    if (flushingRef.current) return;
    const items = loadPending();
    if (!items.length) return;
    flushingRef.current = true;
    const left: Pending[] = [];
    for (const item of items) {
      try {
        await send(item);
      } catch {
        left.push(item);
      }
    }
    savePending(left);
    flushingRef.current = false;
  }

  async function sendOrQueue(item: Pending) {
    try {
      await send(item);
    } catch {
      savePending([...loadPending(), item]);
    }
  }

  // Retry queued listens on start, when the server comes back, and every few minutes.
  useEffect(() => {
    void flushPending();
    let wasOnline = offlineStore.get().online;
    const unsubscribe = offlineStore.subscribe(() => {
      const online = offlineStore.get().online;
      if (online && !wasOnline) void flushPending();
      wasOnline = online;
    });
    const id = window.setInterval(() => void flushPending(), 5 * 60_000);
    return () => {
      unsubscribe();
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, lbToken]);

  useEffect(() => {
    if (!current || current.radioUrl || (!serverOn && !lbToken)) {
      stateRef.current = null;
      return;
    }
    if (stateRef.current?.id !== current.id) {
      stateRef.current = { id: current.id, startedAt: Date.now(), nowPlayingSent: false, submitted: false };
    }
    const state = stateRef.current;
    if (!playing) return;

    const track: ListenTrack = {
      artist: current.artist?.trim() || "Unknown Artist",
      title: current.title?.trim() || "Unknown Title",
      album: current.album?.trim() || undefined,
      durationMs: durationMs || (current.duration ?? 0) * 1000 || undefined,
      trackNumber: current.track,
    };

    if (!state.nowPlayingSent) {
      state.nowPlayingSent = true;
      if (serverOn && auth) void scrobble(auth, current.id, false).catch(() => undefined);
      if (lbToken) void submitPlayingNow(lbToken, track).catch((err) => console.warn("[listenbrainz]", err));
    }

    const threshold = scrobbleThresholdMs(durationMs || (current.duration ?? 0) * 1000);
    if (!state.submitted && threshold > 0 && positionMs >= threshold) {
      state.submitted = true;
      if (serverOn) void sendOrQueue({ kind: "server", id: current.id, time: state.startedAt });
      if (lbToken)
        void sendOrQueue({ kind: "listenbrainz", track, listenedAt: Math.floor(state.startedAt / 1000) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, playing, positionMs, durationMs, serverOn, lbToken, auth]);
}
