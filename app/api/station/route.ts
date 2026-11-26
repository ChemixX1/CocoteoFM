import { stationConfig } from "#radio-runtime";
import { computeNowPlaying } from "@/lib/radio-schedule";
import { json } from "@/lib/radio-server";
import {
  storeGetStationSchedule,
  storeListStationTracks,
} from "@/lib/supabase-store";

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
    return json({ mode: "stream", stream, title, artist, artwork });
  }

  try {
    const [tracks, schedule] = await Promise.all([
      storeListStationTracks({ activeOnly: true }),
      storeGetStationSchedule(),
    ]);
    const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
    if (nowPlaying) {
      return json(nowPlaying);
    }
  } catch (err) {
    console.error("[api/station] playlist load error:", err);
  }

  return json({
    mode: "sample",
    stream: "",
    title: "",
    artist: "",
    artwork: "",
  });
}
