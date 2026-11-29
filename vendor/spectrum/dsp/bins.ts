/** A contiguous range of FFT bins, [start, end). */
export interface Band {
  start: number;
  end: number;
  /** Lower edge of the band in Hz. */
  fLow: number;
  /** Upper edge of the band in Hz. */
  fHigh: number;
}

export interface LogBandOptions {
  /** Number of FFT bins (fftSize / 2). */
  binCount: number;
  sampleRate: number;
  bandCount: number;
  fMin?: number;
  fMax?: number;
}

/**
 * Splits the linear FFT bins into `bandCount` bands whose edges are spaced
 * logarithmically between fMin and fMax, which matches how we hear pitch.
 * Low bands that would be narrower than one bin are widened to one bin, and
 * the following edges are pushed up so bands never overlap or go empty.
 */
export function makeLogBands(opts: LogBandOptions): Band[] {
  const { binCount, sampleRate, bandCount } = opts;
  const nyquist = sampleRate / 2;
  const binHz = nyquist / binCount;
  const fMin = Math.max(opts.fMin ?? 30, binHz);
  const fMax = Math.min(opts.fMax ?? 16000, nyquist);
  const ratio = fMax / fMin;

  const bands: Band[] = [];
  let start = Math.floor(fMin / binHz);
  for (let i = 0; i < bandCount; i++) {
    const fHigh = fMin * Math.pow(ratio, (i + 1) / bandCount);
    // Leave at least one bin for each remaining band.
    const maxEnd = binCount - (bandCount - i - 1);
    let end = Math.min(Math.round(fHigh / binHz), maxEnd);
    if (end <= start) end = start + 1;
    bands.push({ start, end, fLow: start * binHz, fHigh: end * binHz });
    start = end;
  }
  return bands;
}

/**
 * Reduces a spectrum (any numeric array, e.g. the Uint8Array from
 * AnalyserNode.getByteFrequencyData) to one value per band.
 * Uses the max of each band, which keeps narrow peaks visible in wide
 * high-frequency bands. Values are divided by `scale` (255 for byte data).
 */
export function reduceBands(
  spectrum: ArrayLike<number>,
  bands: Band[],
  out: Float32Array,
  scale = 255,
): Float32Array {
  for (let i = 0; i < bands.length; i++) {
    const { start, end } = bands[i];
    let max = 0;
    for (let b = start; b < end; b++) {
      const v = spectrum[b];
      if (v > max) max = v;
    }
    out[i] = max / scale;
  }
  return out;
}

/** Index of the band containing frequency `hz`, or -1 if outside all bands. */
export function bandIndexForFrequency(bands: Band[], hz: number): number {
  for (let i = 0; i < bands.length; i++) {
    if (hz >= bands[i].fLow && hz < bands[i].fHigh) return i;
  }
  return -1;
}

/** Mean of spectrum values between two frequencies, normalized by `scale`. */
export function rangeEnergy(
  spectrum: ArrayLike<number>,
  sampleRate: number,
  fLow: number,
  fHigh: number,
  scale = 255,
): number {
  const binHz = sampleRate / 2 / spectrum.length;
  const start = Math.max(0, Math.floor(fLow / binHz));
  const end = Math.min(spectrum.length, Math.max(start + 1, Math.ceil(fHigh / binHz)));
  let sum = 0;
  for (let b = start; b < end; b++) sum += spectrum[b];
  return sum / (end - start) / scale;
}
