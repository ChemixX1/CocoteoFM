/**
 * Pre-mixer acoustic energy analysis over decoded PCM buffers.
 * Because this inspects the raw AudioBuffer rather than post-fader nodes,
 * Auto-DJ fader moves, EQ cuts, filter sweeps, and voiceover ducking
 * never create false silence triggers.
 */
export interface EnergyProfile {
  step: number
  rms: Float32Array
  reference: number
  peak: number
}

const profiles = new WeakMap<AudioBuffer, EnergyProfile>()

export function linearToDb(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 1e-6) return -120
  return 20 * Math.log10(ratio)
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20)
}

export function getEnergyProfile(buffer: AudioBuffer): EnergyProfile {
  const cached = profiles.get(buffer)
  if (cached) return cached
  const step = 0.1
  const size = Math.max(1, Math.round(buffer.sampleRate * step))
  const rms = new Float32Array(Math.ceil(buffer.length / size))
  const channels = Array.from(
    { length: Math.min(2, buffer.numberOfChannels) },
    (_, c) => buffer.getChannelData(c)
  )
  for (let w = 0; w < rms.length; w++) {
    let energy = 0
    let count = 0
    const end = Math.min(buffer.length, (w + 1) * size)
    // Bound work on long decoded files; never sum channels before squaring.
    for (let i = w * size; i < end; i += 8) {
      for (const channel of channels) {
        const s = channel[i]
        energy += s * s
        count++
      }
    }
    rms[w] = count ? Math.sqrt(energy / count) : 0
  }
  const active = Array.from(rms)
    .filter((value) => value > 1e-5)
    .sort((a, b) => a - b)
  const reference = active[Math.floor(active.length * 0.75)] ?? 0
  const peak = active[Math.floor(active.length * 0.95)] ?? reference
  const result: EnergyProfile = { step, rms, reference, peak }
  profiles.set(buffer, result)
  return result
}

/** RMS across a continuous source-time window, including quiet gaps. */
export function energyBetween(profile: EnergyProfile, start: number, end: number): number {
  const from = Math.max(0, Math.floor(start / profile.step))
  const to = Math.min(profile.rms.length, Math.max(from + 1, Math.ceil(end / profile.step)))
  let energy = 0
  for (let i = from; i < to; i++) energy += profile.rms[i] ** 2
  return to > from ? Math.sqrt(energy / (to - from)) : 0
}

/** Window energy in dB relative to the track's 75th-percentile reference level. */
export function relativeEnergyDb(profile: EnergyProfile, start: number, end: number): number {
  const ref = Math.max(profile.reference, 1e-4)
  const win = energyBetween(profile, start, end)
  return linearToDb(win / ref)
}

/** A sustained quiet window, not a claim that the section has no vocals. */
export function isQuietWindow(
  profile: EnergyProfile,
  start: number,
  seconds: number,
  threshold: number
): boolean {
  if (start < 0 || start + seconds > profile.rms.length * profile.step) return false
  const from = Math.floor(start / profile.step)
  const to = Math.ceil((start + seconds) / profile.step)
  for (let i = from; i < to; i++) {
    if (profile.rms[i] > threshold) return false
  }
  return true
}

/**
 * Detects where full musical body ends and low-energy filler / long fade-out
 * tail begins (`fillerThresholdDb` below track reference), so Auto-DJ starts
 * mixing the incoming track before the energy drops.
 */
