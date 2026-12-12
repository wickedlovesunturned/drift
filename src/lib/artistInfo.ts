/**
 * Artist photos, banners and bios from free, key-less sources that allow
 * cross-origin requests: TheAudioDB (public test key) and Wikipedia.
 * Results are cached in localStorage so each artist is looked up rarely.
 */

export interface ArtistExtras {
  /** Square-ish portrait. */
  photo?: string;
  /** Wide image for the page banner. */
  banner?: string;
  bio?: string;
  bioSource?: "TheAudioDB" | "Wikipedia";
  bioUrl?: string;
  genre?: string;
  country?: string;
  formed?: string;
}

const CACHE_KEY = "drift.artistInfo.v1";
const HIT_TTL = 14 * 24 * 3600_000;
const MISS_TTL = 3 * 24 * 3600_000;
const MAX_ENTRIES = 400;

type CacheEntry = { at: number; data: ArtistExtras | null };

function readCache(): Record<string, CacheEntry> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function writeCache(key: string, data: ArtistExtras | null) {
  const cache = readCache();
  cache[key] = { at: Date.now(), data };
  const keys = Object.keys(cache);
  if (keys.length > MAX_ENTRIES) {
    keys
      .sort((a, b) => cache[a].at - cache[b].at)
      .slice(0, keys.length - MAX_ENTRIES)
      .forEach((k) => delete cache[k]);
  }
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Storage full: skip caching.
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");

interface AudioDbArtist {
  strArtist?: string;
  strArtistThumb?: string | null;
  strArtistFanart?: string | null;
  strArtistWideThumb?: string | null;
  strBiographyEN?: string | null;
  strGenre?: string | null;
  strCountry?: string | null;
  intFormedYear?: string | null;
  strMusicBrainzID?: string | null;
}

async function fromAudioDb(name: string, mbid?: string): Promise<AudioDbArtist | null> {
  const base = "https://www.theaudiodb.com/api/v1/json/123";
  const url = mbid
    ? `${base}/artist-mb.php?i=${encodeURIComponent(mbid)}`
    : `${base}/search.php?s=${encodeURIComponent(name)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = (await res.json()) as { artists?: AudioDbArtist[] | null };
  const list = json.artists ?? [];
  if (mbid) return list[0] ?? null;
  // Search is fuzzy: only accept an exact (normalised) name match.
  return list.find((a) => a.strArtist && norm(a.strArtist) === norm(name)) ?? null;
}

const MUSIC_WORDS =
  /\b(band|singer|rapper|musician|duo|trio|group|dj|producer|composer|songwriter|vocalist|guitarist|pianist|orchestra|ensemble|musical project|record producer)\b/i;

async function fromWikipedia(name: string): Promise<{ text: string; url?: string; image?: string } | null> {
  for (const title of [`${name} (band)`, `${name} (musician)`, name]) {
    const res = await fetch(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`,
    );
    if (!res.ok) continue;
    const j = (await res.json()) as {
      type?: string;
      description?: string;
      extract?: string;
      thumbnail?: { source?: string };
      content_urls?: { desktop?: { page?: string } };
    };
    if (j.type === "disambiguation" || !j.extract) continue;
    // Same name as a city or a film is common; only keep pages about music.
    if (!MUSIC_WORDS.test(`${j.description ?? ""} ${j.extract.slice(0, 200)}`)) continue;
    return { text: j.extract, url: j.content_urls?.desktop?.page, image: j.thumbnail?.source };
  }
  return null;
}

const inflight = new Map<string, Promise<ArtistExtras | null>>();

export function fetchArtistExtras(name: string, mbid?: string): Promise<ArtistExtras | null> {
  const key = norm(name);
  if (!key) return Promise.resolve(null);
  const hit = readCache()[key];
  if (hit && Date.now() - hit.at < (hit.data ? HIT_TTL : MISS_TTL)) return Promise.resolve(hit.data);
  const running = inflight.get(key);
  if (running) return running;

  const job = (async () => {
    let out: ArtistExtras | null = null;
    try {
      const a = await fromAudioDb(name, mbid).catch(() => null);
      if (a) {
        out = {
          photo: a.strArtistThumb || undefined,
          banner: a.strArtistFanart || a.strArtistWideThumb || undefined,
          bio: a.strBiographyEN?.trim() || undefined,
          bioSource: a.strBiographyEN ? "TheAudioDB" : undefined,
          genre: a.strGenre || undefined,
          country: a.strCountry || undefined,
          formed: a.intFormedYear && a.intFormedYear !== "0" ? a.intFormedYear : undefined,
        };
      }
      if (!out?.bio || !out.photo) {
        const w = await fromWikipedia(name).catch(() => null);
        if (w) {
          out = out ?? {};
          if (!out.bio) {
            out.bio = w.text;
            out.bioSource = "Wikipedia";
            out.bioUrl = w.url;
          }
          if (!out.photo && w.image) out.photo = w.image;
        }
      }
      writeCache(key, out);
    } catch {
      // Network trouble: don't cache, try again next visit.
    }
    return out;
  })();
  inflight.set(key, job);
  void job.finally(() => inflight.delete(key));
  return job;
}

/** Navidrome serves Last.fm's grey star placeholder when it has no photo. */
export function isPlaceholderImage(url?: string): boolean {
  return !url || /2a96cbd8b46e442fc41c2b86b821562f/.test(url);
}

/** Server bios are HTML with a trailing "Read more on Last.fm" link. */
export function cleanBio(html?: string): string | undefined {
  if (!html) return undefined;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("a").forEach((a) => {
    if (/read more/i.test(a.textContent ?? "")) a.remove();
  });
  const text = (doc.body.textContent ?? "").replace(/\s+\n/g, "\n").trim();
  return text.length > 20 ? text : undefined;
}
