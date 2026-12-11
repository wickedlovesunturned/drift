import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { useNavigate, useParams } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import { usePlayer } from "../player/PlayerContext";
import { useSoundtrack } from "./useSoundtrack";
import { renderShareCard } from "./shareCard";
import { coverArtUrl } from "../../lib/subsonic/client";
import {
  FIRST_WRAPPED_YEAR,
  MIN_WRAPPED_MINUTES,
  formatDate,
  indexOfMax,
  listenerType,
  listeningAge,
  loadWrapped,
  monthName,
  sampleWrapped,
  soundtrack,
  weekdayName,
  type WrappedStats,
} from "./wrappedData";
import { Blobs, Dial, Marquee, Rings, Seal, Sunburst, Vinyl } from "./WrappedArt";
import "./wrapped.css";

/** How long each slide stays up before moving on. Matches the progress bar fill. */
const SLIDE_MS = 9000;

const fmt = (n: number) => n.toLocaleString("en-US");

function hoursAndMinutes(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

/** Counts from 0 to `target` with an ease-out, restarting when the slide mounts. */
function useCountUp(target: number, duration = 1600) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

function Count({ value }: { value: number }) {
  return <>{fmt(useCountUp(value))}</>;
}

function Cover({ id, alt, className }: { id?: string | null; alt: string; className?: string }) {
  const { auth } = useSettings();
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let live = true;
    if (auth && id) void coverArtUrl(auth, id, 600).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [auth, id]);
  const initials = alt
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <div className={`w-cover ${className ?? ""}`}>
      {url ? <img src={url} alt="" draggable={false} /> : <span>{initials}</span>}
    </div>
  );
}

/** Staggered entrance: children with this wrapper rise in one after another. */
function In({ i, children, className }: { i: number; children: ReactNode; className?: string }) {
  return (
    <div className={`w-in ${className ?? ""}`} style={{ "--i": i } as CSSProperties}>
      {children}
    </div>
  );
}

interface SlideProps {
  s: WrappedStats;
}

function IntroSlide({ s }: SlideProps) {
  const covers = [...s.topArtists.map((a) => a.coverArt), ...s.topSongs.map((t) => t.coverArt)]
    .filter((c, i, all): c is string => !!c && all.indexOf(c) === i)
    .slice(0, 6);
  return (
    <div className="w-slide w-intro">
      <Sunburst tone="pop" size="150vmax" right="-55vmax" top="calc(50% - 75vmax)" />
      <Marquee text={`Your ${s.year} in music`} angle={-3} bottom="7vh" tone="pop" />
      <div className="w-intro-covers" aria-hidden>
        {covers.map((c, i) => (
          <div key={c} className="w-intro-cover" style={{ "--i": i } as CSSProperties}>
            <Cover id={c} alt="" />
          </div>
        ))}
      </div>
      <div className="w-body">
        <In i={0}><p className="w-kicker">drift</p></In>
        <In i={1}><h1 className="w-mega">{s.year}</h1></In>
        <In i={2}><p className="w-title">Wrapped</p></In>
        <In i={3}><p className="w-lede">A year of what you played, how much, and when.</p></In>
      </div>
    </div>
  );
}

function MinutesSlide({ s }: SlideProps) {
  const days = (s.minutes / 1440).toFixed(1);
  return (
    <div className="w-slide w-minutes">
      <Sunburst size="140vmax" right="-60vmax" top="calc(50% - 70vmax)" />
      <Marquee text={`${fmt(s.minutes)} minutes`} angle={4} bottom="9vh" />
      <div className="w-body">
        <In i={0}><p className="w-kicker">This year you listened for</p></In>
        <In i={1}><p className="w-mega"><Count value={s.minutes} /></p></In>
        <In i={2}><p className="w-title">minutes</p></In>
        <In i={3}>
          <p className="w-lede">
            That's {days} full days of music across {fmt(s.plays)} plays, {fmt(s.songs)} songs and {fmt(s.artists)} artists.
          </p>
        </In>
      </div>
    </div>
  );
}

