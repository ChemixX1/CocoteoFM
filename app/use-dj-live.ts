"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { djEndpoint, receiveMix, type LiveSession } from "@/lib/dj-live";
import { pollRadioStatus } from "./poll-radio-status";

export type PolledDjSession = {
  fetchedAt: number;
  live: LiveSession | null;
};

export function useDjSession(active: boolean): PolledDjSession | null {
  const [polled, setPolled] = useState<PolledDjSession | null>(null);
  useEffect(() => {
    if (!active) return;
    let lastSuccess = Date.now();
    return pollRadioStatus(async (signal) => {
      try {
        const res = await fetch(djEndpoint, { cache: "no-store", signal });
        if (!res.ok) throw new Error();
        const data = await res.json() as {live: LiveSession | null};
        if (signal.aborted) return;
        const now = Date.now();
        lastSuccess = now;
        setPolled({ fetchedAt: now, live: data.live });
      } catch {
        const failed = !signal.aborted || signal.reason?.name === "TimeoutError";
        if (failed && Date.now() - lastSuccess > 15_000) {
          setPolled({ fetchedAt: Date.now(), live: null });
        }
      }
    }, () => 4500, () => true);
  }, [active]);
  return active ? polled : null;
}

export function useDjAudio(id:string | null, context:RefObject<AudioContext | null>, meter:RefObject<AnalyserNode | null>, volume:number) {
  const [connected, setConnected] = useState<string | null>(null);
  const gain = useRef<GainNode | null>(null);
  const level = useRef(volume);
  useEffect(() => {
    level.current = volume;
    const node = gain.current;
    const ctx = context.current;
    if (node && ctx) {
      node.gain.setTargetAtTime(volume, ctx.currentTime, 0.04);
    } else if (node) {
      node.gain.value = volume;
    }
  }, [volume, context]);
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
