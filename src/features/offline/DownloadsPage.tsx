import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDuration } from "../../lib/subsonic/client";
import {
  clearFailed,
  offlineCoverUrl,
  removeDownloads,
  retryFailed,
  type OfflineEntry,
} from "../../lib/offline";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import { useSettings } from "../settings/SettingsContext";
import { Cover } from "../library/Cover";
import { useOffline } from "./useOffline";
import { useSongMenu } from "../songmenu/SongMenu";
import { confirmDialog } from "../dialog/ConfirmDialog";

interface AlbumGroup {
  key: string;
  name: string;
  artist?: string;
  albumId?: string;
  coverKey?: string | null;
  entries: OfflineEntry[];
  size: number;
}

export function formatBytesShort(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function groupByAlbum(entries: OfflineEntry[]): AlbumGroup[] {
  const map = new Map<string, AlbumGroup>();
  for (const e of entries) {
    const key = e.song.albumId || e.song.album || "Unknown album";
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        name: e.song.album || "Unknown album",
        artist: e.song.artist,
        albumId: e.song.albumId,
        coverKey: e.coverKey,
        entries: [],
        size: 0,
      };
      map.set(key, g);
    }
    g.entries.push(e);
    g.size += e.size;
    g.coverKey ??= e.coverKey;
  }
  const groups = [...map.values()];
  groups.forEach((g) => g.entries.sort((a, b) => (a.song.track ?? 0) - (b.song.track ?? 0)));
  return groups.sort((a, b) => a.name.localeCompare(b.name));
}

function useCovers(keys: (string | null | undefined)[]) {
  const [covers, setCovers] = useState<Record<string, string>>({});
  const joined = keys.filter(Boolean).join("|");
  useEffect(() => {
    let live = true;
    void Promise.all(
      joined.split("|").filter(Boolean).map(async (k) => [k, await offlineCoverUrl(k)] as const),
    ).then((pairs) => {
      if (!live) return;
      const next: Record<string, string> = {};
      pairs.forEach(([k, url]) => url && (next[k] = url));
      setCovers(next);
    });
    return () => {
      live = false;
    };
  }, [joined]);
  return covers;
}

export function DownloadsPage() {
  const openSongMenu = useSongMenu();
  const { entries, active } = useOffline();
  const { auth } = useSettings();
  const { playTracks } = usePlayer();
  const list = useMemo(() => [...entries.values()], [entries]);
  const groups = useMemo(() => groupByAlbum(list), [list]);
  const covers = useCovers(groups.map((g) => g.coverKey));
  const totalSize = list.reduce((n, e) => n + e.size, 0);
  const pending = [...active.entries()];
  const failed = pending.filter(([, p]) => p.failed);

  function toTracks(items: OfflineEntry[]): PlayerTrack[] {
    return items.map((e) => ({
      ...e.song,
      coverUrl: e.coverKey ? covers[e.coverKey] : undefined,
    }));
  }

  function playAll(shuffle = false) {
    const tracks = toTracks(groups.flatMap((g) => g.entries));
    void playTracks(tracks, 0, { ...(shuffle ? { shuffle: true } : {}), source: { kind: "queue", name: "Downloads" } });
  }

  function playGroup(g: AlbumGroup, index = 0) {
    void playTracks(toTracks(g.entries), index, { source: { kind: "album", id: g.albumId, name: g.name } });
  }

  return (
    <div className="downloads-page">
      <h1 className="section-title">Downloads</h1>
      <p className="section-sub">
        {list.length
          ? `${list.length} song${list.length === 1 ? "" : "s"} · ${formatBytesShort(totalSize)} on this device. These play even without a connection.`
          : "Download albums and playlists with the download button to listen without a connection."}
      </p>

      {list.length > 0 && (
        <div className="hero-actions" style={{ marginBottom: "1.5rem" }}>
          <button className="btn" type="button" onClick={() => playAll()}>
            Play all
          </button>
          <button className="btn secondary" type="button" onClick={() => playAll(true)}>
            Shuffle
          </button>
          <button
            className="pill-btn"
            type="button"
            onClick={() => {
              void confirmDialog({
                title: "Remove all downloads?",
                message: `Remove all ${list.length} downloaded songs from this device? You can download them again anytime.`,
                confirmLabel: "Remove all",
                danger: true,
              }).then((ok) => {
        if (ok) void removeDownloads(list.map((e) => e.id));
      });
            }}
          >
            Remove all
          </button>
        </div>
      )}

      {pending.length > 0 && (
        <section className="rail dl-queue">
          <h2>
            {pending.length - failed.length > 0 ? `Downloading ${pending.length - failed.length}` : "Downloads"}
            {failed.length > 0 ? ` · ${failed.length} failed` : ""}
          </h2>
          {failed.length > 0 && auth && (
            <div className="hero-actions" style={{ marginBottom: "0.75rem" }}>
              <button className="pill-btn" type="button" onClick={() => retryFailed(auth)}>
                Retry failed
              </button>
              <button className="pill-btn" type="button" onClick={clearFailed}>
                Dismiss
              </button>
            </div>
          )}
          <ul className="dl-progress-list">
            {pending.slice(0, 8).map(([id, p]) => (
              <li key={id} className={p.failed ? "failed" : undefined}>
                <span className="dl-title">
                  {p.song.title}
                  <span className="muted"> · {p.song.artist}</span>
                </span>
                <span className="dl-bar">
                  <span style={{ width: `${p.total ? Math.min(100, (p.received / p.total) * 100) : 0}%` }} />
                </span>
                <span className="muted">
                  {p.failed ? `Failed: ${p.failed}` : p.total ? `${formatBytesShort(p.received)} of ${formatBytesShort(p.total)}` : "Waiting…"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="dl-albums">
        {groups.map((g) => (
          <section key={g.key} className="dl-album">
            <button type="button" className="dl-album-cover" onClick={() => playGroup(g)} title={`Play ${g.name}`}>
              <Cover src={g.coverKey ? covers[g.coverKey] : undefined} />
            </button>
            <div className="dl-album-body">
              <div className="dl-album-head">
                <div>
                  <h2>{g.albumId ? <Link to={`/album/${g.albumId}`}>{g.name}</Link> : g.name}</h2>
                  <p className="muted">
                    {g.artist} · {g.entries.length} song{g.entries.length === 1 ? "" : "s"} · {formatBytesShort(g.size)}
                  </p>
                </div>
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => void removeDownloads(g.entries.map((e) => e.id))}
                >
                  Remove
                </button>
              </div>
              <ul className="track-list">
                {g.entries.map((e, i) => (
                  <li
                    key={e.id}
                    className="track-row"
                    onClick={() => playGroup(g, i)}
                    onContextMenu={(ev) =>
                      openSongMenu(ev, [
                        { ...(e.song as PlayerTrack), coverUrl: e.coverKey ? covers[e.coverKey] : undefined },
                      ])
                    }
                  >
                    <span className="num">{e.song.track ?? i + 1}</span>
                    <span>
                      <div>{e.song.title}</div>
                      <div className="muted" style={{ fontSize: "0.85rem" }}>
                        {e.song.artist}
                      </div>
                    </span>
                    <span className="dur">{formatDuration(e.song.duration)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
