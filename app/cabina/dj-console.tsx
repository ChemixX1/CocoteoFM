"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { broadcastMix } from "@/lib/dj-live";
import type { DeckSide, MixerTrack } from "@/lib/mixcn-bridge";

export type SongRequest = { id:number; alias:string; body:string; artist:string };
const normalize = (text:string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

export default function DjConsole({tracks,requests,password}:{
  tracks:MixerTrack[]; requests:SongRequest[]; password:string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const transmission = useRef<AbortController | null>(null);
  const [state,setState] = useState<"off"|"starting"|"on">("off");
  const [ready,setReady] = useState(false);
  const [selectedRequest,setSelectedRequest] = useState("");
  const [choice,setChoice] = useState("");
  const [loading,setLoading] = useState(false);
  const [message,setMessage] = useState("");
  const request = requests.find(item => String(item.id) === selectedRequest);
  const candidates = request ? tracks.filter(t => normalize(t.title) === normalize(request.body)) : [];
  const match = candidates.find(t => normalize(t.artist) === normalize(request?.artist || "")) ?? (candidates.length === 1 ? candidates[0] : undefined);
  const selected = choice || match?.id || "";
  const sync = useCallback(() => {
    const mixer = frame.current?.contentWindow?.cocoteoMixer;
    if (mixer) { mixer.setCatalog(tracks); setReady(true); }
  },[tracks]);
  useEffect(sync,[sync]);
  useEffect(() => {
    const stop = () => transmission.current?.abort();
    window.addEventListener("pagehide",stop);
    return () => { window.removeEventListener("pagehide",stop); stop(); };
  },[]);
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
    setState("starting"); setMessage("");
    try {
      await broadcastMix(mixer,password,controller.signal,error => {stop(); setMessage(error);});
      if (!controller.signal.aborted) setState("on");
    } catch(e) {
      if (!controller.signal.aborted) {stop(); setMessage(e instanceof Error ? e.message : "No se pudo iniciar la emisión.");}
    }
  }
  async function load(side:DeckSide) {
    const mixer = frame.current?.contentWindow?.cocoteoMixer;
    const track = tracks.find(t => t.id === selected);
    if (!mixer || !track) return;
    setLoading(true); setMessage("");
    try {
      await mixer.loadTrack(track.id,side);
      setMessage(`«${track.title}» lista en el plato ${side}.`);
    } catch (e) {setMessage(e instanceof Error ? e.message : "No se pudo cargar la pista.");}
    finally {setLoading(false);}
  }
  return <section className="cabina-card dj-console" aria-label="Mesa de DJ">
    <div className="dj-console-toolbar">
      <h2>Mesa de DJ</h2>
      <div className="cabina-inline-row">
        <button type="button" className="cabina-btn" onClick={() => void frame.current?.requestFullscreen().catch(() => {})}>Ampliar mesa</button>
        <button type="button" className={state === "on" ? "cabina-btn cabina-btn-danger" : "cabina-btn cabina-btn-primary"}
          disabled={!ready || state === "starting"} onClick={state === "on" ? stop : start}>
          {state === "on" ? "Terminar emisión" : state === "starting" ? "Abriendo emisión…" : "Emitir mezcla"}
        </button>
      </div>
    </div>
    <p className="cabina-hint" role="status">{state === "on" ? "Los oyentes escuchan la salida de la mesa." : "Preescucha en cabina. Pulsa Emitir mezcla para dar paso al DJ."}</p>
    <iframe ref={frame} onLoad={sync} src="/mixcn/index.html" title="MixCN · Mesa de mezclas" allow="autoplay; fullscreen" allowFullScreen />
    <div className="dj-requests">
      <label className="cabina-field">Pedidos de los oyentes
        <select className="cabina-input" value={selectedRequest} onChange={e=>{setSelectedRequest(e.target.value); setChoice(""); setMessage("");}}>
          <option value="">{requests.length ? "Selecciona un pedido" : "Sin pedidos"}</option>
          {[...requests].reverse().map(r=><option key={r.id} value={r.id}>{r.body} · {r.artist} — {r.alias}</option>)}
        </select>
      </label>
      <label className="cabina-field">Pista del repertorio
        <select className="cabina-input" value={selected} onChange={e=>setChoice(e.target.value)}>
          <option value="">Selecciona una pista</option>
          {tracks.map(t=><option key={t.id} value={t.id}>{t.title} · {t.artist}</option>)}
        </select>
      </label>
      <div className="cabina-inline-row">{(["A","B"] as const).map(side=><button key={side} type="button" className="cabina-btn"
        disabled={!selected || loading || !ready} onClick={()=>void load(side)}>Cargar en {side}</button>)}</div>
    </div>
    {request && !match && !choice && <p className="cabina-hint">Elige la pista correspondiente o añade el audio al repertorio.</p>}
    {message && <p role="status" className="cabina-hint">{message}</p>}
  </section>;
}
