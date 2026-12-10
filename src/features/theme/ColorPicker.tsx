import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { hexToHsv, hsvToHex, isHex } from "./theme";

interface EyeDropperResult {
  sRGBHex: string;
}
type EyeDropperCtor = new () => { open: () => Promise<EyeDropperResult> };

interface Props {
  value: string;
  onChange: (hex: string) => void;
  onRemove?: () => void;
}

export function ColorPicker({ value, onChange, onRemove }: Props) {
  // Hue is kept separately so dragging to grey/black doesn't lose it.
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [hexDraft, setHexDraft] = useState(value);
  const areaRef = useRef<HTMLDivElement>(null);
  const lastEmitted = useRef(value);

  useEffect(() => {
    setHexDraft(value);
    if (value !== lastEmitted.current) {
      setHsv(hexToHsv(value));
      lastEmitted.current = value;
    }
  }, [value]);

  const emit = (next: { h: number; s: number; v: number }) => {
    setHsv(next);
    const hex = hsvToHex(next.h, next.s, next.v);
    lastEmitted.current = hex;
    onChange(hex);
  };

  const pickFromArea = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = areaRef.current!.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = 1 - Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    emit({ ...hsv, s, v });
  };

  const EyeDropper = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

  return (
    <div className="color-picker">
      <div
        ref={areaRef}
        className="cp-area"
        style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pickFromArea(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pickFromArea(e);
        }}
      >
        <span className="cp-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>

      <input
        className="cp-hue"
        type="range"
        min={0}
        max={359}
        value={Math.round(hsv.h)}
        aria-label="Hue"
        onChange={(e) => emit({ ...hsv, h: Number(e.target.value) })}
      />

      <div className="cp-hex-row">
        <span className="cp-swatch" style={{ background: value }} />
        <input
          className="cp-hex"
          value={hexDraft}
          spellCheck={false}
          maxLength={7}
          aria-label="Hex color"
          onChange={(e) => {
            const raw = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
            setHexDraft(raw);
            if (isHex(raw)) onChange(raw.toLowerCase());
          }}
          onBlur={() => setHexDraft(value)}
        />
        {EyeDropper && (
          <button
            type="button"
            className="cp-tool"
            title="Pick a color from the screen"
            onClick={() => {
              void new EyeDropper()
                .open()
                .then((r) => onChange(r.sRGBHex.toLowerCase()))
                .catch(() => undefined);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m2 22 1-1h3l9-9" />
              <path d="M3 21v-3l9-9" />
              <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
            </svg>
          </button>
        )}
        {onRemove && (
          <button type="button" className="cp-tool" title="Remove this color" onClick={onRemove}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M5 12h14" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
