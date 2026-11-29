import { stationConfig } from "#radio-runtime";
import { readPublicDjLive } from "@/lib/dj-session-store";
import { computeNowPlaying, pickIntroLocucion } from "@/lib/radio-schedule";
import { json } from "@/lib/radio-server";
import { storeGetStationPlaylistState } from "@/lib/supabase-store";

export const dynamic = "force-dynamic";

function publicUrl(value: unknown) {
  if (typeof value !== "string") return "";
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}

export async function GET() {
  const livePromise = readPublicDjLive();
  const stream = publicUrl(stationConfig.RADIO_STREAM_URL);
  if (stream) {
    let title = "",
      artist = "",
      artwork = "";
    const url = publicUrl(stationConfig.RADIO_NOW_PLAYING_URL);
    if (url) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (r.ok) {
          const song = (
            (await r.json()) as {
              now_playing?: { song?: Record<string, unknown> };
            }
          ).now_playing?.song;
          title = typeof song?.title === "string" ? song.title : "";
          artist = typeof song?.artist === "string" ? song.artist : "";
          artwork = publicUrl(song?.art);
        }
      } catch {
        /* Preserve streaming when the metadata service is unavailable. */
      }
    }
    const [live, playlistState] = await Promise.all([
      livePromise,
      storeGetStationPlaylistState().catch(() => null),
    ]);
    const intro = playlistState ? pickIntroLocucion(playlistState.tracks) : null;
    return json({ mode: "stream", stream, title, artist, artwork, intro, live });
  }

  try {
    const [{ tracks, schedule }, live] = await Promise.all([
      storeGetStationPlaylistState(),
      livePromise,
    ]);
    const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
    if (nowPlaying) {
      return json({
        ...nowPlaying,
        title: nowPlaying.displaySong?.title ?? "",
        artist: nowPlaying.displaySong?.artist ?? "",
        live,
      });
    }
    const intro = pickIntroLocucion(tracks);
    return json({
      mode: "idle",
      stream: "",
      title: "",
      artist: "",
      artwork: "",
      intro,
      live,
    });
  } catch (err) {
    console.error("[api/station] playlist load error:", err);
  }

  const live = await livePromise;
  return json({
    mode: "idle",
    stream: "",
    title: "",
    artist: "",
    artwork: "",
    live,
  });
}
