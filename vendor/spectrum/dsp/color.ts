/** Small helpers for the energy-driven color palette. */

export interface Palette {
  /** Base hue in degrees, 0..360. */
  hue: number;
  /** Secondary hue used for accents. */
  accent: number;
  /** 0..1 smoothed loudness that drove this palette. */
  energy: number;
}

/**
 * The palette slowly rotates over time and shifts towards warm colors
 * (magenta/orange) as the music gets louder. Quiet passages stay cool (blue/teal).
 */
export function paletteFor(energy: number, timeSec: number): Palette {
  const e = clamp01(energy);
  const drift = (timeSec * 6) % 360; // slow rotation, one turn per minute
  const hue = wrapHue(200 + drift - e * 150);
  return { hue, accent: wrapHue(hue + 150), energy: e };
}

export function hsl(h: number, s: number, l: number, a = 1): string {
  return `hsla(${h.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%, ${a.toFixed(3)})`;
}

export function wrapHue(h: number): number {
  return ((h % 360) + 360) % 360;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Exponential smoothing that is independent of the frame rate. */
export function smoothTowards(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
