// Dev-only: render Rep-tiles' App Store screenshots.
//
//   npm run store-screenshots -- [out-dir]
//   (default out dir: ../../app-store-screenshots/reptiles, gitignored;
//   DEVICES=iphone-6.3,ipad and SHOTS=01-penrose,… render a subset — DEVICES
//   also takes `header`, the product page banner described further down)
//
// Serves the game as the iPhone app packages it (`VITE_PACKAGED=1`: no update
// row, no More games, the bundled privacy policy) from a Vite dev server — the dev build
// is what has the `window.__reptiles` seam, which lays part of a board
// (`lay(n)`, the board's own tiles from its bottom-left) or the whole of one
// (`fill()`) — and shoots each scene at the pixel size App Store Connect asks
// for:
//
//   iphone-6.9  6.9" display    1320 x 2868  (440 x 956 pt @3x, portrait)
//   iphone-6.3  6.1"/6.3"       1206 x 2622  (402 x 874 pt @3x, portrait)
//   iphone-duo  iPhone Duo      2007 x 2853  (669 x 951 pt @3x, portrait: its
//                                             inner display)
//   ipad        13" display     2064 x 2752  (1032 x 1376 pt @2x, portrait)
//
// The 6.3" slot rejects the 6.9" size, so each slot gets its own. There is no
// Mac slot: the App Store app is iPhone and iPad only.
//
// Every shot is in the look a new player first sees: the light scheme (the
// default follows the device, so it is pinned here), sound off.

import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "..");
const PORT = 4183;
const BASE = `http://localhost:${PORT}/`;

interface Device {
  key: string;
  viewport: { width: number; height: number };
  scale: number;
  /** What BridgeViewController.swift tells the page it runs on. */
  native: "phone" | "pad";
  /** The device's safe-area insets in portrait, in points: what
   * `env(safe-area-inset-*)` is on it, and 0 in a headless browser unless
   * emulated — so the header clears the Dynamic Island as it does on the
   * phone, rather than sitting under it. */
  safe: { top: number; bottom: number };
}

// The insets: 62pt top and 34pt bottom are an iPhone 16 Pro's and Pro Max's
// (the Dynamic Island, the home indicator); 24pt and 20pt an iPad's. The
// iPhone Duo's 24pt top is a status bar with no sensor housing in it, an
// estimate until one can be measured (Hypersweeper's script takes the same).
// prettier-ignore
const DEVICES: Device[] = [
  { key: "iphone-6.9", viewport: { width: 440, height: 956 }, scale: 3, native: "phone", safe: { top: 62, bottom: 34 } },
  { key: "iphone-6.3", viewport: { width: 402, height: 874 }, scale: 3, native: "phone", safe: { top: 62, bottom: 34 } },
  { key: "iphone-duo", viewport: { width: 669, height: 951 }, scale: 3, native: "phone", safe: { top: 24, bottom: 34 } },
  { key: "ipad", viewport: { width: 1032, height: 1376 }, scale: 2, native: "pad", safe: { top: 24, bottom: 20 } },
];

interface Scene {
  name: string;
  /** The page's query: `level=penrose`, `tilings`, `tiling=trihex`, or none
   * for home. */
  query: string;
  /** A level: the share of its own tiles to lay first, 1 to finish it. */
  laid?: number;
}

// The first three are the ones a search result shows: the boards least like
// any other puzzle's. Then two of the markings — a jigsaw and a matching rule —
// then the screens a level is picked from, widest first, and home.
const SCENES: Scene[] = [
  { name: "01-penrose", query: "level=penrose", laid: 0.55 },
  { name: "02-hat", query: "level=hat", laid: 0.5 },
  { name: "03-ammann-beenker-colours", query: "level=ammannbeenker.3apart", laid: 0.45 },
  { name: "04-jigsaw", query: "level=rhombitrihex.3byshape.jigsaw", laid: 0.5 },
  { name: "05-cairo-lines", query: "level=cairo.lines", laid: 0.5 },
  { name: "06-tilings", query: "tilings" },
  { name: "07-irregular", query: "group=irregular" },
  { name: "08-tiling-page", query: "tiling=trihex" },
  { name: "09-home", query: "" },
];

function pick<T extends { key?: string; name?: string }>(all: T[], env: string | undefined): T[] {
  if (!env) return all;
  const wanted = new Set(env.split(",").map((s) => s.trim()));
  return all.filter((x) => wanted.has(x.key ?? x.name ?? ""));
}

