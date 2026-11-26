import { Buffer } from "node:buffer";
import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { stationConfig } from "#radio-runtime";
import {
  computeNowPlaying,
  sanitizeArtworkUrl,
  sanitizeAudioUrl,
} from "@/lib/radio-schedule";
import { json, sameOrigin, uidPattern } from "@/lib/radio-server";
import {
  storeCreateStationTrack,
  storeDeleteStationTrack,
  storeGetAudioStorageConfig,
  storeGetStationSchedule,
  storeListStationTracks,
  storeReorderStationTracks,
  storeUpdateStationSchedule,
  storeUpdateStationTrack,
} from "@/lib/supabase-store";

export const dynamic = "force-dynamic";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function getCabinPassword(): string {
  const runtimeEnv = (stationConfig || {}) as Record<string, string | undefined>;
  const nodeEnv =
    typeof process !== "undefined" && process.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  return (
    runtimeEnv.CABINA_PASSWORD ||
    runtimeEnv.PAYMENT_REVIEW_PASSWORD ||
    nodeEnv.CABINA_PASSWORD ||
    nodeEnv.PAYMENT_REVIEW_PASSWORD ||
    ""
  ).trim();
}

function authorize(req: Request): Response | null {
  const password = getCabinPassword();
  if (!password) {
    return json(
      { error: "Falta configurar PAYMENT_REVIEW_PASSWORD o CABINA_PASSWORD." },
      503,
      privateHeaders,
    );
  }
  const authHeader = (req.headers.get("authorization") || "").trim();
  const hash = (value: string) => createHash("sha256").update(value).digest();
  const expectedBearer = "Bearer " + password;
  const expectedBasic =
    "Basic " + Buffer.from("cabina:" + password).toString("base64");
  const isBearerValid = timingSafeEqual(hash(authHeader), hash(expectedBearer));
  const isBasicValid = timingSafeEqual(hash(authHeader), hash(expectedBasic));
  if (!isBearerValid && !isBasicValid) {
    return json({ error: "Contraseña de cabina incorrecta." }, 401, privateHeaders);
  }
  return null;
}

const createTrackSchema = z.object({
  title: z.string().trim().min(1).max(120),
  artist: z.string().trim().max(120).optional().default(""),
  kind: z.enum(["music", "locucion"]).default("music"),
  audioUrl: z.string().trim().min(1).max(1500),
  storagePath: z.string().trim().max(300).optional().default(""),
  artworkUrl: z.string().trim().max(1500).optional().default(""),
  durationSec: z.number().int().min(1).max(7200),
  active: z.boolean().optional().default(true),
});

const patchTrackSchema = z.object({
  id: z.string().regex(uidPattern),
  title: z.string().trim().min(1).max(120).optional(),
  artist: z.string().trim().max(120).optional(),
  kind: z.enum(["music", "locucion"]).optional(),
  artworkUrl: z.string().trim().max(1500).optional(),
  durationSec: z.number().int().min(1).max(7200).optional(),
  position: z.number().int().min(0).max(10000).optional(),
  active: z.boolean().optional(),
});

const patchScheduleSchema = z.object({
  action: z.literal("schedule"),
  locucionEvery: z.number().int().min(0).max(50),
  resetEpoch: z.boolean().optional(),
});

const patchReorderSchema = z.object({
  action: z.literal("reorder"),
  orderedIds: z.array(z.string().regex(uidPattern)).min(1).max(500),
});

