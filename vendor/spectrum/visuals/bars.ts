import type { AudioFrame } from '../analysis';
import { hsl } from '../dsp/color';
import type { Visualizer } from './types';

/** Classic spectrum analyser: log-frequency bars with falling peak caps and a reflection. */
export class BarsVisualizer implements Visualizer {
  readonly name = 'Spectrum';
  readonly kind = '2d';
  private w = 0;
  private h = 0;
  private dpr = 1;
  private peaks = new Float32Array(0);
  private peakVel = new Float32Array(0);

  constructor(private ctx: CanvasRenderingContext2D) {}

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
  }

  render(f: AudioFrame): void {
    const { ctx, w, h, dpr } = this;
    const n = f.bands.length;
    if (this.peaks.length !== n) {
      this.peaks = new Float32Array(n);
      this.peakVel = new Float32Array(n);
    }
    const { hue, accent } = f.palette;

    ctx.clearRect(0, 0, w, h);

    const pad = 24 * dpr;
    const floor = h * 0.72;
    const maxH = floor - pad * 2;
    const slot = (w - pad * 2) / n;
    const barW = Math.max(1, slot * 0.72);

    for (let i = 0; i < n; i++) {
      // A gentle curve keeps quiet bands visible and loud ones from saturating.
      const v = Math.pow(f.bands[i], 1.6);
      const bh = Math.max(2 * dpr, v * maxH);
      const x = pad + i * slot + (slot - barW) / 2;
      const t = i / n;
      const barHue = hue + t * 120;

      const grad = ctx.createLinearGradient(0, floor - bh, 0, floor);
      grad.addColorStop(0, hsl(barHue, 90, 65));
      grad.addColorStop(1, hsl(barHue, 90, 35));
      ctx.fillStyle = grad;
      ctx.fillRect(x, floor - bh, barW, bh);

      // Reflection.
      ctx.fillStyle = hsl(barHue, 80, 40, 0.18);
      ctx.fillRect(x, floor + 2 * dpr, barW, bh * 0.35);

      // Peak caps rise instantly and fall with gravity.
      if (v >= this.peaks[i]) {
        this.peaks[i] = v;
        this.peakVel[i] = 0;
      } else {
        this.peakVel[i] += f.dt * 1.2;
        this.peaks[i] = Math.max(0, this.peaks[i] - this.peakVel[i] * f.dt);
      }
      const py = floor - Math.max(2 * dpr, this.peaks[i] * maxH) - 4 * dpr;
      ctx.fillStyle = hsl(accent, 95, 75);
      ctx.fillRect(x, py, barW, 2.5 * dpr);
    }

    // Floor line flashes on beats.
    ctx.fillStyle = hsl(accent, 90, 60, 0.3 + f.beatPulse * 0.6);
    ctx.fillRect(pad, floor, w - pad * 2, 1.5 * dpr);
  }
}
