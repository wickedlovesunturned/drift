/**
 * Offline library: which songs are downloaded, the download queue, and whether the
 * server is reachable. A module-level store so the audio engine can check it without
 * React; components read it through `useOffline()` (features/offline/useOffline.ts).
 *
 * Bytes are fetched here and handed to Rust in raw IPC chunks (see src-tauri/src/offline.rs).
 */

import { invoke } from "@tauri-apps/api/core";
import { coverArtUrl, downloadUrl, ping, streamUrl, type AuthConfig, type Song } from "./subsonic/client";

export interface OfflineEntry {
  id: string;
  song: Song;
  file: string;
  size: number;
  downloadedAt: number;
  coverKey?: string | null;
}

export interface DownloadProgress {
  song: Song;
  received: number;
  total: number;
  failed?: string;
}

interface Snapshot {
  entries: Map<string, OfflineEntry>;
  /** Songs waiting or in flight. */
  active: Map<string, DownloadProgress>;
  /** False when the server could not be reached on the last check. */
  online: boolean;
  loaded: boolean;
}

const CHUNK_BYTES = 2 * 1024 * 1024;
const PARALLEL = 2;

let snapshot: Snapshot = { entries: new Map(), active: new Map(), online: true, loaded: false };
const listeners = new Set<() => void>();
const queue: { song: Song; auth: AuthConfig }[] = [];
let running = 0;

function emit(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}

export const offlineStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => snapshot,
};

export function isDownloaded(id: string): boolean {
  return snapshot.entries.has(id);
}

export function isOnline(): boolean {
  return snapshot.online;
}

export async function loadOffline(): Promise<void> {
  try {
    const list = await invoke<OfflineEntry[]>("offline_list");
    emit({ entries: new Map(list.map((e) => [e.id, e])), loaded: true });
  } catch {
    emit({ loaded: true });
  }
}

function setProgress(id: string, progress: DownloadProgress | null) {
  const active = new Map(snapshot.active);
  if (progress) active.set(id, progress);
  else active.delete(id);
  emit({ active });
}

function extensionFor(song: Song, res: Response): string {
  const disposition = res.headers.get("content-disposition") ?? "";
  const named = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1];
  const fromName = named ? decodeURIComponent(named).split(".").pop() : undefined;
  if (fromName && fromName.length <= 5) return fromName;
  if (song.suffix) return song.suffix;
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("flac")) return "flac";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("opus")) return "opus";
  if (type.includes("mp4") || type.includes("aac") || type.includes("m4a")) return "m4a";
  if (type.includes("wav")) return "wav";
  return "mp3";
}

async function fetchAudio(auth: AuthConfig, song: Song): Promise<Response> {
  // Prefer the original file; fall back to the stream when the server disallows downloads.
  const original = await fetch(await downloadUrl(auth, song.id));
  if (original.ok && !(original.headers.get("content-type") ?? "").includes("json")) return original;
  const stream = await fetch(await streamUrl(auth, song.id));
  if (!stream.ok) throw new Error(`HTTP ${stream.status}`);
  return stream;
}

async function saveCover(auth: AuthConfig, key: string): Promise<boolean> {
  try {
    const url = await coverArtUrl(auth, key, 600);
    if (!url) return false;
    const res = await fetch(url);
    if (!res.ok) return false;
    const bytes = new Uint8Array(await res.arrayBuffer());
    await invoke("offline_save_cover", bytes, { headers: { "x-drift-id": key } });
    return true;
  } catch {
    return false;
  }
}

