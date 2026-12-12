import { useSettings } from "../settings/SettingsContext";
import { downloadSongs, removeDownloads } from "../../lib/offline";
import type { Song } from "../../lib/subsonic/client";
import { useOffline } from "./useOffline";
import { confirmDialog } from "../dialog/ConfirmDialog";

export function IconDownload({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 4v11" />
      <path d="m7 10 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

export function IconDownloaded({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m8 12.5 2.8 2.8L16.5 9.6" fill="none" stroke="var(--bg)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Download / downloading / downloaded toggle for a set of songs (album, playlist). */
export function DownloadButton({ songs, label }: { songs: Song[]; label: string }) {
  const { auth } = useSettings();
  const { entries, active } = useOffline();
  if (!songs.length) return null;

  const done = songs.filter((s) => entries.has(s.id)).length;
  const inFlight = songs.filter((s) => active.has(s.id) && !active.get(s.id)?.failed);
  const failed = songs.filter((s) => active.get(s.id)?.failed).length;
  const all = done === songs.length;

  let received = 0;
  let total = 0;
  for (const s of inFlight) {
    const p = active.get(s.id)!;
    received += p.received;
    total += p.total || s.size || 0;
  }
  const busy = inFlight.length > 0;
  const fraction = busy ? (done + (total ? received / total : 0) * inFlight.length) / songs.length : done / songs.length;

  const title = all
    ? `Downloaded. Click to remove this ${label} from your device`
    : busy
      ? `Downloading ${done} of ${songs.length}…`
      : failed
        ? `${failed} failed. Click to retry`
        : done
          ? `${done} of ${songs.length} downloaded. Click to get the rest`
          : `Download this ${label} for offline listening`;

  function onClick() {
    if (!auth) return;
    if (all) {
      void confirmDialog({
        title: "Remove download?",
        message: `Remove ${songs.length} downloaded song${songs.length === 1 ? "" : "s"} from this device? You can download ${songs.length === 1 ? "it" : "them"} again anytime.`,
        confirmLabel: "Remove",
        danger: true,
      }).then((ok) => {
        if (ok) void removeDownloads(songs.map((s) => s.id));
      });
      return;
    }
    downloadSongs(
      auth,
      songs.filter((s) => !entries.has(s.id)),
    );
  }

  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <button
      type="button"
      className={`dl-btn${all ? " done" : ""}${busy ? " busy" : ""}`}
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      {busy && (
        <svg className="dl-ring" viewBox="0 0 36 36" aria-hidden>
          <circle cx="18" cy="18" r={r} className="track" />
          <circle cx="18" cy="18" r={r} className="bar" strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} />
        </svg>
      )}
      {all ? <IconDownloaded size={20} /> : <IconDownload />}
    </button>
  );
}

/** Small mark beside a downloaded song's title. */
export function DownloadedMark({ id }: { id: string }) {
  const { entries } = useOffline();
  if (!entries.has(id)) return null;
  return (
    <span className="dl-mark" title="Downloaded">
      <IconDownloaded size={13} />
    </span>
  );
}
