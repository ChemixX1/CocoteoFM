import { stationConfig } from "#radio-runtime";
import { json } from "@/lib/radio-server";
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
  let title = "",
    artist = "",
    artwork = "";
  const url = publicUrl(stationConfig.RADIO_NOW_PLAYING_URL);
  if (stream && url) {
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
  return json({ stream, title, artist, artwork });
}
