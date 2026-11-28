"use client";

import { useLayoutEffect, useEffect, useRef, useState, type RefObject } from "react";
import { CreditCard, Maximize2, Minimize2, Radio, RefreshCw, Square } from "lucide-react";
import { MobileNavToggle, useMobileMenu, mobileNavDelay } from "@/components/mobile-nav";
import styles from "./actions-menu.module.css";

export default function CabinaActionsMenu({ frame, loading, onRefresh, broadcastState, ready, onBroadcast }: {
  frame: RefObject<HTMLIFrameElement | null>;
  loading: boolean;
  onRefresh: () => void;
  broadcastState: "off" | "starting" | "on";
  ready: boolean;
  onBroadcast: () => void;
}) {
  const menu = useMobileMenu();
  const dialog = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (!menu.mounted || !node) return;
    node.showModal();
    return () => node.close();
  }, [menu.mounted]);

  useEffect(() => {
    const mixer = frame.current;
    if (!expanded || !mixer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    mixer.classList.add(styles.expanded);
    const innerWindow = mixer.contentWindow;
    window.addEventListener("keydown", onKey);
    innerWindow?.addEventListener("keydown", onKey);
    return () => {
      mixer.classList.remove(styles.expanded);
      window.removeEventListener("keydown", onKey);
      innerWindow?.removeEventListener("keydown", onKey);
    };
  }, [expanded, frame]);

  async function expandMixer() {
    const mixer = frame.current;
    if (!mixer) return;
    menu.closeMenu();
    dialog.current?.close();
    if (document.fullscreenEnabled && mixer.requestFullscreen) {
      try {
        await mixer.requestFullscreen();
        return;
      } catch {
        // Mobile browsers can restrict native fullscreen to video.
      }
    }
    setExpanded(true);
  }

  return <>
    <MobileNavToggle menuOpen={menu.isOpen} onClick={menu.toggleMenu} openLabel="Abrir menú de cabina" closeLabel="Cerrar menú de cabina" controlsId="cabina-mobile-nav" />
    {menu.mounted && (
      <dialog ref={dialog} id="cabina-mobile-nav" aria-label="Menú de cabina"
        className={`p1-mobile-nav p1-mobile-nav-cabina ${styles.overlay}`}
        data-visible={menu.visible} onCancel={event => { event.preventDefault(); menu.closeMenu(); }}>
        <header className={`wrap header-inner ${styles.header}`}>
          <div className="header-brand">
            <img className="gta-logo" src="/art/gta-vi.webp" width={320} height={214} decoding="async" alt="Grand Theft Auto VI" draggable={false} />
            <span className="brand-divider" aria-hidden="true" />
            <span className="nav-brand-logo">
              <img className="cocoteo-logo" src="/art/cocoteo_fm_arqueado.svg" alt="Cocoteo FM" draggable={false} />
            </span>
          </div>
          <MobileNavToggle menuOpen={true} onClick={menu.closeMenu} closeLabel="Cerrar menú de cabina" controlsId="cabina-mobile-nav" />
        </header>
        <nav aria-label="Acciones de cabina" className={`p1-mobile-nav-list p1-mobile-nav-group ${styles.panel}`}
          data-visible={menu.visible} style={mobileNavDelay(0, menu.visible)}>
          <a className="p1-mobile-nav-link" href="/api/payments/review" target="_blank" rel="noreferrer" onClick={menu.closeMenu}>
            <CreditCard size={19} aria-hidden="true" />Pagos
          </a>
          <button type="button" className="p1-mobile-nav-link" disabled={loading} onClick={() => { menu.closeMenu(); onRefresh(); }}>
            <RefreshCw size={19} aria-hidden="true" />Actualizar
          </button>
          <button type="button" className="p1-mobile-nav-link" onClick={() => void expandMixer()}>
            <Maximize2 size={19} aria-hidden="true" />Ampliar mesa
          </button>
          <button type="button" className={`p1-mobile-nav-link ${styles.broadcast}`}
            data-live={broadcastState === "on"} disabled={!ready || broadcastState === "starting"}
            onClick={() => { onBroadcast(); menu.closeMenu(); }}>
            {broadcastState === "on" ? <Square size={18} aria-hidden="true" /> : <Radio size={19} aria-hidden="true" />}
            {broadcastState === "on" ? "Terminar emisión" : broadcastState === "starting" ? "Abriendo emisión…" : "Emitir mezcla"}
          </button>
        </nav>
      </dialog>
    )}
    {expanded && <button type="button" className={styles.restore} onClick={() => setExpanded(false)}>
      <Minimize2 size={16} />Reducir mesa
    </button>}
  </>;
}
