// The shared site's pieces (scripts/lib/site.mjs), as scripts/build-site.mjs
// puts them together.
//
//   node --test scripts/test/
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { listGames } from "../lib/games.mjs";
import {
  handoffPage,
  MOVED_TO,
  movedNotFound,
  movedRedirects,
  NOINDEX_HEADERS,
  prefixHeaders,
  prefixRedirects,
  prefixRootLinks,
  renderLanding,
  siteAnalytics,
  standaloneRedirects,
} from "../lib/site.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

test("a game's _headers move under its folder, and no `/*` is left to reach the rest", () => {
  const text = readFileSync(`${ROOT}/apps/reptiles/public/_headers`, "utf8");
  const moved = prefixHeaders(text, "/rep-tiles");
  const patterns = moved.split("\n").filter((l) => l && !/^\s/.test(l));
  assert.deepEqual(patterns, ["/rep-tiles/*"]);
  assert.match(moved, /^ {2}Content-Security-Policy: default-src 'self';/m);
  assert.doesNotMatch(moved, /^#/m);
  assert.equal(prefixHeaders("/*\n  A: 1\n/x\n  B: 2", "/g"), "/g/*\n  A: 1\n\n/g/x\n  B: 2");
  assert.throws(() => prefixHeaders("https://example.com/*\n  A: 1", "/g"));
});

test("every game's headers, prefixed, leave only the preview's noindex rule at `/*`", () => {
  for (const game of listGames(ROOT)) {
    const text = readFileSync(`${ROOT}/${game.dir}/public/_headers`, "utf8");
    assert.doesNotMatch(prefixHeaders(text, `/${game.web.path}`), /^\/\*$/m);
  }
  const landing = readFileSync(`${ROOT}/site/_headers`, "utf8");
  assert.doesNotMatch(landing, /^\/\*/m, "site/_headers must not match a game's folder");
  assert.equal(NOINDEX_HEADERS.split("\n")[0], "/*");
});

test("a game's _redirects move under its folder; absolute destinations stay", () => {
  assert.equal(
    prefixRedirects("# c\n/old /new 301\n/x https://example.com/ 302\n", "/g"),
    "/g/old /g/new 301\n/g/x https://example.com/ 302",
  );
});

test("a game's 404 page: its root links move under its folder, nothing else does", () => {
  assert.equal(
    prefixRootLinks('<link href="/favicon.svg" /><a href="/">Play</a><img src="/i.png" />', "/g"),
    '<link href="/g/favicon.svg" /><a href="/g/">Play</a><img src="/g/i.png" />',
  );
  assert.equal(
    prefixRootLinks('<a href="//x.dev/">x</a><a href="privacy">p</a>', "/g"),
    '<a href="//x.dev/">x</a><a href="privacy">p</a>',
  );
  const html = readFileSync(`${ROOT}/apps/hypersweeper/public/404.html`, "utf8");
  assert.doesNotMatch(prefixRootLinks(html, "/hypersweeper"), /(href|src)="\/(?!hypersweeper\/)/);
});

test("a game with a project of its own: its folder 302s there, deep links included", () => {
  const game = { web: { path: "solo", project: "solo", url: "https://solo.pages.dev" } };
  assert.equal(
    standaloneRedirects(game),
    "/solo https://solo.pages.dev/ 302\n/solo/* https://solo.pages.dev/:splat 302",
  );
});

test("the landing page: a card per game, relative links, the App Store where there is one", () => {
  const template = readFileSync(`${ROOT}/site/index.html`, "utf8");
  const html = renderLanding(template, listGames(ROOT), new Set(["reptiles"]));
  assert.doesNotMatch(html, /<!-- games -->/);
  assert.match(html, /<h2><a href="hypersweeper\/">Hypersweeper<\/a><\/h2>/);
  assert.match(html, /<h2><a href="rep-tiles\/">Rep-tiles<\/a><\/h2>/);
  assert.match(html, /href="https:\/\/apps\.apple\.com\/us\/app\/hypersweeper\/id6822071409"/);
  assert.match(html, /href="https:\/\/apps\.apple\.com\/us\/app\/rep-tiles-puzzle\/id6838100108"/);
  assert.equal(html.match(/apps\.apple\.com/g).length, 2);
  // a game with no App Store page has no link to one
  const noApp = listGames(ROOT).map((g) => (g.key === "reptiles" ? { ...g, appStore: null } : g));
  assert.equal(renderLanding(template, noApp).match(/apps\.apple\.com/g).length, 1);
  assert.match(html, /<img src="icons\/reptiles\.svg"/);
  assert.doesNotMatch(html, /icons\/hypersweeper\.svg/);
  assert.doesNotMatch(html, /href="\/[a-z]/, "links must be relative, for the previews");
  assert.throws(() => renderLanding("<html></html>", []));
});

test("the landing page's cards: each with its privacy policy, Apple's badge where there is an app", () => {
  const template = readFileSync(`${ROOT}/site/index.html`, "utf8");
  const html = renderLanding(template, listGames(ROOT));
  const card = (path) =>
    html.match(
      new RegExp(`<li class="game">((?:(?!</li>)[\\s\\S])*href="${path}/"[\\s\\S]*?)</li>`),
    )[1];
  // every game's policy is in its own card, and none is left in the footer
  assert.match(card("hypersweeper"), /<a class="privacy" href="hypersweeper\/privacy">/);
  assert.match(card("rep-tiles"), /<a class="privacy" href="rep-tiles\/privacy">/);
  assert.doesNotMatch(html, /<!--\s*privacy\s*-->/);
  // the badge: Apple's file, linking to the game's App Store page, last in its card
  assert.match(
    card("hypersweeper"),
    /<a class="store" href="https:\/\/apps\.apple\.com\/[^"]+"><img src="app-store-badge\.svg" alt="Download Hypersweeper on the App Store"[^>]*\/><\/a>\s*<\/div>\s*$/,
  );
  assert.match(
    card("rep-tiles"),
    /<a class="store" href="https:\/\/apps\.apple\.com\/[^"]+"><img src="app-store-badge\.svg" alt="Download Rep-tiles on the App Store"[^>]*\/><\/a>\s*<\/div>\s*$/,
  );
  assert.ok(existsSync(`${ROOT}/site/app-store-badge.svg`), "the badge the cards show");
  const footer = html.match(/<footer>([\s\S]*?)<\/footer>/)[1];
  assert.match(footer, /© Sergiy Tsymbal/);
  assert.match(footer, /<a class="github" href="https:\/\/github\.com\/sirk0\/hypersweeper">/);
});

test("a moved project: explicit 301s (never /sw.js), and a page that redirects too", () => {
  const rules = movedRedirects("https://tiling-games.pages.dev/rep-tiles/").split("\n");
  assert.deepEqual(rules, [
    "/ https://tiling-games.pages.dev/rep-tiles/ 301",
    "/index.html https://tiling-games.pages.dev/rep-tiles/ 301",
    "/privacy https://tiling-games.pages.dev/rep-tiles/privacy 301",
    "/privacy.html https://tiling-games.pages.dev/rep-tiles/privacy 301",
  ]);
  assert.ok(rules.every((r) => !r.includes("*")));
  assert.match(
    movedNotFound("https://x.dev/g", "G"),
    /<meta http-equiv="refresh" content="0; url=https:\/\/x\.dev\/g\/" \/>/,
  );
});

test("a moved project with a handoff page: `/` is the page, only the other paths 301", () => {
  assert.deepEqual(
    movedRedirects("https://tiling-games.pages.dev/hypersweeper/", { handoff: true }).split("\n"),
    [
      "/privacy https://tiling-games.pages.dev/hypersweeper/privacy 301",
      "/privacy.html https://tiling-games.pages.dev/hypersweeper/privacy 301",
    ],
  );
  // Hypersweeper's: the new address filled in everywhere the page names it,
  // the canonical link first — which is where handoff.js sends the player.
  const [hs] = listGames(ROOT);
  assert.equal(hs.web.movedFrom, "hypersweeper");
  const template = readFileSync(`${ROOT}/${hs.dir}/moved/index.html`, "utf8");
  const page = handoffPage(template, hs.web.url);
  assert.doesNotMatch(page, new RegExp(MOVED_TO));
  assert.match(
    page,
    /<link rel="canonical" href="https:\/\/tiling-games\.pages\.dev\/hypersweeper\/" \/>/,
  );
  // An absolute script path: the same page is the 404 page at any depth.
  assert.match(page, /<script type="module" src="\/handoff\.js"><\/script>/);
  assert.ok(existsSync(`${ROOT}/${hs.dir}/moved/handoff.js`));
  // No refresh: it would leave before the script has read the record.
  assert.doesNotMatch(page, /http-equiv="refresh"/);
  assert.throws(() => handoffPage("<html></html>", hs.web.url));
});

test("the play counter: built in only where a game asks, in production, with its collector there", () => {
  const games = listGames(ROOT).filter((g) => g.web && !g.web.project);
  const counted = games.filter((g) => g.web.analytics === true);
  assert.ok(
    counted.some((g) => g.key === "reptiles"),
    "Rep-tiles reports its plays",
  );
  for (const game of games) {
    assert.equal(siteAnalytics(game, "preview"), false, `${game.key}: never in a preview`);
    assert.equal(siteAnalytics(game, "production"), game.web.analytics === true, game.key);
  }
  // A build that posts to a Function the site does not serve 404s on every
  // board, logged to the console by the browser: each counted game needs its
  // re-export under its folder, and the binding its Function reads.
  const wrangler = readFileSync(`${ROOT}/site/wrangler.toml`, "utf8");
  for (const game of counted) {
    const shim = `${ROOT}/site/functions/${game.web.path}/api/tally.ts`;
    assert.ok(existsSync(shim), `${game.key}: site/functions/${game.web.path}/api/tally.ts`);
    const target = /from "([^"]+)"/.exec(readFileSync(shim, "utf8"))?.[1];
    assert.equal(target, `../../../../${game.dir}/functions/api/tally`, game.key);
    const binding = /env\.([A-Z_]+)/.exec(
      readFileSync(`${ROOT}/${game.dir}/functions/api/tally.ts`, "utf8"),
    )?.[1];
    assert.ok(binding && wrangler.includes(`binding = "${binding}"`), `${game.key}: ${binding}`);
  }
});
