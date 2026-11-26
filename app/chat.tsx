"use client";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import RequestPayment from "./request-payment";
import type { Payment, PaymentMethod as PaymentMethodId } from "@/lib/payment";
import type { useRoom } from "./use-room";
import { type Lang, localizeChatError, translations } from "@/lib/i18n";

const characterProfiles = [
  { id: "perfil-1", index: 1, image: "/art/profiles/perfil-1.png", position: "42% 18%" },
  { id: "perfil-2", index: 2, image: "/art/profiles/perfil-2.png", position: "50% 18%" },
  { id: "perfil-3", index: 3, image: "/art/profiles/perfil-3.png", position: "42% 20%" },
  { id: "perfil-4", index: 4, image: "/art/profiles/perfil-4.png", position: "48% 20%" },
] as const;

type CharacterId = (typeof characterProfiles)[number]["id"];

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
      <svg
        className="payment-logo-paypal"
        viewBox="0 0 124 31"
        fill="none"
        aria-hidden="true"
      >
        <path
          fill="#FFFFFF"
          d="M46.211,6.749h-6.839c-0.468,0-0.866,0.34-0.939,0.802l-2.766,17.537c-0.055,0.346,0.213,0.658,0.564,0.658h3.265c0.468,0,0.866-0.34,0.939-0.803l0.746-4.73c0.072-0.463,0.471-0.803,0.938-0.803h2.165c4.505,0,7.105-2.18,7.784-6.5c0.306-1.89,0.013-3.375-0.872-4.415C50.224,7.353,48.5,6.749,46.211,6.749z M47,13.154c-0.374,2.454-2.249,2.454-4.062,2.454h-1.032l0.724-4.583c0.043-0.277,0.283-0.481,0.563-0.481h0.473c1.235,0,2.4,0,3.002,0.704C47.027,11.668,47.137,12.292,47,13.154z"
        />
        <path
          fill="#FFFFFF"
          d="M66.654,13.075h-3.275c-0.279,0-0.52,0.204-0.563,0.481l-0.145,0.916l-0.229-0.332c-0.709-1.029-2.29-1.373-3.868-1.373c-3.619,0-6.71,2.741-7.312,6.586c-0.313,1.918,0.132,3.752,1.22,5.031c0.998,1.176,2.426,1.666,4.125,1.666c2.916,0,4.533-1.875,4.533-1.875l-0.146,0.91c-0.055,0.348,0.213,0.66,0.562,0.66h2.95c0.469,0,0.865-0.34,0.939-0.803l1.77-11.209C67.271,13.388,67.004,13.075,66.654,13.075z M62.089,19.449c-0.316,1.871-1.801,3.127-3.695,3.127c-0.951,0-1.711-0.305-2.199-0.883c-0.484-0.574-0.668-1.391-0.514-2.301c0.295-1.855,1.805-3.152,3.67-3.152c0.93,0,1.686,0.309,2.184,0.892C62.034,17.721,62.232,18.543,62.089,19.449z"
        />
        <path
          fill="#FFFFFF"
          d="M84.096,13.075h-3.291c-0.314,0-0.609,0.156-0.787,0.417l-4.539,6.686l-1.924-6.425c-0.121-0.402-0.492-0.678-0.912-0.678h-3.234c-0.393,0-0.666,0.384-0.541,0.754l3.625,10.638l-3.408,4.811c-0.268,0.379,0.002,0.9,0.465,0.9h3.287c0.312,0,0.604-0.152,0.781-0.408L84.564,13.97C84.826,13.592,84.557,13.075,84.096,13.075z"
        />
        <path
          fill="#38C0FF"
          d="M94.992,6.749h-6.84c-0.467,0-0.865,0.34-0.938,0.802l-2.766,17.537c-0.055,0.346,0.213,0.658,0.562,0.658h3.51c0.326,0,0.605-0.238,0.656-0.562l0.785-4.971c0.072-0.463,0.471-0.803,0.938-0.803h2.164c4.506,0,7.105-2.18,7.785-6.5c0.307-1.89,0.012-3.375-0.873-4.415C99.004,7.353,97.281,6.749,94.992,6.749z M95.781,13.154c-0.373,2.454-2.248,2.454-4.062,2.454h-1.031l0.725-4.583c0.043-0.277,0.281-0.481,0.562-0.481h0.473c1.234,0,2.4,0,3.002,0.704C95.809,11.668,95.918,12.292,95.781,13.154z"
        />
        <path
          fill="#38C0FF"
          d="M115.434,13.075h-3.273c-0.281,0-0.52,0.204-0.562,0.481l-0.145,0.916l-0.23-0.332c-0.709-1.029-2.289-1.373-3.867-1.373c-3.619,0-6.709,2.741-7.311,6.586c-0.312,1.918,0.131,3.752,1.219,5.031c1,1.176,2.426,1.666,4.125,1.666c2.916,0,4.533-1.875,4.533-1.875l-0.146,0.91c-0.055,0.348,0.213,0.66,0.564,0.66h2.949c0.467,0,0.865-0.34,0.938-0.803l1.771-11.209C116.053,13.388,115.785,13.075,115.434,13.075z M110.869,19.449c-0.314,1.871-1.801,3.127-3.695,3.127c-0.949,0-1.711-0.305-2.199-0.883c-0.484-0.574-0.666-1.391-0.514-2.301c0.297-1.855,1.805-3.152,3.67-3.152c0.93,0,1.686,0.309,2.184,0.892C110.816,17.721,111.014,18.543,110.869,19.449z"
        />
        <path
          fill="#38C0FF"
          d="M119.295,7.23l-2.807,17.858c-0.055,0.346,0.213,0.658,0.562,0.658h2.822c0.469,0,0.867-0.34,0.939-0.803l2.768-17.536c0.055-0.346-0.213-0.659-0.562-0.659h-3.16C119.578,6.749,119.338,6.953,119.295,7.23z"
        />
        <path
          fill="#FFFFFF"
          d="M7.266,29.154l0.523-3.322l-1.165-0.027H1.061L4.927,1.292C4.939,1.218,4.978,1.149,5.035,1.1c0.057-0.049,0.13-0.076,0.206-0.076h9.38c3.114,0,5.263,0.648,6.385,1.927c0.526,0.6,0.861,1.227,1.023,1.917c0.17,0.724,0.173,1.589,0.007,2.644l-0.012,0.077v0.676l0.526,0.298c0.443,0.235,0.795,0.504,1.065,0.812c0.45,0.513,0.741,1.165,0.864,1.938c0.127,0.795,0.085,1.741-0.123,2.812c-0.24,1.232-0.628,2.305-1.152,3.183c-0.482,0.809-1.096,1.48-1.825,2c-0.696,0.494-1.523,0.869-2.458,1.109c-0.906,0.236-1.939,0.355-3.072,0.355h-0.73c-0.522,0-1.029,0.188-1.427,0.525c-0.399,0.344-0.663,0.814-0.744,1.328l-0.055,0.299l-0.924,5.855l-0.042,0.215c-0.011,0.068-0.03,0.102-0.058,0.125c-0.025,0.021-0.061,0.035-0.096,0.035H7.266z"
        />
        <path
          fill="#38C0FF"
          d="M23.048,7.667L23.048,7.667L23.048,7.667c-0.028,0.179-0.06,0.362-0.096,0.55c-1.237,6.351-5.469,8.545-10.874,8.545H9.326c-0.661,0-1.218,0.48-1.321,1.132l0,0l0,0L6.596,26.83l-0.399,2.533c-0.067,0.428,0.263,0.814,0.695,0.814h4.881c0.578,0,1.069-0.42,1.16-0.99l0.048-0.248l0.919-5.832l0.059-0.32c0.09-0.572,0.582-0.992,1.16-0.992h0.73c4.729,0,8.431-1.92,9.513-7.476c0.452-2.321,0.218-4.259-0.978-5.622C24.022,8.286,23.573,7.945,23.048,7.667z"
        />
        <path
          fill="#9EE4FF"
          d="M21.754,7.151c-0.189-0.055-0.384-0.105-0.584-0.15c-0.201-0.044-0.407-0.083-0.619-0.117c-0.742-0.12-1.555-0.177-2.426-0.177h-7.352c-0.181,0-0.353,0.041-0.507,0.115C9.927,6.985,9.675,7.306,9.614,7.699L8.05,17.605l-0.045,0.289c0.103-0.652,0.66-1.132,1.321-1.132h2.752c5.405,0,9.637-2.195,10.874-8.545c0.037-0.188,0.068-0.371,0.096-0.55c-0.313-0.166-0.652-0.308-1.017-0.429C21.941,7.208,21.848,7.179,21.754,7.151z"
        />
        <path
          fill="#FFFFFF"
          d="M9.614,7.699c0.061-0.393,0.313-0.714,0.652-0.876c0.155-0.074,0.326-0.115,0.507-0.115h7.352c0.871,0,1.684,0.057,2.426,0.177c0.212,0.034,0.418,0.073,0.619,0.117c0.2,0.045,0.395,0.095,0.584,0.15c0.094,0.028,0.187,0.057,0.278,0.086c0.365,0.121,0.704,0.264,1.017,0.429c0.368-2.347-0.003-3.945-1.272-5.392C20.378,0.682,17.853,0,14.622,0h-9.38c-0.66,0-1.223,0.48-1.325,1.133L0.01,25.898c-0.077,0.49,0.301,0.932,0.795,0.932h5.791l1.454-9.225L9.614,7.699z"
        />
      </svg>
    );
  }

  if (id === "yape") {
    return (
      <Image
        className="payment-yape-img"
        src="/art/yape-logo.png"
        alt=""
        width={500}
        height={200}
        unoptimized
        draggable={false}
      />
    );
  }

  return (
    <svg
      className="payment-logo-binance"
      viewBox="0 0 632.014 126.611"
      fill="none"
      aria-hidden="true"
    >
      <polygon
        fill="#F3BA2F"
        points="38.171,53.203 62.759,28.616 87.36,53.216 101.667,38.909 62.759,0 23.864,38.896"
      />
      <rect
        x="3.644"
        y="53.188"
        transform="matrix(0.7071 0.7071 -0.7071 0.7071 48.7933 8.8106)"
        fill="#F3BA2F"
        width="20.233"
        height="20.234"
      />
      <polygon
        fill="#F3BA2F"
        points="38.171,73.408 62.759,97.995 87.359,73.396 101.674,87.695 101.667,87.703 62.759,126.611 23.863,87.716 23.843,87.696"
      />
      <rect
        x="101.64"
        y="53.189"
        transform="matrix(-0.7071 0.7071 -0.7071 -0.7071 235.5457 29.0503)"
        fill="#F3BA2F"
        width="20.234"
        height="20.233"
      />
      <polygon
        fill="#F3BA2F"
        points="77.271,63.298 77.277,63.298 62.759,48.78 52.03,59.509 52.029,59.509 50.797,60.742 48.254,63.285 48.254,63.285 48.234,63.305 48.254,63.326 62.759,77.831 77.277,63.313 77.284,63.305"
      />
      <path
        fill="#F3BA2F"
        d="M148.37,30.679h31.117c7.723,0,13.563,1.982,17.521,5.946c3.063,3.07,4.594,6.875,4.594,11.414v0.192c0,1.918-0.237,3.613-0.714,5.083c-0.476,1.472-1.112,2.797-1.907,3.98c-0.793,1.184-1.715,2.223-2.763,3.117c-1.049,0.896-2.176,1.664-3.383,2.302c3.882,1.472,6.938,3.469,9.166,5.995c2.227,2.527,3.342,6.028,3.342,10.503v0.191c0,3.07-0.59,5.755-1.771,8.058c-1.181,2.301-2.873,4.22-5.076,5.755c-2.203,1.535-4.852,2.685-7.948,3.453c-3.096,0.767-6.527,1.15-10.292,1.15H148.37V30.679z M176.376,57.822c3.262,0,5.852-0.558,7.769-1.678c1.918-1.119,2.877-2.926,2.877-5.419v-0.192c0-2.237-0.832-3.947-2.494-5.131c-1.663-1.183-4.061-1.775-7.193-1.775h-14.579v14.195H176.376z M180.309,84.871c3.261,0,5.817-0.59,7.673-1.774c1.854-1.183,2.782-3.022,2.782-5.516V77.39c0-2.238-0.864-4.012-2.59-5.324c-1.727-1.309-4.508-1.965-8.345-1.965h-17.073v14.771H180.309z"
      />
      <path fill="#F3BA2F" d="M223.875,30.679h14.772v67.141h-14.772V30.679z" />
      <path
        fill="#F3BA2F"
        d="M261.02,30.679h13.618l31.461,41.34v-41.34h14.579v67.141h-12.564l-32.516-42.682v42.682H261.02V30.679z"
      />
      <path
        fill="#F3BA2F"
        d="M365.398,30.2h13.619l28.776,67.62H392.35l-6.139-15.058h-28.391l-6.138,15.058h-15.061L365.398,30.2z M380.936,69.716l-8.921-21.772l-8.918,21.772H380.936z"
      />
      <path
        fill="#F3BA2F"
        d="M423.738,30.679h13.621l31.459,41.34v-41.34h14.579v67.141h-12.564l-32.516-42.682v42.682h-14.579V30.679z"
      />
      <path
        fill="#F3BA2F"
        d="M536.557,98.97c-4.926,0-9.496-0.896-13.717-2.685s-7.865-4.236-10.934-7.338c-3.07-3.101-5.469-6.762-7.193-10.982c-1.727-4.221-2.59-8.729-2.59-13.525v-0.191c0-4.796,0.863-9.287,2.59-13.476c1.725-4.188,4.123-7.865,7.193-11.03c3.068-3.165,6.746-5.66,11.029-7.482s9.018-2.733,14.197-2.733c3.131,0,5.992,0.257,8.582,0.767c2.59,0.513,4.939,1.215,7.051,2.11c2.111,0.896,4.059,1.983,5.852,3.261c1.787,1.28,3.451,2.686,4.986,4.221l-9.398,10.838c-2.625-2.365-5.293-4.221-8.01-5.563c-2.719-1.342-5.771-2.014-9.16-2.014c-2.814,0-5.42,0.544-7.816,1.631c-2.398,1.087-4.461,2.589-6.188,4.507c-1.725,1.918-3.068,4.141-4.029,6.666c-0.957,2.527-1.436,5.228-1.436,8.105v0.191c0,2.877,0.479,5.596,1.436,8.152c0.961,2.559,2.285,4.796,3.982,6.714c1.693,1.918,3.74,3.438,6.137,4.557c2.4,1.12,5.037,1.678,7.914,1.678c3.838,0,7.08-0.703,9.734-2.11c2.654-1.405,5.293-3.324,7.914-5.755l9.4,9.496c-1.727,1.855-3.52,3.518-5.371,4.987c-1.855,1.472-3.885,2.734-6.092,3.79c-2.205,1.054-4.621,1.855-7.24,2.397C542.756,98.697,539.816,98.97,536.557,98.97z"
      />
      <path
        fill="#F3BA2F"
        d="M581.467,30.679h50.547v13.141h-35.967v13.62h31.652v13.14h-31.652v14.1h36.449v13.14h-51.029V30.679z"
      />
    </svg>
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

function buildOptimisticChatMessage(alias: string, body: string, nonce: string) {
  const sent = Date.now();
  return {
    id: -sent,
    nonce,
    alias,
    kind: "chat" as const,
    body,
    artist: "",
    sent,
  };
}

export default function Chat({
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
    stick = useRef(true),
    cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const container = chatRef.current;
    const icon = iconRef.current;
    if (!container || !icon) return;
    const syncCutout = () => {
      const cRect = container.getBoundingClientRect();
      const iRect = icon.getBoundingClientRect();
      if (cRect.width > 0 && iRect.width > 0) {
        container.style.setProperty("--plane-x", `${(iRect.left - cRect.left).toFixed(1)}px`);
        container.style.setProperty("--plane-y", `${(iRect.top - cRect.top).toFixed(1)}px`);
        container.style.setProperty("--plane-w", `${iRect.width.toFixed(1)}px`);
        container.style.setProperty("--plane-h", `${iRect.height.toFixed(1)}px`);
      }
    };
    syncCutout();
    const ro = new ResizeObserver(syncCutout);
    ro.observe(container);
    ro.observe(icon);
    window.addEventListener("resize", syncCutout, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", syncCutout);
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
  const activeChar =
    characterProfiles.find((c) => c.id === selectedChar) ?? characterProfiles[0];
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
    channel.rename(clean);
    setPickingProfile(false);
    setError("");
    requestAnimationFrame(() => field.current?.focus());
  }
  async function postMessage(body: string) {
    if (!hasProfile || !body) return false;
    setError("");
    const nonce = crypto.randomUUID();
    stick.current = true;
    channel.addOptimisticMessage(
      buildOptimisticChatMessage(channel.alias, body, nonce),
    );
    const payload = {
      alias: channel.alias,
      character: selectedChar || characterProfiles[0].id,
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
              setSelectedChar((prev) => prev ?? characterProfiles[0].id);
              setPickingProfile((v) => !v);
              setError("");
            } else if (!selectedChar) {
              setSelectedChar(characterProfiles[0].id);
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
                  onClick={() => setSelectedChar(char.id)}
                >
                  <Image
                    className="character-avatar-img"
                    src={char.image}
                    alt=""
                    width={108}
                    height={108}
                    unoptimized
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
                  className="profile-name-input"
                  aria-label={t.usernameAria}
                  placeholder={t.usernamePlaceholder}
                  autoFocus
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
        <RequestPayment key={orderId} id={orderId} lang={lang} onBack={leavePayment} onVerified={onVerified} />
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
                <Image className="chat-mixtape" src="/art/chat-mixtape.webp" alt="" width={108} height={74} unoptimized draggable={false} />
                <strong>
                  {tab === "chat" ? t.emptyChat : t.emptyRequests}
                </strong>
              </div>
            ) : (
              rows.map((m) => (
                <article className="message" key={m.nonce || m.id}>
                  <span
                    className="avatar"
                    aria-hidden="true"
                    style={
                      m.alias === channel.alias
                        ? undefined
                        : ({
                            "--tint": String(
                              ([...m.alias].reduce(
                                (n, c) => n + c.charCodeAt(0),
                                0,
                              ) %
                                100) +
                                265,
                            ),
                          } as React.CSSProperties)
                    }
                  >
                    {m.alias === channel.alias ? (
                      <Image
                        className="character-avatar-img"
                        src={activeChar.image}
                        alt=""
                        width={52}
                        height={52}
                        unoptimized
                        draggable={false}
                        style={{ objectPosition: activeChar.position }}
                      />
                    ) : (
                      m.alias.slice(0, 1).toUpperCase()
                    )}
                  </span>
                  <div className="message-bubble">
                    <div className="author">
                      <b>{m.alias}</b>
                      <time dateTime={new Date(m.sent).toISOString()}>
                        {new Date(m.sent).toLocaleTimeString(lang === "en" ? "en-US" : "es", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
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
              ))
            )}
          </div>
          <div className="composer">
            {displayError && (
              <p className="composer-notice" role="alert">
                {displayError}
              </p>
            )}
            {tab === "chat" && (
              <div className="quick-reactions" role="group" aria-label={t.quickReactionsAria}>
                {quickReactions.map((reaction) => (
                  <button
                    key={reaction.id}
                    type="button"
                    className="quick-reaction-btn"
                    aria-label={t.reactionLabels[reaction.id]}
                    disabled={!channel.online || sending}
                    onClick={() => void postMessage(reaction.payload)}
                  >
                    <ReactionSprites id={reaction.id} size={18} />
                  </button>
                ))}
              </div>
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