export function findMixOutPoint(
  profile: EnergyProfile,
  opts: {
    duration: number
    soundStart: number
    soundEnd: number
    fillerThresholdDb: number
    minHoldSec?: number
  }
): number {
  const effectiveEnd =
    opts.soundEnd > 0 ? Math.min(opts.duration, opts.soundEnd) : opts.duration
  const span = effectiveEnd - opts.soundStart
  if (span < 16 || profile.reference <= 1e-4 || profile.rms.length < 20) {
    return effectiveEnd
  }

  const threshLinear = profile.reference * dbToLinear(opts.fillerThresholdDb)
  const minMixOut = Math.max(opts.soundStart + 12, opts.duration * 0.52)
  const minIdx = Math.min(
    profile.rms.length - 1,
    Math.max(0, Math.floor(minMixOut / profile.step))
  )
  const maxIdx = Math.min(
    profile.rms.length - 1,
    Math.max(minIdx, Math.ceil(effectiveEnd / profile.step) - 1)
  )

  // Walk backward from soundEnd to find the last sustained body above filler threshold.
  let lastBodyIdx = maxIdx
  const win = 4 // 400ms smoothing check
  for (let i = maxIdx; i >= minIdx + win; i--) {
    let hits = 0
    for (let k = 0; k < win; k++) {
      if (profile.rms[i - k] >= threshLinear) hits++
    }
    if (hits >= 3) {
      lastBodyIdx = i
      break
    }
  }

  const bodyEndSec = Math.min(effectiveEnd, (lastBodyIdx + 1) * profile.step + 0.35)
  const tailSec = effectiveEnd - bodyEndSec
  const minHold = opts.minHoldSec ?? 1.6
  if (tailSec >= minHold) {
    return Math.max(minMixOut, Math.round(bodyEndSec * 100) / 100)
  }
  return effectiveEnd
}

/**
 * Finds a balanced mid-song groove pocket (avoiding dead silence and avoiding
 * peak chorus clipping) to drop a short station voiceover ("locución de centro").
 */
export function findCenterDropTime(
  profile: EnergyProfile,
  opts: {
    duration: number
    soundStart: number
    soundEnd: number
    voiceDuration: number
    gridFirstBar?: number | null
    barSec?: number | null
  }
): number | null {
  const effectiveEnd =
    opts.soundEnd > 0 ? Math.min(opts.duration, opts.soundEnd) : opts.duration
  const span = effectiveEnd - opts.soundStart
  const voiceDur = Math.min(12, Math.max(2, opts.voiceDuration))
  if (span < 48 || profile.reference <= 1e-4) return null

  const earliest = opts.soundStart + Math.max(14, span * 0.3)
  const latest = effectiveEnd - Math.max(18, span * 0.28) - voiceDur
  if (latest <= earliest + 2) return null

  const stepSec =
    opts.barSec && opts.barSec >= 1.2 && opts.barSec <= 5 ? opts.barSec : 1.5
  let firstCandidate = earliest
  if (
    typeof opts.gridFirstBar === "number" &&
    opts.barSec &&
    opts.barSec > 0
  ) {
    const k = Math.ceil((earliest - opts.gridFirstBar) / opts.barSec)
    firstCandidate = opts.gridFirstBar + k * opts.barSec
  }

  let bestTime: number | null = null
  let bestScore = -Infinity
  const centerTarget = (earliest + latest) * 0.5

  for (let t = firstCandidate; t <= latest; t += stepSec) {
    const db = relativeEnergyDb(profile, t, t + voiceDur)
    // Skip dead-air holes where ducked music would disappear completely
    if (db < -22) continue

    // Compute local energy steadiness across 1s sub-slices
    const slices = Math.max(2, Math.floor(voiceDur))
    const sliceLen = voiceDur / slices
    let variance = 0
    for (let s = 0; s < slices; s++) {
      const subDb = relativeEnergyDb(
        profile,
        t + s * sliceLen,
        t + (s + 1) * sliceLen
      )
      variance += (subDb - db) ** 2
    }
    variance /= slices

    // Ideal pocket: steady groove around -5.5 dB below peak chorus, near track center
    const levelPenalty = Math.abs(db - -4.5) * 0.85
    const variancePenalty = Math.sqrt(variance) * 0.65
    const centerBias =
      (Math.abs(t - centerTarget) / Math.max(1, latest - earliest)) * 2.2
    const score = -(levelPenalty + variancePenalty + centerBias)
    if (score > bestScore) {
      bestScore = score
      bestTime = t
    }
  }

  return bestTime !== null ? Math.round(bestTime * 100) / 100 : null
}
