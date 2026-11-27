"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { djEndpoint, receiveMix, type LiveSession } from "@/lib/dj-live";

export function useDjSession() {
  const [live, setLive] = useState<LiveSession | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let lastSuccess = Date.now();
    async function refresh() {
      try {
        const res = await fetch(djEndpoint, { cache:"no-store", signal:AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]) });
        if (!res.ok) throw new Error();
        const data = await res.json() as {live: LiveSession | null};
        if (controller.signal.aborted) return;
        lastSuccess = Date.now();
        setLive(prev => prev?.id === data.live?.id && prev?.title === data.live?.title && prev?.artist === data.live?.artist ? prev : data.live);
      } catch {
        if (!controller.signal.aborted && Date.now() - lastSuccess > 15_000) setLive(null);
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 1500);
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, []);
  return live;
}

export function useDjAudio(id:string | null, context:RefObject<AudioContext | null>, meter:RefObject<AnalyserNode | null>, volume:number) {
  const [connected, setConnected] = useState<string | null>(null);
  const gain = useRef<GainNode | null>(null);
  const level = useRef(volume);
  useEffect(() => {
    level.current = volume;
    if (gain.current) gain.current.gain.value = volume;
  }, [volume]);
  useEffect(() => {
    if (!id) return;
    let closed = false;
    let attempt: AbortController;
    let retry: ReturnType<typeof setTimeout>;
    let media: MediaStreamAudioSourceNode | null = null;
    // Attach the incoming track to a media element for the browser's WebRTC
    // playout clock. The audible path goes through the radio's gain and meter.
    const clock = new Audio();
    clock.muted = true;
    function release() {
      attempt?.abort();
      media?.disconnect();
      gain.current?.disconnect();
      gain.current = null;
      clock.srcObject = null;
    }
    function connect() {
      if (!id || closed) return;
      attempt = new AbortController();
      const signal = attempt.signal;
      const reconnect = () => {
        if (closed || signal.aborted) return;
        release();
        setConnected(null);
        retry = setTimeout(connect, 1000);
      };
      void receiveMix(id, signal, stream => {
        const ctx = context.current;
        if (!ctx || !meter.current || signal.aborted) return;
        const output = ctx.createGain();
        output.gain.value = level.current;
        media = ctx.createMediaStreamSource(stream);
        media.connect(output).connect(meter.current);
        gain.current = output;
        clock.srcObject = stream;
        void clock.play().catch(() => {});
        const ready = () => { if (!signal.aborted) setConnected(id); };
        const track = stream.getAudioTracks()[0];
        if (track.muted) track.addEventListener("unmute", ready, {once:true, signal});
        else ready();
      }, reconnect).catch(reconnect);
    }
    connect();
    return () => { closed = true; clearTimeout(retry); release(); setConnected(null); };
  }, [id, context, meter]);
  return Boolean(id && connected === id);
}
