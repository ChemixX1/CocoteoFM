"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ExternalLink,
  Link2,
  LogOut,
  Mic,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import type {
  StationPlaylistNowPlaying,
  StationSchedule,
  StationTrack,
  TrackKind,
} from "@/lib/radio-schedule";
import "./cabina.css";
import DjConsole, { type SongRequest } from "./dj-console";

type StorageTarget = {
  supabaseUrl: string;
  bucket: string;
  apiKey: string;
};

type ManagePayload = {
  requests?: SongRequest[];
  tracks: StationTrack[];
  schedule: StationSchedule;
  nowPlaying: StationPlaylistNowPlaying | null;
  storage: StorageTarget | null;
  hasLiveStream: boolean;
  error?: string;
};

const SESSION_KEY = "cocoteo.cabina.pw";
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function sanitizeFileName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

function parseFilenameMetadata(filename: string, kind: TrackKind) {
  const base = filename.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const dashIdx = base.indexOf(" - ");
  if (dashIdx > 0 && kind === "music") {
    return {
      artist: base.slice(0, dashIdx).trim(),
      title: base.slice(dashIdx + 3).trim(),
    };
  }
  return {
    artist: kind === "locucion" ? "Cabina Cocoteo FM" : "",
    title: base,
  };
}

function detectAudioDuration(src: string): Promise<number | null> {
  return new Promise((resolve) => {
    const el = new Audio();
    el.preload = "metadata";
    el.crossOrigin = "anonymous";
    const done = (val: number | null) => {
      el.onloadedmetadata = null;
      el.onerror = null;
      el.src = "";
      resolve(val);
    };
    const timer = setTimeout(() => done(null), 10000);
    el.onloadedmetadata = () => {
      clearTimeout(timer);
      const d = Number.isFinite(el.duration) && el.duration > 0 ? Math.ceil(el.duration) : null;
      done(d);
    };
    el.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    el.src = src;
  });
}

async function uploadToSupabaseStorage(
  storage: StorageTarget,
  folder: string,
  file: File,
): Promise<{ storagePath: string; publicUrl: string }> {
  const safeName = sanitizeFileName(file.name) || "audio.mp3";
  const storagePath = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
  const encodedPath = storagePath
    .split("/")
    .map((s) => encodeURIComponent(s))
    .join("/");
  const uploadUrl = `${storage.supabaseUrl}/storage/v1/object/${storage.bucket}/${encodedPath}`;
  const res = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      apikey: storage.apiKey,
      Authorization: `Bearer ${storage.apiKey}`,
      "Content-Type": file.type || "application/octet-stream",
      "cache-control": "31536000",
      "x-upsert": "true",
    },
    body: file,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`No se pudo subir el archivo (${res.status}): ${errText}`);
  }
  const publicUrl = `${storage.supabaseUrl}/storage/v1/object/public/${storage.bucket}/${encodedPath}`;
  return { storagePath, publicUrl };
}

