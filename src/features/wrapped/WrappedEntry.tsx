import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useLocation, useNavigate } from "react-router-dom";
import { FIRST_WRAPPED_YEAR, MIN_WRAPPED_MINUTES, availableWrappedYear } from "./wrappedData";

export interface WrappedAvailability {
  year: number;
  path: string;
}

const seenKey = (year: number) => `drift.wrapped.seen.${year}`;

/** Remembers that the banner was dismissed or the Wrapped was opened. */
export function markWrappedSeen(year: number) {
  localStorage.setItem(seenKey(year), "1");
  window.dispatchEvent(new Event("drift:wrapped-seen"));
}

/**
 * The Wrapped that's out right now, if the user listened enough to get one.
 * Out in December and January. Dev builds started with VITE_WRAPPED_PREVIEW
 * always show the sample preview.
 */
export function useWrappedAvailability(): WrappedAvailability | null {
  const [available, setAvailable] = useState<WrappedAvailability | null>(null);

  useEffect(() => {
    if (import.meta.env.DEV && import.meta.env.VITE_WRAPPED_PREVIEW) {
      setAvailable({ year: FIRST_WRAPPED_YEAR, path: "/wrapped/preview" });
      return;
    }
    const year = availableWrappedYear();
    if (year == null || year < FIRST_WRAPPED_YEAR) return;
    let live = true;
    invoke<{ minutes: number }>("history_year_summary", { year })
      .then(({ minutes }) => {
        if (live && minutes >= MIN_WRAPPED_MINUTES) setAvailable({ year, path: `/wrapped/${year}` });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return available;
}

function useSeen(year: number | undefined) {
  const read = () => (year == null ? true : localStorage.getItem(seenKey(year)) === "1");
  const [seen, setSeen] = useState(read);
  useEffect(() => {
    setSeen(read());
    const onSeen = () => setSeen(read());
    window.addEventListener("drift:wrapped-seen", onSeen);
    return () => window.removeEventListener("drift:wrapped-seen", onSeen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year]);
  return seen;
}

/** Opens the Wrapped, remembering where to return to when it closes. */
function useOpenWrapped() {
  const navigate = useNavigate();
  const location = useLocation();
  return (path: string) => {
    const from = location.pathname.startsWith("/wrapped") ? "/" : `${location.pathname}${location.search}`;
    navigate(path, { state: { from } });
  };
}

/** Strip across the top of the page until it's opened or dismissed. */
export function WrappedBanner() {
  const available = useWrappedAvailability();
  const seen = useSeen(available?.year);
  const open = useOpenWrapped();
  if (!available || seen) return null;

  return (
    <div className="wrapped-banner" role="region" aria-label={`${available.year} Wrapped`}>
      <button type="button" className="wrapped-banner-main" onClick={() => open(available.path)}>
        <span className="wrapped-banner-year">{available.year}</span>
        <span className="wrapped-banner-text">
          <strong>Your drift Wrapped is here</strong>
          <span>Your top artists, songs, minutes and more from this year.</span>
        </span>
        <span className="wrapped-banner-cta">See your Wrapped</span>
      </button>
      <button
        type="button"
        className="wrapped-banner-close"
        aria-label="Dismiss"
        onClick={() => markWrappedSeen(available.year)}
      >
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z" />
        </svg>
      </button>
    </div>
  );
}

/** Text button beside the window buttons; stays for the whole Wrapped season. */
export function WrappedTitlebarButton() {
  const available = useWrappedAvailability();
  const open = useOpenWrapped();
  if (!available) return null;
  return (
    <button
      type="button"
      className="titlebar-wrapped"
      onClick={() => open(available.path)}
      title={`Open your ${available.year} Wrapped`}
    >
      {available.year} Wrapped
    </button>
  );
}
