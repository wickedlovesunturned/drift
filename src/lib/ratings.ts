import { useSyncExternalStore } from "react";
import { setRating as apiSetRating, type AuthConfig, type Song } from "./subsonic/client";

/**
 * Ratings changed in this session. Song objects loaded earlier still carry the
 * old `userRating`, so every view reads through this map first.
 */
const overrides = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function ratingOf(song: Pick<Song, "id" | "userRating">): number {
  return overrides.get(song.id) ?? song.userRating ?? 0;
}

/** Re-renders when any rating changes. */
export function useRating(song: Pick<Song, "id" | "userRating"> | null | undefined): number {
  useSyncExternalStore(subscribe, () => version);
  return song ? ratingOf(song) : 0;
}

export async function rateSong(auth: AuthConfig, song: Pick<Song, "id" | "userRating">, rating: number) {
  const before = ratingOf(song);
  overrides.set(song.id, rating);
  emit();
  try {
    await apiSetRating(auth, song.id, rating);
  } catch (err) {
    overrides.set(song.id, before);
    emit();
    throw err;
  }
}
