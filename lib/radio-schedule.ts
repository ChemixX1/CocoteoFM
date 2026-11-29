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
  displaySong: { title: string; artist: string } | null;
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
  intro: StationTrackPreview | null;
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

/**
 * Selects the short (~4-5s) station ID voiceover from `station_tracks` to greet
 * listeners when tuning into the live broadcast before crossfading into live audio.
 */
export function pickIntroLocucion(tracks: StationTrack[]): StationTrackPreview | null {
  const candidates = sortTracks(
    tracks.filter(
      (t) =>
        t.active &&
        t.kind === "locucion" &&
        Number.isFinite(t.duration_sec) &&
        t.duration_sec > 0 &&
        Boolean(sanitizeAudioUrl(t.audio_url)),
    ),
  );
  if (!candidates.length) return null;

  const shortDrops = candidates.filter(
    (t) => t.duration_sec >= 2 && t.duration_sec <= 7,
  );
  const pool = shortDrops.length > 0 ? shortDrops : candidates;
  const best = [...pool].sort((a, b) => {
    const da = Math.abs(a.duration_sec - 4.5);
    const db = Math.abs(b.duration_sec - 4.5);
    if (da !== db) return da - db;
    return a.duration_sec - b.duration_sec;
  })[0];

  return best ? toPreview(best) : null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlaceSeeded<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function shuffleWithCooldown(pool: StationTrack[], rand: () => number): StationTrack[] {
  if (pool.length <= 1) return pool;
  const uniqueIds = new Set(pool.map((t) => t.id)).size;
  const minGap = uniqueIds >= 3 ? 2 : uniqueIds === 2 ? 1 : 0;
  const remaining = shuffleInPlaceSeeded([...pool], rand);
  if (minGap === 0) return remaining;

  const out: StationTrack[] = [];
  while (remaining.length > 0) {
    const recentIds = new Set(out.slice(-minGap).map((t) => t.id));
    let idx = remaining.findIndex((t) => !recentIds.has(t.id));
    if (idx < 0) idx = 0;
    const [picked] = remaining.splice(idx, 1);
    out.push(picked);
  }
  return out;
}

/**
 * Permutes music slots among music positions and locución slots among locución
 * positions for a given cycle index so the 24/7 station Auto-DJ plays in random
 * order every cycle (enforcing >=2 cooldown gap) while keeping totalDurationMs invariant.
 */
function buildShuffledCycleSlots(baseSlots: StationTrack[], cycleIndex: number): StationTrack[] {
  if (baseSlots.length <= 2) return baseSlots;
  const seed = ((Math.trunc(cycleIndex) * 2654435761) ^ 0x9e3779b9) >>> 0;
  const rand = mulberry32(seed);
  const musicPool = shuffleWithCooldown(
    baseSlots.filter((s) => s.kind === "music"),
    rand,
  );
  const locPool = shuffleWithCooldown(
    baseSlots.filter((s) => s.kind === "locucion"),
    rand,
  );
  let m = 0;
  let l = 0;
  return baseSlots.map((slot) =>
    slot.kind === "locucion" ? locPool[l++] : musicPool[m++],
  );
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
  const baseSlots = buildRotationSlots(active, schedule.locucion_every);
  if (!baseSlots.length) return null;

  const totalDurationMs = baseSlots.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.duration_sec)) * 1000,
    0,
  );
  if (totalDurationMs <= 0) return null;

  const epochMs = Number.isFinite(schedule.epoch_ms) && schedule.epoch_ms > 0
    ? schedule.epoch_ms
    : 1795700000000;
  const rawDeltaMs = nowMs - epochMs;
  const cycleIndex = Math.floor(rawDeltaMs / totalDurationMs);
  const elapsedMs =
    ((rawDeltaMs % totalDurationMs) + totalDurationMs) % totalDurationMs;

  const slots = buildShuffledCycleSlots(baseSlots, cycleIndex);
  const nextCycleSlots =
    slots.length > 1 ? buildShuffledCycleSlots(baseSlots, cycleIndex + 1) : slots;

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
  // Each scheduled voice break follows a music block unless the library contains only speech.
  const previous = slots[currentIndex - 1];
  const song = current.kind === "music" ? current
    : previous?.kind === "music" ? toPreview(previous) : null;
  const nextTrack =
    slots.length > 1
      ? toPreview(
          currentIndex + 1 < slots.length
            ? slots[currentIndex + 1]
            : nextCycleSlots[0],
        )
      : current;
  const remainingMs = Math.max(250, slotDurationMs - offsetMs);
  const intro = pickIntroLocucion(active);

  return {
    mode: "playlist",
    displaySong: song ? { title: song.title, artist: song.artist } : null,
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
    intro,
    totalMusic,
    totalLocuciones,
    locucionEvery: Math.max(0, Math.trunc(schedule.locucion_every)),
    totalCycleSec: Math.round(totalDurationMs / 1000),
  };
}

