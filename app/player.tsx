"use client";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import PulseHeart from "@/components/PulseHeart";
import { useDjAudio, useDjSession } from "./use-dj-live";
import { useMediaSession } from "./use-media-session";
import { usePlayerVisuals } from "./use-player-visuals";
import { pollRadioStatus } from "./poll-radio-status";
import { type Lang, translations } from "@/lib/i18n";

type TrackKind = "music" | "locucion";

type NextTrackInfo = {
  trackId: string;
  kind: TrackKind;
  title: string;
  artist: string;
  artwork: string;
  stream: string;
  durationSec: number;
};

type StationState = {
  mode: "stream" | "playlist" | "sample";
  stream: string;
  trackId?: string;
  kind?: TrackKind;
  title: string;
  artist: string;
  artwork: string;
  durationSec?: number;
  offsetSec?: number;
  remainingSec?: number;
  endsAtMs?: number;
  fetchedAtMs?: number;
  next?: NextTrackInfo | null;
  live?: { id: string; title: string; artist: string } | null;
};

const sampleSource = "/audio/atardecer.mp3";

function Player({
  onPlaying,
  lang,
  liveLikes,
  initialLiked,
}: {
  onPlaying: (v: boolean) => void;
  lang: Lang;
  liveLikes?: number;
  initialLiked?: boolean;
}) {
  const t = translations[lang].player;
  const [station, setStation] = useState<StationState>({
    mode: "sample",
    stream: "",
    artist: "",
    title: "",
    artwork: "",
  });
  const [sampleSelected, setSampleSelected] = useState(false);
  const [wantsPlayback, setWantsPlayback] = useState(false);
  const djPolled = useDjSession(wantsPlayback && !sampleSelected);
  const activeDj = sampleSelected
    ? null
    : djPolled && djPolled.fetchedAt >= (station.fetchedAtMs ?? 0)
      ? djPolled.live
      : station.live ?? null;
  const djId = activeDj?.id ?? null;
  const hasStation = Boolean(activeDj || station.stream);
  const sample = sampleSelected || !hasStation;
  const isPlaylist = !djId && !sample && station.mode === "playlist";
  const [regularPlaying, setPlaying] = useState(false),
    [waiting, setWaiting] = useState(false),
    [liked, setLiked] = useState(false),
    [likeCount, setLikeCount] = useState(1200),
    [errorKey, setErrorKey] = useState<
      "" | "sample" | "streamLost"
    >("");
  const likeTouched = useRef(false);
  const likeSyncLockUntil = useRef(0);
  const likeRequestSeq = useRef(0);
  const [volume, setVolume] = useState(75),
    [muted, setMuted] = useState(false);
  const audio = useRef<HTMLAudioElement>(null),
    playingRef = useRef(false),
    stationRef = useRef<StationState>(station),
    pendingSeekSec = useRef<number | null>(null),
    consecutiveTrackErrors = useRef<number>(0);
  const context = useRef<AudioContext | null>(null),
    analyser = useRef<AnalyserNode | null>(null);
  const djPlaying = useDjAudio(wantsPlayback ? djId : null, context, analyser, muted ? 0 : volume / 100);
  const playing = djId ? djPlaying : regularPlaying;
  const { canvas, rotor } = usePlayerVisuals(playing, analyser);
  const playbackIntent = useRef(false);
  const playbackVersion = useRef(0);
  const switchingSource = useRef(false);
  const stationRequest = useRef<Promise<StationState | null> | null>(null);
  const previousDj = useRef<string | null>(null);

  useEffect(() => {
    stationRef.current = station;
  }, [station]);

  useEffect(() => {
    const el = audio.current;
    if (playbackIntent.current) return;
    if (!sampleSelected && !station.fetchedAtMs) return;
    const selectedSource = sample ? sampleSource : station.stream;
    // Setting src a second time aborts play() when React renders a track switch.
    if (el && !djId && selectedSource && el.getAttribute("src") !== selectedSource) el.src = selectedSource;
  }, [sample, sampleSelected, station.stream, station.fetchedAtMs, djId]);

  const requestStation = useCallback(async (signal = AbortSignal.timeout?.(6500)): Promise<StationState | null> => {
    try {
      const r = await fetch("/api/station", { cache: "no-store", signal });
      if (!r.ok) return null;
      const raw = (await r.json()) as Partial<StationState>;
      const stream = typeof raw.stream === "string" ? raw.stream : "";
      const mode: StationState["mode"] =
        raw.mode === "playlist" || raw.mode === "stream" || raw.mode === "sample"
          ? raw.mode
          : stream
            ? "stream"
            : "sample";
      const normalized: StationState = {
        mode,
        stream,
        trackId: raw.trackId,
        kind: raw.kind === "locucion" ? "locucion" : "music",
        title: typeof raw.title === "string" ? raw.title : "",
        artist: typeof raw.artist === "string" ? raw.artist : "",
        artwork: typeof raw.artwork === "string" ? raw.artwork : "",
        durationSec:
          typeof raw.durationSec === "number" ? raw.durationSec : undefined,
        offsetSec: typeof raw.offsetSec === "number" ? raw.offsetSec : undefined,
        remainingSec:
          typeof raw.remainingSec === "number" ? raw.remainingSec : undefined,
        endsAtMs: typeof raw.endsAtMs === "number" ? raw.endsAtMs : undefined,
        next: raw.next ?? null,
        live: raw.live && typeof raw.live.id === "string"
          ? {
              id: raw.live.id,
              title: typeof raw.live.title === "string" ? raw.live.title : "",
              artist: typeof raw.live.artist === "string" ? raw.live.artist : "",
            }
          : null,
        fetchedAtMs: Date.now(),
      };
      return normalized;
    } catch {
      return null;
    }
  }, []);

  const fetchStation = useCallback((signal?: AbortSignal) => {
    if (stationRequest.current) return stationRequest.current;
    const request = requestStation(signal).finally(() => {
      if (stationRequest.current === request) stationRequest.current = null;
    });
    stationRequest.current = request;
    return request;
  }, [requestStation]);

  const ensureAudioContext = useCallback(() => {
    const el = audio.current;
    if (!el) return;
    if (!context.current && window.AudioContext) {
      const ac = new AudioContext();
      context.current = ac;
      const meter = ac.createAnalyser();
      meter.fftSize = 2048;
      meter.smoothingTimeConstant = 0.72;
      ac.createMediaElementSource(el).connect(meter);
      meter.connect(ac.destination);
      analyser.current = meter;
    }
  }, []);

  const playUrlAtOffset = useCallback(
    async (src: string, seekSec: number | null) => {
      const el = audio.current;
      if (!el) return;
      ensureAudioContext();
      const resume = context.current?.resume();

      switchingSource.current = true;
      const sameSrc = el.getAttribute("src") === src;
      if (!sameSrc || el.error) {
        pendingSeekSec.current = seekSec;
        el.src = src;
        el.load();
      } else if (seekSec !== null) {
        if (el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 1) {
          pendingSeekSec.current = null;
          el.currentTime = Math.min(
            Math.max(0, seekSec),
            Math.max(0, el.duration - 0.5),
          );
        } else {
          pendingSeekSec.current = seekSec;
        }
      }
      await Promise.all([el.play(), resume?.catch(() => {})]);
    },
    [ensureAudioContext],
  );

  const syncAndPlayLive = useCallback(async () => {
    setErrorKey("");
    setWaiting(true);
    const version = playbackVersion.current;
    try {
      const fresh = await fetchStation();
      if (!playbackIntent.current || version !== playbackVersion.current) return;
      if (fresh?.live) {
        setStation(fresh);
        setSampleSelected(false);
        return;
      }
      if (!fresh || !fresh.stream) {
        setSampleSelected(true);
        await playUrlAtOffset(sampleSource, null);
        return;
      }
      setStation(fresh);
      setSampleSelected(false);
      const seek = fresh.mode === "playlist" ? (fresh.offsetSec ?? 0) : null;
      await playUrlAtOffset(fresh.stream, seek);
    } catch {
      switchingSource.current = false;
      if (version === playbackVersion.current) {
        playbackIntent.current = false;
        setWantsPlayback(false);
        setWaiting(false);
        setErrorKey("streamLost");
      }
    }
  }, [fetchStation, playUrlAtOffset]);

  useEffect(() => {
    const wasLive = previousDj.current;
    previousDj.current = djId;
    if (djId) {
      playbackVersion.current++;
      audio.current?.pause();
    }
    else if (wasLive && wantsPlayback && !sampleSelected) void syncAndPlayLive();
  }, [djId, wantsPlayback, sampleSelected, syncAndPlayLive]);

  const advancePlaylistTrack = useCallback(async () => {
    const current = stationRef.current;
    const version = playbackVersion.current;
    switchingSource.current = true;
    setErrorKey("");
    setWaiting(true);

    const immediateNext = current.next;
    if (immediateNext?.stream) {
      const nextState: StationState = {
        mode: "playlist",
        stream: immediateNext.stream,
        trackId: immediateNext.trackId,
        kind: immediateNext.kind,
        title: immediateNext.kind === "locucion" ? current.title : immediateNext.title,
        artist: immediateNext.kind === "locucion" ? current.artist : immediateNext.artist,
        artwork: immediateNext.artwork,
        durationSec: immediateNext.durationSec,
        offsetSec: 0,
        remainingSec: immediateNext.durationSec,
        endsAtMs: Date.now() + immediateNext.durationSec * 1000,
        next: null,
        fetchedAtMs: Date.now(),
      };
      setStation(nextState);
      try {
        await playUrlAtOffset(immediateNext.stream, 0);
        // Refresh in background to populate the following `next` track without interrupting playback
        const populateNext = (attempt = 0) => {
          void fetchStation().then((fresh) => {
            if (!fresh || fresh.mode !== "playlist") return;
            if (fresh.trackId === immediateNext.trackId) {
              setStation((prev) =>
                prev.trackId === fresh.trackId
                  ? { ...prev, next: fresh.next ?? prev.next }
                  : prev,
              );
            } else if (attempt < 2) {
              window.setTimeout(() => populateNext(attempt + 1), 1200);
            }
          });
        };
        populateNext();
        return;
      } catch {
        // Fall through to full server resync
      }
    }

    if (version === playbackVersion.current && playbackIntent.current) await syncAndPlayLive();
  }, [fetchStation, playUrlAtOffset, syncAndPlayLive]);

  useEffect(() => {
    let active = true;
    let nextRefresh = 15_000;
    async function refresh(signal: AbortSignal) {
      const info = await fetchStation(signal);
      // Use the known track boundary for scheduled music. Recheck long tracks
      // periodically so changes made in the booth still reach idle listeners.
      nextRefresh = info?.mode === "playlist" && info.remainingSec
        ? Math.max(1000, Math.min(60_000, info.remainingSec * 1000 + 250))
        : 15_000;
      if (signal.aborted || !active || !info) return;
      setStation((prev) => {
        // While playing a playlist track, never interrupt audio mid-song; only refresh upcoming track metadata
        if (
          (playingRef.current || playbackIntent.current) &&
          prev.mode === "playlist" &&
          info.mode === "playlist" &&
          prev.stream
        ) {
          if (prev.trackId === info.trackId) {
            return { ...prev, next: info.next ?? prev.next, live: info.live ?? null };
          }
          return prev.live === (info.live ?? null) ? prev : { ...prev, live: info.live ?? null };
        }
        return info;
      });
    }
    const stopPolling = pollRadioStatus(
      refresh,
      () => nextRefresh,
      () => playingRef.current || playbackIntent.current,
    );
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
      stopPolling();
      stationRequest.current = null;
      playbackIntent.current = false;
      playbackVersion.current++;
      void context.current?.close();
    };
  }, [fetchStation]);

  useEffect(() => {
    if (typeof initialLiked !== "boolean" || likeTouched.current) return;
    setLiked(initialLiked);
    localStorage.setItem("cocoteo.liked", initialLiked ? "1" : "0");
  }, [initialLiked]);

  useEffect(() => {
    if (typeof liveLikes !== "number") return;
    const id = requestAnimationFrame(() => {
      if (Date.now() >= likeSyncLockUntil.current) {
        setLikeCount(liveLikes);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [liveLikes]);

  useEffect(() => {
    if (audio.current) {
      audio.current.volume = volume / 100;
      audio.current.muted = muted;
      audio.current.loop = sample;
    }
  }, [volume, muted, sample]);

  useEffect(() => {
    playingRef.current = playing;
    onPlaying(playing);
  }, [playing, onPlaying]);

  async function toggle() {
    const el = audio.current;
    if (!el) return;
    const version = ++playbackVersion.current;
    if (playbackIntent.current) {
      playbackIntent.current = false;
      setWantsPlayback(false);
      setWaiting(false);
      el.pause();
      return;
    }
    playbackIntent.current = true;
    setWantsPlayback(true);
    setErrorKey("");
    setWaiting(true);
    try {
      ensureAudioContext();
      // Unlock audio in the click handler, including when the station is still resolving.
      if (djId || (!sampleSelected && !station.fetchedAtMs)) {
        void context.current?.resume().catch(() => {});
      }
      if (djId) return;

      if (!sampleSelected && !station.fetchedAtMs) {
        await syncAndPlayLive();
        return;
      }
      if (sample) {
        await playUrlAtOffset(sampleSource, null);
        return;
      }

      if (station.mode === "playlist") {
        const elapsedSinceFetch =
          station.fetchedAtMs
            ? (Date.now() - station.fetchedAtMs) / 1000
            : 999;
        const estimatedOffset = (station.offsetSec ?? 0) + elapsedSinceFetch;
        const dur = station.durationSec ?? 0;
        if (
          station.stream &&
          dur > 2 &&
          estimatedOffset < dur - 2
        ) {
          await playUrlAtOffset(station.stream, estimatedOffset);
          return;
        }
        await syncAndPlayLive();
        return;
      }

      await playUrlAtOffset(station.stream, null);
    } catch {
      switchingSource.current = false;
      if (version !== playbackVersion.current) return;
      playbackIntent.current = false;
      setWantsPlayback(false);
      setWaiting(false);
    }
  }

  const currentTitle = sample
    ? t.sampleTitle
    : activeDj?.title || station.title || t.defaultTitle;
  const currentArtist = sample
    ? t.sampleArtist
    : activeDj?.artist || station.artist || t.defaultArtist;
  const notificationTrackLine = `${currentTitle} · ${currentArtist}`;
  const notificationSubtitle = sample
    ? "Cocoteo FM"
    : `🔴 ${t.liveBadge} · Cocoteo FM`;

  useMediaSession({
    active: wantsPlayback,
    playing,
    title: notificationTrackLine,
    artist: notificationSubtitle,
    album: "Cocoteo FM",
    onPlay: () => {
      if (!playbackIntent.current) void toggle();
    },
    onPause: () => {
      if (playbackIntent.current) void toggle();
    },
  });

  const action = wantsPlayback
    ? t.pause
    : sample
      ? t.listenSample
      : t.listenLive;

  const coverSrc = (!sample && !djId && station.artwork) || "/art/station-cover.webp";
  const errorMessage =
    errorKey === "sample"
        ? t.sampleError
        : errorKey === "streamLost"
          ? t.streamLostError
          : "";

  const liveAriaLabel = hasStation
    ? sample
      ? t.switchToLive
      : t.switchToSample
    : t.liveBroadcast;

  const handleToggleLive = () => {
    if (hasStation) {
      const wasPlaying = Boolean(audio.current && !audio.current.paused);
      const nextSample = !sample;
      playbackVersion.current++;
      playbackIntent.current = !nextSample && wasPlaying;
      setWantsPlayback(playbackIntent.current);
      switchingSource.current = playbackIntent.current;
      audio.current?.pause();
      setErrorKey("");
      setWaiting(false);
      setSampleSelected(nextSample);
      if (!nextSample && wasPlaying && !activeDj) {
        void syncAndPlayLive();
      }
    } else if (audio.current) {
      audio.current.currentTime = 0;
    }
  };

  const handleLikeChange = (nextLiked: boolean, nextCount: number) => {
    likeTouched.current = true;
    likeSyncLockUntil.current = Date.now() + 3000;
    const seq = ++likeRequestSeq.current;
    setLiked(nextLiked);
    setLikeCount(nextCount);
    localStorage.setItem("cocoteo.liked", nextLiked ? "1" : "0");
    void fetch("/api/station/like", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ liked: nextLiked }),
    })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              count?: number;
              liked?: boolean;
            } | null>)
          : null,
      )
      .then((data) => {
        if (!data || seq !== likeRequestSeq.current) return;
        if (typeof data.liked === "boolean") {
          setLiked(data.liked);
          localStorage.setItem("cocoteo.liked", data.liked ? "1" : "0");
        }
        if (typeof data.count === "number") setLikeCount(data.count);
        likeSyncLockUntil.current = Date.now() + 1500;
      })
      .catch(() => {});
  };

  const isBusy = djId ? wantsPlayback && !djPlaying : waiting;

  return (
    <section
      className="player"
      data-playing={playing}
      aria-label={t.sectionAria}
    >
      <div className="track-floating">
        <h2>{currentTitle}</h2>
        <p>{currentArtist}</p>
      </div>

      <div className="player-stage">
        <div className="vinyl-disc" aria-hidden="true">
          <div className="vinyl-grooves" />
          <div ref={rotor} className="vinyl-rotor">
            <div className="vinyl-sheen" />
            <div className="vinyl-label">
              <img
                src={coverSrc}
                width={102}
                height={102}
                decoding="async"
                alt=""
                draggable={false}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = "/art/station-cover.webp";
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
            aria-label={liveAriaLabel}
            title={liveAriaLabel}
            onClick={handleToggleLive}
          >
            <span className="live-dot" aria-hidden="true" />
            <span>{t.liveBadge}</span>
          </button>

          <button
            type="button"
            className="transport-step"
            aria-label={t.previousRestart}
            title={t.previousRestart}
          >
            <SkipBack size={28} fill="currentColor" />
          </button>
        </div>

        <button
          type="button"
          className="play-button"
          onClick={toggle}
          aria-label={action}
          aria-busy={isBusy}
          title={action}
        >
          {wantsPlayback ? (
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
          >
            <SkipForward size={28} fill="currentColor" />
          </button>

          <PulseHeart
            className="transport-pulse-heart"
            liked={liked}
            count={likeCount}
            onChange={handleLikeChange}
            showCount
            icon="heart"
            idleOutline
            size={28}
            corner={24}
            likedColor="#ff0d24"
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

      {!djId && errorMessage && (
        <p className="error" role="alert">
          {errorMessage}
        </p>
      )}

      <audio
        ref={audio}
        preload={djId ? "none" : isPlaylist ? "auto" : "metadata"}
        crossOrigin="anonymous"
        onLoadedMetadata={() => {
          const el = audio.current;
          if (!el) return;
          const current = stationRef.current;
          const warmOffset = !playbackIntent.current && !sample && current.mode === "playlist" &&
            current.stream === el.getAttribute("src") && current.fetchedAtMs
            ? (current.offsetSec ?? 0) + (Date.now() - current.fetchedAtMs) / 1000
            : null;
          const target = pendingSeekSec.current ?? warmOffset;
          if (target === null) return;
          pendingSeekSec.current = null;
          if (Number.isFinite(el.duration) && el.duration > 1) {
            el.currentTime = Math.min(
              Math.max(0, target),
              Math.max(0, el.duration - 0.5),
            );
          } else if (target > 0) {
            el.currentTime = target;
          }
        }}
        onPlaying={() => {
          switchingSource.current = false;
          consecutiveTrackErrors.current = 0;
          if (!djId && !playbackIntent.current) {
            playbackIntent.current = true;
            setWantsPlayback(true);
          }
          setPlaying(true);
          setWaiting(false);
          setErrorKey("");
        }}
        onWaiting={() => {
          setPlaying(false);
          setWaiting(true);
        }}
        onPause={(e) => {
          const el = e.currentTarget;
          const reachedEnd =
            el.ended ||
            (Number.isFinite(el.duration) &&
              el.duration > 0 &&
              el.currentTime >= el.duration - 0.25);
          if (reachedEnd && isPlaylist && playbackIntent.current) {
            return;
          }
          setPlaying(false);
          setWaiting(false);
          if (!switchingSource.current && !reachedEnd && !djId && playbackIntent.current) {
            playbackIntent.current = false;
            setWantsPlayback(false);
          }
        }}
        onEnded={() => {
          switchingSource.current = false;
          if (isPlaylist && playbackIntent.current) {
            void advancePlaylistTrack();
            return;
          }
          setPlaying(false);
          setWaiting(false);
          playbackIntent.current = false;
          setWantsPlayback(false);
        }}
        onError={() => {
          switchingSource.current = false;
          if (!playbackIntent.current || djId) return;
          if (isPlaylist && consecutiveTrackErrors.current < 2) {
            consecutiveTrackErrors.current += 1;
            void advancePlaylistTrack();
            return;
          }
          setPlaying(false);
          setWaiting(false);
          playbackIntent.current = false;
          setWantsPlayback(false);
          setErrorKey(sample ? "sample" : "streamLost");
        }}
      />
    </section>
  );
}

export default memo(Player);
