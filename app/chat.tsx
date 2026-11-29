"use client";
/* eslint-disable @next/next/no-img-element */
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import type { Payment, PaymentMethod as PaymentMethodId } from "@/lib/payment";
import type { Message, useRoom } from "./use-room";
import { type Lang, localizeChatError, translations } from "@/lib/i18n";

const RequestPayment = lazy(() => import("./request-payment"));

const characterProfiles = [
  { id: "perfil-1", index: 1, image: "/art/profiles/perfil-1.webp", position: "42% 18%" },
  { id: "perfil-2", index: 2, image: "/art/profiles/perfil-2.webp", position: "50% 18%" },
  { id: "perfil-3", index: 3, image: "/art/profiles/perfil-3.webp", position: "42% 20%" },
  { id: "perfil-4", index: 4, image: "/art/profiles/perfil-4.webp", position: "48% 20%" },
] as const;

type CharacterId = (typeof characterProfiles)[number]["id"];

const characterById = new Map<string, (typeof characterProfiles)[number]>(
  characterProfiles.map((c) => [c.id, c]),
);

const quickReactions = [
  { id: "rose", payload: "🌹🌹🌹" },
  { id: "bolt", payload: "⚡⚡⚡" },
  { id: "alien", payload: "👽👽👽" },
  { id: "flame", payload: "🔥🔥🔥" },
] as const;

type ReactionId = (typeof quickReactions)[number]["id"];
const storageKey = "cocoteo.payment";

/** Renders the horizontal brand vector mark for each request payment container. */
function PaymentLogo({ id }: { id: PaymentMethodId }) {
  if (id === "paypal") {
    return (
      <img
        className="payment-wordmark payment-logo-paypal"
        src="/art/paypal-wordmark.svg"
        alt=""
        width={124}
        height={31}
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    );
  }

  if (id === "yape") {
    return (
      <img
        className="payment-yape-img"
        src="/art/yape-logo.webp"
        alt=""
        width={400}
        height={160}
        loading="lazy"
        decoding="async"
        draggable={false}
      />
    );
  }

  return (
    <img
      className="payment-wordmark payment-logo-binance"
      src="/art/binance-wordmark.svg"
      alt=""
      width={632}
      height={127}
      loading="lazy"
      decoding="async"
      draggable={false}
    />
  );
}

const reactionByPayload = new Map<string, ReactionId>(
  quickReactions.map((r) => [r.payload, r.id]),
);

// All contours sit on the same 16 × 16 grid so highlights stay readable at chat size.
const reactionArt = {
  rose: (
    <>
      <path fill="#287452" d="M9 7h2v3h-1v2H8v2H7v2H5v-3h2v-2h1V9h1zM2 9h3v1h2v3H4v-1H3v-1H2zM11 10h3v2h-2v1H9v-2h2z" />
      <path fill="#89d476" d="M2 9h3v1h1v1H4v-1H2zM11 10h3v1h-3z" />
      <path fill="#9c2451" d="M7 1h5v1h2v2h1v3h-1v2h-3v1H8V9H6V8H5V6H4V3h1V2h2z" />
      <path fill="#ed476a" d="M7 2h5v1h2v3h-2v2H8V7H6V5H5V3h2z" />
      <path fill="#ff99a7" d="M7 2h4v1H8v1H6V3h1zM10 4h3v2h-1V5h-2z" />
      <path fill="#bd2954" d="M8 4h2v1H9v1h2v1H8z" />
    </>
  ),
  bolt: (
    <>
      <path fill="#d77928" d="M8 0h6v2h-1v2h-1v2h-1v1h3v2h-2v2h-2v2H8v2H6v1H4v-3h1v-2h1v-1H2V8h1V6h2V4h1V2h2z" />
      <path fill="#ffc84a" d="M8 1h5v1h-1v2h-2v2H9v2h4v1h-2v2H9v2H7v1H6v-2h1V9H3V8h1V6h2V4h1V2h1z" />
      <path fill="#fff3a5" d="M8 1h4v1H9v2H8v2H6v2H4V6h2V4h1V2h1z" />
    </>
  ),
  alien: (
    <>
      <path fill="#386950" d="M5 1h6v1h2v1h1v2h1v5h-1v2h-2v1h-1v1H9v1H7v-1H5v-1H4v-1H2v-2H1V5h1V3h1V2h2z" />
      <path fill="#93df79" d="M5 2h6v1h2v2h1v4h-1v2h-2v2H9v1H7v-1H5v-2H3V9H2V5h1V3h2z" />
      <path fill="#c8f5a1" d="M5 3h4v1H6v1H4V4h1z" />
      <path fill="#253344" d="M3 6h2v1h2v3H5V9H4V8H3zM11 6h2v2h-1v1h-1v1H9V7h2zM7 11h2v1H7z" />
    </>
  ),
  flame: (
    <>
      <path fill="#c24847" d="M8 0h2v2h1v2h1v2h1V5h1v3h1v4h-1v2h-2v1h-2v1H6v-1H4v-1H2v-2H1V9h1V7h1V5h2v2h1V4h1V2h1z" />
      <path fill="#ff843e" d="M8 2h1v2h1v2h1v2h2V7h1v4h-1v2h-2v1H5v-1H3v-2H2V9h2V7h1v2h2V5h1z" />
      <path fill="#ffce63" d="M8 6h1v3h1v2h1v-1h1v3h-2v2H6v-1H5v-1H4v-3h1v1h2V9h1z" />
      <path fill="#fff0a3" d="M8 11h1v2h1v1H7v-1H6v-1h2z" />
    </>
  ),
} satisfies Record<ReactionId, React.ReactNode>;

