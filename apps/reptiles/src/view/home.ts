// The first screen: a level of a chosen difficulty, dealt at random, or a
// level picked by hand from Tilings (the catalog, in five groups). (The settings gear is in the screen's corner,
// in index.html.) On a desktop it is the Quick start page beside the
// sidebar: the three difficulties as big cards, each the picture of a
// tiling of that difficulty (`SHOWCASE`) — its board's outline and its tiles,
// as its Tilings card draws it, never the board tiled, which would give it
// away — and no Tilings row: the sidebar lists the tilings.

import APP_STORE_BADGE from "../../../../site/app-store-badge.svg?url";
import { BARS, type Band } from "../difficulty";
import { levelByKey } from "../levels";
import { cardArt } from "./cardArt";
import { barsIcon } from "./icons";

/** The tiling each difficulty's desktop card pictures: one of its own
 * difficulty (held to it by tests/unit/groups.test.ts). */
export const SHOWCASE: Record<Band, string> = {
  easy: "trihex",
  medium: "rhombitrihex",
  hard: "spectre",
};

const BANDS: { band: Band; label: string; hint: string }[] = [
  { band: "easy", label: "Easy", hint: "Hardly a turn, and a tile that fits is right" },
  { band: "medium", label: "Medium", hint: "Turning now and then, a wrong fit here and there" },
  { band: "hard", label: "Hard", hint: "Turning all the way, or tiles that fit but are wrong" },
];

export function renderHome(
  host: HTMLElement,
  /** Per band, how many levels and stars of how many. */
  tally: (band: Band) => { levels: number; stars: number },
  play: (band: Band) => void,
  catalog: () => void,
  /** The desktop's Quick start: the cards carry their pictures. */
  wide = false,
): void {
  host.replaceChildren();
  // the three difficulties are the main buttons, in the middle…
  const bands = document.createElement("div");
  bands.className = "home-bands";
  for (const { band, label, hint } of BANDS) {
    const { levels, stars } = tally(band);
    const button = pick(
      `band-${band}`,
      barsIcon(BARS[band]),
      label,
      `${levels} levels · ★ ${stars} / ${levels * 3}`,
      () => play(band),
    );
    button.title = hint;
    const about = document.createElement("span");
    about.className = "home-hint";
    about.textContent = hint;
    button.querySelector(".home-text")?.append(about);
    if (wide) {
      const art = document.createElement("span");
      art.className = "home-art";
      button.prepend(art);
      // drawn once the page is up: building the level takes a moment
      setTimeout(() => {
        const level = levelByKey(SHOWCASE[band]);
        if (level && art.isConnected) art.replaceChildren(cardArt(level));
      }, 0);
    }
    bands.appendChild(button);
  }
  // …and Tilings under them, at the foot
  const more = document.createElement("div");
  more.className = "home-more";
  const grid = document.createElement("span");
  grid.className = "catalog-glyph";
  grid.setAttribute("aria-hidden", "true");
  grid.textContent = "▦";
  more.appendChild(pick("catalog-pick", grid, "Tilings", "Every tiling, in five groups", catalog));
  // …and under it one row out to the rest: the other games, a quiet link at
  // the left, and Apple's App Store badge at the right — only in a web build
  // (both null in a packaged one), in a new tab so the game stays put. The
  // desktop's are in the sidebar's foot (main.ts), and this row is hidden there.
  const links: HTMLElement[] = [];
  if (__GAMES_SITE_URL__) {
    const games = document.createElement("a");
    games.className = "home-games";
    games.href = __GAMES_SITE_URL__;
    games.target = "_blank";
    games.rel = "noopener";
    games.dataset["action"] = "more-games";
    games.title = "Every game, on tiling-games.pages.dev";
    games.textContent = "More games ↗";
    links.push(games);
  }
  const badge = appStoreBadge();
  if (badge) links.push(badge);
  if (links.length > 0) {
    const row = document.createElement("div");
    row.className = "home-links";
    row.append(...links);
    more.appendChild(row);
  }
  host.append(bands, more);
}

/** Apple's own "Download on the App Store" badge, black, linking to this
 * game's App Store page (on an iPhone or iPad the link opens the App Store).
 * The artwork is Apple's file as published, unaltered (site/app-store-badge.svg,
 * which the landing page and Hypersweeper show too), served from this origin:
 * the CSP allows no other. Apple asks for it at 40px tall or more with clear
 * space round it (styles.css). Only a web build has it — `__APP_STORE_URL__`
 * is null in a packaged one, and the App Store app does not advertise itself.
 * Beside More games under Tilings on a phone, under Settings at the foot of
 * the sidebar on a desktop (main.ts). */
export function appStoreBadge(): HTMLAnchorElement | null {
  if (!__APP_STORE_URL__) return null;
  const link = document.createElement("a");
  link.className = "store-badge";
  link.href = __APP_STORE_URL__;
  link.target = "_blank";
  link.rel = "noopener";
  link.dataset["action"] = "app-store";
  const img = document.createElement("img");
  img.src = APP_STORE_BADGE;
  img.alt = "Download on the App Store";
  img.width = 120;
  img.height = 40;
  link.append(img);
  return link;
}

function pick(
  className: string,
  icon: Element,
  label: string,
  hint: string,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `home-pick ${className}`;
  if (className.startsWith("band-")) button.classList.add("primary");
  const name = document.createElement("span");
  name.className = "home-label";
  name.textContent = label;
  const meta = document.createElement("span");
  meta.className = "home-meta";
  meta.textContent = hint;
  const text = document.createElement("span");
  text.className = "home-text";
  text.append(name, meta);
  // the bars and the words: one line under a desktop card's picture
  const line = document.createElement("span");
  line.className = "home-line";
  line.append(icon, text);
  button.append(line);
  button.addEventListener("click", onClick);
  return button;
}