async function waitForServer(url: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`dev server never answered at ${url}`);
}

/** Let the pictures a screen draws one a frame (a tiling's page, the
 * catalog's cards) and any fade finish. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  await page.waitForTimeout(1500);
}

async function shoot(browser: Browser, device: Device, scene: Scene, out: string): Promise<void> {
  const context = await browser.newContext({
    viewport: device.viewport,
    deviceScaleFactor: device.scale,
    hasTouch: true,
    isMobile: device.native === "phone",
    reducedMotion: "reduce",
  });
  await context.addInitScript((native) => {
    window.localStorage.setItem(
      "rep-tiles.settings",
      JSON.stringify({ scheme: "light", sound: "off" }),
    );
    // home, not the first-run tutorial that opens in its place for a newcomer
    window.localStorage.setItem("rep-tiles.tutorial", JSON.stringify({ seen: true }));
    (window as { reptilesDevice?: string }).reptilesDevice = native;
  }, device.native);
  const page = await context.newPage();
  // Chromium's own safe-area emulation (the page is viewport-fit=cover), so
  // env(safe-area-inset-*) is the device's.
  const cdp = await context.newCDPSession(page);
  await cdp.send(
    "Emulation.setSafeAreaInsetsOverride" as never,
    {
      insets: { top: device.safe.top, bottom: device.safe.bottom, left: 0, right: 0 },
    } as never,
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(BASE + (scene.query ? `?${scene.query}` : ""));
  await page.waitForSelector("body[data-ready]");
  if (scene.laid !== undefined) {
    await page.waitForSelector("svg.board path.region");
    if (scene.laid >= 1) {
      await page.evaluate(() => (window as any).__reptiles.fill());
      // The win panel, in the tray card, says how long it took, which here
      // is no time at all: leave that line out.
      await page.addStyleTag({ content: "#won-time { visibility: hidden; }" });
    } else {
      const total = await page.evaluate(
        () => (window as any).__reptiles.puzzle.level.cells.length as number,
      );
      await page.evaluate((n) => (window as any).__reptiles.lay(n), Math.round(total * scene.laid));
    }
  }
  await settle(page);
  if (errors.length > 0) throw new Error(`${scene.name} on ${device.key}: ${errors.join("; ")}`);
  const file = path.join(out, device.key, `${scene.name}.png`);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  console.log(`  ${path.relative(process.cwd(), file)}`);
  await context.close();
}

// --- Product page art -------------------------------------------------------
//
//   header  3840 x 1646  the banner at the top of the iOS product page (its
//                        iPad and Mac size; 1920 x 823 pt at 2x)
//
// Tile(1,1)'s tiling alone, edge to edge, nothing else on it: the tiling the
// game's Tile(1,1) level is a window of, in the colours and strokes the game
// draws it with. It has no focal point, so however the App Store crops the
// banner, and whatever it lays over it, it reads the same.

interface Art {
  /** Output folder, and the `DEVICES` key that selects it. */
  key: string;
  file: string;
  /** CSS pixels; times `scale` is the asset's size. */
  viewport: { width: number; height: number };
  scale: number;
  /** A tile edge, in CSS pixels. */
  edge: number;
}

const ART: Art[] = [
  {
    key: "header",
    file: "header-3840x1646.png",
    viewport: { width: 1920, height: 823 },
    scale: 2,
    edge: 26,
  },
];

/** How deep the Spectre's substitution is grown for the banner: 4401 tiles,
 * some 250 edges across, against the banner's 74. */
const HEADER_DEPTH = 4;

