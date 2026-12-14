import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useSettings } from "../settings/SettingsContext";
import { getGenres, type Genre } from "../../lib/subsonic/client";
import { Select } from "../ui/Select";

/** Stable hue per genre name so tiles keep their colour between visits. */
export function genreHue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % 360;
}

type SortKey = "albums" | "name";

export function GenresPage() {
  const { auth } = useSettings();
  const [genres, setGenres] = useState<Genre[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<SortKey>("albums");

  useEffect(() => {
    if (!auth) return;
    let cancelled = false;
    getGenres(auth)
      .then((g) => !cancelled && setGenres(g.filter((x) => x.value && (x.albumCount ?? 1) > 0)))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [auth]);

  // Typing and sorting stay instant; the grid catches up right after.
  const deferredFilter = useDeferredValue(filter);
  const deferredSort = useDeferredValue(sort);
  const shown = useMemo(() => {
    const q = deferredFilter.trim().toLowerCase();
    const list = (genres ?? []).filter((g) => !q || g.value.toLowerCase().includes(q));
    return list.sort((a, b) =>
      deferredSort === "name"
        ? a.value.localeCompare(b.value)
        : (b.albumCount ?? 0) - (a.albumCount ?? 0) || a.value.localeCompare(b.value),
    );
  }, [genres, deferredFilter, deferredSort]);

  return (
    <div>
      <h1 className="section-title">Genres</h1>
      <p className="section-sub">
        {genres ? `${genres.length} genres in your library.` : "Loading genres…"}
      </p>
      {error && <p className="error">{error}</p>}
      {genres && genres.length > 0 && (
        <div className="genre-toolbar">
          <input
            className="genre-filter"
            placeholder="Filter genres"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <Select<SortKey>
            className="genre-sort"
            value={sort}
            onChange={setSort}
            ariaLabel="Sort genres"
            options={[
              { value: "albums", label: "Most albums" },
              { value: "name", label: "A–Z" },
            ]}
          />
        </div>
      )}
      {genres?.length === 0 && (
        <p className="empty">No genres yet. Genres come from the tags in your music files.</p>
      )}
      <div className="genre-grid">
        {shown.map((g) => (
          <GenreTile key={g.value} genre={g} />
        ))}
      </div>
    </div>
  );
}

const GenreTile = memo(function GenreTile({ genre: g }: { genre: Genre }) {
  return (
    <Link
      className="genre-tile"
      to={`/genre/${encodeURIComponent(g.value)}`}
      style={{ ["--genre-hue" as string]: genreHue(g.value) }}
    >
      <span className="genre-name">{g.value}</span>
      <span className="genre-count">
        {g.albumCount ?? 0} album{g.albumCount === 1 ? "" : "s"} · {g.songCount ?? 0} song
        {g.songCount === 1 ? "" : "s"}
      </span>
    </Link>
  );
});
