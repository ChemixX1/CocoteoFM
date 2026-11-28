"use client";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";

export function mobileNavDelay(index: number, visible: boolean): CSSProperties {
  return {
    "--p1-delay": visible ? `${300 + index * 50}ms` : "0ms",
  } as CSSProperties;
}

export function useMobileMenu({
  breakpoint = 860,
  durationMs = 600,
  onAfterClose,
}: {
  breakpoint?: number;
  durationMs?: number;
  onAfterClose?: () => void;
} = {}) {
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raf1Ref = useRef<number>(0);
  const raf2Ref = useRef<number>(0);
  const onAfterCloseRef = useRef(onAfterClose);

  useEffect(() => {
    onAfterCloseRef.current = onAfterClose;
  }, [onAfterClose]);

  const clearPending = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (raf1Ref.current) {
      cancelAnimationFrame(raf1Ref.current);
      raf1Ref.current = 0;
    }
    if (raf2Ref.current) {
      cancelAnimationFrame(raf2Ref.current);
      raf2Ref.current = 0;
    }
  }, []);

  const openMenu = useCallback(() => {
    clearPending();
    setIsOpen(true);
    setMounted(true);
    raf1Ref.current = requestAnimationFrame(() => {
      raf2Ref.current = requestAnimationFrame(() => {
        setVisible(true);
      });
    });
  }, [clearPending]);

  const closeMenu = useCallback(() => {
    clearPending();
    setIsOpen(false);
    setVisible(false);
    timerRef.current = setTimeout(() => {
      setMounted(false);
      timerRef.current = null;
      onAfterCloseRef.current?.();
    }, durationMs);
  }, [clearPending, durationMs]);

  const toggleMenu = useCallback(() => {
    if (isOpen) {
      closeMenu();
    } else {
      openMenu();
    }
  }, [isOpen, closeMenu, openMenu]);

  useEffect(() => () => clearPending(), [clearPending]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    const mql = window.matchMedia(`(min-width: ${breakpoint + 1}px)`);
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        clearPending();
        setIsOpen(false);
        setVisible(false);
        setMounted(false);
        onAfterCloseRef.current?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    mql.addEventListener("change", onMediaChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      mql.removeEventListener("change", onMediaChange);
    };
  }, [isOpen, breakpoint, closeMenu, clearPending]);

  useEffect(() => {
    if (!mounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mounted]);

  return {
    isOpen,
    mounted,
    visible,
    openMenu,
    closeMenu,
    toggleMenu,
  };
}

export function MobileNavToggle({
  menuOpen,
  onClick,
  openLabel = "Abrir menú",
  closeLabel = "Cerrar menú",
  controlsId,
  className,
}: {
  menuOpen: boolean;
  onClick: () => void;
  openLabel?: string;
  closeLabel?: string;
  controlsId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ? `p1-nav-toggle ${className}` : "p1-nav-toggle"}
      aria-label={menuOpen ? closeLabel : openLabel}
      aria-expanded={menuOpen}
      aria-controls={controlsId}
      data-open={menuOpen ? "true" : "false"}
      onClick={onClick}
    >
      <span className="p1-nav-toggle-inner" aria-hidden="true">
        <svg
          className="p1-nav-toggle-icon"
          data-menu="true"
          data-open={menuOpen ? "true" : "false"}
          viewBox="0 0 24 24"
          width="28"
          height="28"
        >
          <path d="M22 6H2V4h20v2ZM2 13h16v-2H2v2Zm0 7h20v-2H2v2Z" />
        </svg>
        <svg
          className="p1-nav-toggle-icon"
          data-close="true"
          data-open={menuOpen ? "true" : "false"}
          viewBox="0 0 24 24"
          width="28"
          height="28"
        >
          <path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41Z" />
        </svg>
      </span>
    </button>
  );
}
