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
  mode: "stream" | "playlist" | "idle";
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
  intro?: NextTrackInfo | null;
  live?: { id: string; title: string; artist: string } | null;
};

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
    mode: "idle",
    stream: "",
    artist: "",
    title: "",
    artwork: "",
  });
  const [wantsPlayback, setWantsPlayback] = useState(false);
  const djPolled = useDjSession(wantsPlayback);
  const activeDj =
    djPolled && djPolled.fetchedAt >= (station.fetchedAtMs ?? 0)
      ? djPolled.live
      : station.live ?? null;
  const djId = activeDj?.id ?? null;
  const isPlaylist = !djId && Boolean(station.stream) && station.mode === "playlist";
  const [mainPlaying, setPlaying] = useState(false),
    [introPlaying, setIntroPlaying] = useState(false),
    [djMixScale, setDjMixScale] = useState(1),
    [waiting, setWaiting] = useState(false),
    [liked, setLiked] = useState(false),
    [likeCount, setLikeCount] = useState(1200),
    [errorKey, setErrorKey] = useState<"" | "streamLost">("");
  const likeTouched = useRef(false);
  const likeSyncLockUntil = useRef(0);
  const likeRequestSeq = useRef(0);
  const [volume, setVolume] = useState(75),
    [muted, setMuted] = useState(false);
  const audio = useRef<HTMLAudioElement>(null),
    introAudio = useRef<HTMLAudioElement>(null),
    playingRef = useRef(false),
    stationRef = useRef<StationState>(station),
    pendingSeekSec = useRef<number | null>(null),
    consecutiveTrackErrors = useRef<number>(0);
  const context = useRef<AudioContext | null>(null),
    analyser = useRef<AnalyserNode | null>(null),
    liveMixGain = useRef<GainNode | null>(null),
    introMixGain = useRef<GainNode | null>(null),
    introActiveRef = useRef(false),
    introRafRef = useRef<number>(0);
  const userGain = muted ? 0 : volume / 100;
  const djPlaying = useDjAudio(
    wantsPlayback ? djId : null,
    context,
    analyser,
    userGain * djMixScale,
  );
  const regularPlaying = mainPlaying || introPlaying;
  const playing = djId ? djPlaying || introPlaying : regularPlaying;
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
    if (!station.fetchedAtMs) return;
    // Setting src a second time aborts play() when React renders a track switch.
    if (el && !djId && station.stream && el.getAttribute("src") !== station.stream) el.src = station.stream;
  }, [station.stream, station.fetchedAtMs, djId]);

  useEffect(() => {
    const introEl = introAudio.current;
    const introSrc = station.intro?.stream ?? "";
    if (!introEl || introActiveRef.current || !introSrc) return;
    if (introEl.getAttribute("src") !== introSrc) {
      introEl.src = introSrc;
    }
  }, [station.intro?.stream]);

  const requestStation = useCallback(async (signal = AbortSignal.timeout?.(6500)): Promise<StationState | null> => {
    try {
      const r = await fetch("/api/station", { cache: "no-store", signal });
      if (!r.ok) return null;
      const raw = (await r.json()) as Partial<StationState>;
      const stream = typeof raw.stream === "string" ? raw.stream : "";
      const mode: StationState["mode"] =
        raw.mode === "playlist" || raw.mode === "stream" || raw.mode === "idle"
          ? raw.mode
          : stream
            ? "stream"
            : "idle";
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
        intro: raw.intro ?? null,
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
    const introEl = introAudio.current;
    if (!el) return;
    if (!context.current && window.AudioContext) {
      const ac = new AudioContext();
      context.current = ac;
      const meter = ac.createAnalyser();
      meter.fftSize = 2048;
      meter.smoothingTimeConstant = 0.72;

      const liveGain = ac.createGain();
      liveGain.gain.value = 1;
      ac.createMediaElementSource(el).connect(liveGain);
      liveGain.connect(meter);
      liveMixGain.current = liveGain;

      if (introEl) {
        const iGain = ac.createGain();
        iGain.gain.value = 0;
        ac.createMediaElementSource(introEl).connect(iGain);
        iGain.connect(meter);
        introMixGain.current = iGain;
      }

      meter.connect(ac.destination);
      analyser.current = meter;
    }
  }, []);

  const stopIntroCrossfade = useCallback((restoreLiveInstant = true) => {
    if (introRafRef.current) {
      cancelAnimationFrame(introRafRef.current);
      introRafRef.current = 0;
    }
    introActiveRef.current = false;
    setIntroPlaying(false);
    const introEl = introAudio.current;
    if (introEl && !introEl.paused) {
      introEl.pause();
    }
    if (introEl) {
      try {
        introEl.currentTime = 0;
      } catch {
        /* ignore if metadata not loaded */
      }
    }
    const ctx = context.current;
    if (ctx && introMixGain.current) {
      introMixGain.current.gain.cancelScheduledValues(ctx.currentTime);
      introMixGain.current.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    }
    if (restoreLiveInstant) {
      if (ctx && liveMixGain.current) {
        liveMixGain.current.gain.cancelScheduledValues(ctx.currentTime);
        liveMixGain.current.gain.setTargetAtTime(1, ctx.currentTime, 0.08);
      }
      setDjMixScale(1);
    }
  }, []);

  const finishIntroCrossfade = useCallback(() => {
    if (introRafRef.current) {
      cancelAnimationFrame(introRafRef.current);
      introRafRef.current = 0;
    }
    introActiveRef.current = false;
    setIntroPlaying(false);
    const ctx = context.current;
    if (ctx) {
      liveMixGain.current?.gain.cancelScheduledValues(ctx.currentTime);
      liveMixGain.current?.gain.setTargetAtTime(1, ctx.currentTime, 0.14);
      introMixGain.current?.gain.cancelScheduledValues(ctx.currentTime);
      introMixGain.current?.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    }
    setDjMixScale(1);
  }, []);

  const startIntroOverlay = useCallback(
    async (intro: NextTrackInfo, mode: "music" | "dj") => {
      const introEl = introAudio.current;
      const ctx = context.current;
      if (!introEl || !intro.stream) return false;

      if (introRafRef.current) {
        cancelAnimationFrame(introRafRef.current);
        introRafRef.current = 0;
      }

      if (introEl.getAttribute("src") !== intro.stream || introEl.error) {
        introEl.src = intro.stream;
        introEl.load();
      } else {
        try {
          introEl.currentTime = 0;
        } catch {
          /* ignore */
        }
      }

      introActiveRef.current = true;
      if (ctx) {
        const now = ctx.currentTime;
        introMixGain.current?.gain.cancelScheduledValues(now);
        introMixGain.current?.gain.setValueAtTime(0.01, now);
        introMixGain.current?.gain.linearRampToValueAtTime(1, now + 0.04);
        if (mode === "music" && liveMixGain.current) {
          liveMixGain.current.gain.cancelScheduledValues(now);
          liveMixGain.current.gain.setValueAtTime(0.001, now);
        }
      }
      if (mode === "dj") {
        setDjMixScale(0.04);
      }

      try {
        await introEl.play();
      } catch {
        stopIntroCrossfade(true);
        return false;
      }

      const fallbackDur = Math.max(2, intro.durationSec || 4);
      let lastDjScale = mode === "dj" ? 0.04 : 1;

      const step = () => {
        if (!introActiveRef.current || !playbackIntent.current) return;
        const dur =
          Number.isFinite(introEl.duration) && introEl.duration > 0.8
            ? introEl.duration
            : fallbackDur;
        const pos = Math.max(0, introEl.currentTime);
        const fadeWindow = Math.min(1.75, Math.max(0.95, dur * 0.42));
        const fadeStart = Math.max(0.35, dur - fadeWindow);

        let targetLiveGain: number;
        let targetIntroGain = 1;
        if (pos < fadeStart) {
          // Subtle warm live bed (up to 9%) beneath the greeting voiceover
          targetLiveGain = Math.min(0.09, (pos / fadeStart) * 0.09);
        } else {
          const p = Math.min(1, Math.max(0, (pos - fadeStart) / fadeWindow));
          const smooth = p * p * (3 - 2 * p);
          targetLiveGain = 0.09 + 0.91 * smooth;
          if (p > 0.72) {
            targetIntroGain = Math.cos(((p - 0.72) / 0.28) * (Math.PI / 2));
          }
        }

        const ac = context.current;
        if (ac) {
          if (mode === "music" && liveMixGain.current) {
            liveMixGain.current.gain.setTargetAtTime(targetLiveGain, ac.currentTime, 0.035);
          }
          if (introMixGain.current) {
            introMixGain.current.gain.setTargetAtTime(targetIntroGain, ac.currentTime, 0.03);
          }
        }
        if (mode === "dj" && Math.abs(targetLiveGain - lastDjScale) >= 0.025) {
          lastDjScale = targetLiveGain;
          setDjMixScale(targetLiveGain);
        }

        if (introEl.ended || pos >= dur - 0.04) {
          finishIntroCrossfade();
          return;
        }
        introRafRef.current = requestAnimationFrame(step);
      };

      introRafRef.current = requestAnimationFrame(step);
      return true;
    },
    [finishIntroCrossfade, stopIntroCrossfade],
  );

  const applySoftLiveFadeIn = useCallback((durationSec = 0.45) => {
    const ctx = context.current;
    const gain = liveMixGain.current;
    if (!ctx || !gain || introActiveRef.current) return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.linearRampToValueAtTime(1, now + durationSec);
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

  const syncAndPlayLive = useCallback(
    async (withIntro = false) => {
      setErrorKey("");
      setWaiting(true);
      const version = playbackVersion.current;
      try {
        const fresh = await fetchStation();
        if (!playbackIntent.current || version !== playbackVersion.current) return;
        const intro = withIntro
          ? (fresh?.intro ?? stationRef.current.intro ?? null)
          : null;

        if (fresh?.live) {
          setStation(fresh);
          if (intro?.stream) {
            ensureAudioContext();
            void context.current?.resume().catch(() => {});
            await startIntroOverlay(intro, "dj");
          } else {
            setDjMixScale(1);
          }
          return;
        }
        if (!fresh || !fresh.stream) {
          stopIntroCrossfade(true);
          if (fresh) setStation(fresh);
          switchingSource.current = false;
          playbackIntent.current = false;
          setWantsPlayback(false);
          setWaiting(false);
          setErrorKey("streamLost");
          return;
        }
        setStation(fresh);

        // If the 24/7 playlist is currently on a scheduled voice break that is
        // about to end while our 4-5s intro plays, crossfade straight into the next song
        // so two announcers never talk over each other.
        if (
          intro?.stream &&
          fresh.mode === "playlist" &&
          fresh.kind === "locucion"
        ) {
          const introDur = Math.max(2, intro.durationSec || 4);
          if (
            (fresh.remainingSec ?? 0) <= introDur + 1.5 &&
            fresh.next?.stream &&
            fresh.next.kind === "music"
          ) {
            const upcoming = fresh.next;
            setStation((prev) => ({
              ...prev,
              stream: upcoming.stream,
              trackId: upcoming.trackId,
              kind: upcoming.kind,
              title: upcoming.title,
              artist: upcoming.artist,
              artwork: upcoming.artwork || prev.artwork,
              durationSec: upcoming.durationSec,
              offsetSec: 0,
              remainingSec: upcoming.durationSec,
              endsAtMs: Date.now() + upcoming.durationSec * 1000,
              next: null,
              fetchedAtMs: Date.now(),
            }));
            ensureAudioContext();
            void startIntroOverlay(intro, "music");
            await playUrlAtOffset(upcoming.stream, 0);
            return;
          }
          stopIntroCrossfade(true);
          applySoftLiveFadeIn(0.5);
          await playUrlAtOffset(fresh.stream, fresh.offsetSec ?? 0);
          return;
        }

        const seek = fresh.mode === "playlist" ? (fresh.offsetSec ?? 0) : null;
        if (intro?.stream) {
          ensureAudioContext();
          void startIntroOverlay(intro, "music");
          await playUrlAtOffset(fresh.stream, seek);
        } else {
          stopIntroCrossfade(true);
          applySoftLiveFadeIn(0.45);
          await playUrlAtOffset(fresh.stream, seek);
        }
      } catch {
        switchingSource.current = false;
        stopIntroCrossfade(true);
        if (version === playbackVersion.current) {
          playbackIntent.current = false;
          setWantsPlayback(false);
          setWaiting(false);
          setErrorKey("streamLost");
        }
      }
    },
    [
      applySoftLiveFadeIn,
      ensureAudioContext,
      fetchStation,
      playUrlAtOffset,
      startIntroOverlay,
      stopIntroCrossfade,
    ],
  );

  useEffect(() => {
    const wasLive = previousDj.current;
    previousDj.current = djId;
    if (djId) {
      playbackVersion.current++;
      audio.current?.pause();
    } else if (wasLive && wantsPlayback) {
      stopIntroCrossfade(true);
      void syncAndPlayLive(false);
    }
  }, [djId, wantsPlayback, stopIntroCrossfade, syncAndPlayLive]);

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
        intro: current.intro ?? null,
        fetchedAtMs: Date.now(),
      };
      setStation(nextState);
      try {
        if (!introActiveRef.current) applySoftLiveFadeIn(0.18);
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

    if (version === playbackVersion.current && playbackIntent.current) await syncAndPlayLive(false);
  }, [applySoftLiveFadeIn, fetchStation, playUrlAtOffset, syncAndPlayLive]);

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
            return {
              ...prev,
              next: info.next ?? prev.next,
              intro: info.intro ?? prev.intro,
              live: info.live ?? null,
            };
          }
          return prev.live === (info.live ?? null) && prev.intro === (info.intro ?? prev.intro)
            ? prev
            : { ...prev, intro: info.intro ?? prev.intro, live: info.live ?? null };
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
      if (introRafRef.current) cancelAnimationFrame(introRafRef.current);
      stopPolling();
      stationRequest.current = null;
      playbackIntent.current = false;
      introActiveRef.current = false;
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
      audio.current.loop = false;
    }
    if (introAudio.current) {
      introAudio.current.volume = volume / 100;
      introAudio.current.muted = muted;
    }
  }, [volume, muted]);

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
      stopIntroCrossfade(true);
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
      if (djId || !station.fetchedAtMs) {
        void context.current?.resume().catch(() => {});
      }
      if (djId) {
        const intro = station.intro ?? stationRef.current.intro ?? null;
        if (intro?.stream) {
          void startIntroOverlay(intro, "dj");
        } else {
          setDjMixScale(1);
        }
        return;
      }

      if (!station.fetchedAtMs || !station.stream) {
        await syncAndPlayLive(true);
        return;
      }

      const intro = station.intro ?? null;

      if (station.mode === "playlist") {
        const elapsedSinceFetch = (Date.now() - station.fetchedAtMs) / 1000;
        const estimatedOffset = (station.offsetSec ?? 0) + elapsedSinceFetch;
        const dur = station.durationSec ?? 0;
        const introDur = intro?.stream ? Math.max(2, intro.durationSec || 4) : 0;
        const safeRemaining = dur - estimatedOffset;
        if (
          dur > 2 &&
          safeRemaining > Math.max(2, introDur > 0 && station.kind === "locucion" ? introDur + 1.5 : 2.5)
        ) {
          if (intro?.stream && station.kind !== "locucion") {
            void startIntroOverlay(intro, "music");
          } else {
            stopIntroCrossfade(true);
            applySoftLiveFadeIn(0.45);
          }
          await playUrlAtOffset(station.stream, estimatedOffset);
          return;
        }
        await syncAndPlayLive(true);
        return;
      }

      if (intro?.stream) {
        void startIntroOverlay(intro, "music");
      } else {
        stopIntroCrossfade(true);
        applySoftLiveFadeIn(0.45);
      }
      await playUrlAtOffset(station.stream, null);
    } catch {
      switchingSource.current = false;
      stopIntroCrossfade(true);
      if (version !== playbackVersion.current) return;
      playbackIntent.current = false;
      setWantsPlayback(false);
      setWaiting(false);
    }
  }

  const stationReady = Boolean(activeDj || station.fetchedAtMs);
  const currentTitle = stationReady
    ? activeDj?.title || station.title || t.defaultTitle
    : "";
  const currentArtist = stationReady
    ? activeDj?.artist || station.artist || t.defaultArtist
    : "";
  const mediaTitle = currentTitle || t.defaultTitle;
  const mediaArtist = currentArtist || t.defaultArtist;
  const notificationTrackLine = `${mediaTitle} · ${mediaArtist}`;
  const notificationSubtitle = `🔴 ${t.liveBadge} · Cocoteo FM`;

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

  const action = wantsPlayback ? t.pause : t.listenLive;

  const coverSrc = (!djId && station.artwork) || "/art/station-cover.webp";
  const errorMessage = errorKey === "streamLost" ? t.streamLostError : "";

  const handleLiveClick = () => {
    if (!playbackIntent.current) void toggle();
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

  const isBusy = djId ? wantsPlayback && !djPlaying && !introPlaying : waiting && !introPlaying;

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
            aria-label={t.liveBroadcast}
            title={t.liveBroadcast}
            onClick={handleLiveClick}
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
          const warmOffset = !playbackIntent.current && current.mode === "playlist" &&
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
          if (!introActiveRef.current) setWaiting(true);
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
          if (!introActiveRef.current) setWaiting(false);
          if (!switchingSource.current && !introActiveRef.current && !reachedEnd && !djId && playbackIntent.current) {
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
          setErrorKey("streamLost");
        }}
      />
      <audio
        ref={introAudio}
        preload="auto"
        crossOrigin="anonymous"
        onPlaying={() => {
          if (!playbackIntent.current) return;
          setIntroPlaying(true);
          setWaiting(false);
          setErrorKey("");
        }}
        onEnded={() => {
          if (introActiveRef.current) {
            finishIntroCrossfade();
          }
        }}
        onError={() => {
          if (introActiveRef.current) {
            stopIntroCrossfade(true);
          }
        }}
      />
    </section>
  );
}

export default memo(Player);
