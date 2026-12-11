import { coverArtUrl, type AuthConfig } from "../../lib/subsonic/client";
import { indexOfMax, listeningAge, weekdayName, type WrappedStats } from "./wrappedData";

/** Story size (9:16) so it posts full-screen on Instagram and Snapchat. */
const W = 1080;
const H = 1920;
const P = 84;

const CREAM = "#f3ede2";
const INK = "#111015";
const ROSE = "#ff5470";
const FONT = '"Plus Jakarta Sans", "Segoe UI", sans-serif';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    // The server allows any origin, so covers can be drawn without tainting the canvas.
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function font(ctx: CanvasRenderingContext2D, weight: number, size: number, tracking = 0) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.letterSpacing = `${tracking}px`;
}

/** Draws the year-end card as a PNG data URL. */
export async function renderShareCard(stats: WrappedStats, auth: AuthConfig | null | undefined): Promise<string> {
  await Promise.all([
    document.fonts.load(`700 40px "Plus Jakarta Sans"`),
    document.fonts.load(`800 40px "Plus Jakarta Sans"`),
  ]);
  const coverSrc = auth ? await coverArtUrl(auth, stats.topArtists[0]?.coverArt ?? undefined, 800) : undefined;
  const [cover, logo] = await Promise.all([
    coverSrc ? loadImage(coverSrc) : Promise.resolve(null),
    loadImage("/logo.png"),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  ctx.textBaseline = "alphabetic";

  // Cream page, rose top band.
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, W, H);
  const band = 900;
  ctx.fillStyle = ROSE;
  ctx.fillRect(0, 0, W, band);

  // Sunburst behind the cover.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, band);
  ctx.clip();
  ctx.translate(W / 2, 420);
  const rays = 36;
  const glow = ctx.createRadialGradient(0, 0, 80, 0, 0, 900);
  glow.addColorStop(0, "rgba(255, 255, 255, 0.28)");
  glow.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glow;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 1100, a, a + (Math.PI * 2) / rays / 2.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  font(ctx, 700, 40, -0.5);
  ctx.fillStyle = INK;
  ctx.fillText("drift Wrapped", P, 104);

  // Top artist's cover, tilted, with a soft drop shadow.
  const size = 560;
  ctx.save();
  ctx.translate(W / 2, 140 + size / 2);
  ctx.rotate((-4 * Math.PI) / 180);
  ctx.shadowColor = "rgba(17, 16, 21, 0.35)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 30;
  ctx.fillStyle = INK;
  ctx.fillRect(-size / 2, -size / 2, size, size);
  ctx.shadowColor = "transparent";
  if (cover) ctx.drawImage(cover, -size / 2, -size / 2, size, size);
  ctx.restore();

  // "#1 artist" sticker on the cover's corner.
  if (stats.topArtists[0]) {
    ctx.save();
    ctx.translate(W / 2 + size / 2 - 20, 170);
    ctx.rotate((12 * Math.PI) / 180);
    ctx.fillStyle = "#d4ff3a";
    ctx.beginPath();
    const points = 14;
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 ? 100 : 118;
      const a = (i / (points * 2)) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    font(ctx, 800, 64, -3);
    ctx.fillText("#1", 0, 6);
    font(ctx, 700, 22, 1.5);
    ctx.fillText("ARTIST", 0, 42);
    ctx.textAlign = "left";
    ctx.restore();
  }

  font(ctx, 800, 250, -16);
  ctx.fillStyle = INK;
  ctx.fillText(String(stats.year), P - 14, band - 8);

  // Ticker strip where the two halves meet.
  ctx.fillStyle = INK;
  ctx.fillRect(0, band, W, 64);
  font(ctx, 800, 30, 0.5);
  ctx.fillStyle = CREAM;
  const tick = `${stats.minutes.toLocaleString("en-US")} MINUTES  ·  ${stats.daysListened} DAYS  ·  ${(stats.topArtists[0]?.name ?? "").toUpperCase()}  ·  `;
  for (let x = -40; x < W; x += ctx.measureText(tick).width) ctx.fillText(tick, x, band + 43);

  // Top artists / top songs.
  const colX = [P, W / 2 + 12];
  const colW = W / 2 - P - 24;
  let y = band + 150;
  font(ctx, 700, 28, 2.5);
  ctx.fillStyle = "rgba(17, 16, 21, 0.55)";
  ctx.fillText("TOP ARTISTS", colX[0], y);
  ctx.fillText("TOP SONGS", colX[1], y);
  y += 70;
  const lists = [stats.topArtists.map((a) => a.name), stats.topSongs.map((t) => t.title)];
  for (let i = 0; i < 5; i++) {
    lists.forEach((list, c) => {
      const item = list[i];
      if (!item) return;
      font(ctx, 800, 40, -1);
      ctx.fillStyle = ROSE;
      ctx.fillText(String(i + 1), colX[c], y);
      font(ctx, 700, 40, -0.8);
      ctx.fillStyle = INK;
      ctx.fillText(fit(ctx, item, colW - 52), colX[c] + 52, y);
    });
    y += 60;
  }

  // Stat grid.
  const age = listeningAge(stats);
  const cells: [string, string][] = [
    ["MINUTES LISTENED", stats.minutes.toLocaleString("en-US")],
    ["TOP GENRE", stats.topGenres[0]?.name ?? "—"],
    [age != null ? "LISTENING AGE" : "DAYS LISTENED", age != null ? String(age) : String(stats.daysListened)],
    ["FAVORITE DAY", weekdayName(indexOfMax(stats.weekdays))],
  ];
  y += 30;
  cells.forEach(([label, value], i) => {
    const x = colX[i % 2];
    const top = y + Math.floor(i / 2) * 150;
    font(ctx, 700, 28, 2.5);
    ctx.fillStyle = "rgba(17, 16, 21, 0.55)";
    ctx.fillText(label, x, top);
    font(ctx, 800, 76, -3);
    ctx.fillStyle = INK;
    ctx.fillText(fit(ctx, value, colW), x, top + 84);
  });

  // Watermark.
  const footY = H - 110;
  ctx.fillStyle = "rgba(17, 16, 21, 0.14)";
  ctx.fillRect(P, footY - 70, W - P * 2, 2);
  if (logo) ctx.drawImage(logo, P, footY - 44, 60, 60);
  font(ctx, 800, 48, -1.5);
  ctx.fillStyle = INK;
  ctx.fillText("drift", P + (logo ? 76 : 0), footY + 4);
  font(ctx, 600, 28, 0);
  ctx.fillStyle = "rgba(17, 16, 21, 0.55)";
  ctx.textAlign = "right";
  ctx.fillText(`Wrapped ${stats.year}`, W - P, footY + 2);
  ctx.textAlign = "left";

  return canvas.toDataURL("image/png");
}
