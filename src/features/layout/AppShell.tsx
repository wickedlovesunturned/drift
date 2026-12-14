import {
  NavLink,
  Outlet,
  Link,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { WrappedBanner } from "../wrapped/WrappedEntry";
import { OfflineBanner } from "../offline/OfflineBanner";
import { PlayerBar } from "../player/PlayerBar";
import { PlayingNext } from "../player/PlayingNext";
import { LyricsPanel } from "../lyrics/LyricsPanel";
import { VolumeOsd } from "../player/VolumeOsd";
import { usePlayer } from "../player/PlayerContext";
import { useKeyboardShortcuts } from "../player/useKeyboardShortcuts";
import { useTaskbarButtons } from "../player/useTaskbarButtons";
import { useFavorites } from "../library/FavoritesContext";
import { useSettings } from "../settings/SettingsContext";
import { coverArtUrl, getPlaylists, type Playlist } from "../../lib/subsonic/client";
import { Cover } from "../library/Cover";
import {
  IconAlbum,
  IconChevronDown,
  IconDownload,
  IconGenres,
  IconHeart,
  IconHome,
  IconPlus,
  IconRadio,
} from "../player/icons";

import { APP_NAME } from "../../lib/constants";
import { PLAYLISTS_CHANGED_EVENT } from "../../lib/events";
import { ResizeHandle, clamp, usePersistedWidth } from "./ResizeHandle";
import { QuickSearch } from "../quicksearch/QuickSearch";

const NP_EXIT_MS = 340;

const LIBRARY_LINKS = [
  { to: "/library", label: "Albums", Icon: IconAlbum },
  { to: "/favorites", label: "Favorites", Icon: IconHeart },
  { to: "/genres", label: "Genres", Icon: IconGenres },
  { to: "/radio", label: "Radio", Icon: IconRadio },
  { to: "/downloads", label: "Downloads", Icon: IconDownload },
];

export function AppShell() {
  const { queuePanelOpen, lyricsMode, current, setLyricsMode } = usePlayer();
  const { toggleFavorite } = useFavorites();
  const { auth } = useSettings();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [navWidth, setNavWidth] = usePersistedWidth("drift.navWidth", 260);
  const [nextWidth, setNextWidth] = usePersistedWidth("drift.nextWidth", 340);
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistCovers, setPlaylistCovers] = useState<Record<string, string>>({});
  const [searchText, setSearchText] = useState(params.get("q") ?? "");
  const [playlistTick, setPlaylistTick] = useState(0);
  useTaskbarButtons();

  const fullOpen = lyricsMode === "full";
  const [npMounted, setNpMounted] = useState(fullOpen);
  useEffect(() => {
    if (fullOpen) {
      setNpMounted(true);
      return;
    }
    const t = window.setTimeout(() => setNpMounted(false), NP_EXIT_MS);
    return () => window.clearTimeout(t);
  }, [fullOpen]);
  const npClosing = npMounted && !fullOpen;

  useEffect(() => {
    setSearchText(params.get("q") ?? "");
  }, [params]);

  useEffect(() => {
    function onChanged() {
      setPlaylistTick((n) => n + 1);
    }
    window.addEventListener(PLAYLISTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PLAYLISTS_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    if (!auth) {
      setPlaylists([]);
      return;
    }
    let cancelled = false;
    void getPlaylists(auth)
      .then(async (list) => {
        if (cancelled) return;
        setPlaylists(list);
        const map: Record<string, string> = {};
        await Promise.all(
          list.map(async (p) => {
            const url = await coverArtUrl(auth, p.coverArt ?? p.id, 96).catch(() => undefined);
            if (url) map[p.id] = url;
          }),
        );
        if (!cancelled) setPlaylistCovers(map);
      })
      .catch(() => {
        if (!cancelled) setPlaylists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [auth, playlistTick]);

  const onNavDrag = useCallback(
    (delta: number) => setNavWidth((w) => clamp(w + delta, 160, 480)),
    [setNavWidth],
  );
  const onNextDrag = useCallback(
    (delta: number) => setNextWidth((w) => clamp(w - delta, 200, 520)),
    [setNextWidth],
  );

  const onToggleFavorite = useCallback(() => {
    if (current) void toggleFavorite(current);
  }, [current, toggleFavorite]);

  useKeyboardShortcuts(onToggleFavorite);

  function onSearchSubmit(e: FormEvent) {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) {
      navigate("/");
      return;
    }
    navigate(`/search?q=${encodeURIComponent(q)}`);
  }

  const sideOpen = queuePanelOpen || lyricsMode === "side";

  return (
    <div
      className={`app-shell${sideOpen ? " queue-open" : " queue-closed"}${lyricsMode === "full" ? " lyrics-full" : ""}`}
      style={
        {
          "--nav-w": `${navWidth}px`,
          "--next-w": `${nextWidth}px`,
        } as CSSProperties
      }
    >
      <PlayerBar />

      <aside className="nav">
        <button type="button" className="nav-brand" onClick={() => navigate("/")} title="Home">
          <img className="brand-mark" src="/logo.png" alt="" />
          <span>{APP_NAME}</span>
        </button>
        <form className="nav-search" onSubmit={onSearchSubmit}>
          <input
            type="search"
            placeholder="Search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            aria-label="Search library"
          />
          <button
            type="button"
            className="nav-search-kbd"
            title="Quick search (Ctrl+K)"
            onClick={() => window.dispatchEvent(new Event("drift:quick-search"))}
          >
            <span>Ctrl</span>
            <span>K</span>
          </button>
        </form>
        <QuickSearch />
        <nav className="nav-links">
          <NavLink className={({ isActive }) => `nav-link${isActive ? " active" : ""}`} to="/" end>
            <IconHome size={18} />
            <span>Home</span>
          </NavLink>

          <button
            type="button"
            className="nav-section-toggle"
            onClick={() => setLibraryOpen((v) => !v)}
            aria-expanded={libraryOpen}
          >
            <span>Library</span>
            <span className={`chevron${libraryOpen ? " open" : ""}`}>
              <IconChevronDown size={14} />
            </span>
          </button>
          {libraryOpen && (
            <div className="nav-section">
              {LIBRARY_LINKS.map(({ to, label, Icon }) => (
                <NavLink
                  key={to}
                  className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
                  to={to}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          )}
        </nav>

        <div className="nav-playlists-block">
          <div className="nav-playlists-head">
            <Link className="nav-section-toggle as-link" to="/playlists" title="All playlists">
              <span>Playlists</span>
            </Link>
            <Link className="nav-head-btn" to="/playlists?new=1" title="New playlist" aria-label="New playlist">
              <IconPlus size={16} />
            </Link>
          </div>
          <div className="nav-playlists">
            {playlists.length === 0 && <p className="nav-empty">No playlists yet</p>}
            {playlists.map((playlist) => (
              <NavLink
                key={playlist.id}
                className={({ isActive }) => `nav-playlist${isActive ? " active" : ""}`}
                to={`/playlist/${playlist.id}`}
                title={playlist.name}
              >
                <Cover src={playlistCovers[playlist.id]} className="nav-playlist-cover" alt="" />
                <span className="nav-playlist-text">
                  <span className="nav-playlist-name">{playlist.name}</span>
                  <span className="nav-playlist-sub">
                    {playlist.songCount ?? 0} {playlist.songCount === 1 ? "song" : "songs"}
                  </span>
                </span>
              </NavLink>
            ))}
          </div>
        </div>
      </aside>

      <ResizeHandle onDrag={onNavDrag} ariaLabel="Resize sidebar" />

      <main className="main">
        <OfflineBanner />
        <WrappedBanner />
        <Outlet />
      </main>

      {lyricsMode === "side" && (
        <>
          <ResizeHandle onDrag={onNextDrag} ariaLabel="Resize lyrics" />
          <aside className="playing-next lyrics-side">
            <LyricsPanel compact onClose={() => setLyricsMode("off")} />
          </aside>
        </>
      )}

      {queuePanelOpen && (
        <>
          <ResizeHandle onDrag={onNextDrag} ariaLabel="Resize Playing Next" />
          <PlayingNext />
        </>
      )}

      {npMounted && (
        <div className={`lyrics-fullscreen${npClosing ? " is-closing" : ""}`}>
          <LyricsPanel fullscreen onClose={() => setLyricsMode("off")} />
        </div>
      )}

      <VolumeOsd />
    </div>
  );
}
