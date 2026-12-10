import type { AuthConfig, Song } from "../../lib/subsonic/client";
import { getRandomSongs, getSimilarSongs } from "../../lib/subsonic/client";
import type { AutoDjMode, PlayerTrack } from "./PlayerContext";

/** The genre that shows up most across what was just played, or null if none are tagged. */
export function dominantGenre(recent: PlayerTrack[]): string | null {
  const counts = new Map<string, number>();
  for (const track of recent) {
    const genre = track.genre?.trim();
    if (genre) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [genre, count] of counts) {
    if (count > bestCount) {
      best = genre;
      bestCount = count;
    }
  }
  return best;
}

/** One way of finding songs. Each returns [] (never throws) when the server has nothing. */
export interface AutoplaySources {
  similar: () => Promise<Song[]>;
  genre: () => Promise<Song[]>;
  random: () => Promise<Song[]>;
}

function safe(fetcher: () => Promise<Song[]>): () => Promise<Song[]> {
  return () => fetcher().catch(() => []);
}

export function buildSources(auth: AuthConfig, seed: PlayerTrack, recent: PlayerTrack[], size: number): AutoplaySources {
  const genre = dominantGenre(recent) ?? seed.genre ?? null;
  return {
    similar: safe(() => (seed.id ? getSimilarSongs(auth, seed.id, size) : Promise.resolve([]))),
    genre: safe(() => (genre ? getRandomSongs(auth, size, genre) : Promise.resolve([]))),
    random: safe(() => getRandomSongs(auth, size)),
  };
}

/**
 * Decide where autoplay songs come from once the queue runs low.
 *
 * Navidrome's "similar" results depend on Last.fm/agent data and are often empty for
 * obscure or local-only music, so the mode is a preference, not a guarantee.
 */
export async function pickAutoplaySongs(mode: AutoDjMode, sources: AutoplaySources): Promise<Song[]> {
  // Stay as close to what was playing as possible: the chosen source first, then
  // genre (same category), and random only as a last resort.
  const order: Array<() => Promise<Song[]>> =
    mode === "similar" ? [sources.similar, sources.genre, sources.random]
    : mode === "genre" ? [sources.genre, sources.similar, sources.random]
    : [sources.random];
  for (const fetch of order) {
    const songs = await fetch();
    if (songs.length > 0) return songs;
  }
  return [];
}
