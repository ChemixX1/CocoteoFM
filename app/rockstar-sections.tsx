import { useState } from "react";
import { ArrowUpRight, Pause, Play } from "lucide-react";
import { rockstarGames } from "@/lib/rockstar-games";
import { rockstarMerch, rockstarMerchCollection } from "@/lib/rockstar-merch";
import { type Lang, translations } from "@/lib/i18n";

const onlineCards = [
  {
    name: "GTA+",
    image: "gta-plus",
    text: "The premium Membership for GTA Online players.",
    action: "Learn More",
    href: "https://www.rockstargames.com/gta-plus/join",
  },
  {
    name: "License Plate Creator",
    image: "license-plates",
    text: "Create your own personalized license plates.",
    action: "Create Now",
    href: "https://www.rockstargames.com/gta-online/license-plates",
  },
  {
    name: "The Kortz Center Heist",
    image: "kortz-center",
    text: "",
    action: "Watch Trailer",
    href: "https://www.rockstargames.com/?view=gta-online-the-kortz-center-heist-trailer",
  },
  {
    name: "Career Progress",
    image: "career-progress",
    text: "See all the challenges that you’ve completed in your GTA Online Career.",
    action: "View Progress",
    href: "https://www.rockstargames.com/gta-online/career-progress",
  },
];

export function JumpIntoOnline() {
  return (
    <section className="online-section" aria-labelledby="jump-title" lang="en">
      <div className="wrap">
        <h2 id="jump-title" className="section-heading-brand">
          <img
            className="section-rockstar-logo"
            src="/art/rockstar.ico"
            alt=""
            aria-hidden="true"
          />
          <span>Jump Into GTA Online</span>
        </h2>
        <div className="online-grid">
          {onlineCards.map((card) => (
            <a
              className="online-card"
              key={card.image}
              href={card.href}
              target="_blank"
              rel="noreferrer"
            >
              <img
                src={`/art/online/${card.image}.webp`}
                alt={card.name}
                width="720"
                height="1080"
                loading="lazy"
              />
              <div className="online-copy">
                {card.text && <p>{card.text}</p>}
                <span className="online-action">
                  {card.image === "kortz-center" && (
                    <Play aria-hidden="true" fill="currentColor" />
                  )}
                  {card.action}
                </span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

const storeProducts = [
  { ...rockstarMerch[5], isCover: true },
  { ...rockstarMerch[0], isCover: false },
  { ...rockstarMerch[1], isCover: false },
  { ...rockstarMerch[2], isCover: false },
  { ...rockstarMerch[3], isCover: false },
  { ...rockstarMerch[4], isCover: false },
];

export function RockstarStore({ lang }: { lang: Lang }) {
  const t = translations[lang].store;
  return (
    <section className="rockstar-store" aria-labelledby="store-title">
      <div className="wrap">
        <div className="store-heading">
          <h2 id="store-title" className="section-heading-brand">
            <img
              className="section-rockstar-logo"
              src="/art/rockstar.ico"
              alt=""
              aria-hidden="true"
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
            >
              <img
                src={product.image}
                alt={lang === "en" ? product.altEn : product.alt}
                width="800"
                height="800"
                loading="lazy"
              />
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
}

const shelfRows = [
  rockstarGames.filter((_, index) => index % 2 === 0),
  rockstarGames.filter((_, index) => index % 2 === 1),
];

export function GameShelf({ lang }: { lang: Lang }) {
  const [paused, setPaused] = useState(false);
  const t = translations[lang].shelf;
  return (
    <footer className="game-shelf" aria-label={t.footerAria}>
      <div className="wrap shelf-heading">
        <button
          type="button"
          className="shelf-toggle"
          aria-label={paused ? t.resume : t.pause}
          onClick={() => setPaused(!paused)}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
      <div className="shelf-rows" data-paused={paused}>
        {shelfRows.map((games, row) => (
          <div className="shelf-window" key={row}>
            <div className="shelf-track">
              {[false, true].map((duplicate) => (
                <ul
                  key={String(duplicate)}
                  className="shelf-group"
                  aria-hidden={duplicate || undefined}
                >
                  {games.map((game) => (
                    <li key={game.image}>
                      <img
                        src={game.image}
                        alt={duplicate ? "" : game.title}
                        width="248"
                        height="310"
                        loading="lazy"
                      />
                    </li>
                  ))}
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
}
