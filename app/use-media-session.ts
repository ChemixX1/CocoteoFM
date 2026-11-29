import { useEffect, useRef } from "react";

const NOTIFICATION_ARTWORK_PATH = "/art/media-notification.jpg";
const UNUSED_ACTIONS: readonly MediaSessionAction[] = [
  "previoustrack",
  "nexttrack",
  "seekbackward",
  "seekforward",
  "seekto",
  "stop",
];

type UseMediaSessionOptions = {
  active: boolean;
  playing: boolean;
  title: string;
  artist: string;
  album: string;
  onPlay: () => void;
  onPause: () => void;
};

/**
 * Syncs live track metadata, custom notification artwork, and Play/Pause
 * action handlers with the browser's native MediaSession API (OS notification
 * shade and lock screen controls on phones).
 */
export function useMediaSession({
  active,
  playing,
  title,
  artist,
  album,
  onPlay,
  onPause,
}: UseMediaSessionOptions) {
  const activated = useRef(false);
  const onPlayRef = useRef(onPlay);
  const onPauseRef = useRef(onPause);

  useEffect(() => {
    onPlayRef.current = onPlay;
    onPauseRef.current = onPause;
  }, [onPlay, onPause]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const register = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore actions restricted by the host browser.
      }
    };

    register("play", () => {
      onPlayRef.current();
    });
    register("pause", () => {
      onPauseRef.current();
    });
    for (const action of UNUSED_ACTIONS) {
      register(action, null);
    }

    return () => {
      register("play", null);
      register("pause", null);
      try {
        ms.playbackState = "none";
      } catch {
        // Ignore cleanup failures when the session is already released.
      }
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (playing || active) activated.current = true;
    if (!activated.current) return;

    const ms = navigator.mediaSession;
    if (typeof MediaMetadata !== "undefined") {
      try {
        const artworkSrc = new URL(NOTIFICATION_ARTWORK_PATH, window.location.origin).href;
        ms.metadata = new MediaMetadata({
          title,
          artist,
          album,
          artwork: [
            {
              src: artworkSrc,
              sizes: "1024x341",
              type: "image/jpeg",
            },
          ],
        });
      } catch {
        // Keep playback unaffected if metadata assignment fails.
      }
    }
    try {
      ms.playbackState = playing ? "playing" : "paused";
    } catch {
      // Ignore browsers that expose playbackState as read-only.
    }
  }, [active, playing, title, artist, album]);
}
