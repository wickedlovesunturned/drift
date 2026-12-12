import { usePlayer } from "./PlayerContext";
import { Cover } from "../library/Cover";
import { formatDuration } from "../../lib/subsonic/client";
import { IconClose } from "./icons";
import { useSongMenu } from "../songmenu/SongMenu";

export function PlayingNext() {
  const openSongMenu = useSongMenu();
  const {
    upcoming,
    currentIndex,
    playQueueIndex,
    removeFromQueue,
    queue,
    source,
    toggleQueuePanel,
  } = usePlayer();
  const sourceLabel =
    source?.name ||
    (source?.kind === "playlist"
      ? "Playlist"
      : source?.kind === "album"
        ? "Album"
        : source?.kind === "search"
          ? "Search"
          : source?.kind === "genre"
            ? "Genre"
            : source?.kind === "radio"
              ? "Radio"
              : null);

  return (
    <aside className="playing-next">
      <div className="playing-next-header">
        <div>
          <h2>Playing Next</h2>
          {sourceLabel && <p className="playing-next-source">{sourceLabel}</p>}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleQueuePanel}
          aria-label="Hide Playing Next"
          title="Hide"
        >
          <IconClose size={16} />
        </button>
      </div>
      {upcoming.length === 0 ? (
        <p className="muted empty-next">Nothing queued after this track.</p>
      ) : (
        <ul className="playing-next-list">
          {upcoming.map((track, i) => {
            const absoluteIndex = currentIndex + 1 + i;
            return (
              <li key={`${track.id}-${absoluteIndex}`}>
                <div className="playing-next-row-wrap">
                  <button
                    type="button"
                    className="playing-next-row"
                    onClick={() => playQueueIndex(absoluteIndex)}
                    onContextMenu={(e) =>
                      openSongMenu(e, [track], {
                        remove: { label: "Remove from queue", run: () => removeFromQueue(absoluteIndex) },
                      })
                    }
                  >
                    <Cover src={track.coverUrl} className="next-cover" alt="" />
                    <span className="next-meta">
                      <span className="title">{track.title}</span>
                      <span className="artist">{track.artist ?? "Unknown"}</span>
                    </span>
                    <span className="dur">{formatDuration(track.duration)}</span>
                  </button>
                  <button
                    type="button"
                    className="icon-btn tiny next-remove"
                    aria-label="Remove from queue"
                    title="Remove (Delete)"
                    onClick={() => removeFromQueue(absoluteIndex)}
                  >
                    <IconClose size={12} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {queue.length > 0 && (
        <p className="muted queue-count">
          {upcoming.length} upcoming / {queue.length} in queue
        </p>
      )}
    </aside>
  );
}
