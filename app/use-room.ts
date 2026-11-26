"use client";
import { useEffect, useRef, useState } from "react";

export type Message = {
  id: number;
  alias: string;
  kind: "chat" | "request";
  body: string;
  artist: string;
  sent: number;
};
type Room = {
  messages: Message[];
  requests: Message[];
  connected: number;
  listeners: number;
};
export function useRoom(listening: boolean) {
  const [room, setRoom] = useState<Room | null>(null);
  const [online, setOnline] = useState(false);
  const [alias, setAlias] = useState("");
  const listeningRef = useRef(listening);
  const notify = useRef<() => void>(() => {});
  useEffect(() => {
    listeningRef.current = listening;
    notify.current();
  }, [listening]);
  useEffect(() => {
    const tab = crypto.randomUUID();
    let closed = false,
      busy = false,
      source: EventSource | null = null;
    let disconnectTimer: ReturnType<typeof setTimeout> | undefined;
    async function heartbeat() {
      if (closed || busy) return;
      busy = true;
      try {
        const res = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tab, listening: listeningRef.current }),
        });
        if (!res.ok) throw Error();
        await res.json().catch(() => null);
        if (closed) return;
        setAlias((old) => {
          if (old) return old;
          const saved = localStorage.getItem("cocoteo.alias")?.trim() || "";
          return /^Oyente [0-9A-F]{4}$/.test(saved) ? "" : saved;
        });
        if (!source) {
          source = new EventSource("/api/room");
          source.onmessage = (event) => {
            clearTimeout(disconnectTimer);
            disconnectTimer = undefined;
            if (!closed) {
              setRoom(JSON.parse(event.data));
              setOnline(true);
            }
          };
          source.onerror = () => {
            disconnectTimer ??= setTimeout(() => {
              if (!closed) setOnline(false);
            }, 3500);
          };
        }
      } catch {
        if (!closed) setOnline(false);
      } finally {
        busy = false;
      }
    }
    notify.current = heartbeat;
    void heartbeat();
    const timer = setInterval(heartbeat, 12000);
    const leave = () =>
      navigator.sendBeacon(
        "/api/presence",
        new Blob([JSON.stringify({ tab, leave: true })], {
          type: "application/json",
        }),
      );
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", heartbeat);
    return () => {
      closed = true;
      clearInterval(timer);
      clearTimeout(disconnectTimer);
      source?.close();
      leave();
      notify.current = () => {};
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", heartbeat);
    };
  }, []);
  function rename(value: string) {
    setAlias(value);
    localStorage.setItem("cocoteo.alias", value);
  }
  return { room, online, alias, rename };
}
