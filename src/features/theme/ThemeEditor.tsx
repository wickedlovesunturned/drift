import { useEffect, useState } from "react";
import { ColorPicker } from "./ColorPicker";
import { applyTheme, DEFAULT_THEME, MAX_COLORS, surprisePalette, type Appearance, type Theme } from "./theme";

type Selection = number | "accent";

interface Props {
  initial: Theme;
  onApply: (theme: Theme) => void;
  onCancel: () => void;
}

export function ThemeEditor({ initial, onApply, onCancel }: Props) {
  const [draft, setDraft] = useState<Theme>(initial);
  const [selected, setSelected] = useState<Selection>(initial.colors.length ? 0 : "accent");

  // Live preview: every change repaints the whole app immediately.
  useEffect(() => {
    applyTheme(draft);
  }, [draft]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const update = (patch: Partial<Theme>) => setDraft((d) => ({ ...d, ...patch }));

  const selectedColor = selected === "accent" ? draft.accent : draft.colors[selected];

  const setSelectedColor = (hex: string) => {
    if (selected === "accent") update({ accent: hex });
    else setDraft((d) => ({ ...d, colors: d.colors.map((c, i) => (i === selected ? hex : c)) }));
  };

  const addColor = () => {
    if (draft.colors.length >= MAX_COLORS) return;
    // New stops start from the previous one so the gradient doesn't jump.
    const seed = draft.colors[draft.colors.length - 1] ?? "#2a1f4d";
    update({ colors: [...draft.colors, seed] });
    setSelected(draft.colors.length);
  };

  const removeSelected = () => {
    if (selected === "accent") return;
    const colors = draft.colors.filter((_, i) => i !== selected);
    update({ colors });
    setSelected(colors.length ? Math.max(0, selected - 1) : "accent");
  };

  const surprise = () => {
    const palette = surprisePalette();
    update(palette);
    setSelected(palette.colors.length ? 0 : "accent");
  };

  const reset = () => {
    setDraft({ ...DEFAULT_THEME, appearance: draft.appearance });
    setSelected("accent");
  };

  const hasGradient = draft.colors.length > 0;

  return (
    <aside className="theme-editor" role="dialog" aria-label="Customize your theme">
      <header className="te-head">
        <h2>Customize your theme</h2>
        <button type="button" className="icon-btn" onClick={onCancel} title="Close">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      <div className="te-body">
        <section>
          <h3>Appearance</h3>
          <div className="te-appearance">
            {(["dark", "light"] as Appearance[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={draft.appearance === mode ? "active" : ""}
                onClick={() => update({ appearance: mode })}
                title={mode === "dark" ? "Dark" : "Light"}
              >
                {mode === "dark" ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                    <circle cx="12" cy="12" r="4" />
                    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                  </svg>
                )}
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3>Colors</h3>
          <div className="te-swatches" style={{ background: hasGradient ? `linear-gradient(90deg, ${draft.colors.join(", ")}${draft.colors.length === 1 ? `, ${draft.colors[0]}` : ""})` : undefined }}>
            {draft.colors.map((c, i) => (
              <button
                key={i}
                type="button"
                className={`te-swatch${selected === i ? " selected" : ""}`}
                style={{ background: c }}
                onClick={() => setSelected(i)}
                aria-label={`Background color ${i + 1}`}
              />
            ))}
            {!hasGradient && <span className="te-swatches-empty">No background colors yet</span>}
          </div>

          <button type="button" className="te-wide" onClick={addColor} disabled={draft.colors.length >= MAX_COLORS}>
            + Add Color
          </button>

          <div className="te-accent-row">
            <span>Accent</span>
            <button
              type="button"
              className={`te-swatch small${selected === "accent" ? " selected" : ""}`}
              style={{ background: draft.accent }}
              onClick={() => setSelected("accent")}
              aria-label="Accent color"
            />
          </div>

          {selectedColor && (
            <ColorPicker
              value={selectedColor}
              onChange={setSelectedColor}
              onRemove={selected === "accent" ? undefined : removeSelected}
            />
          )}
        </section>

        <section className={hasGradient ? "" : "te-dimmed"}>
          <h3>Controls</h3>
          <label className="te-slider">
            <span>
              Gradient Direction <b>{draft.angle}°</b>
            </span>
            <input
              type="range"
              min={0}
              max={360}
              step={15}
              value={draft.angle}
              disabled={draft.colors.length < 2}
              onChange={(e) => update({ angle: Number(e.target.value) })}
              style={{ ["--fill" as string]: `${(draft.angle / 360) * 100}%` }}
            />
          </label>
          <label className="te-slider">
            <span>
              Color Intensity <b>{draft.intensity}%</b>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={draft.intensity}
              disabled={!hasGradient}
              onChange={(e) => update({ intensity: Number(e.target.value) })}
              style={{ ["--fill" as string]: `${draft.intensity}%` }}
            />
          </label>
        </section>

        <div className="te-actions">
          <button type="button" className="te-wide" onClick={surprise}>
            Surprise Me
          </button>
          <button type="button" className="te-wide subtle" onClick={reset}>
            Reset
          </button>
        </div>
      </div>

      <footer className="te-foot">
        <button type="button" className="te-btn" onClick={onCancel}>
          Back
        </button>
        <button type="button" className="te-btn primary" onClick={() => onApply(draft)}>
          Apply
        </button>
      </footer>
    </aside>
  );
}
