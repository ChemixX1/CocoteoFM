/**
 * Precision acoustic boundary detection guided by both the waveform peak
 * lines (`peaks`, 0..1) and 50ms RMS energy windows over the decoded PCM.
 *
 * Identifies:
 *  - `soundStart`: exact timestamp where audible signal begins (trimming dead intro silence).
 *  - `soundEnd`: exact timestamp where real musical/vocal energy ends (trimming long
 *    silent tails or near-silent fade-out padding so Auto-DJ enters right on time).
 */
export interface SoundBounds {
  soundStart: number
  soundEnd: number
}

export function detectSoundBounds(
  buffer: AudioBuffer,
  peaks: Float32Array,
  isLocucion = false
): SoundBounds {
  const duration = buffer.duration
  if (!Number.isFinite(duration) || duration <= 1.2) {
    return { soundStart: 0, soundEnd: Math.max(0, duration) }
  }

  const sr = buffer.sampleRate
  const winSec = 0.05 // 50ms precision windows
  const winSamples = Math.max(128, Math.floor(sr * winSec))
  const numWins = Math.floor(buffer.length / winSamples)
  if (numWins < 8) {
    return { soundStart: 0, soundEnd: duration }
  }

  const ch0 = buffer.getChannelData(0)
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0
  const rms = new Float32Array(numWins)
  const activeRms: number[] = []
  const stride = 4

  for (let w = 0; w < numWins; w++) {
    const base = w * winSamples
    let sum = 0
    let count = 0
    for (let i = 0; i < winSamples; i += stride) {
      const s = (ch0[base + i] + ch1[base + i]) * 0.5
      sum += s * s
      count++
    }
    const val = count > 0 ? Math.sqrt(sum / count) : 0
    rms[w] = val
    if (val > 1e-4) activeRms.push(val)
  }

  if (activeRms.length === 0) {
    return { soundStart: 0, soundEnd: duration }
  }

  activeRms.sort((a, b) => a - b)
  const refRms = activeRms[Math.floor(activeRms.length * 0.85)] || 0.1

  // 1. Detect soundStart (first sustained audible onset)
  const startRmsThresh = Math.max(0.0035, refRms * 0.055)
  let firstWin = 0
  for (let w = 0; w < numWins - 1; w++) {
    if (rms[w] >= startRmsThresh && rms[w + 1] >= startRmsThresh * 0.8) {
      firstWin = w
      break
    }
  }
  const maxTrimStart = Math.min(15, duration * 0.25)
  const rawStart = Math.max(0, firstWin * winSec - 0.04)
  const soundStart = Math.min(rawStart, maxTrimStart)

  // 2. Detect soundEnd from 50ms RMS envelope + visual waveform lines (`peaks`)
  // Music uses a firmer threshold (~12% of reference loudness) so long weak fade-outs
  // and silent MP3 tails don't leave dead air; locuciones keep quiet final syllables intact.
  const endRmsThresh = isLocucion
    ? Math.max(0.0035, refRms * 0.065)
    : Math.max(0.0075, refRms * 0.125)

  let lastWin = numWins - 1
  for (let w = numWins - 1; w >= 2; w--) {
    const hits =
      (rms[w] >= endRmsThresh ? 1 : 0) +
      (rms[w - 1] >= endRmsThresh ? 1 : 0) +
      (rms[w - 2] >= endRmsThresh ? 1 : 0)
    if (hits >= 2) {
      lastWin = w
      break
    }
  }
  const rmsEndSec = Math.min(duration, (lastWin + 1) * winSec + (isLocucion ? 0.18 : 0.12))

  // Cross-check with normalized waveform lines (`peaks` in 0..1)
  let peakEndSec = duration
  if (peaks.length >= 16) {
    const nonZeroPeaks: number[] = []
    for (let i = 0; i < peaks.length; i++) {
      if (peaks[i] > 0.005) nonZeroPeaks.push(peaks[i])
    }
    nonZeroPeaks.sort((a, b) => a - b)
    const refPeak = nonZeroPeaks[Math.floor(nonZeroPeaks.length * 0.85)] || 0.5
    const peakThresh = isLocucion
      ? Math.max(0.035, refPeak * 0.075)
      : Math.max(0.065, refPeak * 0.13)

    let lastBucket = peaks.length - 1
    for (let b = peaks.length - 1; b >= 2; b--) {
      const hits =
        (peaks[b] >= peakThresh ? 1 : 0) +
        (peaks[b - 1] >= peakThresh ? 1 : 0) +
        (peaks[b - 2] >= peakThresh ? 1 : 0)
      if (hits >= 2) {
        lastBucket = b
        break
      }
    }
    peakEndSec = Math.min(
      duration,
      ((lastBucket + 1) / peaks.length) * duration + (isLocucion ? 0.18 : 0.12)
    )
  }

  const minAllowedEnd = Math.max(soundStart + 0.8, duration * 0.4)
  const soundEnd = Math.min(duration, Math.max(minAllowedEnd, Math.min(rmsEndSec, peakEndSec)))

  return {
    soundStart: Math.round(soundStart * 100) / 100,
    soundEnd: Math.round(soundEnd * 100) / 100,
  }
}
