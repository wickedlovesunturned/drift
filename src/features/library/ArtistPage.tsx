import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import {
  coverArtUrl,
  getArtist,
  getArtistInfo2,
  type Album,
  type Artist,
  type ArtistInfo,
} from "../../lib/subsonic/client";
import {
  fetchLastFmArtistInfo,
  formatCompactCount,
  type LastFmArtistInfo,
} from "../../lib/lastfm";
import { AlbumCard } from "./Cover";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import { getAlbum } from "../../lib/subsonic/client";
import {
  cleanBio,
  fetchArtistExtras,
  isPlaceholderImage,
  type ArtistExtras,
} from "../../lib/artistInfo";

type SimilarArtist = {
  name: string;
  id?: string;
  image?: string;
  url?: string;
};

export function ArtistPage() {
  const { id } = useParams();
  const { auth, settings } = useSettings();
  const { playTracks } = usePlayer();
  const [artist, setArtist] = useState<(Artist & { album?: Album[] }) | null>(null);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [heroCover, setHeroCover] = useState<string | undefined>();
  const [artistPhoto, setArtistPhoto] = useState<string | undefined>();
  const [lastFm, setLastFm] = useState<LastFmArtistInfo | null>(null);
  const [similar, setSimilar] = useState<SimilarArtist[]>([]);
  const [serverBio, setServerBio] = useState<string | undefined>();
  const [extras, setExtras] = useState<ArtistExtras | null>(null);
  const [bioOpen, setBioOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!auth || !id) return;
    let cancelled = false;
    setExtras(null);
    setServerBio(undefined);
    setLastFm(null);
    setSimilar([]);
    setBioOpen(false);
    (async () => {
      try {
        const data = await getArtist(auth, id);
        const map: Record<string, string> = {};
        await Promise.all(
          (data.album ?? []).map(async (a) => {
            const url = await coverArtUrl(auth, a.coverArt ?? a.id, 300);
            if (url) map[a.id] = url;
          }),
        );
        const first = data.album?.[0];
        const hero = first
          ? await coverArtUrl(auth, first.coverArt ?? first.id, 800)
          : await coverArtUrl(auth, data.coverArt, 800);

        let info: ArtistInfo | null = null;
        try {
          info = await getArtistInfo2(auth, id);
        } catch {
          info = null;
        }

        const serverImage = [info?.largeImageUrl, info?.mediumImageUrl, info?.smallImageUrl].find(
          (u) => !isPlaceholderImage(u),
        );

        // Missing photos and bios: look them up by name (cached).
        const extra =
          settings.artistInfoEnabled && data.name
            ? await fetchArtistExtras(data.name, info?.musicBrainzId).catch(() => null)
            : null;

        const photo =
          serverImage || extra?.photo || (await coverArtUrl(auth, data.coverArt, 800));

        const similarFromServer: SimilarArtist[] = await Promise.all(
          (info?.similarArtist ?? []).slice(0, 8).map(async (s) => {
            const image =
              s.artistImageUrl ||
              (await coverArtUrl(auth, s.coverArt ?? s.id, 120)) ||
              undefined;
            return { name: s.name, id: s.id, image };
          }),
        );

        if (!cancelled) {
          setArtist(data);
          setCovers(map);
          setHeroCover(hero);
          setArtistPhoto(photo);
          setExtras(extra);
          setServerBio(cleanBio(info?.biography));
          if (similarFromServer.length) setSimilar(similarFromServer);
        }

        // Fill in similar-artist avatars the server had no picture for.
        if (settings.artistInfoEnabled && similarFromServer.some((s) => isPlaceholderImage(s.image))) {
          const filled = [...similarFromServer];
          for (let i = 0; i < filled.length && !cancelled; i++) {
            if (!isPlaceholderImage(filled[i].image)) continue;
            const e = await fetchArtistExtras(filled[i].name).catch(() => null);
            if (e?.photo) {
              filled[i] = { ...filled[i], image: e.photo };
              if (!cancelled) setSimilar([...filled]);
            }
          }
        }

        if (settings.lastFmApiKey.trim() && data.name) {
          const lf = await fetchLastFmArtistInfo(settings.lastFmApiKey, data.name);
          if (!cancelled) {
            setLastFm(lf);
            // Prefer Subsonic similar (with covers); fall back to Last.fm photos.
            if (!similarFromServer.length && lf?.similar.length) {
              setSimilar(
                lf.similar.slice(0, 8).map((s) => ({
                  name: s.name,
                  url: s.url,
                  image: s.image,
                })),
              );
            } else if (similarFromServer.length && lf?.similar.length) {
              // Fill any missing photos from Last.fm by name.
              const byName = new Map(
                lf.similar.map((s) => [s.name.toLowerCase(), s.image]),
              );
              setSimilar(
                similarFromServer.map((s) => ({
                  ...s,
                  image: s.image || byName.get(s.name.toLowerCase()),
                })),
              );
            }
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, id, settings.lastFmApiKey, settings.artistInfoEnabled]);

  async function playArtist(shuffle = false) {
    if (!auth || !artist?.album?.length) return;
    setBusy(true);
    try {
      const tracks: PlayerTrack[] = [];
      for (const album of artist.album) {
        const full = await getAlbum(auth, album.id);
        for (const song of full.song ?? []) {
          tracks.push({
            ...song,
            album: song.album ?? album.name,
            coverUrl:
              covers[album.id] ??
              (await coverArtUrl(auth, song.coverArt ?? album.coverArt ?? album.id, 300)),
          });
        }
      }
      if (!tracks.length) return;
      await playTracks(tracks, 0, {
        ...(shuffle ? { shuffle: true } : {}),
        source: { kind: "album", id: artist.id, name: artist.name },
      });
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!artist) return <p className="muted">Loading artist…</p>;

  const banner = extras?.banner || artistPhoto || lastFm?.image || heroCover;
  const avatar = extras?.banner ? artistPhoto || extras.photo : undefined;
  const bio = serverBio || lastFm?.bio || extras?.bio;
  const bioCredit =
    bio && bio === extras?.bio && extras.bioSource
      ? { label: extras.bioSource, url: extras.bioUrl }
      : bio && bio === lastFm?.bio
        ? { label: "Last.fm", url: lastFm?.url }
        : null;
  const facts = [extras?.genre, extras?.country, extras?.formed ? `Formed ${extras.formed}` : null].filter(
    Boolean,
  );

  return (
    <div className="artist-page">
      <section
        className="artist-hero"
        style={banner ? { ["--artist-banner" as string]: `url(${banner})` } : undefined}
      >
        <div className="artist-hero-shade" />
        <div className="artist-hero-content">
          {avatar && <img className="artist-avatar" src={avatar} alt="" />}
          <p className="artist-eyebrow muted">Artist</p>
          <h1 className="artist-name">{artist.name}</h1>
          <p className="artist-meta muted">
            {artist.albumCount != null ? `${artist.albumCount} albums` : null}
            {lastFm?.listeners
              ? `${artist.albumCount != null ? " · " : ""}${formatCompactCount(lastFm.listeners)} listeners`
              : null}
            {lastFm?.playcount
              ? ` · ${formatCompactCount(lastFm.playcount)} scrobbles`
              : null}
            {facts.length ? ` · ${facts.join(" · ")}` : null}
          </p>
          <div className="hero-actions">
            <button
              className="btn"
              type="button"
              disabled={busy || !artist.album?.length}
              onClick={() => void playArtist(false)}
            >
              {busy ? "Loading…" : "Play"}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={busy || !artist.album?.length}
              onClick={() => void playArtist(true)}
            >
              Shuffle
            </button>
            {lastFm?.url && (
              <a className="btn secondary" href={lastFm.url} target="_blank" rel="noreferrer">
                Last.fm
              </a>
            )}
          </div>
        </div>
      </section>

      <div className="artist-body">
        <div className="artist-main">
          {bio && (
            <section className="artist-section">
              <h2>About</h2>
              <p className={`artist-bio${bioOpen ? " open" : ""}`}>{bio}</p>
              <div className="artist-bio-foot">
                {bio.length > 420 && (
                  <button type="button" className="link-btn" onClick={() => setBioOpen((v) => !v)}>
                    {bioOpen ? "Show less" : "Read more"}
                  </button>
                )}
                {bioCredit && (
                  <span className="muted artist-bio-credit">
                    From{" "}
                    {bioCredit.url ? (
                      <a href={bioCredit.url} target="_blank" rel="noreferrer">
                        {bioCredit.label}
                      </a>
                    ) : (
                      bioCredit.label
                    )}
                  </span>
                )}
              </div>
              {lastFm && lastFm.tags.length > 0 && (
                <div className="artist-tags">
                  {lastFm.tags.slice(0, 8).map((tag) => (
                    <span key={tag} className="artist-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="artist-section">
            <h2>Albums</h2>
            {(artist.album ?? []).length === 0 ? (
              <p className="muted">No albums found for this artist.</p>
            ) : (
              <div className="album-grid">
                {(artist.album ?? []).map((album) => (
                  <AlbumCard key={album.id} album={album} coverUrl={covers[album.id]} />
                ))}
              </div>
            )}
          </section>
        </div>

        {similar.length > 0 && (
          <aside className="artist-aside">
            <h2>Similar artists</h2>
            <ul className="similar-list">
              {similar.map((s) => (
                <li key={s.id ?? s.name}>
                  <Link
                    className="similar-row"
                    to={
                      s.id
                        ? `/artist/${s.id}`
                        : `/search?q=${encodeURIComponent(s.name)}`
                    }
                  >
                    {s.image ? (
                      <img src={s.image} alt="" className="similar-avatar" />
                    ) : (
                      <div className="similar-avatar placeholder" />
                    )}
                    <span>{s.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
