import { useEffect, useRef, type RefObject } from "react";

import { BarsVisualizer } from "@/vendor/spectrum/visuals/bars";
import { makeLogBands, reduceBands, type Band } from "@/vendor/spectrum/dsp/bins";
import { paletteFor, smoothTowards } from "@/vendor/spectrum/dsp/color";

export function usePlayerVisuals(playing: boolean, analyser: RefObject<AnalyserNode | null>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rotor = useRef<HTMLDivElement>(null);
  const updatePlayback = useRef<(active: boolean) => void>(() => {});

  useEffect(() => {
    const surface = canvas.current;
    const disc = rotor.current;
    const pen = surface?.getContext("2d");
    if (!surface || !pen || !disc) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const spectrum = new BarsVisualizer(pen);
    const rotation = disc.animate(
      [{ transform: "rotate(0turn)" }, { transform: "rotate(1turn)" }],
      { duration: 14_000, iterations: Infinity },
    );
    rotation.pause();
    let frequencies = new Uint8Array(0);
    let bands: Band[] = [];
    let levels = new Float32Array(0);
    let width = 0, height = 0, last = 0, energy = 0;
    let active = false;
    let inView = false;
    let timer = 0;
    let frame = 0;

    function draw(now: number) {
      if (!pen || !width || !height) return;
      const animate = active && !motion.matches;
      const meter = analyser.current;
      const dt = Math.min(0.08, Math.max(0, (now - last) / 1000));
      last = now;
      if (active && meter) {
        if (frequencies.length !== meter.frequencyBinCount || bands.length !== levels.length) {
          frequencies = new Uint8Array(meter.frequencyBinCount);
          bands = makeLogBands({ binCount: frequencies.length, sampleRate: meter.context.sampleRate, bandCount: levels.length });
        }
        meter.getByteFrequencyData(frequencies);
        reduceBands(frequencies, bands, levels);
      } else {
        // A stationary preview makes the spectrum visible before the first play.
        for (let i = 0; i < levels.length; i++) {
          const x = i / levels.length;
          levels[i] = 0.26 + 0.34 * Math.abs(Math.sin(x * 11 + 0.8) * Math.cos(x * 19));
        }
      }
      const mean = levels.reduce((sum, value) => sum + value, 0) / levels.length;
      energy = smoothTowards(energy, mean, 4, dt);
      spectrum.render({
        bands: levels, palette: paletteFor(active ? energy * 1.6 : 0.72, animate ? now / 1000 : 0),
        beatPulse: active ? levels[0] : 0, dt,
      });
      if (animate) {
        // Yield between paints, including on displays refreshing at 90/120 Hz.
        timer = window.setTimeout(() => { frame = requestAnimationFrame(draw); }, 1000 / 24);
      }
    }

    function sync() {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (!inView || document.hidden) {
        rotation.pause();
        return;
      }
      if (motion.matches) rotation.pause();
      else rotation.play();
      frame = requestAnimationFrame(draw);
    }

    const resize = new ResizeObserver(([entry]) => {
      width = entry.contentRect.width;
      height = entry.contentRect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      surface.width = Math.round(width * dpr);
      surface.height = Math.round(height * dpr);
      // Crop upstream's 24px presentation margin so its floor spans the entire strip.
      const pad = 24 * dpr;
      pen.setTransform(1, 0, 0, 1, -pad, -2 * pad);
      spectrum.resize(surface.width + 2 * pad, surface.height + 2 * pad, dpr);
      levels = new Float32Array(Math.max(12, Math.min(96, Math.round(width / 7))));
      sync();
    });
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    resize.observe(surface);
    visibility.observe(surface);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    updatePlayback.current = (value: boolean) => {
      active = value;
      rotation.updatePlaybackRate(value ? 14 / 6 : 1);
      sync();
    };
    return () => {
      visibility.disconnect();
      resize.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      rotation.cancel();
      updatePlayback.current = () => {};
    };
  }, [analyser]);

  useEffect(() => { updatePlayback.current(playing); }, [playing]);
  return { canvas, rotor };
}
