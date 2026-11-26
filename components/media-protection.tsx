"use client";

import { useEffect } from "react";

const PROTECTED_MEDIA_SELECTOR = [
  "img",
  "picture",
  "canvas",
  ".header-brand",
  ".identity",
  ".nav-brand-logo",
  ".scene-image",
  ".vinyl-disc",
  ".player-stage",
  ".character-picker",
  ".character-circle",
  ".avatar",
  ".empty",
  ".chat-mixtape",
  ".payment-tile",
  ".receipt-qr-frame",
  ".binance-instructions",
  ".binance-qr",
  ".receipt-preview-hit",
  ".receipt-thumb",
  ".online-card",
  ".store-card",
  ".shelf-rows",
  ".section-heading-brand",
  ".section-rockstar-logo",
].join(", ");

const HERO_BACKDROP_SELECTOR =
  ".radio-hero, .hero-inner, .broadcast-stage, .station-column";

function isEditableOrCopyable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("input, textarea, [contenteditable='true'], .receipt-copy-value"),
  );
}

function isProtectedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (isEditableOrCopyable(target)) return false;
  return (
    target.matches(HERO_BACKDROP_SELECTOR) ||
    Boolean(target.closest(PROTECTED_MEDIA_SELECTOR))
  );
}

export default function MediaProtection() {
  useEffect(() => {
    const onDragStart = (event: DragEvent) => {
      if (isEditableOrCopyable(event.target)) return;
      event.preventDefault();
    };

    const onSelectStart = (event: Event) => {
      if (isProtectedTarget(event.target)) {
        event.preventDefault();
      }
    };

    const onCopy = (event: ClipboardEvent) => {
      if (isEditableOrCopyable(event.target)) return;
      if (isProtectedTarget(event.target)) {
        event.preventDefault();
        return;
      }
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const box = document.createElement("div");
      for (let i = 0; i < selection.rangeCount; i++) {
        box.appendChild(selection.getRangeAt(i).cloneContents());
      }
      if (box.querySelector("img, picture, svg, canvas")) {
        event.preventDefault();
        const text = selection.toString();
        if (text && event.clipboardData) {
          event.clipboardData.setData("text/plain", text);
        }
      }
    };

    document.addEventListener("dragstart", onDragStart, true);
    document.addEventListener("selectstart", onSelectStart, true);
    document.addEventListener("copy", onCopy, true);

    return () => {
      document.removeEventListener("dragstart", onDragStart, true);
      document.removeEventListener("selectstart", onSelectStart, true);
      document.removeEventListener("copy", onCopy, true);
    };
  }, []);

  return null;
}
