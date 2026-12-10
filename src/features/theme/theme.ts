/**
 * Theme engine. A Theme is a handful of user choices; `themeTokens` turns it into the
 * CSS custom properties the stylesheet already reads (--bg, --surface, --accent-rgb, ...).
 *
 * How the gradient shows: <body> paints `--theme-gradient`, and the shell panels
 * (titlebar, nav, main, player bar) become translucent as intensity rises, so the
 * gradient glows through them. Cards and popovers stay opaque so text stays readable.
 */

export type Appearance = "dark" | "light";

export interface Theme {
  appearance: Appearance;
  /** Background gradient stops, 0..MAX_COLORS. Empty = plain neutral background. */
  colors: string[];
  /** Gradient direction in degrees. */
  angle: number;
  /** 0-100: how strongly the colors show through the app. */
  intensity: number;
  accent: string;
}

export const MAX_COLORS = 5;
const STORAGE_KEY = "drift.theme";

export const DEFAULT_THEME: Theme = {
  appearance: "dark",
  colors: [],
  angle: 135,
  intensity: 60,
  accent: "#ff5470",
};

type RGB = [number, number, number];

const NEUTRALS: Record<Appearance, Record<"bg" | "nav" | "player" | "elevated" | "surface", RGB>> = {
  dark: {
    bg: [11, 11, 12],
    nav: [17, 17, 18],
    player: [20, 20, 21],
    elevated: [24, 24, 26],
    surface: [36, 36, 38],
  },
  light: {
    bg: [245, 245, 247],
    nav: [236, 236, 240],
    player: [250, 250, 252],
    elevated: [255, 255, 255],
    surface: [229, 229, 234],
  },
};

/* ------------------------------------------------------------------ color math */

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function isHex(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((c) => Math.round(clamp(c, 0, 255)).toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function average(colors: RGB[]): RGB {
  const sum = colors.reduce<RGB>((acc, c) => [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]], [0, 0, 0]);
  return [sum[0] / colors.length, sum[1] / colors.length, sum[2] / colors.length];
}

const rgbList = (c: RGB) => c.map((v) => Math.round(v)).join(", ");
const rgba = (c: RGB, a: number) => `rgba(${rgbList(c)}, ${a.toFixed(3)})`;

/** h 0-360, s/v 0-1 */
export function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return rgbToHex([f(5) * 255, f(3) * 255, f(1) * 255]);
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const [r, g, b] = hexToRgb(hex).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

/* ------------------------------------------------------------------ tokens */

export function themeTokens(theme: Theme): Record<string, string> {
  const n = NEUTRALS[theme.appearance];
  const stops = theme.colors.filter(isHex);
  const k = stops.length ? clamp(theme.intensity, 0, 100) / 100 : 0;
  const tint = stops.length ? average(stops.map(hexToRgb)) : null;

  // Shell panels let the gradient through; never fully, so the layout still reads.
  const shellAlpha = 1 - k * 0.65;
  const shell = (c: RGB) => rgba(tint ? mix(c, tint, k * 0.2) : c, shellAlpha);
  const solid = (c: RGB, amount: number) => `rgb(${rgbList(tint ? mix(c, tint, k * amount) : c)})`;

  const light = theme.appearance === "light";
  const picked = hexToRgb(isHex(theme.accent) ? theme.accent : DEFAULT_THEME.accent);
  // On light surfaces the accent doubles as text colour, so pull it darker to keep contrast.
  const accent = light ? mix(picked, [0, 0, 0], 0.15) : picked;

  return {
    "--base": `rgb(${rgbList(n.bg)})`,
    "--bg": shell(n.bg),
    "--bg-nav": shell(n.nav),
    "--bg-player": shell(n.player),
    "--bg-elevated": solid(n.elevated, 0.16),
    "--surface": solid(n.surface, 0.14),
    "--theme-gradient":
      stops.length === 0
        ? "none"
        : stops.length === 1
          ? `linear-gradient(${stops[0]}, ${stops[0]})`
          : `linear-gradient(${Math.round(theme.angle)}deg, ${stops.join(", ")})`,
    "--accent-rgb": rgbList(accent),
    // "Bright" is the accent used as text/icon colour, so it must contrast with the surface.
    "--accent-bright-rgb": rgbList(light ? mix(accent, [0, 0, 0], 0.3) : mix(accent, [255, 255, 255], 0.35)),
    "--accent-strong-rgb": rgbList(mix(accent, [0, 0, 0], 0.12)),
  };
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.appearance = theme.appearance;
  for (const [name, value] of Object.entries(themeTokens(theme))) {
    root.style.setProperty(name, value);
  }
}

/* ------------------------------------------------------------------ persistence */

export function sanitizeTheme(raw: unknown): Theme {
  const t = (raw ?? {}) as Partial<Theme>;
  return {
    appearance: t.appearance === "light" ? "light" : "dark",
    colors: Array.isArray(t.colors) ? t.colors.filter((c) => typeof c === "string" && isHex(c)).slice(0, MAX_COLORS) : [],
    angle: typeof t.angle === "number" ? clamp(t.angle, 0, 360) : DEFAULT_THEME.angle,
    intensity: typeof t.intensity === "number" ? clamp(t.intensity, 0, 100) : DEFAULT_THEME.intensity,
    accent: typeof t.accent === "string" && isHex(t.accent) ? t.accent : DEFAULT_THEME.accent,
  };
}

export function loadTheme(): Theme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeTheme(JSON.parse(raw)) : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function saveTheme(theme: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(theme));
  } catch {
    /* storage unavailable: the theme still applies for this session */
  }
}

/* ------------------------------------------------------------------ surprise me */

/**
 * A random palette that looks deliberate rather than noisy.
 * Returns the gradient colors, direction and an accent that suits them.
 */
export function surprisePalette(): Pick<Theme, "colors" | "angle" | "accent"> {
  // TODO(human): build a harmonious palette. hsvToHex(h, s, v) is available.
  const h = Math.random() * 360;
  return { colors: [hsvToHex(h, 0.7, 0.5)], angle: 135, accent: hsvToHex(h, 0.65, 1) };
}
