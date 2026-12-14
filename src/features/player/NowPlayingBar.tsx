import { usePlayer, usePlayerPosition } from "./PlayerContext";
import { IconNext, IconPause, IconPlay, IconPrev, IconRepeat, IconShuffle } from "./icons";

function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export function NowPlayingBar() {
  const { current, playing, shuffle, repeat, toggle, next, prev, seek, toggleShuffle, cycleRepeat } = usePlayer();
  const { positionMs, durationMs } = usePlayerPosition();
  const live = Boolean(current?.radioUrl);
  const duration = durationMs || (current?.duration ?? 0) * 1000;
  const position = Math.min(positionMs, duration || positionMs);
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <div className="np-bar">
      <div className="np-scrub">
        <input
          type="range"
          className="np-range"
          min={0}
          max={Math.max(duration, 1)}
          value={live ? 0 : position}
          disabled={!current || live}
          style={{ ["--progress" as string]: `${progress * 100}%` }}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek"
          aria-valuetext={`${clock(position)} of ${clock(duration)}`}
        />
      </div>
      <div className="np-row">
        <span className="np-time">{live ? "Live" : clock(position)}</span>
        <div className="np-transport">
          <button
            type="button"
            className={`np-btn small${shuffle ? " on" : ""}`}
            onClick={toggleShuffle}
            aria-pressed={shuffle}
            aria-label={shuffle ? "Shuffle on" : "Shuffle off"}
            title={shuffle ? "Shuffle On" : "Shuffle Off"}
          >
            <IconShuffle size={18} />
          </button>
          <button type="button" className="np-btn" onClick={prev} aria-label="Previous" title="Previous">
            <IconPrev size={26} />
          </button>
          <button
            type="button"
            className="np-btn np-play"
            onClick={toggle}
            disabled={!current}
            aria-label={playing ? "Pause" : "Play"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? <IconPause size={34} /> : <IconPlay size={34} />}
          </button>
          <button type="button" className="np-btn" onClick={next} aria-label="Next" title="Next">
            <IconNext size={26} />
          </button>
          <button
            type="button"
            className={`np-btn small${repeat !== "off" ? " on" : ""}`}
            onClick={cycleRepeat}
            aria-pressed={repeat !== "off"}
            aria-label={repeat === "off" ? "Repeat off" : repeat === "all" ? "Repeat all" : "Repeat one"}
            title={repeat === "off" ? "Repeat Off" : repeat === "all" ? "Repeat Playlist" : "Repeat One Song"}
          >
            <IconRepeat size={18} />
            {repeat === "one" && <span className="np-one" aria-hidden>1</span>}
          </button>
        </div>
        <span className="np-time right">{live || !duration ? "" : `-${clock(duration - position)}`}</span>
      </div>
    </div>
  );
}
