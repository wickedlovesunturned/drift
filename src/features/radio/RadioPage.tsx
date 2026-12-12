import { useCallback, useEffect, useState } from "react";
import { useSettings } from "../settings/SettingsContext";
import { usePlayer, type PlayerTrack } from "../player/PlayerContext";
import {
  createRadioStation,
  deleteRadioStation,
  getRadioStations,
  type RadioStation,
} from "../../lib/subsonic/client";
import { confirmDialog } from "../dialog/ConfirmDialog";

const LOCAL_KEY = "drift.radio.local";

interface Station extends RadioStation {
  local?: boolean;
}

function loadLocal(): Station[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.map((s) => ({ ...s, local: true })) : [];
  } catch {
    return [];
  }
}

function saveLocal(list: Station[]) {
  localStorage.setItem(
    LOCAL_KEY,
    JSON.stringify(list.map(({ id, name, streamUrl, homePageUrl }) => ({ id, name, streamUrl, homePageUrl }))),
  );
}

function stationTrack(s: Station): PlayerTrack {
  let host = "";
  try {
    host = new URL(s.streamUrl).host;
  } catch {
    host = "";
  }
  return {
    id: `radio:${s.id}`,
    title: s.name,
    artist: "Internet radio",
    album: host || undefined,
    radioUrl: s.streamUrl,
  };
}

function hostOf(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function RadioPage() {
  const { auth } = useSettings();
  const { playTracks, current, playing, toggle } = usePlayer();
  const [server, setServer] = useState<Station[] | null>(null);
  const [local, setLocal] = useState<Station[]>(loadLocal);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", streamUrl: "", homepageUrl: "" });
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!auth) return;
    try {
      setServer(await getRadioStations(auth));
    } catch (err) {
      setServer([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [auth]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const stations = [...(server ?? []), ...local];

  function play(s: Station) {
    const track = stationTrack(s);
    if (current?.id === track.id) {
      toggle();
      return;
    }
    void playTracks([track], 0, { source: { kind: "radio", id: s.id, name: s.name } });
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const name = form.name.trim();
    const streamUrl = form.streamUrl.trim();
    if (!auth || !name || !/^https?:\/\//i.test(streamUrl)) {
      setNote("Enter a name and a stream address starting with http:// or https://.");
      return;
    }
    setBusy(true);
    setNote(null);
    try {
      await createRadioStation(auth, { name, streamUrl, homepageUrl: form.homepageUrl.trim() || undefined });
      await refresh();
      setNote(`Added ${name} to your server.`);
    } catch {
      // Navidrome only lets admins add stations; keep it on this device instead.
      const next = [
        ...local,
        { id: `local-${Date.now()}`, name, streamUrl, homePageUrl: form.homepageUrl.trim() || undefined, local: true },
      ];
      setLocal(next);
      saveLocal(next);
      setNote(`Saved ${name} on this device. Only server admins can add stations for everyone.`);
    } finally {
      setBusy(false);
      setForm({ name: "", streamUrl: "", homepageUrl: "" });
      setAdding(false);
    }
  }

  async function remove(s: Station) {
    const ok = await confirmDialog({
      title: "Remove station?",
      message: (
        <>
          Remove <strong>{s.name}</strong>
          {s.local ? " from this device?" : " from your server? It will be gone for everyone on the server."}
        </>
      ),
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    if (s.local) {
      const next = local.filter((x) => x.id !== s.id);
      setLocal(next);
      saveLocal(next);
      return;
    }
    if (!auth) return;
    try {
      await deleteRadioStation(auth, s.id);
      await refresh();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Couldn't remove that station.");
    }
  }

  return (
    <div>
      <h1 className="section-title">Radio</h1>
      <p className="section-sub">Internet radio stations from your server, plus any you add here.</p>
      <div className="hero-actions radio-actions">
        <button className="btn" type="button" onClick={() => setAdding((v) => !v)}>
          {adding ? "Cancel" : "Add station"}
        </button>
      </div>
      {adding && (
        <form className="radio-form" onSubmit={(e) => void add(e)}>
          <input
            autoFocus
            placeholder="Station name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <input
            placeholder="Stream address (https://…)"
            value={form.streamUrl}
            onChange={(e) => setForm({ ...form, streamUrl: e.target.value })}
          />
          <input
            placeholder="Website (optional)"
            value={form.homepageUrl}
            onChange={(e) => setForm({ ...form, homepageUrl: e.target.value })}
          />
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </form>
      )}
      {note && <p className="muted radio-note">{note}</p>}
      {error && <p className="error">{error}</p>}
      {server !== null && stations.length === 0 && (
        <p className="empty">No stations yet. Add one with its stream address.</p>
      )}
      <ul className="radio-list">
        {stations.map((s) => {
          const isCurrent = current?.id === `radio:${s.id}`;
          return (
            <li key={`${s.local ? "l" : "s"}-${s.id}`} className={`radio-row${isCurrent ? " active" : ""}`}>
              <button type="button" className="radio-play" onClick={() => play(s)} aria-label={`Play ${s.name}`}>
                <span className="radio-icon" aria-hidden>
                  {isCurrent && playing ? (
                    <span className="radio-live">
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : (
                    "▶"
                  )}
                </span>
                <span className="radio-meta">
                  <span className="radio-name">{s.name}</span>
                  <span className="muted radio-host">
                    {hostOf(s.homePageUrl || s.streamUrl)}
                    {s.local ? " · this device" : ""}
                  </span>
                </span>
              </button>
              {s.homePageUrl && (
                <a className="btn secondary small" href={s.homePageUrl} target="_blank" rel="noreferrer">
                  Website
                </a>
              )}
              <button type="button" className="btn secondary small" onClick={() => void remove(s)}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
