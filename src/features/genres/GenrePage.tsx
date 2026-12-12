import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import { AlbumCard } from "../library/Cover";
import {
  coverArtUrl,
  getAlbumsByGenre,
  getSongsByGenre,
  type Album,
} from "../../lib/subsonic/client";
import { genreHue } from "./GenresPage";

const PAGE = 60;

export function GenrePage() {
  const { name = "" } = useParams();
  const genre = decodeURIComponent(name);
  const { auth } = useSettings();
  const { playTracks } = usePlayer();
  const [albums, setAlbums] = useState<Album[]>([]);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      if (!auth) return;
      setLoading(true);
      try {
        const page = await getAlbumsByGenre(auth, genre, PAGE, offset);
        const map: Record<string, string> = {};
        await Promise.all(
          page.map(async (a) => {
            const url = await coverArtUrl(auth, a.coverArt ?? a.id, 300);
            if (url) map[a.id] = url;
          }),
        );
        setAlbums((prev) => (offset ? [...prev, ...page] : page));
        setCovers((prev) => ({ ...prev, ...map }));
        setMore(page.length === PAGE);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [auth, genre],
  );

  useEffect(() => {
    setAlbums([]);
    setCovers({});
    setError(null);
    void load(0);
  }, [load]);

  async function play(shuffle: boolean) {
    if (!auth) return;
    setBusy(true);
    try {
      const songs = await getSongsByGenre(auth, genre, 300);
      if (!songs.length) return;
      const tracks: PlayerTrack[] = await Promise.all(
        songs.map(async (s) => ({ ...s, coverUrl: await coverArtUrl(auth, s.coverArt ?? s.albumId, 300) })),
      );
      await playTracks(tracks, shuffle ? Math.floor(Math.random() * tracks.length) : 0, {
        ...(shuffle ? { shuffle: true } : {}),
        source: { kind: "genre", id: genre, name: genre },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <section className="genre-hero" style={{ ["--genre-hue" as string]: genreHue(genre) }}>
        <p className="artist-eyebrow muted">Genre</p>
        <h1 className="genre-hero-title">{genre}</h1>
        <div className="hero-actions">
          <button className="btn" type="button" disabled={busy} onClick={() => void play(false)}>
            {busy ? "Loading…" : "Play"}
          </button>
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void play(true)}>
            Shuffle
          </button>
        </div>
      </section>
      {error && <p className="error">{error}</p>}
      {!loading && albums.length === 0 && !error && <p className="empty">No albums in this genre.</p>}
      <div className="album-grid">
        {albums.map((album) => (
          <AlbumCard key={album.id} album={album} coverUrl={covers[album.id]} />
        ))}
      </div>
      {more && (
        <div className="genre-more">
          <button
            className="btn secondary"
            type="button"
            disabled={loading}
            onClick={() => void load(albums.length)}
          >
            {loading ? "Loading…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
