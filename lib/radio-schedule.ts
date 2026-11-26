export type TrackKind = "music" | "locucion";

export type StationTrack = {
  id: string;
  title: string;
  artist: string;
  kind: TrackKind;
  audio_url: string;
  storage_path: string;
  artwork_url: string;
  duration_sec: number;
  position: number;
  active: boolean;
  created_at: number;
};

export type StationSchedule = {
  station: string;
  locucion_every: number;
  epoch_ms: number;
  updated_at: number;
};

export type StationTrackPreview = {
  trackId: string;
  kind: TrackKind;
  title: string;
  artist: string;
  artwork: string;
  stream: string;
  durationSec: number;
};

export type StationPlaylistNowPlaying = {
  mode: "playlist";
  stream: string;
  trackId: string;
  kind: TrackKind;
  title: string;
  artist: string;
  artwork: string;
  durationSec: number;
  offsetSec: number;
  remainingSec: number;
  serverNowMs: number;
  endsAtMs: number;
  next: StationTrackPreview | null;
  totalMusic: number;
  totalLocuciones: number;
  locucionEvery: number;
  totalCycleSec: number;
};

export function sanitizeAudioUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/audio/") && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}

export function sanitizeArtworkUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/art/") && !trimmed.includes("..")) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch {
    return "";
  }
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  if (!a || !b) return Math.max(a, b, 1);
  return Math.round((a / gcd(a, b)) * b);
}

function sortTracks(tracks: StationTrack[]): StationTrack[] {
  return [...tracks].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    if (a.created_at !== b.created_at) return a.created_at - b.created_at;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Builds the deterministic station rotation interleaving music tracks and
 * locucion (voiceover) breaks every `locucionEvery` songs.
 */
export function buildRotationSlots(
  tracks: StationTrack[],
  locucionEvery: number,
): StationTrack[] {
  const active = tracks.filter(
    (t) =>
      t.active &&
      Number.isFinite(t.duration_sec) &&
      t.duration_sec > 0 &&
      Boolean(sanitizeAudioUrl(t.audio_url)),
  );
  if (!active.length) return [];

  const music = sortTracks(active.filter((t) => t.kind === "music"));
  const locuciones = sortTracks(active.filter((t) => t.kind === "locucion"));
  const every = Math.max(0, Math.min(50, Math.trunc(locucionEvery)));

  if (!music.length) return locuciones;
  if (!locuciones.length || every === 0) return music;

  const M = music.length;
  const L = locuciones.length;
  const blocksToAlignMusic = Math.max(1, Math.round(M / gcd(M, every)));
  const idealBlocks = lcm(blocksToAlignMusic, L);
  const maxBlocks = Math.max(1, Math.floor(240 / (every + 1)));
  const totalBlocks =
    idealBlocks <= maxBlocks
      ? idealBlocks
      : Math.max(1, Math.ceil(M / every));

  const slots: StationTrack[] = [];
  let mIdx = 0;
  let lIdx = 0;
  for (let block = 0; block < totalBlocks; block++) {
    for (let k = 0; k < every; k++) {
      slots.push(music[mIdx % M]);
      mIdx++;
    }
    slots.push(locuciones[lIdx % L]);
    lIdx++;
  }
  return slots;
}

function toPreview(track: StationTrack): StationTrackPreview {
  return {
    trackId: track.id,
    kind: track.kind,
    title: track.title,
    artist:
      track.artist ||
      (track.kind === "locucion" ? "Cabina Cocoteo FM" : "Cocoteo FM"),
    artwork: sanitizeArtworkUrl(track.artwork_url),
    stream: sanitizeAudioUrl(track.audio_url),
    durationSec: Math.max(1, Math.round(track.duration_sec)),
  };
}

export function computeNowPlaying(
  tracks: StationTrack[],
  schedule: StationSchedule,
  nowMs = Date.now(),
): StationPlaylistNowPlaying | null {
  const active = tracks.filter(
    (t) => t.active && t.duration_sec > 0 && Boolean(sanitizeAudioUrl(t.audio_url)),
  );
  const totalMusic = active.filter((t) => t.kind === "music").length;
  const totalLocuciones = active.filter((t) => t.kind === "locucion").length;
  const slots = buildRotationSlots(active, schedule.locucion_every);
  if (!slots.length) return null;

  const totalDurationMs = slots.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.duration_sec)) * 1000,
    0,
  );
  if (totalDurationMs <= 0) return null;

  const epochMs = Number.isFinite(schedule.epoch_ms) && schedule.epoch_ms > 0
    ? schedule.epoch_ms
    : 1795700000000;
  const elapsedMs =
    (((nowMs - epochMs) % totalDurationMs) + totalDurationMs) % totalDurationMs;

  let cursorMs = 0;
  let currentIndex = 0;
  let offsetMs = 0;
  let slotDurationMs = Math.max(1, Math.round(slots[0].duration_sec)) * 1000;

  for (let i = 0; i < slots.length; i++) {
    const durMs = Math.max(1, Math.round(slots[i].duration_sec)) * 1000;
    if (elapsedMs < cursorMs + durMs || i === slots.length - 1) {
      currentIndex = i;
      slotDurationMs = durMs;
      offsetMs = Math.max(0, Math.min(durMs - 100, elapsedMs - cursorMs));
      break;
    }
    cursorMs += durMs;
  }

  const current = toPreview(slots[currentIndex]);
  const nextTrack =
    slots.length > 1
      ? toPreview(slots[(currentIndex + 1) % slots.length])
      : current;
  const remainingMs = Math.max(250, slotDurationMs - offsetMs);

  return {
    mode: "playlist",
    stream: current.stream,
    trackId: current.trackId,
    kind: current.kind,
    title: current.title,
    artist: current.artist,
    artwork: current.artwork,
    durationSec: current.durationSec,
    offsetSec: Number((offsetMs / 1000).toFixed(2)),
    remainingSec: Number((remainingMs / 1000).toFixed(2)),
    serverNowMs: nowMs,
    endsAtMs: nowMs + remainingMs,
    next: nextTrack,
    totalMusic,
    totalLocuciones,
    locucionEvery: Math.max(0, Math.trunc(schedule.locucion_every)),
    totalCycleSec: Math.round(totalDurationMs / 1000),
  };
}
