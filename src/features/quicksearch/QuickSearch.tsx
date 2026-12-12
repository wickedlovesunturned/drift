import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import { usePlayer } from "../player/PlayerContext";
import { useSongMenu } from "../songmenu/SongMenu";
import { coverArtUrl, search3, type Album, type Artist, type Song } from "../../lib/subsonic/client";

type Item =
  | { kind: "page"; key: string; label: string; to: string }
  | { kind: "artist"; key: string; artist: Artist }
  | { kind: "album"; key: string; album: Album }
  | { kind: "song"; key: string; song: Song };

const PAGES: { label: string; to: string; words: string }[] = [
  { label: "Home", to: "/", words: "home start" },
  { label: "Albums", to: "/library", words: "albums library" },
  { label: "Favorites", to: "/favorites", words: "favorites starred liked" },
  { label: "Genres", to: "/genres", words: "genres browse" },
  { label: "Radio", to: "/radio", words: "radio stations internet" },
  { label: "Downloads", to: "/downloads", words: "downloads offline" },
  { label: "Playlists", to: "/playlists", words: "playlists" },
  { label: "Settings", to: "/settings", words: "settings preferences options" },
];

const SECTION: Record<Item["kind"], string> = {
  page: "Go to",
  artist: "Artists",
  album: "Albums",
  song: "Songs",
};

/** Ctrl+K (or Cmd+K) palette: jump to any artist, album, song or page. */
export function QuickSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("drift:quick-search", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("drift:quick-search", onOpen);
    };
  }, []);

  return open ? <Palette onClose={() => setOpen(false)} /> : null;
}

