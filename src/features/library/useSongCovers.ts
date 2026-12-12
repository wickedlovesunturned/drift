import { useEffect, useState } from "react";
import { useSettings } from "../settings/SettingsContext";
import { coverArtUrl, type Song } from "../../lib/subsonic/client";

/** Small cover thumbnails for a list of songs, keyed by song id. */
export function useSongCovers(songs: Song[] | undefined, size = 80): Record<string, string> {
  const { auth } = useSettings();
  const [covers, setCovers] = useState<Record<string, string>>({});
  const key = (songs ?? []).map((s) => `${s.id}:${s.coverArt ?? s.albumId ?? ""}`).join("|");

  useEffect(() => {
    if (!auth || !songs?.length) return;
    let cancelled = false;
    (async () => {
      const byArt = new Map<string, Promise<string | undefined>>();
      const map: Record<string, string> = {};
      await Promise.all(
        songs.map(async (s) => {
          const art = s.coverArt ?? s.albumId;
          if (!art) return;
          if (!byArt.has(art)) byArt.set(art, coverArtUrl(auth, art, size));
          const url = await byArt.get(art);
          if (url) map[s.id] = url;
        }),
      );
      if (!cancelled) setCovers(map);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, key, size]);

  return covers;
}
