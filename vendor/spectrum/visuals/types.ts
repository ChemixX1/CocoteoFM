import type { AudioFrame } from '../analysis';

export interface Visualizer {
  readonly name: string;
  /** Which canvas the mode draws to. */
  readonly kind: '2d' | 'webgl';
  /** Called whenever the canvas changes size (in device pixels). */
  resize(width: number, height: number, dpr: number): void;
  render(frame: AudioFrame): void;
  /** Called when the mode becomes visible, e.g. to clear old trails. */
  activate?(): void;
}