export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const [tracks, schedule] = await Promise.all([
    storeListStationTracks(),
    storeGetStationSchedule(),
  ]);
  const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
  const storage = storeGetAudioStorageConfig();
  const hasLiveStream = Boolean(
    typeof stationConfig.RADIO_STREAM_URL === "string" &&
      stationConfig.RADIO_STREAM_URL.trim(),
  );

  return json(
    {
      tracks,
      schedule,
      nowPlaying,
      storage,
      hasLiveStream,
    },
    200,
    privateHeaders,
  );
}

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  if (!sameOrigin(req)) return json({ error: "Origen no permitido." }, 403, privateHeaders);

  const raw = await req.json().catch(() => null);
  const parsed = createTrackSchema.safeParse(raw);
  if (!parsed.success) {
    return json(
      { error: "Revisa el título, URL y duración de la pista." },
      400,
      privateHeaders,
    );
  }

  const audioUrl = sanitizeAudioUrl(parsed.data.audioUrl);
  if (!audioUrl) {
    return json(
      { error: "La URL del audio debe ser HTTPS válida (o /audio/...)." },
      400,
      privateHeaders,
    );
  }
  const artworkUrl = parsed.data.artworkUrl
    ? sanitizeArtworkUrl(parsed.data.artworkUrl)
    : "";
  if (parsed.data.artworkUrl && !artworkUrl) {
    return json(
      { error: "La URL de carátula debe ser HTTPS válida." },
      400,
      privateHeaders,
    );
  }

  const track = await storeCreateStationTrack({
    title: parsed.data.title,
    artist:
      parsed.data.artist ||
      (parsed.data.kind === "locucion" ? "Cabina Cocoteo FM" : "Cocoteo FM"),
    kind: parsed.data.kind,
    audioUrl,
    storagePath: parsed.data.storagePath,
    artworkUrl,
    durationSec: parsed.data.durationSec,
    active: parsed.data.active,
  });

  const [tracks, schedule] = await Promise.all([
    storeListStationTracks(),
    storeGetStationSchedule(),
  ]);
  const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());

  return json({ track, tracks, schedule, nowPlaying }, 201, privateHeaders);
}

export async function PATCH(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  if (!sameOrigin(req)) return json({ error: "Origen no permitido." }, 403, privateHeaders);

  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!raw) return json({ error: "Cuerpo inválido." }, 400, privateHeaders);

  if (raw.action === "schedule") {
    const parsed = patchScheduleSchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: "Configuración de locución inválida." }, 400, privateHeaders);
    }
    const schedule = await storeUpdateStationSchedule({
      locucionEvery: parsed.data.locucionEvery,
      resetEpoch: parsed.data.resetEpoch,
    });
    const tracks = await storeListStationTracks();
    const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
    return json({ tracks, schedule, nowPlaying }, 200, privateHeaders);
  }

  if (raw.action === "reorder") {
    const parsed = patchReorderSchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: "Orden de pistas inválido." }, 400, privateHeaders);
    }
    await storeReorderStationTracks(parsed.data.orderedIds);
    const [tracks, schedule] = await Promise.all([
      storeListStationTracks(),
      storeGetStationSchedule(),
    ]);
    const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
    return json({ tracks, schedule, nowPlaying }, 200, privateHeaders);
  }

  const parsed = patchTrackSchema.safeParse(raw);
  if (!parsed.success) {
    return json({ error: "Datos de actualización inválidos." }, 400, privateHeaders);
  }

  let artworkUrl = parsed.data.artworkUrl;
  if (typeof artworkUrl === "string" && artworkUrl !== "") {
    const clean = sanitizeArtworkUrl(artworkUrl);
    if (!clean) {
      return json({ error: "URL de carátula inválida." }, 400, privateHeaders);
    }
    artworkUrl = clean;
  }

  const updated = await storeUpdateStationTrack(parsed.data.id, {
    title: parsed.data.title,
    artist: parsed.data.artist,
    kind: parsed.data.kind,
    artworkUrl,
    durationSec: parsed.data.durationSec,
    position: parsed.data.position,
    active: parsed.data.active,
  });
  if (!updated) return json({ error: "Pista no encontrada." }, 404, privateHeaders);

  const [tracks, schedule] = await Promise.all([
    storeListStationTracks(),
    storeGetStationSchedule(),
  ]);
  const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
  return json({ track: updated, tracks, schedule, nowPlaying }, 200, privateHeaders);
}

export async function DELETE(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;
  if (!sameOrigin(req)) return json({ error: "Origen no permitido." }, 403, privateHeaders);

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!uidPattern.test(id)) {
    return json({ error: "ID de pista inválido." }, 400, privateHeaders);
  }

  const removed = await storeDeleteStationTrack(id);
  if (!removed) return json({ error: "Pista no encontrada." }, 404, privateHeaders);

  const [tracks, schedule] = await Promise.all([
    storeListStationTracks(),
    storeGetStationSchedule(),
  ]);
  const nowPlaying = computeNowPlaying(tracks, schedule, Date.now());
  return json({ ok: true, tracks, schedule, nowPlaying }, 200, privateHeaders);
}
