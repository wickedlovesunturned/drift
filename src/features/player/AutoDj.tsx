import { usePlayer } from "./PlayerContext";
import { PlayerPopover, usePlayerPopover } from "./PlayerPopover";
import { ToggleSwitch } from "../settings/ToggleSwitch";

export function AutoDj() {
  const {
    autoDjEnabled,
    autoDjMode,
    autoDjCount,
    autoDjTrigger,
    setAutoDjEnabled,
    setAutoDjMode,
    setAutoDjCount,
    setAutoDjTrigger,
  } = usePlayer();
  const { open, close, toggle, buttonRef } = usePlayerPopover("auto-dj");

  return (
    <div className="player-popover-wrap">
      <button ref={buttonRef} type="button" className={`dj-button${autoDjEnabled || open ? " active" : ""}`} onClick={toggle} aria-expanded={open} title="Auto DJ">
        DJ
      </button>
      <PlayerPopover open={open} buttonRef={buttonRef} onClose={close} label="Auto DJ" className="auto-dj-popover">
          <ToggleSwitch
            checked={autoDjEnabled}
            onChange={setAutoDjEnabled}
            label="Autoplay"
            description="Keep playing related music when your queue ends"
          />
          <div className="segmented"><button type="button" className={autoDjMode === "similar" ? "active" : ""} onClick={() => setAutoDjMode("similar")}>Similar</button><button type="button" className={autoDjMode === "genre" ? "active" : ""} onClick={() => setAutoDjMode("genre")}>Genre</button><button type="button" className={autoDjMode === "random" ? "active" : ""} onClick={() => setAutoDjMode("random")}>Random</button></div>
          <label>Items added<select value={autoDjCount} onChange={(e) => setAutoDjCount(Number(e.target.value))}>{[3, 5, 10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
          <label>Start when this many remain<input type="range" min="1" max="5" value={autoDjTrigger} onChange={(e) => setAutoDjTrigger(Number(e.target.value))} /><small>{autoDjTrigger} song{autoDjTrigger === 1 ? "" : "s"} left</small></label>
          <p className="muted">{autoDjMode === "genre" ? "Plays more from the genre you’ve been listening to." : autoDjMode === "similar" ? "Uses your server’s recommendation data, then falls back to the same genre." : "Anything from your library."}</p>
      </PlayerPopover>
    </div>
  );
}
