import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { usePlayer } from "./PlayerContext";
import { useFavorites } from "../library/FavoritesContext";

type ThumbAction = "prev" | "toggle" | "next" | "favorite";

/**
 * Previous / Play-Pause / Next / Favorite buttons on the taskbar hover preview (Windows).
 * State flows down through `thumbbar_update`; clicks come back as `thumbbar` events.
 */
export function useTaskbarButtons() {
  const { current, playing, toggle, next, prev } = usePlayer();
  const { isFavorite, toggleFavorite } = useFavorites();
  const favorite = isFavorite(current?.id);

  useEffect(() => {
    void invoke("thumbbar_update", { playing, favorite, hasTrack: Boolean(current) }).catch(() => undefined);
  }, [playing, favorite, current]);

  // Keep the latest handlers in a ref so the native listener is registered once.
  const handlers = useRef({ toggle, next, prev, current, toggleFavorite });
  handlers.current = { toggle, next, prev, current, toggleFavorite };

  useEffect(() => {
    const off = listen<ThumbAction>("thumbbar", ({ payload }) => {
      const h = handlers.current;
      if (payload === "toggle") h.toggle();
      else if (payload === "next") h.next();
      else if (payload === "prev") h.prev();
      else if (payload === "favorite" && h.current) void h.toggleFavorite(h.current);
    });
    return () => {
      void off.then((unlisten) => unlisten());
    };
  }, []);
}
