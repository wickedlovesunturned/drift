import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import { useFavorites } from "../library/FavoritesContext";
import { useOffline } from "../offline/useOffline";
import { downloadSongs, removeDownloads } from "../../lib/offline";
import {
  addSongsToPlaylist,
  coverArtUrl,
  createPlaylist,
  getPlaylists,
  type AuthConfig,
  type Playlist,
} from "../../lib/subsonic/client";

/** Fill in cover URLs the page hadn't loaded yet, so queued songs show art. */
async function withCovers(auth: AuthConfig | null, songs: PlayerTrack[]): Promise<PlayerTrack[]> {
  if (!auth) return songs;
  return Promise.all(
    songs.map(async (s) =>
      s.coverUrl ? s : { ...s, coverUrl: await coverArtUrl(auth, s.coverArt ?? s.albumId, 300) },
    ),
  );
}
import { notifyPlaylistsChanged } from "../../lib/events";
import { StarRating } from "./StarRating";

export interface SongMenuOptions {
  /** Extra destructive item, e.g. "Remove from this playlist". */
  remove?: { label: string; run: () => void };
  /** Hide "Go to album" when already on that album. */
  hideAlbumLink?: boolean;
  /** Open straight on the playlist picker. */
  startView?: "main" | "playlists";
}

interface MenuState {
  x: number;
  y: number;
  songs: PlayerTrack[];
  options: SongMenuOptions;
}

type OpenSongMenu = (
  e: ReactMouseEvent | { clientX: number; clientY: number },
  songs: PlayerTrack[],
  options?: SongMenuOptions,
) => void;

const SongMenuContext = createContext<OpenSongMenu>(() => {});

/** Returns `open(event, songs, options)` for right-click menus on songs. */
export function useSongMenu() {
  return useContext(SongMenuContext);
}