function Palette({ onClose }: { onClose: () => void }) {
  const { auth } = useSettings();
  const { playTracks, addToQueue } = usePlayer();
  const openSongMenu = useSongMenu();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ artist?: Artist[]; album?: Album[]; song?: Song[] }>({});
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  // Debounced server search; stale responses are dropped.
  useEffect(() => {
    const q = query.trim();
    if (!auth || q.length < 2) {
      setResult({});
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const r = await search3(auth, q);
        if (cancelled) return;
        setResult({ artist: r.artist?.slice(0, 4), album: r.album?.slice(0, 5), song: r.song?.slice(0, 8) });
        const map: Record<string, string> = {};
        await Promise.all([
          ...(r.album ?? []).slice(0, 5).map(async (a) => {
            const u = await coverArtUrl(auth, a.coverArt ?? a.id, 80);
            if (u) map[`al:${a.id}`] = u;
          }),
          ...(r.song ?? []).slice(0, 8).map(async (s) => {
            const u = await coverArtUrl(auth, s.coverArt ?? s.albumId, 80);
            if (u) map[`so:${s.id}`] = u;
          }),
          ...(r.artist ?? []).slice(0, 4).map(async (a) => {
            const u = a.artistImageUrl || (await coverArtUrl(auth, a.coverArt ?? a.id, 80));
            if (u) map[`ar:${a.id}`] = u;
          }),
        ]);
        if (!cancelled) setCovers(map);
      } catch {
        if (!cancelled) setResult({});
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [auth, query]);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const pages: Item[] = PAGES.filter(
      (p) => !q || p.label.toLowerCase().includes(q) || p.words.includes(q),
    ).map((p) => ({ kind: "page", key: `p:${p.to}`, label: p.label, to: p.to }));
    const library: Item[] = [
      ...(result.song ?? []).map((song): Item => ({ kind: "song", key: `so:${song.id}`, song })),
      ...(result.artist ?? []).map((artist): Item => ({ kind: "artist", key: `ar:${artist.id}`, artist })),
      ...(result.album ?? []).map((album): Item => ({ kind: "album", key: `al:${album.id}`, album })),
    ];
    // Typing the start of a page name ("sett", "down") jumps there first.
    const pageFirst = q.length > 0 && PAGES.some((p) => p.label.toLowerCase().startsWith(q));
    const shownPages = q ? pages.slice(0, 3) : pages;
    return pageFirst ? [...shownPages, ...library] : [...library, ...shownPages];
  }, [result, query]);

  useEffect(() => setSel(0), [items]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  function choose(item: Item, queue = false) {
    onClose();
    if (item.kind === "page") navigate(item.to);
    else if (item.kind === "artist") navigate(`/artist/${item.artist.id}`);
    else if (item.kind === "album") navigate(`/album/${item.album.id}`);
    else {
      const track = { ...item.song, coverUrl: covers[`so:${item.song.id}`] };
      if (queue) addToQueue([track]);
      else void playTracks([track], 0, { source: { kind: "search", name: query.trim() } });
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    e.stopPropagation();
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[sel];
      if (item) choose(item, e.shiftKey);
      else if (query.trim()) {
        onClose();
        navigate(`/search?q=${encodeURIComponent(query.trim())}`);
      }
    }
  }

  let lastKind: Item["kind"] | null = null;

  return createPortal(
    <div className="qs-backdrop" onMouseDown={onClose}>
      <div className="qs" role="dialog" aria-label="Quick search" onMouseDown={(e) => e.stopPropagation()}>
        <div className="qs-input-row">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden>
            <circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            autoFocus
            className="qs-input"
            placeholder="Search songs, artists, albums…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            spellCheck={false}
          />
          {loading && <span className="qs-spinner" aria-hidden />}
          <kbd>Esc</kbd>
        </div>
        <div className="qs-list" ref={listRef}>
          {items.map((item, i) => {
            const header = item.kind !== lastKind ? SECTION[item.kind] : null;
            lastKind = item.kind;
            return (
              <div key={item.key}>
                {header && <div className="qs-section">{header}</div>}
                <button
                  type="button"
                  data-index={i}
                  className={`qs-item${i === sel ? " selected" : ""}`}
                  onMouseMove={() => sel !== i && setSel(i)}
                  onClick={(e) => choose(item, e.shiftKey)}
                  onContextMenu={(e) => {
                    if (item.kind !== "song") return;
                    openSongMenu(e, [{ ...item.song, coverUrl: covers[`so:${item.song.id}`] }]);
                    onClose();
                  }}
                >
                  <QsRow item={item} cover={covers[item.key]} />
                </button>
              </div>
            );
          })}
          {query.trim().length >= 2 && !loading && items.every((i) => i.kind === "page") && (
            <p className="qs-empty">No matches for “{query.trim()}”.</p>
          )}
        </div>
        <div className="qs-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> move
          </span>
          <span>
            <kbd>Enter</kbd> open / play
          </span>
          <span>
            <kbd>Shift</kbd>+<kbd>Enter</kbd> add to queue
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function QsRow({ item, cover }: { item: Item; cover?: string }) {
  if (item.kind === "page") {
    return (
      <>
        <span className="qs-thumb page" aria-hidden>
          →
        </span>
        <span className="qs-text">
          <span className="qs-title">{item.label}</span>
        </span>
      </>
    );
  }
  const round = item.kind === "artist";
  const title = item.kind === "artist" ? item.artist.name : item.kind === "album" ? item.album.name : item.song.title;
  const sub =
    item.kind === "artist"
      ? item.artist.albumCount != null
        ? `Artist · ${item.artist.albumCount} albums`
        : "Artist"
      : item.kind === "album"
        ? ["Album", item.album.artist, item.album.year].filter(Boolean).join(" · ")
        : ["Song", item.song.artist, item.song.album].filter(Boolean).join(" · ");
  return (
    <>
      {cover ? (
        <img className={`qs-thumb${round ? " round" : ""}`} src={cover} alt="" />
      ) : (
        <span className={`qs-thumb${round ? " round" : ""}`} aria-hidden />
      )}
      <span className="qs-text">
        <span className="qs-title">{title}</span>
        <span className="qs-sub">{sub}</span>
      </span>
    </>
  );
}
