import { invoke } from "@tauri-apps/api/core";
import { getRandomSongs, type AuthConfig, type Song } from "../../lib/subsonic/client";

/** Mirrors history::WrappedStats in src-tauri/src/history.rs. */
export interface WrappedStats {
  year: number;
  minutes: number;
  plays: number;
  songs: number;
  artists: number;
  daysListened: number;
  daysInYear: number;
  minutesByDay: number[];
  weekdays: number[];
  hours: number[];
  months: number[];
  topArtists: { name: string; songId?: string | null; minutes: number; plays: number; coverArt?: string | null }[];
  topSongs: { songId: string; title: string; artist?: string | null; minutes: number; plays: number; coverArt?: string | null }[];
  topGenres: { name: string; minutes: number }[];
  medianReleaseYear: number | null;
  peakReleaseYear: number | null;
  longestStreak: { days: number; start: string; end: string } | null;
  biggestDay: { date: string; minutes: number } | null;
  onRepeat: { songId: string; title: string; artist?: string | null; coverArt?: string | null; plays: number; date: string } | null;
  newArtists: number;
  autoplayMinutes: number;
}

/** First Wrapped drift has data for; earlier years would be incomplete. */
export const FIRST_WRAPPED_YEAR = 2027;

/**
 * The year whose Wrapped is out right now, or null. A year's Wrapped runs from
 * December 1 of that year through January 30 of the next (local time), and
 * never for years before FIRST_WRAPPED_YEAR.
 */
export function availableWrappedYear(now = new Date()): number | null {
  const month = now.getMonth();
  let year: number | null = null;
  if (month === 11) year = now.getFullYear();
  else if (month === 0 && now.getDate() <= 30) year = now.getFullYear() - 1;
  return year != null && year >= FIRST_WRAPPED_YEAR ? year : null;
}

/** Below this there is not enough listening for the slides to mean anything. */
export const MIN_WRAPPED_MINUTES = 60;

export function loadWrapped(year: number): Promise<WrappedStats> {
  return invoke<WrappedStats>("history_wrapped", { year });
}

/**
 * Listening age: people's taste tends to lock in around 17 (the "reminiscence bump"),
 * so if the middle of your listening is music from year Y, you listen like someone
 * who was 17 in year Y.
 */
