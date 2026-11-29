"use client";
import { memo, useEffect, useRef, useState } from "react";
import { ChevronDown, Radio, ShoppingBag } from "lucide-react";
import { MobileNavToggle, useMobileMenu } from "@/components/mobile-nav";
import { GameShelf, JumpIntoOnline, RockstarStore } from "./rockstar-sections";
import Player from "./player";
import Chat from "./chat";
import { useRoom } from "./use-room";
import { type Lang, translations } from "@/lib/i18n";
import { siteUrl } from "@/lib/site-url";

const gta = "https://www.rockstargames.com/VI";

const RadioHero = memo(function RadioHero({ lang }: { lang: Lang }) {
  const [playing, setPlaying] = useState(false);
  const [inView, setInView] = useState(true);
  const heroRef = useRef<HTMLElement>(null);
  const channel = useRoom(playing);
  const t = translations[lang];

  useEffect(() => {
    const el = heroRef.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={heroRef}
      className="radio-hero"
      aria-labelledby="station-title"
      data-inview={inView ? "true" : "false"}
    >
      <picture style={{ display: "contents" }}>
        <source media="(max-width: 520px)" srcSet="/art/hero/hero-sunset-phone.webp" />
        <source media="(max-width: 860px)" srcSet="/art/hero/hero-sunset-tablet.webp" />
        <img
          className="scene-image"
          src="/art/hero/hero-sunset.webp"
          srcSet="/art/hero/hero-sunset-1200.webp 1200w, /art/hero/hero-sunset.webp 1672w"
          sizes="100vw"
          width={1672}
          height={941}
          alt=""
          fetchPriority="high"
          decoding="async"
          draggable={false}
        />
      </picture>
      <div className="hero-inner wrap">
        <div className="broadcast-stage">
          <div className="station-column">
            <div className="location hero-location">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M11 9.86V16L12 18L13 16V9.86C14.72 9.41 16 7.86 16 6C16 3.79 14.21 2 12 2C9.79 2 8 3.79 8 6C8 7.86 9.28 9.41 11 9.86ZM12 4C13.1 4 14 4.9 14 6C14 7.1 13.1 8 12 8C10.9 8 10 7.1 10 6C10 4.9 10.9 4 12 4Z"
                  fill="currentColor"
                />
                <path
                  d="M15 14.17V16.18C18.29 16.59 20 17.59 20 18C20 18.51 17.25 20 12 20C6.75 20 4 18.51 4 18C4 17.6 5.71 16.59 9 16.18V14.17C5.25 14.59 2 15.83 2 18C2 20.75 7.18 22 12 22C16.82 22 22 20.75 22 18C22 15.82 18.75 14.59 15 14.17Z"
                  fill="currentColor"
                />
              </svg>
              {t.hero.location}
            </div>
            <Player
              onPlaying={setPlaying}
              lang={lang}
              liveLikes={channel.room?.likes}
              initialLiked={channel.liked}
            />
          </div>
          <Chat channel={channel} lang={lang} />
          <p className="station-description">
            <strong>{t.hero.stationStrong}</strong>{" "}
            {t.hero.stationBody}
          </p>
        </div>
      </div>
    </section>
  );
});

export default function Home() {
  const [lang, setLang] = useState<Lang>("es");
  const [radiosOpen, setRadiosOpen] = useState(false);
  const [mobileRadiosOpen, setMobileRadiosOpen] = useState(false);
  const atmosphereRef = useRef<HTMLDivElement>(null);
  const mobileMenu = useMobileMenu({
    breakpoint: 860,
    durationMs: 220,
    onAfterClose: () => setMobileRadiosOpen(false),
  });
  const t = translations[lang];
  const stations = [
    "Flash FM",
    "Afro Bank FM",
    "Back Country Radio",
    t.nav.allStations,
  ];

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const saved = localStorage.getItem("cocoteo.lang");
      if (saved === "es" || saved === "en") setLang(saved);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    // Browsers supporting CSS scroll-driven view() + timeline-scope run fade-hero on the GPU compositor with zero JS.
    if (
      typeof CSS !== "undefined" &&
      CSS.supports("animation-timeline", "view()") &&
      CSS.supports("timeline-scope", "--hero")
    ) {
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const atmosphere = atmosphereRef.current;
    const hero = document.querySelector<HTMLElement>(".radio-hero");
    if (!atmosphere || !hero) return;
    let limit = Math.max(260, hero.offsetHeight * 0.78);
    let lastValue = "";
    let raf = 0;
    const update = () => {
      raf = 0;
      const progress = Math.min(1, Math.max(0, window.scrollY / limit));
      const next = progress.toFixed(3);
      if (next === lastValue) return;
      lastValue = next;
      atmosphere.style.setProperty("--hero-scroll", next);
      hero.style.setProperty("--hero-scroll", next);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    const ro = new ResizeObserver(() => {
      limit = Math.max(260, hero.offsetHeight * 0.78);
      onScroll();
    });
    ro.observe(hero);
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.meta.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute("content", t.meta.description);
  }, [lang, t.meta.description, t.meta.title]);

  function toggleLang() {
    setLang((prev) => {
      const next: Lang = prev === "es" ? "en" : "es";
      localStorage.setItem("cocoteo.lang", next);
      return next;
    });
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "WebSite",
                "@id": siteUrl + "/#website",
                name: "Cocoteo FM",
                alternateName: [
                  "Cocoteo FM Radio",
                  "Cocoteo FM GTA 6",
                  "Cocoteo FM GTA VI",
                ],
                url: siteUrl + "/",
                inLanguage: ["es", "en"],
                description: translations.es.meta.description,
              },
              {
                "@type": "RadioStation",
                "@id": siteUrl + "/#radiostation",
                name: "Cocoteo FM",
                url: siteUrl + "/",
                image: siteUrl + "/art/hero/hero-sunset.webp",
                description: translations.es.meta.description,
                genre: [
                  "Latin",
                  "Reggaeton",
                  "Dembow",
                  "Latin Trap",
                  "Bachata",
                  "Merengue",
                ],
                inLanguage: ["es", "en"],
              },
              {
                "@type": "WebApplication",
                "@id": siteUrl + "/#webapp",
                name: "Cocoteo FM",
                url: siteUrl + "/",
                applicationCategory: "MultimediaApplication",
                operatingSystem: "Any",
                description: translations.es.meta.description,
                author: {
                  "@type": "Person",
                  name: "José Manuel Mejía Medina",
                },
              },
            ],
          }),
        }}
      />
      <header
        className="site-header"
        data-menu-mounted={mobileMenu.mounted ? "true" : undefined}
      >
        <div className="wrap header-inner">
          <div className="header-brand">
            <a className="identity" href={gta} target="_blank" rel="noreferrer" aria-label={t.nav.siteAria} draggable={false}>
              <img className="gta-logo" src="/art/gta-vi.webp" width={320} height={214} decoding="async" alt="Grand Theft Auto VI" draggable={false} />
            </a>
            <span className="brand-divider" aria-hidden="true" />
            <h1 id="station-title" className="nav-brand-logo">
              <span className="sr-only">{t.meta.title}</span>
              <img className="cocoteo-logo" src="/art/cocoteo_fm_arqueado.svg" width={173} height={48} decoding="async" alt="Cocoteo FM" draggable={false} />
            </h1>
          </div>
          <nav className="header-nav" aria-label={t.nav.navAria}>
            <div
              className="nav-radio-menu"
              data-open={radiosOpen || undefined}
              onMouseEnter={() => setRadiosOpen(true)}
              onMouseLeave={() => setRadiosOpen(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setRadiosOpen(false);
              }}
            >
              <button
                type="button"
                className="nav-radio"
                aria-expanded={radiosOpen}
                aria-controls="radio-links"
              >
                <Radio size={18} /> {t.nav.radios} <ChevronDown size={14} />
              </button>
              <div className="radio-dropdown">
                <div id="radio-links" className="radio-links">
                  {stations.map((station) => (
                    <button
                      key={station}
                      type="button"
                      className="radio-option"
                      aria-disabled="true"
                      aria-label={`${station} — ${t.nav.comingSoon}`}
                    >
                      <span className="radio-option-name">{station}</span>
                      <span className="radio-option-soon" aria-hidden="true">
                        {t.nav.comingSoon}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <a className="nav-link" href="https://www.rockstargames.com/downloads" target="_blank" rel="noreferrer">
              {t.nav.downloads}
            </a>
            <a className="nav-link" href="https://store.rockstargames.com/" target="_blank" rel="noreferrer">
              {t.nav.store}
            </a>
            <a className="nav-link" href="https://support.rockstargames.com/" target="_blank" rel="noreferrer">
              {t.nav.support}
            </a>
            <div className="nav-actions">
              <a className="buy-link" href="https://store.rockstargames.com/es/game/buy-gta-vi" target="_blank" rel="noreferrer">
                <ShoppingBag size={16} /> {t.nav.buyGame}
              </a>
              <button
                type="button"
                className="translate-btn"
                onClick={toggleLang}
                aria-label={t.nav.translateAria}
                title={t.nav.translateTitle}
                aria-pressed={lang === "en"}
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                  <path
                    d="M3 5H15M9 3V5M10.048 14.5C8.50771 12.9062 7.27503 11.0416 6.412 9M12.5 18H19.5M11 21L16 11L21 21M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    stroke="currentColor"
                  />
                </svg>
              </button>
            </div>
          </nav>
          <MobileNavToggle
            menuOpen={mobileMenu.isOpen}
            onClick={mobileMenu.toggleMenu}
            openLabel={t.nav.menuOpenAria}
            closeLabel={t.nav.menuCloseAria}
            controlsId="web-mobile-nav"
          />
        </div>
      </header>
      {mobileMenu.mounted ? (
        <nav
          id="web-mobile-nav"
          className="p1-mobile-nav p1-mobile-nav-web"
          aria-label={t.nav.navAria}
          data-visible={mobileMenu.visible ? "true" : "false"}
        >
          <div className="p1-mobile-nav-list">
            <div
              className="p1-mobile-nav-group"
              data-visible={mobileMenu.visible ? "true" : "false"}
            >
              <button
                type="button"
                className="p1-mobile-nav-link"
                aria-expanded={mobileRadiosOpen}
                aria-controls="mobile-radio-links"
                onClick={() => setMobileRadiosOpen((prev) => !prev)}
              >
                <Radio size={20} />
                <span>{t.nav.radios}</span>
                <ChevronDown
                  size={16}
                  className="p1-mobile-chevron"
                  data-open={mobileRadiosOpen ? "true" : "false"}
                />
              </button>
              {mobileRadiosOpen ? (
                <div id="mobile-radio-links" className="p1-mobile-radios">
                  {stations.map((station) => (
                    <button
                      key={station}
                      type="button"
                      className="radio-option p1-mobile-radio-option"
                      aria-disabled="true"
                      aria-label={`${station} — ${t.nav.comingSoon}`}
                    >
                      <span className="radio-option-name">{station}</span>
                      <span className="radio-option-soon" aria-hidden="true">
                        {t.nav.comingSoon}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <a
              className="p1-mobile-nav-link"
              data-visible={mobileMenu.visible ? "true" : "false"}
              href="https://www.rockstargames.com/downloads"
              target="_blank"
              rel="noreferrer"
              onClick={mobileMenu.closeMenu}
            >
              {t.nav.downloads}
            </a>
            <a
              className="p1-mobile-nav-link"
              data-visible={mobileMenu.visible ? "true" : "false"}
              href="https://store.rockstargames.com/"
              target="_blank"
              rel="noreferrer"
              onClick={mobileMenu.closeMenu}
            >
              {t.nav.store}
            </a>
            <a
              className="p1-mobile-nav-link"
              data-visible={mobileMenu.visible ? "true" : "false"}
              href="https://support.rockstargames.com/"
              target="_blank"
              rel="noreferrer"
              onClick={mobileMenu.closeMenu}
            >
              {t.nav.support}
            </a>
            <div
              className="p1-mobile-cta-wrap"
              data-visible={mobileMenu.visible ? "true" : "false"}
            >
              <a
                className="buy-link p1-mobile-buy-link"
                href="https://store.rockstargames.com/es/game/buy-gta-vi"
                target="_blank"
                rel="noreferrer"
                onClick={mobileMenu.closeMenu}
              >
                <ShoppingBag size={18} /> {t.nav.buyGame}
              </a>
            </div>
          </div>
          <div
            className="p1-mobile-bottom"
            data-visible={mobileMenu.visible ? "true" : "false"}
          >
            <button
              type="button"
              className="p1-mobile-icon-btn"
              onClick={toggleLang}
              aria-label={t.nav.translateAria}
              title={t.nav.translateTitle}
              aria-pressed={lang === "en"}
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <path
                  d="M3 5H15M9 3V5M10.048 14.5C8.50771 12.9062 7.27503 11.0416 6.412 9M12.5 18H19.5M11 21L16 11L21 21M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  stroke="currentColor"
                />
              </svg>
              <span>{lang === "es" ? "ES / EN" : "EN / ES"}</span>
            </button>
          </div>
        </nav>
      ) : null}
      <div className="page-shell">
        <div ref={atmosphereRef} className="page-atmosphere" aria-hidden="true" />
        <main>
          <RadioHero lang={lang} />
          <JumpIntoOnline lang={lang} />
          <RockstarStore lang={lang} />
        </main>
        <GameShelf lang={lang} />
      </div>
    </>
  );
}
