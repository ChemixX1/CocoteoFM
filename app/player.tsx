"use client";
import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import PulseHeart from "@/components/PulseHeart";
import { type Lang, translations } from "@/lib/i18n";

function idleBarLevel(ratio: number): number {
  if (ratio < 0.06 || ratio > 0.94) return 0;
  const inner = (ratio - 0.06) / 0.88;
  const edgeFade = Math.pow(Math.sin(inner * Math.PI), 0.5);
  const detail =
    0.34 +
    0.34 * Math.abs(Math.sin(inner * 22.4)) +
    0.24 * Math.abs(Math.cos(inner * 41.2 + 0.7));
  return Math.min(1, edgeFade * detail * 0.62);
}

export default function Player({
  onPlaying,
  lang,
}: {
  onPlaying: (v: boolean) => void;
  lang: Lang;
}) {
  const t = translations[lang].player;
  const [station, setStation] = useState({
    stream: "",
    artist: "",
    title: "",
    artwork: "",
  });
  const [sampleSelected, setSampleSelected] = useState(false);
  const sample = sampleSelected || !station.stream;
  const [playing, setPlaying] = useState(false),
    [waiting, setWaiting] = useState(false),
    [liked, setLiked] = useState(false),
    [likeCount, setLikeCount] = useState(1204),
    [errorKey, setErrorKey] = useState<"" | "connect" | "sample" | "streamLost">("");
  const likeTouched = useRef(false);
  const [volume, setVolume] = useState(75),
    [muted, setMuted] = useState(false);
  const audio = useRef<HTMLAudioElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    rotor = useRef<HTMLDivElement>(null),
    playingRef = useRef(false),
    smoothed = useRef<Float32Array>(new Float32Array(256));
  const context = useRef<AudioContext | null>(null),
    analyser = useRef<AnalyserNode | null>(null);

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const r = await fetch("/api/station", { cache: "no-store" });
        if (r.ok) {
          const info = (await r.json()) as typeof station;
          if (active) setStation(info);
        }
      } catch {
        /* Retry on the next refresh. */
      }
    }
    void refresh();
    const timer = setInterval(refresh, 20000);
    fetch("/api/station/like", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { count?: number; liked?: boolean } | null) => {
        if (!active || !data || likeTouched.current) return;
        if (typeof data.liked === "boolean") setLiked(data.liked);
        if (typeof data.count === "number") setLikeCount(data.count);
      })
      .catch(() => {});
    const raf = requestAnimationFrame(() => {
      const saved = localStorage.getItem("cocoteo.volume");
      if (saved !== null && Number.isFinite(+saved)) {
        setVolume(Math.min(100, Math.max(0, +saved)));
      }
      if (!likeTouched.current) {
        const savedLike = localStorage.getItem("cocoteo.liked");
        if (savedLike === "1") setLiked(true);
      }
    });
    return () => {
      active = false;
      cancelAnimationFrame(raf);
      clearInterval(timer);
      void context.current?.close();
    };
  }, []);

  useEffect(() => {
    if (audio.current) {
      audio.current.volume = volume / 100;
      audio.current.muted = muted;
      audio.current.loop = true;
    }
  }, [volume, muted]);

  useEffect(() => {
    playingRef.current = playing;
    onPlaying(playing);
  }, [playing, onPlaying]);

  useEffect(() => {
    const discRotor = rotor.current;
    if (!discRotor) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    let angle = 0;
    let speed = 360 / 14;
    let lastTime = performance.now();

    function spin(now: number) {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const targetSpeed = playingRef.current ? 60 : 360 / 14;
      speed += (targetSpeed - speed) * Math.min(1, dt * 6);
      angle = (angle + speed * dt) % 360;
      if (discRotor) discRotor.style.transform = `rotate(${angle.toFixed(2)}deg)`;
      frame = requestAnimationFrame(spin);
    }

    frame = requestAnimationFrame(spin);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const pen = surface.getContext("2d");
    if (!pen) return;
    let frame = 0;
    const buffer = new Uint8Array(256);

    function draw(now = 0) {
      if (!pen || !surface) return;
      const w = surface.clientWidth,
        h = surface.clientHeight,
        dpr = window.devicePixelRatio || 1;
      if (
        surface.width !== Math.round(w * dpr) ||
        surface.height !== Math.round(h * dpr)
      ) {
        surface.width = Math.round(w * dpr);
        surface.height = Math.round(h * dpr);
      }
      pen.setTransform(dpr, 0, 0, dpr, 0, 0);
      pen.clearRect(0, 0, w, h);

      let hasSignal = false;
      if (playing && analyser.current) {
        analyser.current.getByteFrequencyData(buffer);
        for (let k = 0; k < 128; k++) {
          if (buffer[k] > 2) {
            hasSignal = true;
            break;
          }
        }
      }

      const step = 6;
      const barWidth = 3;
      const slots = Math.max(1, Math.floor(w / step));
      const offsetX = Math.floor((w - slots * step + (step - barWidth)) / 2);
      const baseline = h - 4;
      const maxBar = Math.max(20, baseline - 6);

      const gradient = pen.createLinearGradient(0, baseline - maxBar, 0, baseline);
      if (playing) {
        gradient.addColorStop(0, "#ffd470");
        gradient.addColorStop(0.45, "#ff822e");
        gradient.addColorStop(1, "#ff4d24");
      } else {
        gradient.addColorStop(0, "rgba(255, 198, 108, 0.58)");
        gradient.addColorStop(1, "rgba(255, 96, 38, 0.68)");
      }

      pen.shadowColor = playing
        ? "rgba(255, 104, 38, 0.65)"
        : "rgba(255, 104, 38, 0.25)";
      pen.shadowBlur = playing ? 9 : 4;
      pen.fillStyle = gradient;

      let settling = false;
      for (let i = 0; i < slots; i++) {
        const ratio = slots > 1 ? i / (slots - 1) : 0.5;
        let target = 0;

        if (playing) {
          if (ratio >= 0.04 && ratio <= 0.96) {
            const inner = (ratio - 0.04) / 0.92;
            const edgeFade = Math.pow(Math.sin(inner * Math.PI), 0.58);
            const dist = Math.abs(inner * 2 - 1);
            if (hasSignal) {
              const idx = Math.min(118, Math.max(1, Math.floor(dist * 68) + 2));
              const avg =
                (buffer[idx - 1] + buffer[idx] * 2 + buffer[idx + 1]) / 4;
              const raw = avg / 255;
              target = Math.min(
                1,
                Math.pow(raw, 0.86) * (0.48 + 0.52 * edgeFade),
              );
            } else {
              target =
                edgeFade *
                (0.24 +
                  0.3 * Math.abs(Math.sin(now * 0.005 + i * 0.4)) +
                  0.2 * Math.abs(Math.cos(now * 0.0035 - i * 0.25)));
            }
          }
        } else {
          target = idleBarLevel(ratio);
        }

        const prev = smoothed.current[i] ?? 0;
        const rate = target > prev ? 0.34 : 0.12;
        const next = prev + (target - prev) * rate;
        smoothed.current[i] = next;
        if (Math.abs(target - next) > 0.004) settling = true;

        const bar = Math.max(3, Math.round(3 + next * maxBar));
        pen.fillRect(offsetX + i * step, baseline - bar, barWidth, bar);
      }

      if (playing || settling) frame = requestAnimationFrame(draw);
    }

    draw();
    const obs = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      draw(performance.now());
    });
    obs.observe(surface);
    return () => {
      obs.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [playing]);

  async function toggle() {
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    setSampleSelected(sample);
    setErrorKey("");
    setWaiting(true);
    try {
      if (!context.current && window.AudioContext) {
        const ac = new AudioContext();
        context.current = ac;
        const meter = ac.createAnalyser();
        meter.fftSize = 512;
        meter.smoothingTimeConstant = 0.72;
        ac.createMediaElementSource(el).connect(meter);
        meter.connect(ac.destination);
        analyser.current = meter;
      }
      await context.current?.resume();
      if (!sample || el.error) el.load();
      await el.play();
    } catch {
      setErrorKey("connect");
      setWaiting(false);
    }
  }

  const action = playing
    ? t.pause
    : sample
      ? t.listenSample
      : t.listenLive;

  const coverSrc = (!sample && station.artwork) || "/art/station-cover.jpg";
  const errorMessage =
    errorKey === "connect"
      ? t.connectError
      : errorKey === "sample"
        ? t.sampleError
        : errorKey === "streamLost"
          ? t.streamLostError
          : "";

  const showTrackLabel = waiting || !sample;

  return (
    <section
      className="player"
      data-playing={playing}
      aria-label={t.sectionAria}
    >
      <div className="track-floating">
        <span
          className="micro track-label"
          data-visible={showTrackLabel || undefined}
          aria-hidden={!showTrackLabel || undefined}
        >
          <AudioLines size={13} />
          {waiting ? t.loading : playing ? t.live : t.station}
        </span>
        <h2>{sample ? t.sampleTitle : station.title || t.defaultTitle}</h2>
        <p>{sample ? t.sampleArtist : station.artist || t.defaultArtist}</p>
      </div>

      <div className="player-stage">
        <div className="vinyl-disc" aria-hidden="true">
          <div ref={rotor} className="vinyl-rotor">
            <div className="vinyl-grooves" />
            <div className="vinyl-sheen" />
            <div className="vinyl-label">
              <img
                src={coverSrc}
                alt=""
                draggable={false}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = "/art/station-cover.jpg";
                }}
              />
              <span className="vinyl-hole" />
            </div>
          </div>
        </div>

        <canvas
          ref={canvas}
          className="visualizer"
          aria-label={t.visualizerAria}
        />
      </div>

      <div className="transport">
        <div className="transport-side transport-side-left">
          <button
            type="button"
            className="transport-live"
            aria-label={
              station.stream
                ? sample
                  ? t.switchToLive
                  : t.switchToSample
                : t.liveBroadcast
            }
            title={
              station.stream
                ? sample
                  ? t.switchToLive
                  : t.switchToSample
                : t.liveBroadcast
            }
            onClick={() => {
              if (station.stream) {
                audio.current?.pause();
                setErrorKey("");
                setWaiting(false);
                setSampleSelected(!sample);
              } else if (audio.current) {
                audio.current.currentTime = 0;
              }
            }}
          >
            <span className="live-dot" aria-hidden="true" />
            <span>{t.liveBadge}</span>
          </button>

          <button
            type="button"
            className="transport-step"
            aria-label={t.previousRestart}
            title={t.previousRestart}
            onClick={() => {
              if (audio.current) audio.current.currentTime = 0;
            }}
          >
            <SkipBack size={28} fill="currentColor" />
          </button>
        </div>

        <button
          type="button"
          className="play-button"
          onClick={toggle}
          aria-label={action}
          title={action}
        >
          {playing ? (
            <Pause size={40} fill="currentColor" strokeWidth={1.5} />
          ) : (
            <Play size={40} fill="currentColor" strokeWidth={1.5} />
          )}
        </button>

        <div className="transport-side transport-side-right">
          <button
            type="button"
            className="transport-step"
            aria-label={t.next}
            title={t.next}
            onClick={() => {
              const el = audio.current;
              if (!el) return;
              if (sample && Number.isFinite(el.duration) && el.duration > 0) {
                el.currentTime = (el.currentTime + 12) % el.duration;
              } else if (!el.paused) {
                el.load();
                void el.play().catch(() => {});
              }
            }}
          >
            <SkipForward size={28} fill="currentColor" />
          </button>

          <PulseHeart
            className="transport-pulse-heart"
            liked={liked}
            count={likeCount}
            onChange={(nextLiked, nextCount) => {
              likeTouched.current = true;
              setLiked(nextLiked);
              setLikeCount(nextCount);
              localStorage.setItem("cocoteo.liked", nextLiked ? "1" : "0");
              void fetch("/api/station/like", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ liked: nextLiked }),
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((data: { count?: number; liked?: boolean } | null) => {
                  if (!data) return;
                  if (typeof data.liked === "boolean") setLiked(data.liked);
                  if (typeof data.count === "number") setLikeCount(data.count);
                })
                .catch(() => {});
            }}
            showCount
            icon="heart"
            idleOutline
            size={28}
            corner={24}
            likedColor="#ff4d6d"
            idleColor="#8b8b93"
            pillColor="#261626db"
            textColor="#f5f5f5"
            duration={560}
            dotSize={0.3}
            overshoot={1.7}
            beat={3}
            rollDuration={350}
            disabled={false}
            label={t.likeStation}
          />
        </div>
      </div>

      <div className="volume-minimal">
        <button
          type="button"
          className="icon-button"
          aria-label={muted ? t.unmute : t.mute}
          onClick={() => setMuted((v) => !v)}
        >
          {muted || volume === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
        <input
          type="range"
          min="0"
          max="100"
          value={muted ? 0 : volume}
          style={
            {
              "--volume": (muted ? 0 : volume) + "%",
            } as React.CSSProperties
          }
          aria-label={t.volume}
          onChange={(e) => {
            const v = +e.target.value;
            setVolume(v);
            setMuted(false);
            localStorage.setItem("cocoteo.volume", String(v));
          }}
        />
      </div>

      {errorMessage && (
        <p className="error" role="alert">
          {errorMessage}
        </p>
      )}

      <audio
        ref={audio}
        src={sample ? "/audio/atardecer.wav" : station.stream}
        preload="none"
        crossOrigin="anonymous"
        onPlaying={() => {
          setPlaying(true);
          setWaiting(false);
          setErrorKey("");
        }}
        onWaiting={() => {
          setPlaying(false);
          setWaiting(true);
        }}
        onPause={() => {
          setPlaying(false);
          setWaiting(false);
        }}
        onEnded={() => {
          setPlaying(false);
          setWaiting(false);
        }}
        onError={() => {
          setPlaying(false);
          setWaiting(false);
          setErrorKey(sample ? "sample" : "streamLost");
        }}
      />
    </section>
  );
}