function DaysSlide({ s }: SlideProps) {
  const jan1 = new Date(s.year, 0, 1).getDay();
  const max = Math.max(1, ...s.minutesByDay);
  const level = (m: number) => (m <= 0 ? 0 : Math.min(4, Math.ceil((m / max) * 4)));
  return (
    <div className="w-slide w-days">
      <Rings size="80vmin" right="-14vmin" top="-20vmin" />
      <div className="w-body">
        <In i={0}><p className="w-kicker">You pressed play on</p></In>
        <In i={1}>
          <p className="w-mega">
            <Count value={s.daysListened} />
            <span className="w-of"> / {s.daysInYear}</span>
          </p>
        </In>
        <In i={2}><p className="w-title">days</p></In>
        <In i={3}>
          <div className="w-heat" aria-label="Listening calendar">
            {s.minutesByDay.map((m, d) => {
              const cell = d + jan1;
              return (
                <span
                  key={d}
                  className={`w-heat-cell l${level(m)}`}
                  style={{ gridColumn: Math.floor(cell / 7) + 1, gridRow: (cell % 7) + 1, "--c": Math.floor(cell / 7) } as CSSProperties}
                  title={`${formatDate(isoDay(s.year, d))}: ${m} min`}
                />
              );
            })}
          </div>
        </In>
        {s.longestStreak && (
          <In i={4}>
            <p className="w-lede">
              Longest streak: <strong>{s.longestStreak.days} days</strong> in a row, {formatDate(s.longestStreak.start)} to {formatDate(s.longestStreak.end)}.
            </p>
          </In>
        )}
      </div>
    </div>
  );
}

function isoDay(year: number, doy: number) {
  const d = new Date(year, 0, doy + 1);
  return `${year}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function TopArtistSlide({ s }: SlideProps) {
  const a = s.topArtists[0];
  if (!a) return null;
  return (
    <div className="w-slide w-top-artist">
      <Sunburst size="130vmax" left="-50vmax" top="calc(50% - 65vmax)" />
      <Marquee text={`#1 ${a.name}`} angle={-4} bottom="5vh" />
      <div className="w-split">
        <In i={1} className="w-split-art">
          <Cover id={a.coverArt} alt={a.name} className="w-cover-xl" />
        </In>
        <div className="w-body">
          <In i={0}><p className="w-kicker">Your number one artist</p></In>
          <In i={2}><h2 className="w-name">{a.name}</h2></In>
          <In i={3}>
            <div className="w-pair">
              <div><strong><Count value={a.minutes} /></strong><span>minutes</span></div>
              <div><strong><Count value={a.plays} /></strong><span>plays</span></div>
            </div>
          </In>
          <In i={4}>
            <p className="w-lede">
              {Math.round((a.minutes / Math.max(1, s.minutes)) * 100)}% of everything you played this year.
            </p>
          </In>
        </div>
      </div>
    </div>
  );
}

function RunnersUpSlide({ s }: SlideProps) {
  const runners = s.topArtists.slice(1, 3);
  if (!runners.length) return null;
  return (
    <div className="w-slide w-runners">
      <Blobs />
      <div className="w-body">
        <In i={0}><p className="w-kicker">Close behind</p></In>
        <div className="w-podium">
          {runners.map((a, i) => (
            <In key={a.name} i={i + 1} className="w-podium-card">
              <span className="w-place">{i + 2}</span>
              <Cover id={a.coverArt} alt={a.name} className="w-cover-lg" />
              <h3>{a.name}</h3>
              <p>{fmt(a.minutes)} minutes · {fmt(a.plays)} plays</p>
            </In>
          ))}
        </div>
        {s.topArtists.length > 3 && (
          <In i={4}>
            <p className="w-lede">
              Then {s.topArtists.slice(3).map((a) => a.name).join(" and ")}.
            </p>
          </In>
        )}
      </div>
    </div>
  );
}

function TopSongsSlide({ s }: SlideProps) {
  return (
    <div className="w-slide w-songs">
      <Vinyl
        size="78vmin"
        right="-20vmin"
        top="calc(50% - 39vmin)"
        label={<Cover id={s.topSongs[0]?.coverArt} alt={s.topSongs[0]?.title ?? ""} />}
      />
      <div className="w-body">
        <In i={0}><p className="w-kicker">Your top songs</p></In>
        <ol className="w-songlist">
          {s.topSongs.map((t, i) => (
            <In key={`${t.title}-${i}`} i={i + 1}>
              <li>
                <span className="w-rank">{i + 1}</span>
                <Cover id={t.coverArt} alt={t.title} className="w-cover-sm" />
                <span className="w-song-text">
                  <strong>{t.title}</strong>
                  <span>{t.artist}</span>
                </span>
                <span className="w-song-plays">{fmt(t.plays)} plays</span>
              </li>
            </In>
          ))}
        </ol>
        {s.topGenres[0] && (
          <In i={7}>
            <p className="w-lede">
              Top genre: <strong>{s.topGenres[0].name}</strong>
              {s.topGenres.length > 1 && `, then ${s.topGenres.slice(1).map((g) => g.name).join(" and ")}`}.
            </p>
          </In>
        )}
      </div>
    </div>
  );
}

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

