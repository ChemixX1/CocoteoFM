"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CircleHelp,
  Mic,
  Music,
  Upload,
} from "lucide-react";
import type {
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
  storage: StorageTarget | null;
  hasLiveStream: boolean;
  error?: string;
};

const SESSION_KEY = "cocoteo.cabina.pw";
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;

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

function CabinaCosmos({ interactive }: { interactive: boolean }) {
  const cosmosRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = cosmosRef.current;
    if (!interactive || !el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let rafId = 0;

    const tick = () => {
      rafId = 0;
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;
      el.style.setProperty("--cam-x", currentX.toFixed(4));
      el.style.setProperty("--cam-y", currentY.toFixed(4));
      el.style.setProperty("--cam-rx", `${(-currentY * 4.5).toFixed(3)}deg`);
      el.style.setProperty("--cam-ry", `${(currentX * 6).toFixed(3)}deg`);
      el.style.setProperty("--cam-tx", `${(-currentX * 14).toFixed(2)}px`);
      el.style.setProperty("--cam-ty", `${(-currentY * 10).toFixed(2)}px`);

      if (Math.abs(targetX - currentX) > 0.0005 || Math.abs(targetY - currentY) > 0.0005) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const scheduleTick = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetX = Math.max(-1, Math.min(1, (e.clientX / w - 0.5) * 2));
      targetY = Math.max(-1, Math.min(1, (e.clientY / h - 0.5) * 2));
      scheduleTick();
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
      scheduleTick();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("mouseleave", onPointerLeave);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", onPointerLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [interactive]);

  return (
    <div ref={cosmosRef} className="cabina-cosmos" aria-hidden="true">
      <div className="cabina-cosmos-camera">
        <div className="cabina-stars-depth cabina-stars-depth-far">
          <span className="cabina-stars cabina-stars-far" />
        </div>
        <div className="cabina-stars-depth cabina-stars-depth-mid">
          <span className="cabina-stars cabina-stars-mid" />
        </div>
        <div className="cabina-stars-depth cabina-stars-depth-near">
          <span className="cabina-stars cabina-stars-near" />
        </div>
      </div>
    </div>
  );
}

export default function CabinaPage() {
  const [password, setPassword] = useState("");
  const [passwordDraft, setPasswordDraft] = useState("");
  const [authed, setAuthed] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [tracks, setTracks] = useState<StationTrack[]>([]);
  const [requests, setRequests] = useState<SongRequest[]>([]);
  const [storage, setStorage] = useState<StorageTarget | null>(null);
  const [hasLiveStream, setHasLiveStream] = useState(false);
  const [savedLocucionEvery, setSavedLocucionEvery] = useState(3);

  // Add track form state
  const [kind, setKind] = useState<TrackKind>("music");
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [draggingAudio, setDraggingAudio] = useState(false);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [durationSec, setDurationSec] = useState("");
  const [detectingDuration, setDetectingDuration] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);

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
      setSavedLocucionEvery(data.schedule.locucion_every);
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
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (saved) {
        void loadState(saved).finally(() => {
          setCheckingSession(false);
        });
      } else {
        setCheckingSession(false);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [loadState]);

  useEffect(() => {
    if (!authed || !password) return;
    const poll = setInterval(() => {
      void loadState(password, true);
    }, 15000);
    return () => {
      clearInterval(poll);
    };
  }, [authed, password, loadState]);

  const handleLocucionEveryChange = useCallback(
    async (nextEvery: number) => {
      setSavedLocucionEvery(nextEvery);
      if (!password) return;
      try {
        await fetch("/api/station/manage", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${password}`,
          },
          body: JSON.stringify({
            action: "schedule",
            locucionEvery: nextEvery,
            resetEpoch: false,
          }),
        });
      } catch {
        /* sync silently */
      }
    },
    [password],
  );

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordDraft.trim()) return;
    await loadState(passwordDraft.trim());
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

  async function handleAddTrack(e: React.FormEvent) {
    e.preventDefault();
    if (!password || submitting) return;
    setError("");

    const parsedDuration = Math.round(Number(durationSec));
    if (!title.trim()) {
      setError("Escribe el título de la pista.");
      return;
    }
    if (!Number.isFinite(parsedDuration) || parsedDuration < 1) {
      setError("Indica una duración válida en segundos (mínimo 1).");
      return;
    }
    if (!audioFile) {
      setError("Selecciona un archivo de audio para subir.");
      return;
    }

    setSubmitting(true);
    try {
      if (!storage) {
        throw new Error("Supabase Storage no está configurado en el servidor.");
      }
      const folder = kind === "locucion" ? "locuciones" : "music";
      const uploaded = await uploadToSupabaseStorage(storage, folder, audioFile);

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
          audioUrl: uploaded.publicUrl,
          storagePath: uploaded.storagePath,
          artworkUrl: "",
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
      if (data.schedule) setSavedLocucionEvery(data.schedule.locucion_every);

      setTitle("");
      setArtist(kind === "locucion" ? "Cabina Cocoteo FM" : "");
      setDurationSec("");
      setAudioFile(null);
      setFileInputKey((k) => k + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar la pista.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!authed && checkingSession) {
    return <main className="cabina-shell cabina-shell-boot" aria-busy="true" />;
  }

  if (!authed) {
    return (
      <main className="cabina-shell cabina-shell-login">
        <CabinaCosmos interactive />
        <div className="cabina-login-stage">
          <div className="cabina-login-logos">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="cabina-gta-logo"
              src="/art/gta-vi.webp"
              width={320}
              height={214}
              decoding="async"
              alt="Grand Theft Auto VI"
              draggable={false}
            />
            <span className="cabina-topbar-divider" aria-hidden="true" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="cabina-brand-logo"
              src="/art/cocoteo_fm_arqueado.svg"
              alt="Cocoteo FM"
              draggable={false}
            />
          </div>

          <div className="cabina-card cabina-login-card">
            <div className="cabina-login-header">
              <h1>Centro de Control Cocoteo FM</h1>
              <p>
                Desde acá gestionamos la música, locuciones, pedidos y la secuencia de emisión en vivo.
              </p>
            </div>

            {error && (
              <div className="cabina-notice cabina-notice-error" role="alert">
                {error}
              </div>
            )}

            <form onSubmit={handleLogin}>
              <div className="cabina-field">
                <label htmlFor="cabina-pw" className="cabina-sr-only">
                  Contraseña de cabina
                </label>
                <input
                  id="cabina-pw"
                  type="password"
                  className="cabina-input cabina-login-input"
                  placeholder="Ingresa tu contraseña"
                  value={passwordDraft}
                  onChange={(e) => setPasswordDraft(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <button
                type="submit"
                className="cabina-btn cabina-login-submit"
                disabled={loading || !passwordDraft.trim()}
              >
                {loading ? "Verificando…" : "Entrar a cabina"}
              </button>
            </form>
          </div>
        </div>
        <a
          className="cabina-help-corner"
          href="https://mail.google.com/mail/?view=cm&fs=1&to=Jose.1manuel2k@gmail.com"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Ayuda por Gmail (Jose.1manuel2k@gmail.com)"
          title="Ayuda: Jose.1manuel2k@gmail.com"
        >
          <CircleHelp size={20} />
        </a>
      </main>
    );
  }

  return (
    <main className="cabina-shell">
      <CabinaCosmos interactive={false} />
      <div className="cabina-console-band">
        <DjConsole
          tracks={tracks}
          requests={requests}
          locucionEvery={savedLocucionEvery}
          onLocucionEveryChange={(every) => void handleLocucionEveryChange(every)}
          password={password}
          loading={loading}
          onRefresh={() => void loadState(password)}
        />
        <div className="cabina-studio-sections">
          {hasLiveStream && (
            <div className="cabina-notice cabina-notice-warn" style={{ marginBottom: 0 }}>
              <strong>Aviso:</strong> Tienes configurado <code>RADIO_STREAM_URL</code> (stream externo). Mientras esa variable exista, los oyentes escucharán el stream externo en lugar de esta playlist sincronizada.
            </div>
          )}

          {error && (
            <div className="cabina-notice cabina-notice-error" role="alert" style={{ marginBottom: 0 }}>
              {error}
            </div>
          )}

          <section className="cabina-studio-card">
          <h2>
            <Upload size={18} /> Agregar música o audio de locución
          </h2>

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

          <form onSubmit={handleAddTrack}>
            <div className="cabina-field">
              <label
                htmlFor="audio-file"
                className="cabina-dropzone"
                data-dragging={draggingAudio ? "true" : "false"}
                data-has-file={audioFile ? "true" : "false"}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingAudio(true);
                }}
                onDragLeave={() => setDraggingAudio(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingAudio(false);
                  const dropped = e.dataTransfer.files?.[0] ?? null;
                  if (dropped) void handleAudioFileChange(dropped);
                }}
              >
                <input
                  key={`audio-${fileInputKey}`}
                  id="audio-file"
                  className="cabina-dropzone-input"
                  type="file"
                  accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.webm,.flac"
                  onChange={(e) =>
                    void handleAudioFileChange(e.target.files?.[0] ?? null)
                  }
                />
                <span className="cabina-dropzone-icon" aria-hidden="true">
                  {audioFile ? (
                    kind === "locucion" ? <Mic size={20} /> : <Music size={20} />
                  ) : (
                    <Upload size={20} />
                  )}
                </span>
                <span className="cabina-dropzone-text">
                  {audioFile ? (
                    <>
                      <strong>{audioFile.name}</strong>
                      <span>
                        {(audioFile.size / (1024 * 1024)).toFixed(2)} MB
                        {detectingDuration ? " · Leyendo duración…" : " · Haz clic o arrastra otro archivo para reemplazar"}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>Haz clic o arrastra tu archivo de audio aquí</strong>
                      <span>MP3, M4A/AAC, OGG, WAV o FLAC · Hasta 50 MB</span>
                    </>
                  )}
                </span>
              </label>
            </div>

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
            </div>

            <div className="cabina-inline-row cabina-submit-row">
              <button
                type="submit"
                className="cabina-btn cabina-btn-primary cabina-submit-btn"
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
        </div>
        <footer className="cabina-footer">
          Creado, adaptado y mejorado por Jose Manuel Mejia Medina
        </footer>
      </div>
    </main>
  );
}