export function SongMenuProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MenuState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const open = useCallback<OpenSongMenu>((e, songs, options = {}) => {
    if ("preventDefault" in e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const playable = songs.filter((s) => s.id && !s.radioUrl);
    if (!playable.length) return;
    setState({ x: e.clientX, y: e.clientY, songs: playable, options });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  return (
    <SongMenuContext.Provider value={open}>
      {children}
      {state && (
        <SongMenuPanel
          key={`${state.x},${state.y},${state.songs[0]?.id}`}
          state={state}
          onClose={() => setState(null)}
          onToast={setToast}
        />
      )}
      {toast &&
        createPortal(
          <div className="song-toast" role="status">
            {toast}
          </div>,
          document.body,
        )}
    </SongMenuContext.Provider>
  );
}

function SongMenuPanel({
  state,
  onClose,
  onToast,
}: {
  state: MenuState;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const { songs, options } = state;
  const single = songs.length === 1 ? songs[0] : null;
  const { auth } = useSettings();
  const { playTracks, playNext, addToQueue } = usePlayer();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { entries, active } = useOffline();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"main" | "playlists">(options.startView ?? "main");
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Keep the menu on screen: flip left/up when it would overflow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 8;
    let left = state.x;
    let top = state.y;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, state.x - r.width);
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - pad - r.height);
    setPos({ left, top });
  }, [state.x, state.y, view]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    document.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
      document.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  const allDownloaded = songs.every((s) => entries.has(s.id));
  const downloading = songs.some((s) => active.has(s.id) && !active.get(s.id)?.failed);
  const count = songs.length === 1 ? "" : ` ${songs.length} songs`;

  function run(fn: () => void) {
    return () => {
      onClose();
      fn();
    };
  }

  return createPortal(
    <div
      ref={ref}
      className="now-menu-dropdown song-menu"
      role="menu"
      style={pos ? { left: pos.left, top: pos.top } : { left: state.x, top: state.y, visibility: "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {view === "playlists" ? (
        <PlaylistPicker
          songs={songs}
          onBack={() => setView("main")}
          onDone={(msg) => {
            onClose();
            onToast(msg);
          }}
        />
      ) : (
        <>
          {single && (
            <div className="song-menu-head">
              <span className="song-menu-title">{single.title}</span>
              <StarRating song={single} size={15} />
            </div>
          )}
          {!single && <div className="song-menu-head song-menu-title">{songs.length} songs</div>}
          <button type="button" role="menuitem" onClick={run(() => void withCovers(auth, songs).then((t) => playTracks(t, 0)))}>
            Play{count}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={run(() => {
              void withCovers(auth, songs).then(playNext);
              onToast(single ? `“${single.title}” plays next` : `${songs.length} songs play next`);
            })}
          >
            Play next
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={run(() => {
              void withCovers(auth, songs).then(addToQueue);
              onToast(single ? `Added “${single.title}” to the queue` : `Added ${songs.length} songs to the queue`);
            })}
          >
            Add to queue
          </button>
          <div className="song-menu-sep" />
          <button
            type="button"
            role="menuitem"
            className="has-sub"
            disabled={!auth}
            onClick={() => setView("playlists")}
          >
            Add to playlist
            <span aria-hidden>›</span>
          </button>
          {single && (
            <button type="button" role="menuitem" onClick={run(() => void toggleFavorite(single))}>
              {isFavorite(single.id) ? "Remove from Favorites" : "Add to Favorites"}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            disabled={!auth || (downloading && !allDownloaded)}
            onClick={run(() => {
              if (allDownloaded) void removeDownloads(songs.map((s) => s.id));
              else if (auth) downloadSongs(auth, songs.filter((s) => !entries.has(s.id)));
            })}
          >
            {allDownloaded ? "Remove download" : downloading ? "Downloading…" : "Download"}
          </button>
          {single && (single.albumId || single.artistId) && <div className="song-menu-sep" />}
          {single?.albumId && !options.hideAlbumLink && (
            <button type="button" role="menuitem" onClick={run(() => navigate(`/album/${single.albumId}`))}>
              Go to album
            </button>
          )}
          {single?.artistId && (
            <button type="button" role="menuitem" onClick={run(() => navigate(`/artist/${single.artistId}`))}>
              Go to artist
            </button>
          )}
          {single && (
            <button
              type="button"
              role="menuitem"
              onClick={run(() => {
                const text = [single.title, single.artist].filter(Boolean).join(" — ");
                void navigator.clipboard?.writeText(text);
              })}
            >
              Copy song name
            </button>
          )}
          {options.remove && (
            <>
              <div className="song-menu-sep" />
              <button type="button" role="menuitem" className="danger" onClick={run(options.remove.run)}>
                {options.remove.label}
              </button>
            </>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}

function PlaylistPicker({
  songs,
  onBack,
  onDone,
}: {
  songs: PlayerTrack[];
  onBack: () => void;
  onDone: (msg: string) => void;
}) {
  const { auth } = useSettings();
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = useMemo(() => songs.map((s) => s.id), [songs]);

  useEffect(() => {
    if (!auth) return;
    let cancelled = false;
    getPlaylists(auth)
      .then((all) => {
        if (cancelled) return;
        // Only playlists this user can edit.
        const mine = all.filter((p) => !p.owner || p.owner === auth.username);
        setPlaylists(mine.sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [auth]);

  async function addTo(p: Playlist) {
    if (!auth || busy) return;
    setBusy(true);
    try {
      await addSongsToPlaylist(auth, p.id, ids);
      notifyPlaylistsChanged();
      onDone(songs.length === 1 ? `Added to ${p.name}` : `Added ${songs.length} songs to ${p.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  async function create() {
    const trimmed = name.trim();
    if (!auth || !trimmed || busy) return;
    setBusy(true);
    try {
      await createPlaylist(auth, trimmed, ids);
      notifyPlaylistsChanged();
      onDone(`Created ${trimmed}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="song-menu-back" onClick={onBack}>
        <span aria-hidden>‹</span> Add to playlist
      </button>
      <div className="song-menu-sep" />
      {naming ? (
        <form
          className="song-menu-new"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            autoFocus
            placeholder="Playlist name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <button type="submit" className="btn" disabled={!name.trim() || busy}>
            Create
          </button>
        </form>
      ) : (
        <button type="button" role="menuitem" onClick={() => setNaming(true)}>
          + New playlist
        </button>
      )}
      <div className="song-menu-list">
        {playlists === null && !error && <p className="song-menu-note">Loading…</p>}
        {playlists?.length === 0 && <p className="song-menu-note">No playlists yet.</p>}
        {playlists?.map((p) => (
          <button key={p.id} type="button" role="menuitem" disabled={busy} onClick={() => void addTo(p)}>
            {p.name}
            {p.songCount != null && <span className="song-menu-count">{p.songCount}</span>}
          </button>
        ))}
      </div>
      {error && <p className="song-menu-note error">{error}</p>}
    </>
  );
}
