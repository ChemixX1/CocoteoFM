"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type Message = {
  id: number;
  nonce?: string;
  alias: string;
  character?: string;
  avatar_url?: string;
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

function preserveMessages(previous: Message[], next: Message[]) {
  return previous.length === next.length && next.every((message, i) => {
    const old = previous[i];
    return old.id === message.id && old.nonce === message.nonce && old.sent === message.sent &&
      old.alias === message.alias && old.character === message.character &&
      old.body === message.body && old.artist === message.artist && old.kind === message.kind;
  }) ? previous : next;
}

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
  const [character, setCharacter] = useState("");
  const [liked, setLiked] = useState<boolean | undefined>(undefined);
  const listeningRef = useRef(listening);
  const aliasRef = useRef(alias);
  const characterRef = useRef(character);
  const profileDirtyRef = useRef(false);
  const lastIdRef = useRef("");
  const notify = useRef<() => void>(() => {});

  useEffect(() => {
    aliasRef.current = alias;
  }, [alias]);

  useEffect(() => {
    characterRef.current = character;
  }, [character]);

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
      const savedChar = localStorage.getItem("cocoteo.character")?.trim() || "";
      if (/^perfil-[1-4]$/.test(savedChar)) {
        setCharacter(savedChar);
        characterRef.current = savedChar;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const tab = crypto.randomUUID();
    const controller = new AbortController();
    const supportsStream = typeof EventSource !== "undefined";
    let busy = false, queued = false, registered = false, away = false;
    let source: EventSource | null = null;
    let disconnectTimer: ReturnType<typeof setTimeout> | undefined;

    function applySnapshot(next: Room) {
      if (controller.signal.aborted || !next || !Array.isArray(next.messages)) return;
      setServerRoom(previous => {
        const messages = preserveMessages(previous.messages, next.messages);
        const requests = preserveMessages(previous.requests, Array.isArray(next.requests) ? next.requests : []);
        const connected = Math.max(1, Number(next.connected) || 1);
        const listeners = Number(next.listeners) || 0;
        const likes = typeof next.likes === "number" ? next.likes : undefined;
        if (messages === previous.messages && requests === previous.requests &&
            connected === previous.connected && listeners === previous.listeners && likes === previous.likes)
          return previous;
        return { messages, requests, connected, listeners, likes };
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

    function closeStream() {
      clearTimeout(disconnectTimer);
      disconnectTimer = undefined;
      if (source) {
        source.onopen = source.onmessage = source.onerror = null;
        source.close();
      }
      source = null;
    }

    function connectStream() {
      if (!registered || !supportsStream || away || document.hidden) return;
      if (source?.readyState === EventSource.CLOSED) closeStream();
      if (source) return;
      const streamUrl = lastIdRef.current
        ? "/api/room?last=" + encodeURIComponent(lastIdRef.current)
        : "/api/room";
      source = new EventSource(streamUrl);
      source.onopen = () => {
        clearTimeout(disconnectTimer);
        disconnectTimer = undefined;
        setOnline(true);
      };
      source.onmessage = (event) => {
        if (event.lastEventId) lastIdRef.current = event.lastEventId;
        try {
          applySnapshot(JSON.parse(event.data) as Room);
        } catch {
          /* ignore malformed frame */
        }
      };
      source.onerror = () => {
        disconnectTimer ??= setTimeout(() => {
          disconnectTimer = undefined;
          if (!controller.signal.aborted) void heartbeat();
        }, 6000);
      };
    }

    async function heartbeat() {
      if (controller.signal.aborted || away || busy) return;
      busy = true;
      const profileUpdated = profileDirtyRef.current;
      profileDirtyRef.current = false;
      try {
        const charVal = characterRef.current || localStorage.getItem("cocoteo.character")?.trim() || "";
        const includeSnapshot = !document.hidden &&
          (profileUpdated || !supportsStream || (registered && source?.readyState !== EventSource.OPEN));
        const res = await fetch("/api/presence", {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab,
            listening: listeningRef.current,
            alias: aliasRef.current,
            character: charVal,
            profileUpdated,
            includeSnapshot,
          }),
        });
        if (!res.ok) throw Error();
        const payload = (await res.json().catch(() => null)) as
          | ({ alias?: string; character?: string; liked?: boolean; snapshotId?: string } & Partial<Room>)
          | null;
        if (controller.signal.aborted || away) return;
        registered = true;
        if (typeof payload?.liked === "boolean") {
          setLiked(payload.liked);
        }
        if (typeof payload?.character === "string" && /^perfil-[1-4]$/.test(payload.character)) {
          if (!characterRef.current) {
            characterRef.current = payload.character;
            setCharacter(payload.character);
            localStorage.setItem("cocoteo.character", payload.character);
          }
        }
        if (typeof payload?.alias === "string" && !aliasRef.current && !/^Oyente [0-9A-F]{4}$/.test(payload.alias)) {
          aliasRef.current = payload.alias;
          setAlias(payload.alias);
          localStorage.setItem("cocoteo.alias", payload.alias);
        }
        if (typeof payload?.snapshotId === "string" && payload.snapshotId) {
          lastIdRef.current = payload.snapshotId;
        }
        if (!document.hidden && payload && Array.isArray(payload.messages) &&
            (profileUpdated || !source || source.readyState !== EventSource.OPEN)) {
          applySnapshot(payload as Room);
        } else {
          setOnline(true);
        }
        connectStream();
      } catch {
        if (!controller.signal.aborted && !away) setOnline(false);
      } finally {
        busy = false;
        if (queued) {
          queued = false;
          void heartbeat();
        }
      }
    }

    notify.current = () => {
      if (busy) queued = true;
      else void heartbeat();
    };
    void heartbeat();
    // Presence expires after 45 seconds. Keep the heartbeat independent of chat
    // so background audio listeners remain counted with the screen locked.
    const timer = setInterval(heartbeat, 20000);
    const visibility = () => {
      if (document.hidden) closeStream();
      else if (registered && supportsStream) connectStream();
      else void heartbeat();
    };
    const leave = () => {
      away = true;
      registered = false;
      closeStream();
      navigator.sendBeacon(
        "/api/presence",
        new Blob([JSON.stringify({ tab, leave: true })], {
          type: "application/json",
        }),
      );
    };
    const resume = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      away = false;
      notify.current();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", resume);
    return () => {
      controller.abort();
      clearInterval(timer);
      leave();
      notify.current = () => {};
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", resume);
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

  const rename = useCallback((value: string, nextCharacter?: string) => {
    setAlias(value);
    aliasRef.current = value;
    localStorage.setItem("cocoteo.alias", value);
    if (nextCharacter && /^perfil-[1-4]$/.test(nextCharacter)) {
      setCharacter(nextCharacter);
      characterRef.current = nextCharacter;
      localStorage.setItem("cocoteo.character", nextCharacter);
    }
    profileDirtyRef.current = true;
    void notify.current();
  }, []);

  return useMemo(
    () => ({
      room,
      online,
      alias,
      character,
      liked,
      rename,
      addOptimisticMessage,
      reconcileMessage,
    }),
    [room, online, alias, character, liked, rename, addOptimisticMessage, reconcileMessage],
  );
}