function WeekdaySlide({ s }: SlideProps) {
  const top = indexOfMax(s.weekdays);
  const max = Math.max(1, ...s.weekdays);
  const avg = s.weekdays.reduce((a, b) => a + b, 0) / 7;
  const lift = Math.round(((s.weekdays[top] - avg) / Math.max(1, avg)) * 100);
  return (
    <div className="w-slide w-weekday">
      <Marquee text={weekdayName(top)} angle={-5} top="13vh" tone="pop" />
      <Marquee text={weekdayName(top)} angle={3} bottom="4vh" reverse />
      <div className="w-body">
        <In i={0}><p className="w-kicker">Your favorite day to listen</p></In>
        <In i={1}><h2 className="w-name">{weekdayName(top)}</h2></In>
        <In i={2}>
          <div className="w-bars w-bars-week">
            {WEEK_ORDER.map((d, i) => (
              <div key={d} className={`w-bar${d === top ? " on" : ""}`}>
                <span style={{ "--h": s.weekdays[d] / max, "--i": i } as CSSProperties} />
                <em>{weekdayName(d).slice(0, 3)}</em>
              </div>
            ))}
          </div>
        </In>
        <In i={3}>
          <p className="w-lede">
            {lift > 0 ? `${lift}% more listening than an average day.` : "You spread it out evenly all week."}
          </p>
        </In>
      </div>
    </div>
  );
}

function ClockSlide({ s }: SlideProps) {
  const type = listenerType(s.hours);
  const peak = indexOfMax(s.hours);
  const max = Math.max(1, ...s.hours);
  const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
  return (
    <div className="w-slide w-clock">
      <Dial hour={peak} size="58vmin" right="-6vmin" top="calc(50% - 29vmin)" />
      <div className="w-body">
        <In i={0}><p className="w-kicker">You're {/^[aeiou]/i.test(type.name) ? "an" : "a"}</p></In>
        <In i={1}><h2 className="w-name">{type.name}</h2></In>
        <In i={2}>
          <div className="w-bars w-bars-day">
            {s.hours.map((m, h) => (
              <div key={h} className={`w-bar${h === peak ? " on" : ""}`}>
                <span style={{ "--h": m / max, "--i": h } as CSSProperties} />
                <em>{h % 6 === 0 ? hourLabel(h) : ""}</em>
              </div>
            ))}
          </div>
        </In>
        <In i={3}>
          <p className="w-lede">
            {type.line} Your peak hour was {hourLabel(peak)}.
          </p>
        </In>
      </div>
    </div>
  );
}

function AgeSlide({ s }: SlideProps) {
  const age = listeningAge(s);
  if (age == null) return null;
  const decade = Math.floor((s.medianReleaseYear ?? s.year) / 10) * 10;
  return (
    <div className="w-slide w-age">
      <Sunburst size="120vmax" right="-50vmax" top="calc(50% - 60vmax)" />
      <Seal
        text={`Listening age ${s.year}`}
        center={`${decade}s`}
        size="46vmin"
        right="8vw"
        top="calc(50% - 23vmin)"
      />
      <div className="w-body">
        <In i={0}><p className="w-kicker">Your listening age is</p></In>
        <In i={1}><p className="w-mega"><Count value={age} /></p></In>
        <In i={2}>
          <p className="w-lede">
            Half of your listening was music from before {s.medianReleaseYear}, and half from after,
            so your taste sits right in the {decade}s.
            {s.peakReleaseYear && ` The year you couldn't leave alone: ${s.peakReleaseYear}.`}
          </p>
        </In>
        <In i={3}>
          <p className="w-fine">Based on the idea that the music we love most is from when we were around 17.</p>
        </In>
      </div>
    </div>
  );
}

function MomentsSlide({ s }: SlideProps) {
  const month = indexOfMax(s.months);
  return (
    <div className="w-slide w-moments">
      <Blobs />
      <Marquee text="The big moments" angle={-4} bottom="5vh" reverse />
      <div className="w-body">
        <In i={0}><p className="w-kicker">The big moments</p></In>
        <div className="w-tiles">
          {s.biggestDay && (
            <In i={1} className="w-tile">
              <span>Biggest day</span>
              <strong>{formatDate(s.biggestDay.date)}</strong>
              <p>{hoursAndMinutes(s.biggestDay.minutes)} of music in one day.</p>
            </In>
          )}
          {s.onRepeat && (
            <In i={2} className="w-tile w-tile-art">
              <Cover id={s.onRepeat.coverArt} alt={s.onRepeat.title} className="w-cover-sm" />
              <span>On repeat</span>
              <strong>{s.onRepeat.title}</strong>
              <p>{s.onRepeat.plays} times on {formatDate(s.onRepeat.date)}.</p>
            </In>
          )}
          <In i={3} className="w-tile">
            <span>Busiest month</span>
            <strong>{monthName(month)}</strong>
            <p>{fmt(s.months[month])} minutes.</p>
          </In>
          <In i={4} className="w-tile">
            <span>New to you</span>
            <strong>{fmt(s.newArtists)} artists</strong>
            <p>
              First heard this year.
              {s.autoplayMinutes > 0 && ` Autoplay found you ${fmt(s.autoplayMinutes)} minutes.`}
            </p>
          </In>
        </div>
      </div>
    </div>
  );
}

