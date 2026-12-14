import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { scrobbleThresholdMs } from "../../lib/lastfm";
import { usePlayer, usePlayerPosition, type PlayerTrack } from "../player/PlayerContext";

/** Matches history::PlayRecord in src-tauri/src/history.rs. */
interface PlayRecord {
  songId: string;
  title: string;
  artist?: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  coverArt?: string;
  genre?: string;
  year?: number;
  durationMs: number;
  playedAt: number;
  listenedMs: number;
  counted: boolean;
  source?: string;
}

interface Listen {
  track: PlayerTrack;
  source?: string;
  playedAt: number;
  durationMs: number;
  listenedMs: number;
  lastPos: number;
}

/** Listens shorter than this are rapid skipping, not listening. */
const MIN_LISTEN_MS = 10_000;
/** Position jumps bigger than this between ticks are seeks, not playback. */
const MAX_TICK_MS = 3_000;
const PENDING_KEY = "drift.history.pending";

function toRecord(l: Listen): PlayRecord {
  const t = l.track;
  const durationMs = l.durationMs || (t.duration ?? 0) * 1000;
  return {
    songId: t.id,
    title: t.title || "Unknown Title",
    artist: t.artist,
    artistId: t.artistId,
    album: t.album,
    albumId: t.albumId,
    coverArt: t.coverArt,
    genre: t.genre,
    year: t.year,
    durationMs: Math.round(durationMs),
    playedAt: l.playedAt,
    listenedMs: Math.round(l.listenedMs),
    counted: l.listenedMs >= scrobbleThresholdMs(durationMs),
    source: l.source,
  };
}

function save(record: PlayRecord) {
  if (record.listenedMs < MIN_LISTEN_MS) return;
  invoke("history_record", { play: record }).catch((err) =>
    console.warn("[history] save failed", err),
  );
}

/**
 * Records every listen to the local history database (the data behind Wrapped).
 * Time is counted only while audio plays forward, so pauses and seeks don't inflate it.
 * The listen in progress is mirrored to localStorage so closing drift mid-song keeps it.
 */
export function usePlayHistory() {
  const { current, playing, source } = usePlayer();
  const { positionMs, durationMs } = usePlayerPosition();
  const listenRef = useRef<Listen | null>(null);

  // Save the listen that was in progress when drift last closed.
  useEffect(() => {
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    if (!raw) return;
    try {
      save(JSON.parse(raw) as PlayRecord);
    } catch {
      // Corrupt pending entry; nothing worth keeping.
    }
  }, []);

  const finish = () => {
    const l = listenRef.current;
    listenRef.current = null;
    localStorage.removeItem(PENDING_KEY);
    if (l) save(toRecord(l));
  };

  // A new song (or no song) closes the previous listen.
  useEffect(() => {
    if (listenRef.current && listenRef.current.track.id !== current?.id) finish();
  }, [current?.id]);

  useEffect(() => {
    if (!current || current.radioUrl || !playing) {
      if (listenRef.current) listenRef.current.lastPos = positionMs;
      return;
    }
    let l = listenRef.current;
    // Repeat-one restarts the same song: jumping back to the start after
    // hearing most of it is a fresh listen.
    if (l && positionMs < 2_000 && l.lastPos > 0.9 * (l.durationMs || Infinity)) {
      finish();
      l = null;
    }
    if (!l) {
      l = {
        track: current,
        source: current.autoplay ? "autoplay" : source?.kind,
        playedAt: Math.floor(Date.now() / 1000),
        durationMs,
        listenedMs: 0,
        lastPos: positionMs,
      };
      listenRef.current = l;
    }
    const delta = positionMs - l.lastPos;
    if (delta > 0 && delta <= MAX_TICK_MS) l.listenedMs += delta;
    l.lastPos = positionMs;
    if (durationMs > 0) l.durationMs = durationMs;
    if (l.listenedMs >= MIN_LISTEN_MS) {
      localStorage.setItem(PENDING_KEY, JSON.stringify(toRecord(l)));
    }
  }, [current, playing, positionMs, durationMs, source]);

  // Closing the window: try to save now; the pending copy covers a cut-off write.
  useEffect(() => {
    const onHide = () => {
      const l = listenRef.current;
      if (l) save(toRecord(l));
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);
}
