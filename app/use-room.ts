"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type Message = {
  id: number;
  nonce?: string;
  alias: string;
  kind: "chat" | "request";
  body: string;
  artist: string;
  sent: number;
};

export type Room = {
  messages: Message[];
  requests: Message[];
  connected: number;
  listeners: number;
  likes?: number;
};

export function useRoom(listening: boolean) {
  const [serverRoom, setServerRoom] = useState<Room>({
    messages: [],
    requests: [],
    connected: 0,
    listeners: listening ? 1 : 0,
  });
  const [optimisticMessages, setOptimisticMessages] = useState<Message[]>([]);
  const [online, setOnline] = useState(true);
  const [alias, setAlias] = useState("");
  const listeningRef = useRef(listening);
  const aliasRef = useRef(alias);
  const notify = useRef<() => void>(() => {});

  useEffect(() => {
    aliasRef.current = alias;
  }, [alias]);

  useEffect(() => {
    listeningRef.current = listening;
    notify.current();
  }, [listening]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const savedAlias = localStorage.getItem("cocoteo.alias")?.trim() || "";
      if (savedAlias && !/^Oyente [0-9A-F]{4}$/.test(savedAlias)) {
        setAlias(savedAlias);
        aliasRef.current = savedAlias;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const tab = crypto.randomUUID();
    let closed = false,
      busy = false,
      source: EventSource | null = null;
    let disconnectTimer: ReturnType<typeof setTimeout> | undefined;

    function applySnapshot(next: Room) {
      if (closed || !next || !Array.isArray(next.messages)) return;
      setServerRoom({
        messages: next.messages,
        requests: Array.isArray(next.requests) ? next.requests : [],
        connected: Math.max(1, Number(next.connected) || 1),
        listeners: Number(next.listeners) || 0,
        likes: typeof next.likes === "number" ? next.likes : undefined,
      });
      setOptimisticMessages((prev) => {
        if (!prev.length) return prev;
        const serverNonces = new Set(
          next.messages.map((m) => m.nonce).filter(Boolean),
        );
        const serverIds = new Set(next.messages.map((m) => m.id));
        return prev.filter((opt) => {
          if (opt.nonce && serverNonces.has(opt.nonce)) return false;
          if (opt.id > 0 && serverIds.has(opt.id)) return false;
          // Also match by alias + body within 10s if server didn't echo nonce
          const matched = next.messages.some(
            (m) =>
              m.alias === opt.alias &&
              m.body === opt.body &&
              Math.abs(m.sent - opt.sent) < 10000,
          );
          return !matched;
        });
      });
      setOnline(true);
    }

    async function heartbeat() {
      if (closed || busy) return;
      busy = true;
      try {
        const character = localStorage.getItem("cocoteo.character")?.trim() || "";
        const res = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab,
            listening: listeningRef.current,
            alias: aliasRef.current,
            character,
          }),
        });
        if (!res.ok) throw Error();
        const payload = (await res.json().catch(() => null)) as
          | ({ alias?: string } & Partial<Room>)
          | null;
        if (closed) return;
        if (payload && Array.isArray(payload.messages)) {
          applySnapshot(payload as Room);
        } else {
          setOnline(true);
        }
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
              try {
                applySnapshot(JSON.parse(event.data) as Room);
              } catch {
                /* ignore malformed frame */
              }
            }
          };
          source.onerror = () => {
            disconnectTimer ??= setTimeout(() => {
              if (!closed) setOnline(false);
            }, 6000);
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

  const addOptimisticMessage = useCallback((msg: Message) => {
    setOptimisticMessages((prev) => [...prev, msg]);
  }, []);

  const reconcileMessage = useCallback(
    (nonce: string, confirmed: Message | null) => {
      if (!confirmed) {
        setOptimisticMessages((prev) => prev.filter((m) => m.nonce !== nonce));
        return;
      }
      setOptimisticMessages((prev) =>
        prev.map((m) => (m.nonce === nonce ? { ...confirmed, nonce } : m)),
      );
    },
    [],
  );

  const room = useMemo<Room>(() => {
    if (!optimisticMessages.length) return serverRoom;
    const serverNonces = new Set(
      serverRoom.messages.map((m) => m.nonce).filter(Boolean),
    );
    const serverIds = new Set(serverRoom.messages.map((m) => m.id));
    const pending = optimisticMessages.filter((opt) => {
      if (opt.nonce && serverNonces.has(opt.nonce)) return false;
      if (opt.id > 0 && serverIds.has(opt.id)) return false;
      return true;
    });
    const combined = [...serverRoom.messages, ...pending].slice(-50);
    return {
      ...serverRoom,
      messages: combined,
    };
  }, [serverRoom, optimisticMessages]);

  function rename(value: string) {
    setAlias(value);
    aliasRef.current = value;
    localStorage.setItem("cocoteo.alias", value);
    void notify.current();
  }

  return {
    room,
    online,
    alias,
    rename,
    addOptimisticMessage,
    reconcileMessage,
  };
}
