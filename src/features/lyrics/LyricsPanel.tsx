import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { usePlayer, usePlayerPosition } from "../player/PlayerContext";
import { useSettings } from "../settings/SettingsContext";
import {
  fetchTrackLyrics,
  type TrackLyrics,
} from "../../lib/lyrics";
import { activeLineIndex } from "../../lib/lrc";
import { Cover } from "../library/Cover";
import { IconClose, IconCollapse } from "../player/icons";
import { NowPlayingBar } from "../player/NowPlayingBar";
import { coverArtUrl } from "../../lib/subsonic/client";
import { fetchHiResAlbumArt } from "../../lib/albumArt";

interface LyricsPanelProps {
  compact?: boolean;
  fullscreen?: boolean;
  onClose?: () => void;
}

export function LyricsPanel({ compact, fullscreen, onClose }: LyricsPanelProps) {
  const { auth } = useSettings();
  const { current, playing, seek } = usePlayer();
  const { positionMs } = usePlayerPosition();
  const [lyrics, setLyrics] = useState<TrackLyrics | null>(null);
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const manualScrollUntil = useRef(0);

  useEffect(() => {
    if (!current) {
      setLyrics(null);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchTrackLyrics(
      auth,
      current.artist ?? "",
      current.title ?? "",
      current.album ?? "",
      current.duration,
      current.id,
    )
      .then((result) => {
        if (active) setLyrics(result);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auth, current?.id, current?.artist, current?.title, current?.album, current?.duration]);

  const [bigCover, setBigCover] = useState<string | undefined>(undefined);
  useEffect(() => {
    setBigCover(undefined);
    if (!fullscreen || !current || current.radioUrl) return;
    let active = true;
    let best = 0;
    const swapIn = (url: string | null | undefined, rank: number) => {
      if (!url) return;
      const img = new Image();
      img.onload = () => {
        if (!active || rank < best) return;
        best = rank;
        setBigCover(url);
      };
      img.src = url;
    };
    if (auth) {
      void coverArtUrl(auth, current.coverArt ?? current.albumId, 1200).then((url) => {
        if (active) swapIn(url, 1);
      });
    }
    void fetchHiResAlbumArt(current.artist ?? "", current.album ?? "").then((url) => {
      if (active) swapIn(url, 2);
    });
    return () => {
      active = false;
    };
  }, [fullscreen, auth, current?.id, current?.coverArt, current?.albumId, current?.artist, current?.album, current?.radioUrl]);

  const [idle, setIdle] = useState(false);
  const overBar = useRef(false);
  useEffect(() => {
    if (!fullscreen) return;
    let timer = 0;
    const arm = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!overBar.current) setIdle(true);
      }, 3000);
    };
    arm();
    window.addEventListener("mousemove", arm);
    window.addEventListener("mousedown", arm);
    window.addEventListener("keydown", arm);
    window.addEventListener("wheel", arm, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", arm);
      window.removeEventListener("mousedown", arm);
      window.removeEventListener("keydown", arm);
      window.removeEventListener("wheel", arm);
    };
  }, [fullscreen]);
  const hideChrome = idle && playing;

  const displaySynced = useMemo(() => lyrics?.synced ?? [], [lyrics]);

  const activeIdx =
    displaySynced && displaySynced.length > 0
      ? activeLineIndex(displaySynced, positionMs)
      : -1;
  const lyricTime = positionMs;

  useEffect(() => {
    if (!displaySynced || activeIdx < 0) return;
    if (Date.now() < manualScrollUntil.current) return;
    const el = scrollRef.current?.querySelector(`[data-line="${activeIdx}"]`);
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [activeIdx, displaySynced]);

  function onScroll() {
    manualScrollUntil.current = Date.now() + 4000;
  }

  if (!current) {
    return (
      <div className={`lyrics-panel empty${fullscreen ? " fullscreen" : ""}${compact ? " compact" : ""}`}>
        <p className="muted">Play a song to see lyrics here.</p>
      </div>
    );
  }

  const body = (
    <div className="lyrics-body" ref={scrollRef} onScroll={onScroll}>
      {loading && <p className="muted lyrics-status">Loading lyrics…</p>}
      {!loading && !lyrics && (
        <p className="muted lyrics-status">No lyrics found for this track.</p>
      )}
      {!loading && displaySynced.length > 0 && (
        <div className="lyrics-sync">
          {displaySynced.map((line, i) => (
            <button
              key={`${line.timeMs}-${i}`}
              type="button"
              data-line={i}
              className={`lyrics-line${i === activeIdx ? " active" : i < activeIdx ? " past" : ""}`}
              onClick={() => seek(line.timeMs)}
            >
              {line.cues?.length
                ? line.cues.map((cue, cueIndex, cues) => {
                    const nextCue = cues[cueIndex + 1];
                    const isPast = lyricTime >= (cue.endMs ?? nextCue?.timeMs ?? Number.POSITIVE_INFINITY);
                    const isActive = lyricTime >= cue.timeMs && !isPast;
                    return (
                      <span
                        key={`${cue.timeMs}-${cueIndex}`}
                        className={`lyrics-cue${isPast ? " past" : isActive ? " active" : ""}`}
                      >
                        {cue.text}
                      </span>
                    );
                  })
                : line.text}
            </button>
          ))}
        </div>
      )}
      {!loading && lyrics && !lyrics.synced?.length && lyrics.plain && (
        <div className="lyrics-plain">
          {lyrics.plain.map((line, i) => (
            <p key={i} className="lyrics-line plain">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    const empty = !loading && !lyrics;
    return (
      <div className={`now-playing${hideChrome ? " is-idle" : ""}`}>
        {current.coverUrl && (
          <div className="now-playing-backdrop" style={{ backgroundImage: `url("${current.coverUrl}")` }} aria-hidden />
        )}
        {onClose && (
          <button type="button" className="now-playing-close" onClick={onClose} aria-label="Close now playing" title="Close (Y)">
            <IconCollapse size={18} />
          </button>
        )}
        <div className={`now-playing-main${empty ? " no-lyrics" : ""}`}>
          <div className="now-playing-art">
            {bigCover ?? current.coverUrl ? (
              <img className="album-art is-loaded now-playing-cover" src={bigCover ?? current.coverUrl} alt="" />
            ) : (
              <div className="cover-fallback now-playing-cover" />
            )}
            <div className="now-playing-meta">
              <h2 className="now-playing-title">{current.title}</h2>
              <p className="now-playing-artist">
                {current.artistId ? (
                  <Link to={`/artist/${current.artistId}`} onClick={onClose}>
                    {current.artist}
                  </Link>
                ) : (
                  current.artist
                )}
              </p>
            </div>
          </div>
          {!empty && <div className="now-playing-lyrics">{body}</div>}
        </div>
        <div
          className="np-bar-wrap"
          onMouseEnter={() => (overBar.current = true)}
          onMouseLeave={() => (overBar.current = false)}
        >
          <NowPlayingBar />
        </div>
      </div>
    );
  }

  return (
    <div className={`lyrics-panel${compact ? " compact" : ""}`}>
      <header className="lyrics-header">
        <div className="lyrics-track">
          {current.coverUrl ? (
            <Cover src={current.coverUrl} className="lyrics-cover" alt="" />
          ) : (
            <div className="cover-fallback lyrics-cover" />
          )}
          <div>
            <h2 className="lyrics-title">{current.title}</h2>
            <p className="lyrics-artist muted">
              {current.artistId ? (
                <Link to={`/artist/${current.artistId}`}>{current.artist}</Link>
              ) : (
                current.artist
              )}
              {current.album ? ` · ${current.album}` : ""}
            </p>
          </div>
        </div>
        <div className="lyrics-header-actions">
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close lyrics" title="Close">
              <IconClose size={18} />
            </button>
          )}
        </div>
      </header>

      {body}

      {lyrics && (
        <footer className="lyrics-footer muted">
          {displaySynced.length
            ? lyrics.synced?.length
              ? "Auto-synced lyrics · click a line to seek"
              : "Lyrics"
            : "Lyrics"}{" "}
          · {lyrics.source === "server" ? "Navidrome" : "LRCLIB"}
          {playing ? "" : " · paused"}
          {" "}· press Y again for full screen
        </footer>
      )}
    </div>
  );
}
