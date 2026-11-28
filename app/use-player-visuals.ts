import { useEffect, useRef, type RefObject } from "react";

function idleBarLevel(ratio: number) {
  if (ratio < 0.06 || ratio > 0.94) return 0;
  const inner = (ratio - 0.06) / 0.88;
  const detail = 0.34 + 0.34 * Math.abs(Math.sin(inner * 22.4)) + 0.24 * Math.abs(Math.cos(inner * 41.2 + 0.7));
  return Math.sin(inner * Math.PI) ** 0.5 * detail * 0.62;
}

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
    const coarse = window.matchMedia("(pointer: coarse)");
    const rotation = disc.animate(
      [{ transform: "rotate(0turn)" }, { transform: "rotate(1turn)" }],
      { duration: 14_000, iterations: Infinity },
    );
    rotation.pause();
    const frequencies = new Uint8Array(256);
    const lowerFrequencies = frequencies.subarray(0, 128);
    let levels = new Float32Array(0);
    let bars: { idle: number; fade: number; bin: number }[] = [];
    let width = 0, height = 0, baseline = 0, maxBar = 0, offsetX = 0;
    let idleGradient: CanvasGradient, activeGradient: CanvasGradient;
    let active = false;
    let inView = false;
    let timer = 0;
    let frame = 0;

    function draw(now: number) {
      if (!pen || !width || !height) return;
      const animate = active && !motion.matches;
      let signal = false;
      if (animate && analyser.current) {
        analyser.current.getByteFrequencyData(frequencies);
        signal = lowerFrequencies.some(value => value > 2);
      }
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = active ? activeGradient : idleGradient;
      if (animate && coarse.matches) {
        pen.shadowBlur = 0;
      } else {
        pen.shadowColor = active ? "rgba(255, 104, 38, 0.65)" : "rgba(255, 104, 38, 0.25)";
        pen.shadowBlur = active ? 9 : 4;
      }
      pen.beginPath();
      for (let i = 0; i < bars.length; i++) {
        const { idle, fade, bin } = bars[i];
        let level = idle;
        if (animate && fade) {
          const energy = (frequencies[bin - 1] + frequencies[bin] * 2 + frequencies[bin + 1]) / 1020;
          const target = signal
            ? energy ** 0.86 * (0.48 + 0.52 * fade)
            : fade * (0.24 + 0.3 * Math.abs(Math.sin(now * 0.005 + i * 0.4)) + 0.2 * Math.abs(Math.cos(now * 0.0035 - i * 0.25)));
          level = levels[i] + (target - levels[i]) * (target > levels[i] ? 0.6 : 0.28);
        }
        levels[i] = level;
        const barHeight = Math.max(3, Math.round(3 + level * maxBar));
        pen.rect(offsetX + i * 6, baseline - barHeight, 3, barHeight);
      }
      pen.fill();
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
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      baseline = height - 4;
      maxBar = Math.max(20, baseline - 6);
      const slots = Math.max(1, Math.floor(width / 6));
      offsetX = Math.floor((width - slots * 6 + 3) / 2);
      levels = new Float32Array(slots);
      bars = Array.from({ length: slots }, (_, i) => {
        const ratio = slots > 1 ? i / (slots - 1) : 0.5;
        const inner = Math.max(0, Math.min(1, (ratio - 0.04) / 0.92));
        return {
          idle: idleBarLevel(ratio),
          fade: ratio > 0.04 && ratio < 0.96 ? Math.sin(inner * Math.PI) ** 0.58 : 0,
          bin: Math.floor(Math.abs(inner * 2 - 1) * 68) + 2,
        };
      });
      idleGradient = pen.createLinearGradient(0, baseline - maxBar, 0, baseline);
      idleGradient.addColorStop(0, "rgba(255, 198, 108, 0.58)");
      idleGradient.addColorStop(1, "rgba(255, 96, 38, 0.68)");
      activeGradient = pen.createLinearGradient(0, baseline - maxBar, 0, baseline);
      activeGradient.addColorStop(0, "#ffd470");
      activeGradient.addColorStop(0.45, "#ff822e");
      activeGradient.addColorStop(1, "#ff4d24");
      sync();
    });
    const visibility = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    resize.observe(surface);
    visibility.observe(disc.parentElement ?? disc);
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
