import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import {
  coverArtUrl,
  getAlbum,
  getAlbumList2,
  getPlaylists,
  getRandomSongs,
  getStarredSongs,
  type Album,
  type AuthConfig,
  type Playlist,
  type Song,
} from "../../lib/subsonic/client";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import { useSongMenu } from "../songmenu/SongMenu";
import { useSongCovers } from "./useSongCovers";
import { Cover } from "./Cover";
import { IconChevronLeft, IconChevronRight, IconPause, IconPlay } from "../player/icons";

const PICK_ROWS = 4;
const PICK_MIN_COL = 260;
const PICK_GAP = 12;
const PICK_LIMIT = 48;

type ShelfKind = "album" | "playlist";

interface Shelf {
  key: string;
  title: string;
  kind: ShelfKind;
  albums?: Album[];
  playlists?: Playlist[];
  covers: Record<string, string>;
}

const GREETINGS: Record<"late" | "morning" | "afternoon" | "evening" | "any", string[]> = {
  late: ["Up late", "Night owl mode", "Can't sleep?", "Late night listening", "The quiet hours", "Still up?"],
  morning: ["Good morning", "Morning", "Rise and shine", "Fresh start", "Coffee and a soundtrack", "Easy morning"],
  afternoon: ["Good afternoon", "Afternoon", "Midday mood", "Keep it moving", "Afternoon rotation", "Halfway there"],
  evening: ["Good evening", "Evening", "Winding down", "Golden hour", "Tonight's soundtrack", "Settle in"],
  any: [
    "Welcome back",
    "Hey there",
    "Press play",
    "What are we feeling?",
    "Back for more",
    "Pick up where you left off",
    "Turn it up",
    "Find your next favorite",
    "Ready when you are",
    "Something for every mood",
    "Let's hear it",
    "Queue it up",
  ],
};

function greeting(): string {
  const h = new Date().getHours();
  const slot = h < 5 ? "late" : h < 12 ? "morning" : h < 18 ? "afternoon" : h < 22 ? "evening" : "late";
  const pool = [...GREETINGS[slot], ...GREETINGS.any];
  return pool[Math.floor(Math.random() * pool.length)];
}

function topSongs(songs: Song[] = [], count: number): Song[] {
  const played = songs.filter((s) => (s.playCount ?? 0) > 0);
  const pool = played.length
    ? [...played].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
    : songs;
  return pool.slice(0, count);
}

async function loadQuickPicks(auth: AuthConfig): Promise<Song[]> {
  const [recent, frequent, random, favorites] = await Promise.all([
    getAlbumList2(auth, "recent", 6).catch(() => [] as Album[]),
    getAlbumList2(auth, "frequent", 6).catch(() => [] as Album[]),
    getRandomSongs(auth, 32).catch(() => [] as Song[]),
    getStarredSongs(auth).catch(() => [] as Song[]),
  ]);
  const albumIds = [...new Set([...recent, ...frequent].map((a) => a.id))].slice(0, 10);
  const albums = await Promise.all(albumIds.map((id) => getAlbum(auth, id).catch(() => null)));
  const fromAlbums = albums.flatMap((a) => topSongs(a?.song, 2));
  const favs = [...favorites].sort(() => Math.random() - 0.5).slice(0, 6);

  const lanes = [fromAlbums, random, favs];
  const seen = new Set<string>();
  const out: Song[] = [];
  for (let i = 0; out.length < PICK_LIMIT && lanes.some((l) => i < l.length); i++) {
    for (const lane of lanes) {
      const song = lane[i];
      if (song && !seen.has(song.id)) {
        seen.add(song.id);
        out.push(song);
      }
    }
  }
  return out.slice(0, PICK_LIMIT);
}

async function coversFor<T extends { id: string; coverArt?: string }>(
  auth: AuthConfig,
  items: T[],
  size = 300,
): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  await Promise.all(
    items.map(async (it) => {
      const url = await coverArtUrl(auth, it.coverArt ?? it.id, size).catch(() => undefined);
      if (url) map[it.id] = url;
    }),
  );
  return map;
}