type ShareState = { kind: "idle" } | { kind: "busy" } | { kind: "done"; path: string; copied: boolean } | { kind: "error"; message: string };

function useShare(s: WrappedStats) {
  const { auth } = useSettings();
  const [state, setState] = useState<ShareState>({ kind: "idle" });
  const share = async () => {
    setState({ kind: "busy" });
    try {
      const dataUrl = await renderShareCard(s, auth);
      let copied = false;
      try {
        const blob = await (await fetch(dataUrl)).blob();
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        copied = true;
      } catch {
        // Clipboard images aren't allowed everywhere; the saved file still works.
      }
      const path = await invoke<string>("wrapped_save_image", { year: s.year, pngBase64: dataUrl });
      setState({ kind: "done", path, copied });
      void revealItemInDir(path).catch(() => {});
    } catch (err) {
      setState({ kind: "error", message: String(err) });
    }
  };
  return { state, share };
}

function SummarySlide({ s, onReplay, onClose }: SlideProps & { onReplay: () => void; onClose: () => void }) {
  const age = listeningAge(s);
  const { state, share } = useShare(s);
  return (
    <div className="w-slide w-summary">
      <Sunburst tone="pop" size="160vmax" left="calc(50% - 80vmax)" top="calc(50% - 80vmax)" />
      <div className="w-card">
        <In i={0} className="w-card-head">
          <Cover id={s.topArtists[0]?.coverArt} alt={s.topArtists[0]?.name ?? ""} className="w-cover-md" />
          <div>
            <p className="w-kicker">drift Wrapped</p>
            <p className="w-card-year">{s.year}</p>
          </div>
        </In>
        <In i={1} className="w-card-cols">
          <div>
            <h4>Top artists</h4>
            <ol>{s.topArtists.map((a) => <li key={a.name}>{a.name}</li>)}</ol>
          </div>
          <div>
            <h4>Top songs</h4>
            <ol>{s.topSongs.map((t, i) => <li key={`${t.title}-${i}`}>{t.title}</li>)}</ol>
          </div>
        </In>
        <In i={2} className="w-card-stats">
          <div><h4>Minutes</h4><strong>{fmt(s.minutes)}</strong></div>
          <div><h4>Days</h4><strong>{s.daysListened}</strong></div>
          <div><h4>Favorite day</h4><strong>{weekdayName(indexOfMax(s.weekdays))}</strong></div>
          {age != null && <div><h4>Listening age</h4><strong>{age}</strong></div>}
          {s.topGenres[0] && <div><h4>Top genre</h4><strong>{s.topGenres[0].name}</strong></div>}
          <div><h4>Listener type</h4><strong>{listenerType(s.hours).name}</strong></div>
        </In>
      </div>
      <In i={3} className="w-summary-actions">
        <button type="button" className="w-btn" onClick={() => void share()} disabled={state.kind === "busy"}>
          {state.kind === "busy" ? "Making image…" : "Share"}
        </button>
        <button type="button" className="w-btn ghost" onClick={onReplay}>Watch again</button>
        <button type="button" className="w-btn ghost" onClick={onClose}>Done</button>
      </In>
      {state.kind === "done" && (
        <p className="w-share-note">
          {state.copied ? "Copied and saved to Pictures. Paste it straight into your story." : "Saved to Pictures. Post it from there."}
        </p>
      )}
      {state.kind === "error" && <p className="w-share-note">Couldn't make the image: {state.message}</p>}
    </div>
  );
}

export function WrappedPage() {
  const { year: yearParam } = useParams();
  const navigate = useNavigate();
  const { auth } = useSettings();
  const preview = yearParam === "preview";
  const year = preview ? FIRST_WRAPPED_YEAR : Number(yearParam);

  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const player = usePlayer();

  // Wrapped brings its own music: hold the player while it's open, resume after.
  const resumeRef = useRef(false);
  const playerRef = useRef(player);
  playerRef.current = player;
  useEffect(() => {
    resumeRef.current = playerRef.current.playing;
    if (resumeRef.current) playerRef.current.pause();
    return () => {
      if (resumeRef.current) playerRef.current.play();
    };
  }, []);

  useEffect(() => {
    let live = true;
    setStats(null);
    setError(null);
    const load = preview ? (auth ? sampleWrapped(auth, year) : null) : loadWrapped(year);
    load
      ?.then((data) => live && setStats(data))
      .catch((err) => live && setError(String(err)));
    return () => {
      live = false;
    };
  }, [preview, year, auth]);

  const close = useCallback(() => navigate(-1), [navigate]);

  const slides = useMemo(() => {
    if (!stats) return [];
    const list: { key: string; node: ReactNode }[] = [
      { key: "intro", node: <IntroSlide s={stats} /> },
      { key: "minutes", node: <MinutesSlide s={stats} /> },
      { key: "days", node: <DaysSlide s={stats} /> },
    ];
    if (stats.topArtists[0]) list.push({ key: "artist", node: <TopArtistSlide s={stats} /> });
    if (stats.topArtists.length > 1) list.push({ key: "runners", node: <RunnersUpSlide s={stats} /> });
    if (stats.topSongs.length) list.push({ key: "songs", node: <TopSongsSlide s={stats} /> });
    list.push({ key: "weekday", node: <WeekdaySlide s={stats} /> });
    list.push({ key: "clock", node: <ClockSlide s={stats} /> });
    if (listeningAge(stats) != null) list.push({ key: "age", node: <AgeSlide s={stats} /> });
    list.push({ key: "moments", node: <MomentsSlide s={stats} /> });
    list.push({
      key: "summary",
      node: <SummarySlide s={stats} onReplay={() => setIndex(0)} onClose={close} />,
    });
    return list;
  }, [stats, close]);

  const last = slides.length - 1;
  const tracks = useMemo<Record<string, string | undefined>>(() => (stats ? soundtrack(stats) : {}), [stats]);
  useSoundtrack(auth, slides[index] ? tracks[slides[index].key] : undefined, {
    paused,
    muted,
    volume: player.volume,
  });
  const go = useCallback((delta: number) => {
    setIndex((i) => Math.max(0, Math.min(last, i + delta)));
  }, [last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "Escape") close();
      else if (e.key.toLowerCase() === "m") setMuted((m) => !m);
      else if (e.key === " ") {
        e.preventDefault();
        setPaused((p) => !p);
      } else return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, close]);

  if (error) {
    return (
      <div className="wrapped wrapped-empty">
        <p>Couldn't load your Wrapped.</p>
        <p className="w-fine">{error}</p>
        <button type="button" className="w-btn" onClick={close}>Back</button>
      </div>
    );
  }
  if (!stats) {
    return <div className="wrapped wrapped-empty"><p className="w-loading">Wrapping up {year}</p></div>;
  }
  if (!preview && stats.minutes < MIN_WRAPPED_MINUTES) {
    return (
      <div className="wrapped wrapped-empty">
        <p>Not enough listening in {year} for a Wrapped yet.</p>
        <button type="button" className="w-btn" onClick={close}>Back</button>
      </div>
    );
  }

  const current = slides[index];
  return (
    <div className={`wrapped${paused ? " paused" : ""}`} data-slide={current.key}>
      <div className="w-progress">
        {slides.map((slide, i) => (
          <span key={slide.key} className={i < index ? "done" : i === index ? "now" : ""}>
            {i === index && index < last && (
              <i key={`${slide.key}-${index}`} style={{ animationDuration: `${SLIDE_MS}ms` }} onAnimationEnd={() => go(1)} />
            )}
            {i === index && index === last && <i className="full" />}
          </span>
        ))}
      </div>
      <div className="w-controls">
        {preview && <span className="w-badge">Preview · sample numbers</span>}
        <button type="button" className="w-icon" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? (
            <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z" /></svg>
          ) : (
            <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zm11.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM13 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z" /></svg>
          )}
        </button>
        <button type="button" className="w-icon" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play" : "Pause"}>
          {paused ? (
            <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
          ) : (
            <svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>
          )}
        </button>
        <button type="button" className="w-icon" onClick={close} aria-label="Close">
          <svg viewBox="0 0 24 24"><path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z" /></svg>
        </button>
      </div>
      {index < last && (
        <>
          <button type="button" className="w-tap w-tap-back" aria-label="Previous slide" onClick={() => go(-1)} />
          <button type="button" className="w-tap w-tap-next" aria-label="Next slide" onClick={() => go(1)} />
        </>
      )}
      <div className="w-stage" key={current.key}>
        {current.node}
      </div>
    </div>
  );
}