async function tiledHeader(browser: Browser, art: Art, out: string): Promise<void> {
  const context = await browser.newContext({
    viewport: art.viewport,
    deviceScaleFactor: art.scale,
  });
  await context.addInitScript(() => {
    window.localStorage.setItem(
      "rep-tiles.settings",
      JSON.stringify({ scheme: "light", sound: "off" }),
    );
    window.localStorage.setItem("rep-tiles.tutorial", JSON.stringify({ seen: true }));
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The level's page, for the game's stylesheet: the tiles are drawn with its
  // own classes, so they take its colours and strokes.
  await page.goto(`${BASE}?level=tile11`);
  await page.waitForSelector("body[data-ready] svg.board path.region");
  // Built in the page from the game's own source, which the dev server serves
  // as modules. A string, not a function: vite-node would rewrite a dynamic
  // import inside a function before Playwright sent its source.
  const centred = (await page.evaluate(`(async () => {
    const { aperiodicPatch } = await import("/src/geometry/aperiodic.ts");
    const { ring, cells } = aperiodicPatch("spectre", ${HEADER_DEPTH}, null);
    // y up on the board, down on the screen: flipped, as the game draws it
    const tiles = cells.map((c) => c.map((v) => { const [x, y] = ring.toXY(v); return [x, -y]; }));
    const boxes = tiles.map((t) => [
      Math.min(...t.map((p) => p[0])), Math.min(...t.map((p) => p[1])),
      Math.max(...t.map((p) => p[0])), Math.max(...t.map((p) => p[1])),
    ]);
    const mids = boxes.map((b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]);
    const inside = (x, y) => tiles.some((t, i) => {
      const b = boxes[i];
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
      let odd = false;
      for (let j = 0, k = t.length - 1; j < t.length; k = j++) {
        const [xj, yj] = t[j], [xk, yk] = t[k];
        if ((yj > y) !== (yk > y) && x < ((xk - xj) * (y - yj)) / (yk - yj) + xj) odd = !odd;
      }
      return odd;
    });
    const W = innerWidth, H = innerHeight, k = ${art.edge};
    const w = W / k, h = H / k;
    // The patch is one piece with no holes, so a banner whose whole border is
    // on its tiles is on them throughout: the border probed every few pixels,
    // from the tile nearest the patch's middle outwards until one passes.
    const border = [];
    for (let i = 0; i <= 400; i++) {
      const f = i / 400;
      border.push([f * w, 0], [f * w, h]);
      if (i <= 200) border.push([0, (f * 2 > 1 ? 1 : f * 2) * h], [w, (f * 2 > 1 ? 1 : f * 2) * h]);
    }
    const mx = mids.reduce((s, m) => s + m[0], 0) / mids.length;
    const my = mids.reduce((s, m) => s + m[1], 0) / mids.length;
    const order = mids.map((m, i) => i).sort((a, b) =>
      Math.hypot(mids[a][0] - mx, mids[a][1] - my) - Math.hypot(mids[b][0] - mx, mids[b][1] - my));
    let at = null;
    for (const i of order.slice(0, 400)) {
      const x0 = mids[i][0] - w / 2, y0 = mids[i][1] - h / 2;
      if (border.every(([x, y]) => inside(x0 + x, y0 + y))) { at = [x0, y0]; break; }
    }
    if (!at) return false;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", [at[0], at[1], w, h].join(" "));
    svg.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;background:var(--tile-13-edge)";
    tiles.forEach((t, i) => {
      const b = boxes[i];
      if (b[2] < at[0] - 1 || b[0] > at[0] + w + 1 || b[3] < at[1] - 1 || b[1] > at[1] + h + 1) return;
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", "M" + t.map((p) => p[0].toFixed(4) + " " + p[1].toFixed(4)).join("L") + "Z");
      path.setAttribute("class", "tile sides-13");
      svg.append(path);
    });
    document.documentElement.append(svg);
    return true;
  })()`)) as boolean;
  if (!centred) throw new Error("header: no window of the patch covers the banner");
  await settle(page);
  if (errors.length > 0) throw new Error(`header: ${errors.join("; ")}`);
  const file = path.join(out, art.key, art.file);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  console.log(`  ${path.relative(process.cwd(), file)}`);
  await context.close();
}

const out = path.resolve(process.argv[2] ?? path.join(APP, "../../app-store-screenshots/reptiles"));
const devices = pick(DEVICES, process.env.DEVICES);
const scenes = pick(SCENES, process.env.SHOTS);
const arts = pick(ART, process.env.DEVICES);

const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
  cwd: APP,
  stdio: "ignore",
  env: { ...process.env, VITE_PACKAGED: "1" },
});
try {
  await waitForServer(BASE);
  const browser = await chromium.launch();
  try {
    for (const device of devices) {
      console.log(device.key);
      for (const scene of scenes) await shoot(browser, device, scene, out);
    }
    for (const art of arts) {
      console.log(art.key);
      await tiledHeader(browser, art, out);
    }
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
}
console.log(`wrote ${devices.length * scenes.length + arts.length} images to ${out}`);
