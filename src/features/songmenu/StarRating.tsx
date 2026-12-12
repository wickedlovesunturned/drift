import { useState } from "react";
import { useSettings } from "../settings/SettingsContext";
import { rateSong, useRating } from "../../lib/ratings";
import type { Song } from "../../lib/subsonic/client";

const STAR =
  "M12 3.5l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16l-4.8 2.4.9-5.4L4.2 9.2l5.4-.8L12 3.5z";

/** Five clickable stars; clicking the current rating clears it. */
export function StarRating({
  song,
  size = 16,
  readOnly = false,
  className = "",
}: {
  song: Pick<Song, "id" | "userRating">;
  size?: number;
  readOnly?: boolean;
  className?: string;
}) {
  const { auth } = useSettings();
  const rating = useRating(song);
  const [hover, setHover] = useState(0);
  const shown = hover || rating;

  return (
    <span
      className={`star-rating${readOnly ? " read-only" : ""}${rating ? " rated" : ""} ${className}`}
      onMouseLeave={() => setHover(0)}
      role={readOnly ? "img" : "radiogroup"}
      aria-label={rating ? `Rated ${rating} of 5` : "Not rated"}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          tabIndex={readOnly ? -1 : 0}
          disabled={readOnly || !auth}
          className={n <= shown ? "on" : ""}
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          title={readOnly ? undefined : n === rating ? "Clear rating" : `Rate ${n} of 5`}
          onMouseEnter={() => !readOnly && setHover(n)}
          onClick={(e) => {
            e.stopPropagation();
            if (!auth || readOnly) return;
            void rateSong(auth, song, n === rating ? 0 : n);
          }}
        >
          <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
            <path d={STAR} />
          </svg>
        </button>
      ))}
    </span>
  );
}