export function HomePage() {
  const { auth } = useSettings();
  const [picks, setPicks] = useState<Song[] | null>(null);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingShelves, setLoadingShelves] = useState(true);
  const [hello] = useState(greeting);

  useEffect(() => {
    if (!auth) return;
    let cancelled = false;
    setPicks(null);
    void loadQuickPicks(auth)
      .then((list) => !cancelled && setPicks(list))
      .catch(() => !cancelled && setPicks([]));
    return () => {
      cancelled = true;
    };
  }, [auth]);

  useEffect(() => {
    if (!auth) return;
    let cancelled = false;
    setLoadingShelves(true);
    setError(null);

    const albumDefs: { key: string; title: string; type: "recent" | "newest" | "frequent" | "random" }[] = [
      { key: "recent", title: "Jump back in", type: "recent" },
      { key: "newest", title: "Recently added", type: "newest" },
      { key: "frequent", title: "Your most played", type: "frequent" },
      { key: "random", title: "Something different", type: "random" },
    ];
    const order = ["recent", "newest", "playlists", "frequent", "random"];
    const found: Shelf[] = [];
    const put = (shelf: Shelf) => {
      if (cancelled) return;
      found.push(shelf);
      setShelves(order.flatMap((k) => found.filter((s) => s.key === k)));
    };

    const jobs = [
      ...albumDefs.map(async (d) => {
        const albums = await getAlbumList2(auth, d.type, 28);
        if (!albums.length) return;
        put({ key: d.key, title: d.title, kind: "album", albums, covers: await coversFor(auth, albums) });
      }),
      (async () => {
        const playlists = await getPlaylists(auth);
        if (!playlists.length) return;
        put({
          key: "playlists",
          title: "Your playlists",
          kind: "playlist",
          playlists,
          covers: await coversFor(auth, playlists),
        });
      })(),
    ];
    void Promise.allSettled(jobs).then((results) => {
      if (cancelled) return;
      const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      if (failed && found.length === 0) {
        const err = failed.reason;
        setError(err instanceof Error ? err.message : String(err));
      }
      setLoadingShelves(false);
    });
    return () => {
      cancelled = true;
    };
  }, [auth]);

  const empty = !loadingShelves && !error && shelves.length === 0 && picks?.length === 0;

  return (
    <div className="home">
      <h1 className="home-greeting">{hello}</h1>
      {error && <p className="error">{error}</p>}
      {empty && <p className="empty">Nothing here yet. Scan your Navidrome library and try again.</p>}

      {(picks === null || picks.length > 0) && <QuickPicks songs={picks} />}

      {shelves.map((shelf) => (
        <ShelfRow key={shelf.key} title={shelf.title}>
          {shelf.kind === "album"
            ? shelf.albums!.map((album) => (
                <Link className="shelf-card" key={album.id} to={`/album/${album.id}`}>
                  <Cover src={shelf.covers[album.id]} alt={album.name} />
                  <span className="shelf-title">{album.name}</span>
                  <span className="shelf-sub">{album.artist}</span>
                </Link>
              ))
            : shelf.playlists!.map((pl) => (
                <Link className="shelf-card" key={pl.id} to={`/playlist/${pl.id}`}>
                  <Cover src={shelf.covers[pl.id]} alt={pl.name} />
                  <span className="shelf-title">{pl.name}</span>
                  <span className="shelf-sub">
                    {pl.songCount ?? 0} {pl.songCount === 1 ? "song" : "songs"}
                  </span>
                </Link>
              ))}
        </ShelfRow>
      ))}

      {loadingShelves && shelves.length === 0 && <ShelfSkeleton />}
    </div>
  );
}

function usePager(deps: unknown[]) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  const sync = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    el.addEventListener("scroll", sync, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", sync);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync, ...deps]);

  const page = useCallback((dir: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * (el.clientWidth + PICK_GAP), behavior: "smooth" });
  }, []);

  return { trackRef, canPrev, canNext, page };
}

