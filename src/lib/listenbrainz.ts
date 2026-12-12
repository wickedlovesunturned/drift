/** ListenBrainz client: https://listenbrainz.readthedocs.io/en/latest/users/api/ */

const API = "https://api.listenbrainz.org/1";

export interface ListenTrack {
  artist: string;
  title: string;
  album?: string;
  durationMs?: number;
  trackNumber?: number;
}

function payload(track: ListenTrack, listenedAt?: number) {
  const additional_info: Record<string, unknown> = {
    media_player: "drift",
    submission_client: "drift",
    submission_client_version: __APP_VERSION__,
  };
  if (track.durationMs) additional_info.duration_ms = Math.round(track.durationMs);
  if (track.trackNumber) additional_info.tracknumber = track.trackNumber;
  return {
    ...(listenedAt ? { listened_at: listenedAt } : {}),
    track_metadata: {
      artist_name: track.artist,
      track_name: track.title,
      ...(track.album ? { release_name: track.album } : {}),
      additional_info,
    },
  };
}

async function submit(token: string, body: unknown): Promise<void> {
  const res = await fetch(`${API}/submit-listens`, {
    method: "POST",
    headers: { Authorization: `Token ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let message = `ListenBrainz HTTP ${res.status}`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) message = json.error;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
}

export function submitPlayingNow(token: string, track: ListenTrack) {
  return submit(token, { listen_type: "playing_now", payload: [payload(track)] });
}

/** `listenedAt` is the unix time (seconds) the track started. */
export function submitListen(token: string, track: ListenTrack, listenedAt: number) {
  return submit(token, { listen_type: "single", payload: [payload(track, listenedAt)] });
}

/** Returns the ListenBrainz username the token belongs to. */
export async function validateToken(token: string): Promise<string> {
  const res = await fetch(`${API}/validate-token`, {
    headers: { Authorization: `Token ${token.trim()}` },
  });
  const json = (await res.json().catch(() => ({}))) as { valid?: boolean; user_name?: string; message?: string };
  if (!res.ok || !json.valid) throw new Error(json.message || "That token is not valid.");
  return json.user_name ?? "";
}
