import type { CSSProperties, ReactNode } from "react";

/*
 * Decorative pieces that sit behind slide content. Each one is pure CSS/SVG,
 * colored from the slide's --w-ink / --w-pop, and moves slowly on its own.
 */

type Pos = { top?: string; right?: string; bottom?: string; left?: string };

function place(pos: Pos, extra?: CSSProperties): CSSProperties {
  return { ...pos, ...extra };
}

/** Rays spinning out from a point. */
export function Sunburst({ size = "120vmax", tone = "ink", ...pos }: Pos & { size?: string; tone?: "ink" | "pop" }) {
  return <div className={`w-art w-burst tone-${tone}`} style={place(pos, { width: size, height: size })} aria-hidden />;
}

/** A tilted ticker-tape band that scrolls forever. */
export function Marquee({
  text,
  angle = -6,
  top,
  bottom,
  reverse,
  tone = "ink",
}: { text: string; angle?: number; top?: string; bottom?: string; reverse?: boolean; tone?: "ink" | "pop" }) {
  const run = Array.from({ length: 8 }, () => text).join("  ·  ");
  return (
    <div
      className={`w-art w-marquee tone-${tone}${reverse ? " reverse" : ""}`}
      style={{ top, bottom, transform: `rotate(${angle}deg)` }}
      aria-hidden
    >
      <div className="w-marquee-track">
        <span>{run}  ·  </span>
        <span>{run}  ·  </span>
      </div>
    </div>
  );
}

/** Concentric rings that ripple outward. */
export function Rings({ size = "70vmin", ...pos }: Pos & { size?: string }) {
  return (
    <div className="w-art w-rings" style={place(pos, { width: size, height: size })} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ "--i": i } as CSSProperties} />
      ))}
    </div>
  );
}

/** A spinning record; `label` goes in the middle (usually a cover). */
export function Vinyl({ label, size = "64vmin", ...pos }: Pos & { label?: ReactNode; size?: string }) {
  return (
    <div className="w-art w-vinyl" style={place(pos, { width: size, height: size })} aria-hidden>
      <div className="w-vinyl-disc">
        <div className="w-vinyl-label">{label}</div>
      </div>
    </div>
  );
}

/** 24-hour dial whose hand swings to `hour`. */
export function Dial({ hour, size = "62vmin", ...pos }: Pos & { hour: number; size?: string }) {
  return (
    <div className="w-art w-dial" style={place(pos, { width: size, height: size })} aria-hidden>
      <svg viewBox="-100 -100 200 200">
        <circle r="96" className="w-dial-face" />
        {Array.from({ length: 24 }, (_, h) => (
          <line
            key={h}
            y1={-88}
            y2={h % 6 === 0 ? -72 : -80}
            className={h % 6 === 0 ? "major" : ""}
            transform={`rotate(${h * 15})`}
          />
        ))}
        {[0, 6, 12, 18].map((h) => (
          <text key={h} transform={`rotate(${h * 15}) translate(0 -58) rotate(${-h * 15})`}>
            {h === 0 ? "12a" : h === 12 ? "12p" : h < 12 ? `${h}a` : `${h - 12}p`}
          </text>
        ))}
        <g className="w-dial-hand" style={{ "--deg": `${hour * 15}deg` } as CSSProperties}>
          <line y1={10} y2={-70} />
          <circle r="6" />
        </g>
      </svg>
    </div>
  );
}

/** A rotating round badge with text set around its edge. */
export function Seal({ text, center, size = "34vmin", ...pos }: Pos & { text: string; center: ReactNode; size?: string }) {
  const id = `seal-${text.replace(/\W+/g, "")}`;
  return (
    <div className="w-art w-seal" style={place(pos, { width: size, height: size })} aria-hidden>
      <svg viewBox="-100 -100 200 200" className="w-seal-ring">
        <defs>
          <path id={id} d="M 0,-78 a 78,78 0 1,1 0,156 a 78,78 0 1,1 0,-156" />
        </defs>
        <circle r="96" />
        <text>
          {/* Two copies stretched to exactly one lap (2πr ≈ 490). */}
          <textPath href={`#${id}`} textLength={486} lengthAdjust="spacing">
            {`${text.toUpperCase()} · `.repeat(2)}
          </textPath>
        </text>
      </svg>
      <div className="w-seal-center">{center}</div>
    </div>
  );
}

/** Big soft shapes drifting around, for slides that need color without data. */
export function Blobs() {
  return (
    <div className="w-art w-blobs" aria-hidden>
      <span />
      <span />
      <span />
    </div>
  );
}
