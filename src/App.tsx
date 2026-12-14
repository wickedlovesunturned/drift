import { useEffect, useRef } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useSettings } from "./features/settings/SettingsContext";
import { usePlayer } from "./features/player/PlayerContext";
import { AppShell } from "./features/layout/AppShell";
import { TitleBar } from "./features/layout/TitleBar";
import { ConnectPage } from "./features/auth/ConnectPage";
import { HomePage } from "./features/library/HomePage";
import { AlbumPage } from "./features/library/AlbumPage";
import { ArtistPage } from "./features/library/ArtistPage";
import { LibraryPage } from "./features/library/LibraryPage";
import { FavoritesPage } from "./features/library/FavoritesPage";
import { PlaylistsPage } from "./features/library/PlaylistsPage";
import { PlaylistPage } from "./features/library/PlaylistPage";
import { SearchPage } from "./features/library/SearchPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { WrappedPage } from "./features/wrapped/WrappedPage";
import { useDiscordPresence } from "./features/discord/useDiscordPresence";
import { useLastFmScrobble } from "./features/lastfm/useLastFmScrobble";
import { usePlayHistory } from "./features/history/usePlayHistory";
import { useScrobbling } from "./features/scrobble/useScrobbling";
import { useConnectivity } from "./features/offline/useOffline";
import { DownloadsPage } from "./features/offline/DownloadsPage";
import { UpdateToast } from "./features/updates/UpdateToast";
import { APP_NAME } from "./lib/constants";
import { GenresPage } from "./features/genres/GenresPage";
import { GenrePage } from "./features/genres/GenrePage";
import { RadioPage } from "./features/radio/RadioPage";

function SessionRouteSync() {
  const { sessionReady, lastPath, setLastPath } = usePlayer();
  const location = useLocation();
  const navigate = useNavigate();
  const bootstrapping = useRef(true);

  useEffect(() => {
    if (!sessionReady) return;
    const current = `${location.pathname}${location.search}`;

    if (bootstrapping.current) {
      bootstrapping.current = false;
      if (lastPath && lastPath !== current && !lastPath.startsWith("/settings") && !lastPath.startsWith("/wrapped")) {
        navigate(lastPath, { replace: true });
        return;
      }
    }

    setLastPath(current);
  }, [sessionReady, lastPath, location.pathname, location.search, navigate, setLastPath]);

  return null;
}

/** Dev builds only: Ctrl+Shift+W opens the Wrapped preview with sample numbers. */
function WrappedPreviewShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        navigate("/wrapped/preview");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
  return null;
}

/**
 * Scrobbling, history and Discord follow the playback position, which ticks
 * several times a second. Keeping them in their own leaf component means those
 * ticks don't re-render the whole app.
 */
function PlaybackEffects() {
  useDiscordPresence();
  useLastFmScrobble();
  usePlayHistory();
  useScrobbling();
  return null;
}

export default function App() {
  const { loading, configured } = useSettings();
  useConnectivity();

  return (
    <div className="app-root">
      <TitleBar showNav={!loading && configured} />
      {loading ? (
        <div className="boot">
          <img className="brand-mark boot-mark" src="/logo.png" alt="" />
          <p className="boot-brand">{APP_NAME}</p>
          <p className="muted">Loading…</p>
        </div>
      ) : !configured ? (
        <ConnectPage />
      ) : (
        <>
          <SessionRouteSync />
          <PlaybackEffects />
          <WrappedPreviewShortcut />
          <Routes>
            <Route element={<AppShell />}>
              <Route index element={<HomePage />} />
              <Route path="library" element={<LibraryPage />} />
              <Route path="favorites" element={<FavoritesPage />} />
              <Route path="downloads" element={<DownloadsPage />} />
              <Route path="genres" element={<GenresPage />} />
              <Route path="genre/:name" element={<GenrePage />} />
              <Route path="radio" element={<RadioPage />} />
              <Route path="album/:id" element={<AlbumPage />} />
              <Route path="artist/:id" element={<ArtistPage />} />
              <Route path="playlists" element={<PlaylistsPage />} />
              <Route path="playlist/:id" element={<PlaylistPage />} />
              <Route path="search" element={<SearchPage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            <Route path="wrapped/:year" element={<WrappedPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <UpdateToast />
        </>
      )}
    </div>
  );
}