async function downloadOne(auth: AuthConfig, song: Song) {
  const id = song.id;
  setProgress(id, { song, received: 0, total: song.size ?? 0 });
  try {
    const res = await fetchAudio(auth, song);
    const total = Number(res.headers.get("content-length")) || song.size || 0;
    await invoke("offline_begin", { id });
    const reader = res.body?.getReader();
    if (!reader) throw new Error("No response body");

    let received = 0;
    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const flush = async () => {
      if (!pendingBytes) return;
      const buf = new Uint8Array(pendingBytes);
      let offset = 0;
      for (const part of pending) {
        buf.set(part, offset);
        offset += part.length;
      }
      pending = [];
      pendingBytes = 0;
      await invoke("offline_chunk", buf, { headers: { "x-drift-id": id } });
    };

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending.push(value);
      pendingBytes += value.length;
      received += value.length;
      if (pendingBytes >= CHUNK_BYTES) await flush();
      setProgress(id, { song, received, total });
    }
    await flush();

    const coverKey = song.coverArt && (await saveCover(auth, song.coverArt)) ? song.coverArt : null;
    const entry = await invoke<OfflineEntry>("offline_finish", {
      id,
      song,
      ext: extensionFor(song, res),
      coverKey,
    });
    const entries = new Map(snapshot.entries);
    entries.set(id, entry);
    emit({ entries });
    setProgress(id, null);
  } catch (err) {
    await invoke("offline_abort", { id }).catch(() => undefined);
    setProgress(id, { song, received: 0, total: 0, failed: err instanceof Error ? err.message : String(err) });
  }
}

function pump() {
  while (running < PARALLEL && queue.length) {
    const job = queue.shift()!;
    running++;
    void downloadOne(job.auth, job.song).finally(() => {
      running--;
      pump();
    });
  }
}

/** Queues songs that are not downloaded yet. */
export function downloadSongs(auth: AuthConfig, songs: Song[]) {
  for (const song of songs) {
    const state = snapshot.active.get(song.id);
    if (snapshot.entries.has(song.id) || (state && !state.failed)) continue;
    queue.push({ auth, song });
    setProgress(song.id, { song, received: 0, total: song.size ?? 0 });
  }
  pump();
}

/** Tries every failed download again. */
export function retryFailed(auth: AuthConfig) {
  downloadSongs(
    auth,
    [...snapshot.active.values()].filter((p) => p.failed).map((p) => p.song),
  );
}

/** Forgets failed downloads without retrying. */
export function clearFailed() {
  const active = new Map(snapshot.active);
  for (const [id, p] of active) if (p.failed) active.delete(id);
  emit({ active });
}

/** Removes downloaded songs and cancels queued ones. */
export async function removeDownloads(ids: string[]) {
  const set = new Set(ids);
  for (let i = queue.length - 1; i >= 0; i--) if (set.has(queue[i].song.id)) queue.splice(i, 1);
  const active = new Map(snapshot.active);
  ids.forEach((id) => {
    if (active.get(id)?.failed || !active.has(id)) active.delete(id);
  });
  await invoke("offline_remove", { ids });
  const entries = new Map(snapshot.entries);
  ids.forEach((id) => entries.delete(id));
  emit({ entries, active });
}

/** A blob URL for a downloaded song. Call `revoke` once the audio element lets go. */
export async function offlineAudioUrl(id: string): Promise<{ url: string; revoke: () => void }> {
  const entry = snapshot.entries.get(id);
  const buf = await invoke<ArrayBuffer>("offline_read", { id });
  const type = entry?.song.contentType || mimeFor(entry?.file ?? "");
  const url = URL.createObjectURL(new Blob([buf], { type }));
  return { url, revoke: () => URL.revokeObjectURL(url) };
}

const coverCache = new Map<string, Promise<string | undefined>>();

/** Cover art saved alongside downloads, as a (cached) blob URL. */
export function offlineCoverUrl(key: string | null | undefined): Promise<string | undefined> {
  if (!key) return Promise.resolve(undefined);
  let hit = coverCache.get(key);
  if (!hit) {
    hit = invoke<ArrayBuffer>("offline_cover", { key })
      .then((buf) => URL.createObjectURL(new Blob([buf])))
      .catch(() => undefined);
    coverCache.set(key, hit);
  }
  return hit;
}

function mimeFor(file: string): string {
  const ext = file.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "flac":
      return "audio/flac";
    case "ogg":
    case "opus":
      return "audio/ogg";
    case "m4a":
    case "mp4":
    case "aac":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    default:
      return "audio/mpeg";
  }
}

/** Pings the server and records whether it answered. */
export async function checkConnectivity(auth: AuthConfig | null): Promise<boolean> {
  if (!auth) return snapshot.online;
  let ok = false;
  if (navigator.onLine !== false) {
    try {
      await Promise.race([
        ping(auth),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 6000)),
      ]);
      ok = true;
    } catch {
      ok = false;
    }
  }
  if (ok !== snapshot.online) emit({ online: ok });
  return ok;
}