function ReactionSprites({ id, size }: { id: ReactionId; size: number }) {
  return [0, 1, 2].map((index) => (
    <span
      key={index}
      className={`rx-sprite rx-${id}`}
      style={{ "--rx-i": index } as React.CSSProperties}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
        {reactionArt[id]}
      </svg>
    </span>
  ));
}

function buildOptimisticChatMessage(
  alias: string,
  character: CharacterId,
  body: string,
  nonce: string,
) {
  const sent = Date.now();
  return {
    id: -sent,
    nonce,
    alias,
    character,
    kind: "chat" as const,
    body,
    artist: "",
    sent,
  };
}

const MessageRows = memo(function MessageRows({ rows, alias, activeChar, lang }: {
  rows: Message[];
  alias: string;
  activeChar: (typeof characterProfiles)[number];
  lang: Lang;
}) {
  const clock = useMemo(() => new Intl.DateTimeFormat(lang === "en" ? "en-US" : "es", {
    hour: "2-digit", minute: "2-digit",
  }), [lang]);
  return rows.map((m) => {
    const date = new Date(m.sent);
    const charProfile =
      (m.character && characterById.get(m.character)) ||
      (m.alias === alias ? activeChar : characterProfiles[0]);
    return (
      <article className="message" key={m.nonce || m.id}>
        <span className="avatar" aria-hidden="true">
          <img
            className="character-avatar-img"
            src={charProfile.image}
            alt=""
            width={52}
            height={52}
            loading="lazy"
            decoding="async"
            draggable={false}
            style={{ objectPosition: charProfile.position }}
          />
        </span>
        <div className="message-bubble">
          <div className="author">
            <b>{m.alias}</b>
            <time dateTime={date.toISOString()}>
              {clock.format(date)}
            </time>
          </div>
          {m.kind === "request" ? (
            <p className="requested">
              <Music2 size={14} />
              {m.body} · {m.artist}
            </p>
          ) : reactionByPayload.has(m.body) ? (
            <p className="reaction-burst-row" role="img" aria-label={m.body}>
              <ReactionSprites
                id={reactionByPayload.get(m.body)!}
                size={22}
              />
            </p>
          ) : (
            <p>{m.body}</p>
          )}
        </div>
      </article>
    );
  });
});