export default function CabinaPage() {
  const [password, setPassword] = useState("");
  const [passwordDraft, setPasswordDraft] = useState("");
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [tracks, setTracks] = useState<StationTrack[]>([]);
  const [requests,setRequests] = useState<SongRequest[]>([]);
  const [schedule, setSchedule] = useState<StationSchedule>({
    station: "cocoteo-fm",
    locucion_every: 3,
    epoch_ms: 0,
    updated_at: 0,
  });
  const [nowPlaying, setNowPlaying] =
    useState<StationPlaylistNowPlaying | null>(null);
  const [fetchedAtMs, setFetchedAtMs] = useState(0);
  const [tickNowMs, setTickNowMs] = useState(0);
  const [storage, setStorage] = useState<StorageTarget | null>(null);
  const [hasLiveStream, setHasLiveStream] = useState(false);

  // Schedule form state
  const [locucionEveryDraft, setLocucionEveryDraft] = useState(3);
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Add track form state
  const [kind, setKind] = useState<TrackKind>("music");
  const [sourceMode, setSourceMode] = useState<"upload" | "url">("upload");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [artworkUrl, setArtworkUrl] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [durationSec, setDurationSec] = useState("");
  const [detectingDuration, setDetectingDuration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

  // List filter
  const [listFilter, setListFilter] = useState<"all" | TrackKind>("all");
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);

  const syncNowPlaying = useCallback((next: StationPlaylistNowPlaying | null) => {
    const now = Date.now();
    setNowPlaying(next);
    setFetchedAtMs(now);
    setTickNowMs(now);
  }, []);

  const loadState = useCallback(async (pw: string, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await fetch("/api/station/manage", {
        headers: { Authorization: `Bearer ${pw}` },
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as ManagePayload | null;
      if (!res.ok || !data) {
        if (res.status === 401) {
          sessionStorage.removeItem(SESSION_KEY);
          setAuthed(false);
          setPassword("");
        }
        throw new Error(data?.error || "No se pudo abrir la cabina.");
      }
      setTracks(data.tracks || []);
      setRequests(data.requests ?? []);
      setSchedule(data.schedule);
      setLocucionEveryDraft(data.schedule.locucion_every);
      syncNowPlaying(data.nowPlaying);
      setStorage(data.storage);
      setHasLiveStream(Boolean(data.hasLiveStream));
      setPassword(pw);
      setAuthed(true);
      sessionStorage.setItem(SESSION_KEY, pw);
      return true;
    } catch (e) {
      if (!silent) {
        setError(e instanceof Error ? e.message : "Error de conexión.");
      }
      return false;
    } finally {
      if (!silent) setLoading(false);
    }
  }, [syncNowPlaying]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        void loadState(saved);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [loadState]);

  useEffect(() => {
    if (!authed || !password) return;
    const tick = setInterval(() => {
      setTickNowMs(Date.now());
    }, 1000);
    const poll = setInterval(() => {
      void loadState(password, true);
    }, 15000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [authed, password, loadState]);

  const liveProgressSec = useMemo(() => {
    if (!nowPlaying) return 0;
    const deltaSec = fetchedAtMs > 0 ? Math.max(0, (tickNowMs - fetchedAtMs) / 1000) : 0;
    return Math.min(nowPlaying.durationSec, nowPlaying.offsetSec + deltaSec);
  }, [nowPlaying, fetchedAtMs, tickNowMs]);

  const musicCount = useMemo(
    () => tracks.filter((t) => t.kind === "music").length,
    [tracks],
  );
  const locucionCount = useMemo(
    () => tracks.filter((t) => t.kind === "locucion").length,
    [tracks],
  );
  const filteredTracks = useMemo(
    () =>
      listFilter === "all"
        ? tracks
        : tracks.filter((t) => t.kind === listFilter),
    [tracks, listFilter],
  );

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordDraft.trim()) return;
    await loadState(passwordDraft.trim());
  }

  function handleLogout() {
    sessionStorage.removeItem(SESSION_KEY);
    setAuthed(false);
    setPassword("");
    setPasswordDraft("");
    setNotice("");
    setError("");
  }

  async function handleAudioFileChange(file: File | null) {
    setAudioFile(file);
    setError("");
    if (!file) return;
    if (file.size > MAX_AUDIO_BYTES) {
      setError("El archivo supera los 50 MB del plan gratuito de Supabase Storage.");
      setAudioFile(null);
      return;
    }
    const guessed = parseFilenameMetadata(file.name, kind);
    setTitle((prev) => prev || guessed.title);
    setArtist((prev) => prev || guessed.artist);
    setDetectingDuration(true);
    const objectUrl = URL.createObjectURL(file);
    try {
      const sec = await detectAudioDuration(objectUrl);
      if (sec) setDurationSec(String(sec));
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDetectingDuration(false);
    }
  }

  async function handleDetectUrlDuration() {
    if (!audioUrl.trim()) return;
    setDetectingDuration(true);
    setError("");
    const sec = await detectAudioDuration(audioUrl.trim());
    setDetectingDuration(false);
    if (sec) {
      setDurationSec(String(sec));
    } else {
      setError(
        "No se pudo leer la duración automáticamente (puede faltar CORS en ese enlace). Ingresa la duración manualmente en segundos.",
      );
    }
  }

  async function handleAddTrack(e: React.FormEvent) {
    e.preventDefault();
    if (!password || submitting) return;
    setError("");
    setNotice("");

    const parsedDuration = Math.round(Number(durationSec));
    if (!title.trim()) {
      setError("Escribe el título de la pista.");
      return;
    }
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1) {
      setError("Indica una duración válida en segundos (mínimo 1).");
      return;
    }
    if (sourceMode === "upload" && !audioFile) {
      setError("Selecciona un archivo de audio para subir.");
      return;
    }
    if (sourceMode === "url" && !audioUrl.trim()) {
      setError("Pega la URL HTTPS del archivo de audio.");
      return;
    }

    setSubmitting(true);
    try {
      let finalAudioUrl = audioUrl.trim();
      let storagePath = "";
      let finalArtworkUrl = artworkUrl.trim();

      if (sourceMode === "upload" && audioFile) {
        if (!storage) {
          throw new Error("Supabase Storage no está configurado en el servidor.");
        }
        const folder = kind === "locucion" ? "locuciones" : "music";
        const uploaded = await uploadToSupabaseStorage(storage, folder, audioFile);
        finalAudioUrl = uploaded.publicUrl;
        storagePath = uploaded.storagePath;
      }

      if (coverFile) {
        if (coverFile.size > MAX_COVER_BYTES) {
          throw new Error("La imagen de carátula supera 5 MB.");
        }
        if (!storage) {
          throw new Error("Supabase Storage no está configurado para subir carátulas.");
        }
        const uploadedCover = await uploadToSupabaseStorage(
          storage,
          "covers",
          coverFile,
        );
        finalArtworkUrl = uploadedCover.publicUrl;
      }

      const res = await fetch("/api/station/manage", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${password}`,
        },
        body: JSON.stringify({
          title: title.trim(),
          artist:
            artist.trim() ||
            (kind === "locucion" ? "Cabina Cocoteo FM" : "Cocoteo FM"),
          kind,
          audioUrl: finalAudioUrl,
          storagePath,
          artworkUrl: finalArtworkUrl,
          durationSec: parsedDuration,
          active: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (ManagePayload & { track?: StationTrack })
        | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "No se pudo guardar la pista.");
      }
      setTracks(data.tracks || []);
      setSchedule(data.schedule);
      syncNowPlaying(data.nowPlaying);

      setTitle("");
      setArtist(kind === "locucion" ? "Cabina Cocoteo FM" : "");
      setDurationSec("");
      setAudioFile(null);
      setAudioUrl("");
      setCoverFile(null);
      setArtworkUrl("");
      setFileInputKey((k) => k + 1);
      setNotice(
        kind === "locucion"
          ? "Audio de locución agregado a la rotación."
          : "Canción agregada al repertorio en vivo.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar la pista.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSchedule(resetEpoch = false) {
    if (!password || savingSchedule) return;
    setSavingSchedule(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/station/manage", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${password}`,
        },
        body: JSON.stringify({
          action: "schedule",
          locucionEvery: locucionEveryDraft,
          resetEpoch,
        }),
      });
      const data = (await res.json().catch(() => null)) as ManagePayload | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "No se pudo guardar la programación.");
      }
      setTracks(data.tracks || []);
      setSchedule(data.schedule);
      syncNowPlaying(data.nowPlaying);
      setNotice(
        resetEpoch
          ? "Ciclo reiniciado desde la primera pista."
          : locucionEveryDraft === 0
            ? "Locuciones pausadas en la rotación."
            : `Listo: sonará 1 locución cada ${locucionEveryDraft} canciones.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar regla.");
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleToggleActive(track: StationTrack) {
    if (!password || busyTrackId) return;
    setBusyTrackId(track.id);
    setError("");
    try {
      const res = await fetch("/api/station/manage", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${password}`,
        },
        body: JSON.stringify({ id: track.id, active: !track.active }),
      });
      const data = (await res.json().catch(() => null)) as ManagePayload | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "No se pudo actualizar la pista.");
      }
      setTracks(data.tracks || []);
      syncNowPlaying(data.nowPlaying);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al actualizar.");
    } finally {
      setBusyTrackId(null);
    }
  }

  async function handleMoveTrack(track: StationTrack, direction: -1 | 1) {
    if (!password || busyTrackId) return;
    const group = tracks.filter((t) => t.kind === track.kind);
    const idx = group.findIndex((t) => t.id === track.id);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= group.length) return;

    const reordered = [...group];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    setBusyTrackId(track.id);
    setError("");
    try {
      const res = await fetch("/api/station/manage", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${password}`,
        },
        body: JSON.stringify({
          action: "reorder",
          orderedIds: reordered.map((t) => t.id),
        }),
      });
      const data = (await res.json().catch(() => null)) as ManagePayload | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "No se pudo reordenar.");
      }
      setTracks(data.tracks || []);
      syncNowPlaying(data.nowPlaying);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al reordenar.");
    } finally {
      setBusyTrackId(null);
    }
  }

  async function handleDeleteTrack(track: StationTrack) {
    if (!password || busyTrackId) return;
    if (
      !window.confirm(
        `¿Eliminar "${track.title}" del repertorio${track.storage_path ? " y borrar su archivo de Supabase Storage" : ""}?`,
      )
    ) {
      return;
    }
    setBusyTrackId(track.id);
    setError("");
    setNotice("");
    try {
      const res = await fetch(
        `/api/station/manage?id=${encodeURIComponent(track.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${password}` },
        },
      );
      const data = (await res.json().catch(() => null)) as ManagePayload | null;
      if (!res.ok || !data) {
        throw new Error(data?.error || "No se pudo eliminar la pista.");
      }
      setTracks(data.tracks || []);
      syncNowPlaying(data.nowPlaying);
      setNotice(`Pista "${track.title}" eliminada.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al eliminar.");
    } finally {
      setBusyTrackId(null);
    }
  }

  if (!authed) {
    return (
      <main className="cabina-shell">
        <div className="cabina-card cabina-login-card">
          <div className="cabina-brand" style={{ marginBottom: 18 }}>
            <div className="cabina-brand-badge">
              <Radio size={22} />
            </div>
            <div>
              <h1>Cabina Cocoteo FM</h1>
              <p>Gestión de música, locuciones y rotación en vivo</p>
            </div>
          </div>

          {error && (
            <div className="cabina-notice cabina-notice-error" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleLogin}>
            <div className="cabina-field">
              <label htmlFor="cabina-pw">Contraseña de cabina</label>
              <input
                id="cabina-pw"
                type="password"
                className="cabina-input"
                placeholder="Usa tu PAYMENT_REVIEW_PASSWORD o CABINA_PASSWORD"
                value={passwordDraft}
                onChange={(e) => setPasswordDraft(e.target.value)}
                autoFocus
                required
              />
            </div>
            <div className="cabina-inline-row" style={{ justifyContent: "space-between" }}>
              <Link className="cabina-link" href={process.env.NEXT_PUBLIC_RADIO_HOME || "/"}>
                <ArrowLeft size={15} /> Volver a la radio
              </Link>
              <button
                type="submit"
                className="cabina-btn cabina-btn-primary"
                disabled={loading || !passwordDraft.trim()}
              >
                {loading ? "Verificando…" : "Entrar a cabina"}
              </button>
            </div>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className="cabina-shell">
      <div className="cabina-wrap">
        <header className="cabina-header">
          <div className="cabina-brand">
            <div className="cabina-brand-badge">
              <Radio size={22} />
            </div>
            <div>
              <h1>Cabina Cocoteo FM</h1>
              <p>Repertorio sincronizado (100% gratis · Supabase + URLs externas/R2)</p>
            </div>
          </div>
          <div className="cabina-header-actions">
            <Link className="cabina-link" href={process.env.NEXT_PUBLIC_RADIO_HOME || "/"}>
              <ArrowLeft size={15} /> Radio en vivo
            </Link>
            <a
              className="cabina-link"
              href="/api/payments/review"
              target="_blank"
              rel="noreferrer"
            >
              Pagos <ExternalLink size={14} />
            </a>
            <button
              type="button"
              className="cabina-btn"
              onClick={() => void loadState(password)}
              disabled={loading}
            >
              <RefreshCw size={14} /> Actualizar
            </button>
            <button
              type="button"
              className="cabina-btn cabina-btn-danger"
              onClick={handleLogout}
            >
              <LogOut size={14} /> Salir
            </button>
          </div>
        </header>

        {hasLiveStream && (
          <div className="cabina-notice cabina-notice-warn">
            <strong>Aviso:</strong> Tienes configurado <code>RADIO_STREAM_URL</code> (stream externo). Mientras esa variable exista, los oyentes escucharán el stream externo en lugar de esta playlist sincronizada.
          </div>
        )}

        {error && (
          <div className="cabina-notice cabina-notice-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="cabina-notice cabina-notice-ok" role="status">
            {notice}
          </div>
        )}

        <DjConsole tracks={tracks} requests={requests} password={password} />
        <div className="cabina-grid-2">
          <section className="cabina-card">
            <h2>
              <Radio size={18} /> Programación automática
            </h2>
            {nowPlaying ? (
              <>
                <div className="cabina-now-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="cabina-cover"
                    src={nowPlaying.artwork || "/art/station-cover.jpg"}
                    alt=""
                  />
                  <div className="cabina-now-meta">
                    <span
                      className={`cabina-pill ${
                        nowPlaying.kind === "locucion"
                          ? "cabina-pill-locucion"
                          : "cabina-pill-music"
                      }`}
                    >
                      {nowPlaying.kind === "locucion" ? (
                        <>
                          <Mic size={12} /> Locución
                        </>
                      ) : (
                        <>
                          <Music size={12} /> Música
                        </>
                      )}
                    </span>
                    <div className="cabina-now-title">{nowPlaying.title}</div>
                    <p className="cabina-now-artist">{nowPlaying.artist}</p>
                  </div>
                </div>

                <div className="cabina-progress">
                  <div className="cabina-progress-track">
                    <div
                      className="cabina-progress-fill"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            (liveProgressSec / Math.max(1, nowPlaying.durationSec)) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="cabina-progress-times">
                    <span>{formatDuration(liveProgressSec)}</span>
                    <span>{formatDuration(nowPlaying.durationSec)}</span>
                  </div>
                </div>

                {nowPlaying.next && (
                  <div className="cabina-next-box">
                    <span>
                      <strong>Sigue:</strong>{" "}
                      {nowPlaying.next.kind === "locucion" ? "🎙️ " : "🎵 "}
                      {nowPlaying.next.title} — {nowPlaying.next.artist}
                    </span>
                    <span>{formatDuration(nowPlaying.next.durationSec)}</span>
                  </div>
                )}

                <div className="cabina-stats-row">
                  <span className="cabina-stat-chip">
                    🎵 {nowPlaying.totalMusic} canciones activas
                  </span>
                  <span className="cabina-stat-chip">
                    🎙️ {nowPlaying.totalLocuciones} locuciones activas
                  </span>
                  <span className="cabina-stat-chip">
                    Ciclo total: {formatDuration(nowPlaying.totalCycleSec)}
                  </span>
                </div>
              </>
            ) : (
              <p className="cabina-hint">
                Aún no hay pistas activas. La radio está reproduciendo la muestra instrumental{" "}
                <code>atardecer.wav</code>. Sube tu primera canción o locución abajo para salir al aire al instante.
              </p>
            )}
          </section>

          <section className="cabina-card">
            <h2>
              <Mic size={18} /> Frecuencia de locución
            </h2>
            <p className="cabina-hint" style={{ marginBottom: 12 }}>
              Define cada cuántas canciones entra automáticamente un audio de locución (en rotación circular). Pon <strong>0</strong> para pausar locuciones.
            </p>
            <div className="cabina-quick-nums">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  data-active={locucionEveryDraft === n}
                  onClick={() => setLocucionEveryDraft(n)}
                >
                  {n === 0 ? "Pausadas" : `Cada ${n}`}
                </button>
              ))}
            </div>
            <div className="cabina-field">
              <label htmlFor="loc-every">Valor personalizado (0 a 50)</label>
              <input
                id="loc-every"
                type="number"
                min={0}
                max={50}
                className="cabina-input"
                value={locucionEveryDraft}
                onChange={(e) =>
                  setLocucionEveryDraft(
                    Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                  )
                }
              />
            </div>
            <div className="cabina-inline-row" style={{ flexWrap: "wrap" }}>
              <button
                type="button"
                className="cabina-btn cabina-btn-primary"
                disabled={savingSchedule}
                onClick={() => void handleSaveSchedule(false)}
              >
                {savingSchedule ? "Guardando…" : "Guardar regla"}
              </button>
              <button
                type="button"
                className="cabina-btn"
                disabled={savingSchedule}
                onClick={() => void handleSaveSchedule(true)}
              >
                Reiniciar ciclo
              </button>
            </div>
            <p className="cabina-hint" style={{ marginTop: 12 }}>
              Regla activa:{" "}
              <strong>
                {schedule.locucion_every === 0
                  ? "Solo música (locuciones pausadas)"
                  : `1 locución cada ${schedule.locucion_every} ${
                      schedule.locucion_every === 1 ? "canción" : "canciones"
                    }`}
              </strong>
              .
            </p>
          </section>
        </div>

        <section className="cabina-card">
          <h2>
            <Upload size={18} /> Agregar música o audio de locución
          </h2>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <div className="cabina-segmented" role="group" aria-label="Tipo de pista">
              <button
                type="button"
                data-active={kind === "music"}
                onClick={() => {
                  setKind("music");
                  if (artist === "Cabina Cocoteo FM") setArtist("");
                }}
              >
                <Music size={14} /> Canción
              </button>
              <button
                type="button"
                data-active={kind === "locucion"}
                onClick={() => {
                  setKind("locucion");
                  if (!artist.trim()) setArtist("Cabina Cocoteo FM");
                }}
              >
                <Mic size={14} /> Locución / Jingle
              </button>
            </div>

            <div className="cabina-segmented" role="group" aria-label="Origen del audio">
              <button
                type="button"
                data-active={sourceMode === "upload"}
                onClick={() => setSourceMode("upload")}
              >
                <Upload size={14} /> Subir archivo (Supabase Gratis)
              </button>
              <button
                type="button"
                data-active={sourceMode === "url"}
                onClick={() => setSourceMode("url")}
              >
                <Link2 size={14} /> Pegar URL externa (R2 / HTTPS)
              </button>
            </div>
          </div>

          <form onSubmit={handleAddTrack}>
            {sourceMode === "upload" ? (
              <div className="cabina-field">
                <label htmlFor="audio-file">
                  Archivo de audio (MP3, M4A/AAC, OGG, WAV · hasta 50 MB · recomendado 128 kbps)
                </label>
                <div className="cabina-file-box">
                  <input
                    key={`audio-${fileInputKey}`}
                    id="audio-file"
                    type="file"
                    accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.webm,.flac"
                    onChange={(e) =>
                      void handleAudioFileChange(e.target.files?.[0] ?? null)
                    }
                  />
                  {audioFile && (
                    <span className="cabina-hint">
                      Seleccionado: <strong>{audioFile.name}</strong> (
                      {(audioFile.size / (1024 * 1024)).toFixed(2)} MB)
                      {detectingDuration ? " · Leyendo duración…" : ""}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="cabina-field">
                <label htmlFor="audio-url">
                  URL HTTPS directa del audio (Cloudflare R2, CDN o almacenamiento público con CORS)
                </label>
                <div className="cabina-inline-row">
                  <input
                    id="audio-url"
                    type="url"
                    className="cabina-input"
                    placeholder="https://pub-xxxx.r2.dev/musica/cancion.mp3"
                    value={audioUrl}
                    onChange={(e) => setAudioUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    className="cabina-btn"
                    onClick={() => void handleDetectUrlDuration()}
                    disabled={detectingDuration || !audioUrl.trim()}
                  >
                    {detectingDuration ? "Leyendo…" : "Detectar duración"}
                  </button>
                </div>
              </div>
            )}

            <div className="cabina-form-grid">
              <div className="cabina-field">
                <label htmlFor="track-title">
                  {kind === "locucion" ? "Nombre de la locución" : "Título de la canción"}
                </label>
                <input
                  id="track-title"
                  className="cabina-input"
                  placeholder={
                    kind === "locucion"
                      ? "Ej. Saludo desde Leonida #1"
                      : "Ej. Dákiti"
                  }
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  required
                />
              </div>

              <div className="cabina-field">
                <label htmlFor="track-artist">
                  {kind === "locucion" ? "Locutor / Cabina" : "Artista"}
                </label>
                <input
                  id="track-artist"
                  className="cabina-input"
                  placeholder={
                    kind === "locucion"
                      ? "Cabina Cocoteo FM"
                      : "Ej. Bad Bunny & Jhayco"
                  }
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  maxLength={120}
                />
              </div>

              <div className="cabina-field">
                <label htmlFor="track-duration">
                  Duración en segundos {detectingDuration ? "(detectando…)" : "(auto-detectada)"}
                </label>
                <input
                  id="track-duration"
                  type="number"
                  min={1}
                  max={7200}
                  className="cabina-input"
                  placeholder="Ej. 205"
                  value={durationSec}
                  onChange={(e) => setDurationSec(e.target.value)}
                  required
                />
              </div>

              <div className="cabina-field">
                <label htmlFor="track-artwork">
                  Carátula opcional (URL HTTPS o subir imagen)
                </label>
                <input
                  id="track-artwork"
                  type="url"
                  className="cabina-input"
                  placeholder="Dejar vacío para usar portada de Cocoteo FM"
                  value={artworkUrl}
                  onChange={(e) => setArtworkUrl(e.target.value)}
                />
                <input
                  key={`cover-${fileInputKey}`}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  style={{ fontSize: 12, marginTop: 4 }}
                  onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)}
                />
              </div>
            </div>

            <div className="cabina-inline-row" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <p className="cabina-hint">
                Tip: exporta música en MP3 128 kbps y locuciones en MP3 96 kbps mono (-14 LUFS) para maximizar tu cuota gratis.
              </p>
              <button
                type="submit"
                className="cabina-btn cabina-btn-primary"
                disabled={submitting || detectingDuration}
              >
                {submitting
                  ? "Subiendo y guardando…"
                  : kind === "locucion"
                    ? "Agregar locución"
                    : "Agregar canción"}
              </button>
            </div>
          </form>
        </section>

        <section className="cabina-card">
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              marginBottom: 14,
            }}
          >
            <h2 style={{ margin: 0 }}>Repertorio ({tracks.length})</h2>
            <div className="cabina-segmented" style={{ marginBottom: 0 }}>
              <button
                type="button"
                data-active={listFilter === "all"}
                onClick={() => setListFilter("all")}
              >
                Todas ({tracks.length})
              </button>
              <button
                type="button"
                data-active={listFilter === "music"}
                onClick={() => setListFilter("music")}
              >
                <Music size={13} /> Música ({musicCount})
              </button>
              <button
                type="button"
                data-active={listFilter === "locucion"}
                onClick={() => setListFilter("locucion")}
              >
                <Mic size={13} /> Locuciones ({locucionCount})
              </button>
            </div>
          </div>

          {!filteredTracks.length ? (
            <p className="cabina-hint">
              No hay pistas en esta vista todavía. Agrega canciones o audios de locución arriba.
            </p>
          ) : (
            <div className="cabina-track-list">
              {filteredTracks.map((track) => {
                const sameKind = tracks.filter((t) => t.kind === track.kind);
                const indexInKind = sameKind.findIndex((t) => t.id === track.id);
                const isBusy = busyTrackId === track.id;
                return (
                  <article
                    key={track.id}
                    className="cabina-track-item"
                    data-active={String(track.active)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      className="cabina-track-thumb"
                      src={track.artwork_url || "/art/station-cover.jpg"}
                      alt=""
                    />
                    <div className="cabina-track-info">
                      <div className="cabina-track-title">
                        <span
                          className={`cabina-pill ${
                            track.kind === "locucion"
                              ? "cabina-pill-locucion"
                              : "cabina-pill-music"
                          }`}
                        >
                          {track.kind === "locucion" ? "Locución" : "Música"} #{indexInKind + 1}
                        </span>
                        <span>{track.title}</span>
                        {!track.active && (
                          <span className="cabina-pill cabina-pill-muted">
                            Pausada
                          </span>
                        )}
                      </div>
                      <div className="cabina-track-sub">
                        {track.artist || "Cocoteo FM"} · {formatDuration(track.duration_sec)} ·{" "}
                        {track.storage_path ? "Supabase Storage" : "URL externa"}
                      </div>
                    </div>

                    <audio
                      className="cabina-track-audio"
                      controls
                      preload="none"
                      src={track.audio_url}
                    />

                    <div className="cabina-track-actions">
                      <button
                        type="button"
                        className="cabina-btn cabina-icon-btn"
                        title="Subir en el orden"
                        aria-label="Subir en el orden"
                        disabled={isBusy || indexInKind <= 0}
                        onClick={() => void handleMoveTrack(track, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="cabina-btn cabina-icon-btn"
                        title="Bajar en el orden"
                        aria-label="Bajar en el orden"
                        disabled={isBusy || indexInKind >= sameKind.length - 1}
                        onClick={() => void handleMoveTrack(track, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="cabina-btn cabina-icon-btn"
                        title={track.active ? "Pausar de la rotación" : "Activar en la rotación"}
                        aria-label={track.active ? "Pausar pista" : "Activar pista"}
                        disabled={isBusy}
                        onClick={() => void handleToggleActive(track)}
                      >
                        {track.active ? <Pause size={14} /> : <Play size={14} />}
                      </button>
                      <button
                        type="button"
                        className="cabina-btn cabina-btn-danger cabina-icon-btn"
                        title="Eliminar pista"
                        aria-label="Eliminar pista"
                        disabled={isBusy}
                        onClick={() => void handleDeleteTrack(track)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