function placeAfter(
  list: StationTrack[],
  target: StationTrack,
  afterId: string | undefined,
): StationTrack[] {
  const rest = list.filter((t) => t.id !== target.id);
  if (!afterId) return [target, ...rest];
  const idx = rest.findIndex((t) => t.id === afterId);
  if (idx < 0) return [target, ...rest];
  const next = [...rest];
  next.splice(idx + 1, 0, target);
  return next;
}

function rotateToIndex(
  list: StationTrack[],
  itemId: string,
  desiredIndex: number,
): StationTrack[] {
  if (list.length <= 1) return list;
  const currentIdx = list.findIndex((t) => t.id === itemId);
  if (currentIdx < 0) return list;
  const targetIdx = ((desiredIndex % list.length) + list.length) % list.length;
  const shift = (currentIdx - targetIdx + list.length) % list.length;
  if (shift === 0) return list;
  return [...list.slice(shift), ...list.slice(0, shift)];
}

/**
 * Reorders the target track right after the currently playing track and adjusts
 * `epochMs` so playback continues seamlessly at the same offset while `next`
 * becomes `nextTrackId`.
 */
export function computeNextTrackSchedule(
  tracks: StationTrack[],
  schedule: StationSchedule,
  nextTrackId: string,
  nowMs = Date.now(),
): {
  orderedMusicIds: string[];
  orderedLocucionIds: string[];
  epochMs: number;
} | null {
  const active = tracks.filter(
    (t) =>
      t.active &&
      Number.isFinite(t.duration_sec) &&
      t.duration_sec > 0 &&
      Boolean(sanitizeAudioUrl(t.audio_url)),
  );
  const target = active.find((t) => t.id === nextTrackId);
  if (!target) return null;

  const current = computeNowPlaying(tracks, schedule, nowMs);
  const currentId = current?.trackId;
  const offsetMs = current ? Math.round(current.offsetSec * 1000) : 0;
  const every = Math.max(0, Math.min(50, Math.trunc(schedule.locucion_every)));

  let music = sortTracks(active.filter((t) => t.kind === "music"));
  let locuciones = sortTracks(active.filter((t) => t.kind === "locucion"));

  if (target.kind === "music") {
    if (current?.kind === "music" && currentId && currentId !== target.id) {
      music = placeAfter(music, target, currentId);
      if (every >= 2 && locuciones.length > 0 && music.length > 1) {
        const curIdx = music.findIndex((t) => t.id === currentId);
        if (curIdx >= 0 && (curIdx + 1) % every === 0) {
          music = rotateToIndex(music, currentId, 0);
        }
      }
    } else if (current?.kind === "locucion" && currentId && every >= 1) {
      locuciones = rotateToIndex(locuciones, currentId, 0);
      music = rotateToIndex(music, target.id, every % Math.max(1, music.length));
    } else {
      music = placeAfter(music, target, undefined);
    }
  } else {
    if (current?.kind === "music" && currentId && every >= 1 && music.length > 0) {
      locuciones = rotateToIndex(locuciones, target.id, 0);
      music = rotateToIndex(music, currentId, (every - 1) % music.length);
    } else {
      locuciones = placeAfter(
        locuciones,
        target,
        current?.kind === "locucion" && currentId !== target.id ? currentId : undefined,
      );
    }
  }

  const reorderedTracks = [...music, ...locuciones];
  const slots = buildRotationSlots(reorderedTracks, schedule.locucion_every);
  if (!slots.length) return null;

  let chosenIndex = -1;
  if (currentId) {
    chosenIndex = slots.findIndex(
      (slot, i) =>
        slot.id === currentId &&
        slots[(i + 1) % slots.length]?.id === target.id,
    );
    if (chosenIndex < 0) {
      chosenIndex = slots.findIndex((slot) => slot.id === currentId);
    }
  }
  if (chosenIndex < 0) {
    const targetIdx = slots.findIndex((slot) => slot.id === target.id);
    chosenIndex = targetIdx >= 0 ? (targetIdx - 1 + slots.length) % slots.length : 0;
  }

  let cursorMs = 0;
  for (let i = 0; i < chosenIndex; i++) {
    cursorMs += Math.max(1, Math.round(slots[i].duration_sec)) * 1000;
  }

  const slotDurationMs = Math.max(1, Math.round(slots[chosenIndex].duration_sec)) * 1000;
  const clampedOffsetMs = Math.max(0, Math.min(slotDurationMs - 250, offsetMs));
  const epochMs = Math.max(1, nowMs - (cursorMs + clampedOffsetMs));

  return {
    orderedMusicIds: music.map((t) => t.id),
    orderedLocucionIds: locuciones.map((t) => t.id),
    epochMs,
  };
}