const QuickReactionsBar = memo(function QuickReactionsBar({
  disabled,
  lang,
  onReact,
}: {
  disabled: boolean;
  lang: Lang;
  onReact: (payload: string) => void;
}) {
  const t = translations[lang].chat;
  return (
    <div className="quick-reactions" role="group" aria-label={t.quickReactionsAria}>
      {quickReactions.map((reaction) => (
        <button
          key={reaction.id}
          type="button"
          className="quick-reaction-btn"
          aria-label={t.reactionLabels[reaction.id]}
          disabled={disabled}
          onClick={() => onReact(reaction.payload)}
        >
          <span className={`quick-reaction-art rx-${reaction.id}`} aria-hidden="true">
            <ReactionSprites id={reaction.id} size={18} />
          </span>
        </button>
      ))}
    </div>
  );
});

function Chat({
  channel,
  lang,
}: {
  channel: ReturnType<typeof useRoom>;
  lang: Lang;
}) {
  const t = translations[lang].chat;
  const [tab, setTab] = useState<"chat" | "request">("chat"),
    [pickingProfile, setPickingProfile] = useState(false);
  const [selectedChar, setSelectedChar] = useState<CharacterId | null>(null),
    [usernameDraft, setUsernameDraft] = useState(""),
    [message, setMessage] = useState(""),
    [song, setSong] = useState(""),
    [artist, setArtist] = useState("");
  const [sending, setSending] = useState(false),
    [error, setError] = useState("");
  const [orderId, setOrderId] = useState("");
  const [selectedPayment, setSelectedPayment] = useState<PaymentMethodId | null>(null);
  const checkoutDraft = useRef({ key: "", id: "" });
  const verified = useRef(false);
  const onVerified = useCallback(() => { verified.current = true; }, []);
  const chatRef = useRef<HTMLElement>(null),
    iconRef = useRef<HTMLDivElement>(null),
    list = useRef<HTMLDivElement>(null),
    field = useRef<HTMLInputElement>(null),
    profileInputRef = useRef<HTMLInputElement>(null),
    stick = useRef(true),
    cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const container = chatRef.current;
    const icon = iconRef.current;
    if (!container || !icon) return;
    let lastKey = "";
    const syncCutout = () => {
      const w = icon.offsetWidth;
      const h = icon.offsetHeight;
      if (w <= 0 || h <= 0) return;
      const x = icon.offsetLeft;
      const y = icon.offsetTop;
      const key = `${x},${y},${w},${h}`;
      if (key === lastKey) return;
      lastKey = key;
      container.style.setProperty("--plane-x", `${x}px`);
      container.style.setProperty("--plane-y", `${y}px`);
      container.style.setProperty("--plane-w", `${w}px`);
      container.style.setProperty("--plane-h", `${h}px`);
    };
    syncCutout();
    const ro = new ResizeObserver(syncCutout);
    ro.observe(container);
    ro.observe(icon);
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const url = new URL(location.href);
      const returned = url.searchParams.get("payment");
      const saved = returned || sessionStorage.getItem(storageKey) || localStorage.getItem(storageKey);
      if (saved && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(saved)) {
        setOrderId(saved);
        setTab("request");
        sessionStorage.setItem(storageKey, saved);
      }
      if (returned) {
        url.searchParams.delete("payment");
        history.replaceState(history.state, "", url);
      }
      const savedChar = localStorage.getItem("cocoteo.character");
      if (characterProfiles.some((c) => c.id === savedChar)) {
        setSelectedChar(savedChar as CharacterId);
      }
    });
    return () => {
      cancelAnimationFrame(raf);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!error || cooldownTimer.current) return;
    const timer = setTimeout(() => setError(""), 1600);
    return () => clearTimeout(timer);
  }, [error]);

  const hasProfile = Boolean(channel.alias) && !pickingProfile;
  const effectiveCharId =
    selectedChar ||
    (channel.character && characterById.has(channel.character)
      ? (channel.character as CharacterId)
      : null);
  const activeChar =
    (effectiveCharId && characterById.get(effectiveCharId)) ?? characterProfiles[0];
  const listeners =
    channel.online && (channel.room?.connected ?? 0) > 0
      ? channel.room.connected
      : null;
  const listenerLabel = listeners == null
    ? t.listenerUnavailable
    : `${listeners} ${listeners === 1 ? t.listenerSingular : t.listenerPlural}`;
  const rows =
    (tab === "chat" ? channel.room?.messages : channel.room?.requests) || [];
  const last = rows.at(-1)?.nonce || rows.at(-1)?.id;
  useEffect(() => {
    if (list.current && stick.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [last, rows.length, tab]);
  function select(next: typeof tab) {
    if (verified.current && tab === "request") {
      leavePayment(null);
      setArtist("");
      setSong("");
      setSelectedPayment(null);
      checkoutDraft.current = { key: "", id: "" };
      verified.current = false;
    }
    setTab(next);
    setPickingProfile(false);
    setError("");
    stick.current = true;
  }
  function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    const clean = usernameDraft.trim();
    if (!selectedChar || !clean) return;
    localStorage.setItem("cocoteo.character", selectedChar);
    channel.rename(clean, selectedChar);
    setPickingProfile(false);
    setError("");
    requestAnimationFrame(() => field.current?.focus());
  }
  async function postMessage(body: string) {
    if (!hasProfile || !body) return false;
    setError("");
    const nonce = crypto.randomUUID();
    const chosenChar = effectiveCharId || characterProfiles[0].id;
    stick.current = true;
    channel.addOptimisticMessage(
      buildOptimisticChatMessage(channel.alias, chosenChar, body, nonce),
    );
    const payload = {
      alias: channel.alias,
      character: chosenChar,
      kind: "chat",
      body,
      nonce,
    };
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        message?: {
          id: number;
          nonce?: string;
          alias: string;
          kind: "chat" | "request";
          body: string;
          artist: string;
          sent: number;
        };
      } | null;
      if (!res.ok) {
        throw Error(
          (data?.error || "No se pudo enviar").replace(/\.$/, ""),
        );
      }
      if (data?.message) {
        channel.reconcileMessage(nonce, data.message);
      }
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
      cooldownTimer.current = setTimeout(() => {
        cooldownTimer.current = null;
        setError((curr) => (curr.includes("Espera un momento") ? "" : curr));
      }, 1520);
      stick.current = true;
      return true;
    } catch (e) {
      channel.reconcileMessage(nonce, null);
      setError(
        (e instanceof Error ? e.message : "No se pudo enviar").replace(
          /\.$/,
          "",
        ),
      );
      return false;
    }
  }
  function leavePayment(current: Payment | null) {
    if (current) {
      setSong(current.song);
      setArtist(current.artist);
      setSelectedPayment(current.method);
      checkoutDraft.current = {
        key: JSON.stringify([channel.alias, current.song, current.artist, current.method]), id: current.id,
      };
    }
    setOrderId("");
    sessionStorage.removeItem(storageKey);
    if (localStorage.getItem(storageKey) === orderId) localStorage.removeItem(storageKey);
    setError("");
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (tab === "chat") {
      const cleanBody = message.trim();
      if (!cleanBody) return;
      setMessage("");
      field.current?.focus();
      if (!(await postMessage(cleanBody))) {
        setMessage((curr) => curr || cleanBody);
      }
      return;
    }
    if (!hasProfile || sending || !song.trim() || !artist.trim()) return;
    if (!selectedPayment) { setError(t.selectPaymentError); return; }
    const key = JSON.stringify([channel.alias, song.trim(), artist.trim(), selectedPayment]);
    if (checkoutDraft.current.key !== key) checkoutDraft.current = { key, id: crypto.randomUUID() };
    const { id } = checkoutDraft.current;
    setSending(true);
    setError("");
    try {
      const result = await fetch("/api/payments", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, method: selectedPayment, alias: channel.alias, song: song.trim(), artist: artist.trim() }),
      });
      if (!result.ok) throw Error();
      sessionStorage.setItem(storageKey, id);
      localStorage.setItem(storageKey, id);
      setOrderId(id);
    } catch {
      setError(t.sendFailed);
    } finally {
      setSending(false);
    }
  }
  const canSend = hasProfile && !sending && (tab === "chat"
    ? channel.online && Boolean(message.trim())
    : Boolean(artist.trim() && song.trim()));
  const displayError = error ? localizeChatError(error, lang) : "";
  const paymentMethods: { id: PaymentMethodId; label: string }[] = [
    { id: "paypal", label: t.paypalCta }, { id: "yape", label: t.yapeCta }, { id: "binance", label: t.binanceCta },
  ];
  return (
    <section ref={chatRef} className="chat chat-glass" aria-labelledby="chat-title">
      <div className="chat-inner">
        <div className="chat-heading">
          <div ref={iconRef} className="chat-icon" aria-hidden="true" />
          <h2 id="chat-title">{t.title}</h2>
          <div
            className={"chat-status-pill" + (channel.online ? " connected" : "")}
            aria-live="polite"
          >
            <span className="chat-connection">
              <span className="status-dot" aria-hidden="true" />
              {channel.online ? t.online : t.connecting}
            </span>
            <span className="chat-listeners" aria-label={listenerLabel} title={listenerLabel}>
              <b>{listeners ?? "—"}</b>
            </span>
          </div>
        </div>
      <div className="tabs" role="group" aria-label={t.roomAria}>
        <button aria-pressed={hasProfile && tab === "chat"} onClick={() => select("chat")}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M14 19C17.771 19 19.657 19 20.828 17.828C21.999 16.656 22 14.771 22 11C22 7.229 22 5.343 20.828 4.172C19.656 3.001 17.771 3 14 3H10C6.229 3 4.343 3 3.172 4.172C2.001 5.344 2 7.229 2 11C2 14.771 2 16.657 3.172 17.828C3.825 18.482 4.7 18.771 6 18.898"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              stroke="currentColor"
            />
            <path
              d="M14 19C12.764 19 11.402 19.5 10.159 20.145C8.161 21.182 7.162 21.701 6.67 21.37C6.178 21.039 6.271 20.015 6.458 17.966L6.5 17.5"
              strokeWidth="2"
              strokeLinecap="round"
              stroke="currentColor"
            />
          </svg>
          {t.tabChat}
        </button>
        <button
          aria-pressed={hasProfile && tab === "request"}
          onClick={() => select("request")}
        >
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 11H15V13H3V11ZM3 6H15V8H3V6ZM3 16H12V18H3V16ZM17 7V15.05C16.6577 14.9805 16.3046 14.9835 15.9636 15.0588C15.6225 15.1341 15.301 15.28 15.0198 15.4872C14.7386 15.6943 14.5039 15.9581 14.3308 16.2615C14.1578 16.5649 14.0503 16.9012 14.0152 17.2488C13.9801 17.5963 14.0182 17.9473 14.127 18.2792C14.2359 18.6111 14.4131 18.9164 14.6472 19.1757C14.8813 19.4349 15.1671 19.6421 15.4863 19.7841C15.8054 19.9261 16.1507 19.9996 16.5 20C17.163 20 17.7989 19.7366 18.2678 19.2678C18.7366 18.7989 19 18.163 19 17.5V8H21V6H18C17.45 6 17 6.45 17 7Z"
              fill="currentColor"
            />
          </svg>
          {t.tabRequests}
        </button>
        <button
          type="button"
          className="profile-tab-edit"
          aria-label={t.editProfile}
          title={t.editProfile}
          aria-pressed={!hasProfile}
          onClick={() => {
            if (channel.alias) {
              setUsernameDraft(channel.alias);
              setSelectedChar((prev) => prev ?? effectiveCharId ?? characterProfiles[0].id);
              setPickingProfile((v) => !v);
              setError("");
            } else if (!selectedChar) {
              setSelectedChar(effectiveCharId ?? characterProfiles[0].id);
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M18.9524 1.04712C18.2811 0.376618 17.3711 0 16.4224 0C15.4736 0 14.5636 0.376618 13.8924 1.04712L12.9994 1.93912L18.0604 6.99912L18.9524 6.10812C19.6229 5.43685 19.9995 4.52688 19.9995 3.57812C19.9995 2.62935 19.6229 1.71838 18.9524 1.04712ZM1.94036 12.9991L11.9384 2.99912L16.9984 8.06012L7.00136 18.0601C6.59504 18.4667 6.08366 18.7524 5.52436 18.8851L0.924356 19.9791C0.799739 20.0089 0.669568 20.0063 0.546259 19.9715C0.42295 19.9367 0.310614 19.8708 0.219964 19.7803C0.129314 19.6897 0.0633727 19.5775 0.0284298 19.4542C-0.00651306 19.3309 -0.00929281 19.2008 0.0203556 19.0761L1.11636 14.4741C1.24936 13.9151 1.53536 13.4041 1.94136 12.9981M0.750356 0.999116H12.5254L11.0254 2.49912H0.750356C0.551443 2.49912 0.360678 2.4201 0.220025 2.27945C0.0793731 2.13879 0.000355577 1.94803 0.000355577 1.74912C0.000355577 1.5502 0.0793731 1.35944 0.220025 1.21879C0.360678 1.07813 0.551443 0.999116 0.750356 0.999116ZM0.750356 4.99912H8.52636L7.02636 6.49912H0.750356C0.551443 6.49912 0.360678 6.4201 0.220025 6.27945C0.0793731 6.13879 0.000355577 5.94803 0.000355577 5.74912C0.000355577 5.5502 0.0793731 5.35944 0.220025 5.21879C0.360678 5.07813 0.551443 4.99912 0.750356 4.99912ZM0.750356 8.99912H4.52636L3.02636 10.4991H0.750356C0.551443 10.4991 0.360678 10.4201 0.220025 10.2794C0.0793731 10.1388 0.000355577 9.94803 0.000355577 9.74912C0.000355577 9.5502 0.0793731 9.35944 0.220025 9.21879C0.360678 9.07813 0.551443 8.99912 0.750356 8.99912Z"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>
      {!hasProfile ? (
        <div className="profile-section" role="region" aria-label={t.editProfile}>
          <div className="profile-setup">
            <div className="character-picker" role="group" aria-label={t.charactersAria}>
              {characterProfiles.map((char) => (
                <button
                  key={char.id}
                  type="button"
                  className="character-circle"
                  data-selected={selectedChar === char.id || undefined}
                  aria-label={`${t.characterLabel} ${char.index}`}
                  aria-pressed={selectedChar === char.id}
                  onClick={() => {
                    setSelectedChar(char.id);
                    requestAnimationFrame(() => profileInputRef.current?.focus({ preventScroll: true }));
                  }}
                >
                  <img
                    className="character-avatar-img"
                    src={char.image}
                    alt=""
                    width={108}
                    height={108}
                    decoding="async"
                    draggable={false}
                    style={{ objectPosition: char.position }}
                  />
                </button>
              ))}
            </div>
            {!selectedChar ? (
              <strong className="setup-title">{t.selectCharacter}</strong>
            ) : (
              <form className="profile-form" onSubmit={saveProfile}>
                <input
                  ref={profileInputRef}
                  className="profile-name-input"
                  aria-label={t.usernameAria}
                  placeholder={t.usernamePlaceholder}
                  maxLength={24}
                  value={usernameDraft}
                  onChange={(e) => setUsernameDraft(e.target.value)}
                  required
                />
                <button
                  type="submit"
                  className="profile-save-button"
                  disabled={!usernameDraft.trim()}
                >
                  {t.saveProfile}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : tab === "request" && orderId ? (
        <Suspense fallback={<p role="status" className="receipt-method-note">{t.checkingPayment}</p>}>
          <RequestPayment key={orderId} id={orderId} lang={lang} onBack={leavePayment} onVerified={onVerified} />
        </Suspense>
      ) : (
        <>
          <div
            className="messages"
            ref={list}
            onScroll={(e) => {
              const n = e.currentTarget;
              stick.current = n.scrollHeight - n.scrollTop - n.clientHeight < 60;
            }}
            role="log"
            aria-label={tab === "chat" ? t.logChatAria : t.logRequestsAria}
            aria-live="polite"
          >
            {!rows.length ? (
              <div className="empty">
                <img className="chat-mixtape" src="/art/chat-mixtape.webp" alt="" width={108} height={74} decoding="async" draggable={false} />
                <strong>
                  {tab === "chat" ? t.emptyChat : t.emptyRequests}
                </strong>
              </div>
            ) : (
              <MessageRows rows={rows} alias={channel.alias} activeChar={activeChar} lang={lang} />
            )}
          </div>
          <div className="composer">
            {displayError && (
              <p className="composer-notice" role="alert">
                {displayError}
              </p>
            )}
            {tab === "chat" && (
              <QuickReactionsBar
                disabled={!channel.online || sending}
                lang={lang}
                onReact={(payload) => void postMessage(payload)}
              />
            )}
            <form onSubmit={send}>
              {tab === "request" ? (
                <>
                  <p className="request-fee-note">{t.requestFeeNote}</p>
                  <div className="request-fields">
                    <input
                      ref={field}
                      className="request-input"
                      placeholder={t.artistPlaceholder}
                      aria-label={t.artistPlaceholder}
                      value={artist}
                      maxLength={100}
                      onChange={(e) => setArtist(e.target.value)}
                      required
                    />
                    <input
                      className="request-input"
                      placeholder={t.songTitleAria}
                      aria-label={t.songTitleAria}
                      value={song}
                      maxLength={100}
                      onChange={(e) => setSong(e.target.value)}
                      required
                    />
                  </div>
                  <div
                    className="payment-methods"
                    role="group"
                    aria-label={t.paymentMethodsAria}
                    data-has-selection={selectedPayment !== null || undefined}
                  >
                    {paymentMethods.map((method) => (
                      <button
                        key={method.id}
                        type="button"
                        className={`payment-tile payment-${method.id}`}
                        aria-label={method.label}
                        aria-pressed={selectedPayment === method.id}
                        title={method.label}
                        onClick={() => {
                          setSelectedPayment((prev) =>
                            prev === method.id ? null : method.id,
                          );
                          setError((curr) =>
                            curr === t.selectPaymentError ? "" : curr,
                          );
                        }}
                      >
                        <PaymentLogo id={method.id} />
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    className="request-submit-button"
                    disabled={!canSend}
                  >
                    {t.continueCta}
                  </button>
                </>
              ) : (
                <div className="compose-line">
                  <input
                    ref={field}
                    aria-label={t.messageAria}
                    placeholder={t.writeMessagePlaceholder}
                    value={message}
                    maxLength={360}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                  />
                  <button
                    className="send-button"
                    aria-label={t.sendMessageAria}
                    disabled={!canSend}
                  >
                    <svg width="17" height="17" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                      <g clipPath="url(#send-plane-clip)">
                        <path
                          d="M27.5625 0.171875C27.9063 0.421875 28.0469 0.755208 27.9844 1.17188L23.9844 25.1719C23.9323 25.474 23.7657 25.7083 23.4844 25.875C23.3386 25.9583 23.1771 26 23 26C22.8854 26 22.7604 25.974 22.625 25.9219L15.5469 23.0312L11.7657 27.6406C11.5782 27.8802 11.3229 28 11 28C10.8646 28 10.75 27.9792 10.6563 27.9375C10.4584 27.8646 10.2995 27.7422 10.1797 27.5703C10.0599 27.3984 10 27.2083 10 27V21.5469L23.5 5L6.7969 19.4531L0.625027 16.9219C0.23961 16.776 0.0312771 16.4896 2.71267e-05 16.0625C-0.0208062 15.6458 0.14586 15.3385 0.500027 15.1406L26.5 0.140625C26.6563 0.046875 26.8229 0 27 0C27.2084 0 27.3959 0.0572917 27.5625 0.171875Z"
                          fill="currentColor"
                        />
                      </g>
                      <defs>
                        <clipPath id="send-plane-clip">
                          <rect width="28" height="28" fill="white" />
                        </clipPath>
                      </defs>
                    </svg>
                  </button>
                </div>
              )}
            </form>
          </div>
        </>
      )}
      </div>
    </section>
  );
}

export default memo(Chat);
