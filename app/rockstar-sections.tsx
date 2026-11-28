import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Play } from "lucide-react";
import { rockstarGames } from "@/lib/rockstar-games";
import { rockstarMerch, rockstarMerchCollection } from "@/lib/rockstar-merch";
import { type Lang, translations } from "@/lib/i18n";

const BLANK_COVER = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const INITIAL_SHELF_COVERS_PER_ROW = 5;

const onlineCardSpecs = [
  {
    key: "gtaPlus",
    image: "gta-plus",
    href: "https://www.rockstargames.com/gta-plus/join",
  },
  {
    key: "licensePlates",
    image: "license-plates",
    href: "https://www.rockstargames.com/gta-online/license-plates",
  },
  {
    key: "kortzCenter",
    image: "kortz-center",
    href: "https://www.rockstargames.com/?view=gta-online-the-kortz-center-heist-trailer",
  },
  {
    key: "careerProgress",
    image: "career-progress",
    href: "https://www.rockstargames.com/gta-online/career-progress",
  },
] as const;

export const JumpIntoOnline = memo(function JumpIntoOnline({ lang }: { lang: Lang }) {
  const t = translations[lang].online;
  return (
    <section
      className="online-section"
      aria-labelledby="jump-title"
      lang={lang === "en" ? "en" : undefined}
    >
      <div className="wrap">
        <h2 id="jump-title" className="section-heading-brand">
          <img
            className="section-rockstar-logo"
            src="/art/rockstar.webp"
            width={34}
            height={34}
            loading="lazy"
            decoding="async"
            alt=""
            aria-hidden="true"
            draggable={false}
          />
          <span>{t.heading}</span>
        </h2>
        <div className="online-grid">
          {onlineCardSpecs.map((spec) => {
            const card = t.cards[spec.key];
            return (
              <a
                className="online-card"
                key={spec.image}
                href={spec.href}
                target="_blank"
                rel="noreferrer"
                draggable={false}
              >
                <img
                  src={`/art/online/${spec.image}.webp`}
                  srcSet={`/art/online/${spec.image}-400.webp 400w, /art/online/${spec.image}.webp 720w`}
                  sizes="(max-width: 760px) calc(50vw - 29px), (max-width: 1280px) 22vw, 280px"
                  alt={card.name}
                  width="720"
                  height="1080"
                  loading="lazy"
                  fetchPriority="low"
                  decoding="async"
                  draggable={false}
                />
                <div className="online-copy">
                  {card.text && <p>{card.text}</p>}
                  <span className="online-action">
                    {spec.image === "kortz-center" && (
                      <Play aria-hidden="true" fill="currentColor" />
                    )}
                    {card.action}
                  </span>
                </div>
              </a>
            );
          })}
        </div>
      </div>
    </section>
  );
});

const storeProducts = [
  { ...rockstarMerch[5], isCover: true },
  { ...rockstarMerch[0], isCover: false },
  { ...rockstarMerch[1], isCover: false },
  { ...rockstarMerch[2], isCover: false },
  { ...rockstarMerch[3], isCover: false },
  { ...rockstarMerch[4], isCover: false },
];

export const RockstarStore = memo(function RockstarStore({ lang }: { lang: Lang }) {
  const t = translations[lang].store;
  return (
    <section className="rockstar-store" aria-labelledby="store-title">
      <div className="wrap">
        <div className="store-heading">
          <h2 id="store-title" className="section-heading-brand">
            <img
              className="section-rockstar-logo"
              src="/art/rockstar.webp"
              width={34}
              height={34}
              loading="lazy"
              decoding="async"
              alt=""
              aria-hidden="true"
              draggable={false}
            />
            <span>{t.heading}</span>
          </h2>
          <a className="store-cta" href={rockstarMerchCollection} target="_blank" rel="noreferrer">
            {t.cta} <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>

        <div className="store-grid">
          {storeProducts.map((product) => (
            <a
              className={`store-card${product.isCover ? " is-cover" : ""}`}
              key={product.href}
              href={product.href}
              target="_blank"
              rel="noreferrer"
              draggable={false}
            >
              <img
                src={product.image}
                srcSet={`${product.image.replace(".webp", "-400.webp")} 400w, ${product.image} 800w`}
                sizes="(max-width: 900px) calc(50vw - 29px), (max-width: 1280px) 30vw, 380px"
                alt={lang === "en" ? product.altEn : product.alt}
                width="800"
                height="800"
                loading="lazy"
                fetchPriority="low"
                decoding="async"
                draggable={false}
              />
              <ArrowUpRight className="store-card-mobile-arrow" size={16} aria-hidden="true" />
              <div className="store-card-overlay">
                <h3>{lang === "en" ? product.nameEn : product.name}</h3>
                <ArrowUpRight className="product-arrow" size={18} aria-hidden="true" />
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
});

const shelfRows = [
  rockstarGames.filter((_, index) => index % 2 === 0),
  rockstarGames.filter((_, index) => index % 2 === 1),
];

export const GameShelf = memo(function GameShelf({ lang }: { lang: Lang }) {
  const t = translations[lang].shelf;
  const rows = useRef<HTMLDivElement>(null);
  const [animated, setAnimated] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const unlock = useCallback(() => setUnlocked(true), []);

  useEffect(() => {
    if (!rows.current || !("IntersectionObserver" in window)) return;
    const desktopMotion = window.matchMedia("(min-width: 861px) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    let visible = false;
    const update = () => setAnimated(visible && desktopMotion.matches && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(rows.current);
    desktopMotion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      desktopMotion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const loadAll = animated || unlocked;

  return (
    <footer className="game-shelf" aria-label={t.footerAria}>
      <div ref={rows} className="shelf-rows" data-animated={animated || undefined}>
        {shelfRows.map((games, row) => (
          <div
            className="shelf-window"
            key={row}
            onPointerDown={loadAll ? undefined : unlock}
            onTouchStart={loadAll ? undefined : unlock}
            onScroll={loadAll ? undefined : unlock}
          >
            <div className="shelf-track">
              {(animated ? [false, true] : [false]).map((duplicate) => (
                <ul
                  key={String(duplicate)}
                  className="shelf-group"
                  aria-hidden={duplicate || undefined}
                >
                  {games.map((game, index) => {
                    const eager = loadAll || index < INITIAL_SHELF_COVERS_PER_ROW;
                    return (
                      <li key={game.image}>
                        <img
                          src={eager ? game.image : BLANK_COVER}
                          alt={duplicate ? "" : game.title}
                          width="248"
                          height="310"
                          loading="lazy"
                          fetchPriority="low"
                          decoding="async"
                          draggable={false}
                        />
                      </li>
                    );
                  })}
                </ul>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="wrap shelf-footer" lang="en">
        <p>
          This project is not created for monetization purposes, and if Rockstar requests the rights, I will transfer them completely. Contact via{" "}
          <a href="mailto:jose.1manuel2k@gmail.com">Email</a>. All rights reserved.
        </p>
      </div>
    </footer>
  );
});