export function listeningAge(stats: WrappedStats): number | null {
  if (stats.medianReleaseYear == null) return null;
  return Math.min(80, Math.max(13, stats.year - stats.medianReleaseYear + 17));
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function weekdayName(i: number) {
  return WEEKDAYS[i] ?? "";
}

export function monthName(i: number) {
  return MONTHS[i] ?? "";
}

export function indexOfMax(values: number[]): number {
  let best = 0;
  values.forEach((v, i) => {
    if (v > values[best]) best = i;
  });
  return best;
}

/** "2027-03-14" -> "March 14" without timezone shifts. */
export function formatDate(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${monthName(m - 1)} ${d}`;
}

export interface ListenerType {
  name: string;
  line: string;
}

/** Names your listening by the part of the day it leans on. */
export function listenerType(hours: number[]): ListenerType {
  const sum = (from: number, to: number) => {
    let total = 0;
    for (let h = from; h !== to; h = (h + 1) % 24) total += hours[h] ?? 0;
    return total;
  };
  const parts = [
    { name: "Early riser", line: "Most of your listening happened before noon.", minutes: sum(5, 12) },
    { name: "Daytime regular", line: "Afternoons were when drift got the most play.", minutes: sum(12, 17) },
    { name: "Evening unwinder", line: "Your music came out once the day was done.", minutes: sum(17, 22) },
    { name: "Night owl", line: "You did your best listening after 10 pm.", minutes: sum(22, 5) },
  ];
  return parts.reduce((a, b) => (b.minutes > a.minutes ? b : a));
}

// ---------------------------------------------------------------------------
// Sample data for the dev-only preview: built from the real library so the
// covers and names look right, with made-up listening numbers.
// ---------------------------------------------------------------------------

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export async function sampleWrapped(auth: AuthConfig, year = FIRST_WRAPPED_YEAR): Promise<WrappedStats> {
  const songs: Song[] = await getRandomSongs(auth, 300);
  const rand = seeded(year);

  const byArtist = new Map<string, Song[]>();
  for (const s of songs) {
    if (!s.artist) continue;
    byArtist.set(s.artist, [...(byArtist.get(s.artist) ?? []), s]);
  }
  const artists = [...byArtist.entries()].sort((a, b) => b[1].length - a[1].length);
  const topArtists = artists.slice(0, 5).map(([name, list], i) => ({
    name,
    songId: list[0].id,
    minutes: Math.round(9000 / (i + 1.2) + rand() * 400),
    plays: Math.round(2600 / (i + 1.2)),
    coverArt: list[0].coverArt ?? null,
  }));
  const topSongs = artists.slice(0, 5).map(([, list], i) => ({
    songId: list[list.length - 1].id,
    title: list[list.length - 1].title,
    artist: list[list.length - 1].artist ?? null,
    plays: Math.round(240 / (i + 1) + rand() * 20),
    minutes: Math.round(800 / (i + 1)),
    coverArt: list[list.length - 1].coverArt ?? null,
  }));

  const genreCount = new Map<string, number>();
  for (const s of songs) if (s.genre) genreCount.set(s.genre, (genreCount.get(s.genre) ?? 0) + 1);
  const topGenres = [...genreCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => ({ name, minutes: n * 310 }));

  const years = songs.map((s) => s.year).filter((y): y is number => !!y && y > 1900).sort((a, b) => a - b);
  const yearCounts = new Map<number, number>();
  years.forEach((y) => yearCounts.set(y, (yearCounts.get(y) ?? 0) + 1));

  const daysInYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 366 : 365;
  // Weekends and summer a bit heavier, with a few quiet stretches.
  const minutesByDay = Array.from({ length: daysInYear }, (_, d) => {
    const weekday = new Date(year, 0, d + 1).getDay();
    if (rand() < 0.12) return 0;
    const summer = Math.sin(((d - 60) / daysInYear) * Math.PI) * 60;
    return Math.max(0, Math.round(150 + summer + (weekday === 5 || weekday === 6 ? 90 : 0) + rand() * 160 - 60));
  });
  const weekdays = Array(7).fill(0);
  const months = Array(12).fill(0);
  minutesByDay.forEach((m, d) => {
    const date = new Date(year, 0, d + 1);
    weekdays[date.getDay()] += m;
    months[date.getMonth()] += m;
  });
  const minutes = minutesByDay.reduce((a, b) => a + b, 0);
  const hourShape = [5, 3, 2, 1, 1, 1, 2, 4, 6, 6, 5, 5, 6, 6, 6, 7, 8, 9, 10, 11, 12, 12, 10, 8];
  const shapeTotal = hourShape.reduce((a, b) => a + b, 0);
  const hours = hourShape.map((h) => Math.round((minutes * h) / shapeTotal));

  let streak = 0, best = 0, bestEnd = 0;
  minutesByDay.forEach((m, d) => {
    streak = m > 0 ? streak + 1 : 0;
    if (streak > best) { best = streak; bestEnd = d; }
  });
  const iso = (d: number) => {
    const date = new Date(year, 0, d + 1);
    return `${year}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  const biggest = indexOfMax(minutesByDay);
  const repeat = topSongs[1] ?? topSongs[0];

  return {
    year,
    minutes,
    plays: Math.round(minutes / 3.4),
    songs: 2140,
    artists: 386,
    daysListened: minutesByDay.filter((m) => m > 0).length,
    daysInYear,
    minutesByDay,
    weekdays,
    hours,
    months,
    topArtists,
    topSongs,
    topGenres,
    medianReleaseYear: years.length ? years[Math.floor(years.length / 2)] : null,
    peakReleaseYear: yearCounts.size ? [...yearCounts.entries()].sort((a, b) => b[1] - a[1])[0][0] : null,
    longestStreak: best ? { days: best, start: iso(bestEnd - best + 1), end: iso(bestEnd) } : null,
    biggestDay: { date: iso(biggest), minutes: minutesByDay[biggest] },
    onRepeat: repeat
      ? { songId: repeat.songId, title: repeat.title, artist: repeat.artist, coverArt: repeat.coverArt, plays: 17, date: iso(200) }
      : null,
    newArtists: 94,
    autoplayMinutes: Math.round(minutes * 0.18),
  };
}

/** Which song plays under each slide, Spotify-style. Falls back down the list. */
export function soundtrack(stats: WrappedStats): Record<string, string | undefined> {
  const songs = stats.topSongs.map((t) => t.songId);
  const artist = (i: number) => stats.topArtists[i]?.songId ?? undefined;
  const pick = (...ids: (string | null | undefined)[]) => ids.find((id): id is string => !!id);
  return {
    intro: pick(songs[4], songs[3], songs[0]),
    minutes: pick(songs[3], songs[2], songs[0]),
    days: pick(songs[2], songs[1], songs[0]),
    artist: pick(artist(0), songs[0]),
    runners: pick(artist(1), songs[1]),
    songs: pick(songs[0]),
    weekday: pick(songs[1], songs[0]),
    clock: pick(artist(2), songs[2], songs[0]),
    age: pick(stats.onRepeat?.songId, songs[1], songs[0]),
    moments: pick(stats.onRepeat?.songId, songs[0]),
    summary: pick(songs[0]),
  };
}