function PagerButtons({
  canPrev,
  canNext,
  page,
}: {
  canPrev: boolean;
  canNext: boolean;
  page: (dir: 1 | -1) => void;
}) {
  if (!canPrev && !canNext) return null;
  return (
    <div className="pager">
      <button type="button" className="pager-btn" onClick={() => page(-1)} disabled={!canPrev} aria-label="Previous" title="Previous">
        <IconChevronLeft size={16} />
      </button>
      <button type="button" className="pager-btn" onClick={() => page(1)} disabled={!canNext} aria-label="Next" title="Next">
        <IconChevronRight size={16} />
      </button>
    </div>
  );
}

function QuickPicks({ songs }: { songs: Song[] | null }) {
  const { auth } = useSettings();
  const { playTracks, current, playing, toggle } = usePlayer();
  const openSongMenu = useSongMenu();
  const covers = useSongCovers(songs ?? undefined, 96);
  const { trackRef, canPrev, canNext, page } = usePager([songs?.length]);
  const [cols, setCols] = useState(3);

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      setCols(Math.max(1, Math.floor((w + PICK_GAP) / (PICK_MIN_COL + PICK_GAP))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [trackRef]);

  async function playFrom(index: number) {
    if (!auth || !songs?.length) return;
    const song = songs[index];
    if (current?.id === song.id) {
      toggle();
      return;
    }
    const tracks: PlayerTrack[] = await Promise.all(
      songs.map(async (s) => ({
        ...s,
        coverUrl: (await coverArtUrl(auth, s.coverArt ?? s.albumId ?? s.id, 300).catch(() => undefined)) ?? covers[s.id],
      })),
    );
    await playTracks(tracks, index, { source: { kind: "queue", name: "Quick picks" } });
  }

  const items: (Song | null)[] = songs ?? Array.from({ length: PICK_ROWS * cols }, () => null);

  return (
    <section className="home-section">
      <header className="home-section-head">
        <h2>Quick picks</h2>
        <PagerButtons canPrev={canPrev} canNext={canNext} page={page} />
      </header>
      <div
        className="picks-track"
        ref={trackRef}
        style={{ ["--pick-cols" as string]: cols, ["--pick-gap" as string]: `${PICK_GAP}px` }}
      >
        {items.map((song, i) =>
          song ? (
            <button
              key={song.id}
              type="button"
              className={`pick${current?.id === song.id ? " is-current" : ""}`}
              onClick={() => void playFrom(i)}
              onContextMenu={(e) => openSongMenu(e, [{ ...song, coverUrl: covers[song.id] }])}
              title={`${song.title}${song.artist ? ` · ${song.artist}` : ""}`}
            >
              <span className="pick-art">
                <Cover src={covers[song.id]} alt="" />
                <span className="pick-play" aria-hidden>
                  {current?.id === song.id && playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                </span>
              </span>
              <span className="pick-text">
                <span className="pick-title">{song.title}</span>
                <span className="pick-sub">
                  {[song.artist, song.album].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          ) : (
            <div key={i} className="pick skeleton" aria-hidden>
              <span className="pick-art" />
              <span className="pick-text">
                <span className="skel-line" />
                <span className="skel-line short" />
              </span>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

function ShelfRow({ title, children }: { title: string; children: ReactNode }) {
  const { trackRef, canPrev, canNext, page } = usePager([]);
  return (
    <section className="home-section">
      <header className="home-section-head">
        <h2>{title}</h2>
        <PagerButtons canPrev={canPrev} canNext={canNext} page={page} />
      </header>
      <div className="shelf-track" ref={trackRef}>
        {children}
      </div>
    </section>
  );
}

function ShelfSkeleton() {
  return (
    <section className="home-section" aria-hidden>
      <header className="home-section-head">
        <span className="skel-line" style={{ width: 140, height: 18 }} />
      </header>
      <div className="shelf-track">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="shelf-card skeleton">
            <span className="shelf-skel-art" />
            <span className="skel-line" />
            <span className="skel-line short" />
          </div>
        ))}
      </div>
    </section>
  );
}
