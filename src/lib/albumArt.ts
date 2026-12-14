/**
 * Public album-art lookup for Discord Rich Presence.
 *
 * Discord can only show images from public HTTPS URLs, and self-hosted Navidrome
 * covers usually aren't public. So we find the same album on a public catalogue:
 *   1. iTunes Search API: free, no key, CORS-enabled, HTTPS covers on Apple's CDN.
 *   2. Last.fm album.getInfo: fallback. Since 2026 this needs a Last.fm Pro key.
 */
import { fetchLastFmAlbumArt } from "./lastfm";

const ART_SIZE = 512;
const cache = new Map<string, string | null>();

/** Lowercase, drop edition tags like "(Deluxe)" or "- Single", collapse punctuation. */
function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/\s+-\s+(single|ep)$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface ItunesAlbum {
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
}

async function fromItunes(artist: string, album: string, size = ART_SIZE): Promise<string | null> {
  const params = new URLSearchParams({
    term: `${artist} ${album}`,
    entity: "album",
    media: "music",
    limit: "10",
  });
  const res = await fetch(`https://itunes.apple.com/search?${params}`);
  if (!res.ok) return null;
  const { results = [] } = (await res.json()) as { results?: ItunesAlbum[] };

  const wantArtist = normalize(artist);
  const wantAlbum = normalize(album);
  const byArtist = results.filter((r) => {
    const name = normalize(r.artistName ?? "");
    return name.includes(wantArtist) || wantArtist.includes(name);
  });
  // Exact album title first, then any album by that artist whose title overlaps.
  const best =
    byArtist.find((r) => normalize(r.collectionName ?? "") === wantAlbum) ??
    byArtist.find((r) => {
      const name = normalize(r.collectionName ?? "");
      return name.includes(wantAlbum) || wantAlbum.includes(name);
    });

  const url = best?.artworkUrl100;
  return url ? url.replace(/\/\d+x\d+bb\./, `/${size}x${size}bb.`) : null;
}

/** A public HTTPS cover URL for this album, or null. Cached per artist + album. */
export async function fetchPublicAlbumArt(
  artist: string,
  album: string,
  lastFmApiKey?: string,
): Promise<string | null> {
  if (!artist.trim() || !album.trim()) return null;
  const key = `${artist}\u0000${album}`.toLowerCase();
  if (cache.has(key)) return cache.get(key) ?? null;

  let url: string | null = null;
  try {
    url = await fromItunes(artist, album);
  } catch (err) {
    console.warn("[album-art] iTunes lookup failed", err);
  }
  if (!url && lastFmApiKey?.trim()) {
    url = await fetchLastFmAlbumArt(lastFmApiKey, artist, album);
  }
  cache.set(key, url);
  return url;
}

interface ItunesSong {
  artistName?: string;
  trackName?: string;
  trackViewUrl?: string;
}

const songCache = new Map<string, string | null>();

/** Public Apple Music page for a song (for the Discord "Listen" button), or null. */
export async function fetchSongLink(artist: string, title: string): Promise<string | null> {
  if (!artist.trim() || !title.trim()) return null;
  const key = `${artist}\u0000${title}`.toLowerCase();
  if (songCache.has(key)) return songCache.get(key) ?? null;

  let url: string | null = null;
  try {
    const params = new URLSearchParams({ term: `${artist} ${title}`, entity: "song", media: "music", limit: "10" });
    const res = await fetch(`https://itunes.apple.com/search?${params}`);
    if (res.ok) {
      const { results = [] } = (await res.json()) as { results?: ItunesSong[] };
      const wantArtist = normalize(artist);
      const wantTitle = normalize(title);
      const best = results.find((r) => {
        const a = normalize(r.artistName ?? "");
        return (a.includes(wantArtist) || wantArtist.includes(a)) && normalize(r.trackName ?? "") === wantTitle;
      });
      // Keep `i` (selects the track on the album page); drop tracking params like `uo`.
      if (best?.trackViewUrl) {
        const link = new URL(best.trackViewUrl);
        const track = link.searchParams.get("i");
        link.search = track ? `?i=${track}` : "";
        url = link.toString();
      }
    }
  } catch (err) {
    console.warn("[album-art] song lookup failed", err);
  }
  songCache.set(key, url);
  return url;
}

const hiResCache = new Map<string, string | null>();

export async function fetchHiResAlbumArt(artist: string, album: string): Promise<string | null> {
  if (!artist.trim() || !album.trim()) return null;
  const key = `${artist}\u0000${album}`.toLowerCase();
  if (hiResCache.has(key)) return hiResCache.get(key) ?? null;
  let url: string | null = null;
  try {
    url = await fromItunes(artist, album, 2000);
  } catch {
    url = null;
  }
  hiResCache.set(key, url);
  return url;
}
