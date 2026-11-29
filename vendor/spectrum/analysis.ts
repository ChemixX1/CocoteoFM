import type { Palette } from "./dsp/color";

// The fields consumed by BarsVisualizer from PSCactux/audio-visualizer.
// Upstream revision ccafda9774f913a305788ad27e6ab84721da1036 (MIT).
export interface AudioFrame {
  bands: Float32Array;
  beatPulse: number;
  palette: Palette;
  dt: number;
}
