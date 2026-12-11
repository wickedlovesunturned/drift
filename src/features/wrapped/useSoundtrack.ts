import { useEffect, useRef } from "react";
import { streamUrl, type AuthConfig } from "../../lib/subsonic/client";

const FADE_IN_MS = 1100;
const FADE_OUT_MS = 700;

/** Ramps an element's volume; resolves when done (or immediately if replaced). */
function fade(audio: HTMLAudioElement, to: number, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const from = audio.volume;
    const start = performance.now();
    const token = Symbol();
    (audio as HTMLAudioElement & { __fade?: symbol }).__fade = token;
    const step = (now: number) => {
      if ((audio as HTMLAudioElement & { __fade?: symbol }).__fade !== token) return resolve();
      const t = Math.min(1, (now - start) / ms);
      audio.volume = Math.max(0, Math.min(1, from + (to - from) * t));
      if (t < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

function stop(audio: HTMLAudioElement) {
  void fade(audio, 0, FADE_OUT_MS).then(() => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  });
}

/**
 * Plays a clip of `songId` behind the current slide, crossfading when it changes.
 * Clips start about a third of the way in, where the chorus usually is.
 */
export function useSoundtrack(
  auth: AuthConfig | null | undefined,
  songId: string | undefined,
  { paused, muted, volume }: { paused: boolean; muted: boolean; volume: number },
) {
  const current = useRef<{ id: string; audio: HTMLAudioElement } | null>(null);
  const target = Math.max(0.05, Math.min(1, volume)) * 0.85;

  useEffect(() => {
    if (!auth || !songId) return;
    if (current.current?.id === songId) return;

    if (current.current) stop(current.current.audio);
    const audio = new Audio();
    audio.preload = "auto";
    audio.volume = 0;
    audio.loop = true;
    current.current = { id: songId, audio };

    let live = true;
    audio.addEventListener(
      "loadedmetadata",
      () => {
        if (Number.isFinite(audio.duration) && audio.duration > 45) {
          audio.currentTime = Math.min(audio.duration * 0.32, 75);
        }
      },
      { once: true },
    );
    void streamUrl(auth, songId).then((src) => {
      if (!live) return;
      audio.src = src;
      audio.muted = muted;
      if (!paused) {
        void audio.play().then(() => fade(audio, target, FADE_IN_MS)).catch(() => {});
      }
    });
    return () => {
      live = false;
    };
    // Pause/mute/volume are applied by the effects below without restarting the clip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, songId]);

  useEffect(() => {
    const audio = current.current?.audio;
    if (!audio || !audio.src) return;
    if (paused) {
      void fade(audio, 0, 250).then(() => audio.pause());
    } else {
      void audio.play().then(() => fade(audio, target, 500)).catch(() => {});
    }
  }, [paused, target]);

  useEffect(() => {
    if (current.current) current.current.audio.muted = muted;
  }, [muted]);

  useEffect(
    () => () => {
      if (current.current) stop(current.current.audio);
      current.current = null;
    },
    [],
  );
}
