"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import CabinaActionsMenu from "./actions-menu";
import { broadcastMix } from "@/lib/dj-live";
import type { MixerTrack, SongRequestItem } from "@/lib/mixcn-bridge";

export type SongRequest = SongRequestItem;

export default function DjConsole({
  tracks,
  requests,
  locucionEvery,
  onLocucionEveryChange,
  password,
  loading,
  onRefresh,
}: {
  tracks: MixerTrack[];
  requests: SongRequest[];
  locucionEvery: number;
  onLocucionEveryChange?: (every: number) => void;
  password: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const transmission = useRef<AbortController | null>(null);
  const [state, setState] = useState<"off" | "starting" | "on">("off");
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");

  const sync = useCallback(() => {
    const mixer = frame.current?.contentWindow?.cocoteoMixer;
    if (mixer) {
      mixer.setCatalog(tracks);
      mixer.setRequests?.(requests);
      mixer.setLocucionEvery?.(locucionEvery);
      mixer.onLocucionEveryChange?.(onLocucionEveryChange ?? null);
      setReady(true);
    }
  }, [tracks, requests, locucionEvery, onLocucionEveryChange]);

  useEffect(sync, [sync]);

  useEffect(() => {
    const stop = () => transmission.current?.abort();
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  function stop() {
    transmission.current?.abort();
    transmission.current = null;
    setState("off");
  }

  async function start() {
    const mixer = frame.current?.contentWindow?.cocoteoMixer;
    if (!mixer || transmission.current) return;
    const controller = new AbortController();
    transmission.current = controller;
    setState("starting");
    setMessage("");
    try {
      await broadcastMix(
        mixer,
        password,
        controller.signal,
        (error) => {
          stop();
          setMessage(error);
        },
      );
      if (!controller.signal.aborted) setState("on");
    } catch (e) {
      if (!controller.signal.aborted) {
        stop();
        setMessage(e instanceof Error ? e.message : "No se pudo iniciar la emisión.");
      }
    }
  }

  return (
    <section className="dj-console" aria-label="Mesa de DJ">
      <div className="dj-console-toolbar-slot">
        <header className="dj-console-toolbar">
          <div className="cabina-inline-row cabina-topbar-brand">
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
            <h1 className="cabina-brand-heading">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="cabina-brand-logo"
                src="/art/cocoteo_fm_arqueado.svg"
                alt="Cocoteo FM"
                draggable={false}
              />
            </h1>
          </div>
          <div className="cabina-inline-row cabina-topbar-actions">
            <a className="cabina-topbar-btn cabina-desktop-action" href="/api/payments/review" target="_blank" rel="noreferrer">
              Pagos <ExternalLink size={14} />
            </a>
            <button type="button" className="cabina-topbar-btn cabina-desktop-action" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} /> Actualizar
            </button>
            <button type="button" className="cabina-topbar-btn cabina-desktop-action" onClick={() => void frame.current?.requestFullscreen().catch(() => {})}>
              Ampliar mesa
            </button>
            <button
              type="button"
              className={
                state === "on"
                  ? "cabina-topbar-btn cabina-btn-live cabina-btn-danger cabina-desktop-action"
                  : "cabina-topbar-btn cabina-btn-live cabina-btn-emit cabina-desktop-action"
              }
              disabled={!ready || state === "starting"}
              onClick={state === "on" ? stop : start}
            >
              {state !== "on" && <span className="cabina-emit-dot" aria-hidden="true" />}
              {state === "on"
                ? "Terminar emisión"
                : state === "starting"
                  ? "Abriendo emisión…"
                  : "Emitir mezcla"}
            </button>
            <CabinaActionsMenu frame={frame} loading={loading} onRefresh={onRefresh}
              broadcastState={state} ready={ready} onBroadcast={state === "on" ? stop : start} />
          </div>
        </header>
      </div>
      {message && (
        <p role="status" className="cabina-hint dj-console-status">
          {message}
        </p>
      )}
      <iframe
        ref={frame}
        onLoad={sync}
        src="/mixcn/index.html?v=11"
        title="MixCN · Mesa de mezclas"
        allow="autoplay; fullscreen"
        allowFullScreen
      />
    </section>
  );
}
