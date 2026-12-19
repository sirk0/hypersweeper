# Tiling games — agent guide

Games on flat, hyperbolic and 3D tilings, built on one shared geometry. The
first is **Hypersweeper**, a minesweeper clone with flat, hyperbolic and 3D
boards (spherical polyhedra, cube, tetrahedron, donut, trefoil knot, double
donut, Möbius strip, cylinder, Klein bottle, projective plane), in two
implementations that share their configuration. The second is **Rep-tiles**
(`apps/reptiles/`), where you cover a region with tiles by drag and drop. More
come from a scaffold (`scripts/new-game.mjs`).

This file is the map. It is written for AI agents first: every extension point
is a single, named place, and the test suite tells you the moment something is
inconsistent. Read the one topic file your change touches — a UI change does not
need the board geometry, and a new tiling does not need the renderer.

## Games, and which one to change

| Game | Folder | Site | Guide |
|---|---|---|---|
| Hypersweeper | `apps/hypersweeper/` (and the pygame reference, `minesweeper/`) | <https://tiling-games.pages.dev/hypersweeper/> | [`apps/hypersweeper/AGENTS.md`](apps/hypersweeper/AGENTS.md) |
| Rep-tiles | `apps/reptiles/` | <https://tiling-games.pages.dev/rep-tiles/> | [`apps/reptiles/AGENTS.md`](apps/reptiles/AGENTS.md) |

**A request that names no game means Hypersweeper's TypeScript app**: change
`apps/hypersweeper/` (and the shared `data/*.json` when the change belongs
there). Touch the Python game only when the request names it, or when a
shared-`data/` edit necessarily carries over. A request about tiles, levels or
drag-and-drop tiling means Rep-tiles. The games share their geometry
(`@tiling/geometry`, `packages/geometry/`), so a change there can reach every
game.

**One site for every game:** <https://tiling-games.pages.dev/> (`site/`) is a
landing page and each game in a folder of its own, built by
`scripts/build-site.mjs`. Both games live there; their old addresses,
`hypersweeper.pages.dev` and `rep-tiles.pages.dev`, send players on (Hypersweeper's
with their record). Every
pull request gets one preview of the whole site,
`pr-<number>.tiling-games.pages.dev`, also published as
`alpha.tiling-games.pages.dev`. See "Deploy" in
[`apps/hypersweeper/docs/deploy.md`](apps/hypersweeper/docs/deploy.md).

**A new game** is `node scripts/new-game.mjs <key> "<Title>"`; it goes on the
shared site at `/<key>/`, with no Pages project to create. Everything else
finds the game by its `apps/<key>/packaging.json`. See
[`docs/agents/new-game.md`](docs/agents/new-game.md).

## Repository layout

The TypeScript games and the packages they share are one **npm workspace**:
the root `package.json` lists them, there is one `package-lock.json` and one hoisted `node_modules/` at the
root, and `npm install` / `npm ci` run there. Shared tooling sits at the root
too: `tsconfig.base.json` (the strict compiler options each app's tsconfig
extends) and `.prettierrc.json`.

| Folder | What it is |
|---|---|
| `apps/hypersweeper/` | Hypersweeper, the deployed TypeScript game (was `web/`) |
| `apps/reptiles/` | Rep-tiles, the tiling game |
| `packages/geometry/` | `@tiling/geometry` — the boards both games are built on: tilings, solids, surfaces, adjacency (was `apps/hypersweeper/src/boards/`) |
| `packages/platform/` | `@tiling/platform` — what a game needs from the browser, guarded: `localStorage`, and the update check both games' settings run |
| `packages/native/` | `@tiling/native` — what a game asks of its Capacitor iPhone app, absent everywhere else: haptics (the Taptic Engine, or `navigator.vibrate` on Android), the App Store rating prompt, and iCloud's key-value store (was half of `apps/hypersweeper/src/haptics.ts`, `review.ts` and `cloudRecord.ts`) |
| `packages/tally/` | `@tiling/tally` — anonymous play counts, both ends: the browser's post and its device and shell facts, and the Pages Function's gates in front of Analytics Engine. Each game keeps its own event contract and dataset (was half of `apps/hypersweeper/src/analytics.ts`, `device.ts` and `functions/api/_tally.ts`) |
| `packages/sound/` | `@tiling/sound` — the synthesiser both games' sound effects play through: the presets, the figures (a struck tile, a glide, the win flourish) and the Web Audio player (was `apps/hypersweeper/src/audio/presets.ts` and half of `sound.ts`) |
| `packages/vite-preset/` | `@tiling/vite-preset` — the build every game shares: `VITE_BASE`/`VITE_PACKAGED`/`VITE_NO_SW`, the version stamp, link-preview tags, dev-server security headers, PWA. A game's `vite.config.ts` is a `gameConfig({...})` call |
| `shells/desktop/` | the Electron shell that packages any game as an offline macOS app — `make mac-app GAME=reptiles` — from the game's `apps/<game>/packaging.json` (its own `npm` project, outside the workspace — Electron is a 300 MB download nothing else needs) |
| `apps/hypersweeper/ios/` | the Capacitor iPhone project — Hypersweeper's own (App Clip, Game Center, iCloud, stickers) |
| `apps/reptiles/ios/` | Rep-tiles' Capacitor iPhone and iPad project (haptics, iCloud stars, the rating prompt) — built by the same script and workflow, `make ios-app GAME=reptiles` |
| `data/` | `@tiling/data` — the shared JSON both Hypersweeper implementations read, generated by `scripts/export_*.py` |
| `site/` | the shared site, <https://tiling-games.pages.dev/>: its landing page (a template the games' `packaging.json` fill — a card each, with its privacy policy and, for a game on the App Store, Apple's badge, `app-store-badge.svg`), `_headers`, `404.html`, `site.json` and `wrangler.toml`. `scripts/build-site.mjs` builds it into `site/dist` |
| `minesweeper/`, `tests/`, `scripts/` | the pygame reference implementation, its tests, and the repo's scripts |
| `research/` | open problems about tilings worked on with the games' geometry (colouring, polyform counts, Heesch numbers, rep-tiles): scripts, SAT solvers (Python, `python-sat`) and results, a `HANDOFF.md` per direction. Ships in no game; CI's `research` job runs its solvers' tests |

The workspace takes in `apps/*` and `packages/*` by glob, so a new game or
package needs no edit to the root `package.json`. `templates/game/` is what
the new-game scaffold copies. It is not a workspace and nothing builds it
directly; CI's `template-check` scaffolds from it on every change.

### Packages

Code two games use lives in `packages/<name>/` as an `@tiling/<name>` workspace
package: TypeScript source only, with no build step (its `package.json`
`exports` point at `src/`, and each game's Vite bundles it, or for
`@tiling/vite-preset` runs it in its config). A game lists the
package in its `dependencies` (`"*"`) and imports it by name. The rules:

- **Promote on the second user.** Code moves into a package when a second game
  needs it, not before. Rep-tiles' exact geometry (`apps/reptiles/src/geometry/`)
  stays in Rep-tiles until then; so do Hypersweeper's haptics,
  share links and shape colours (Rep-tiles' tile colours are its own hex values,
  not Hypersweeper's OkLCh palette).
- **Games import a package through its index** (`@tiling/geometry`). Only unit
  tests may reach a module inside it (`@tiling/geometry/tilings`).
- **Packages never import a game, and games never import each other.**
- `packages/geometry/tests/boundaries.test.ts` enforces all three, and CI's
  `packages-checks` job runs every package's typecheck, Prettier check and tests.

## Where to read next

| Working on | Read |
|---|---|
| Anything in the TypeScript app (the deployed game) | [`apps/hypersweeper/AGENTS.md`](apps/hypersweeper/AGENTS.md) — itself a router into `apps/hypersweeper/docs/` |
| Rep-tiles, the tiling game (`apps/reptiles/`) | [`apps/reptiles/AGENTS.md`](apps/reptiles/AGENTS.md) |
| Adding a game (the scaffold, the template, what runs for it) | [`docs/agents/new-game.md`](docs/agents/new-game.md) |
| The board model, what ships, and why it is shaped that way | [`docs/agents/geometry.md`](docs/agents/geometry.md) |
| Adding a tiling, a surface, a solid or a fractal board | [`docs/agents/board-recipes.md`](docs/agents/board-recipes.md) |
| Picking a board's size and mine count | [`docs/agents/difficulty.md`](docs/agents/difficulty.md) |
| The `data/*.json` both front-ends read, and the conformance oracle | [`docs/agents/shared-data.md`](docs/agents/shared-data.md) |
| What the deployed game reports, the dataset schema, and the dashboards | [`docs/agents/metrics.md`](docs/agents/metrics.md) (Hypersweeper, and what both games share), [`docs/agents/metrics-reptiles.md`](docs/agents/metrics-reptiles.md) (Rep-tiles), then [`grafana/`](grafana) for the dashboards themselves |
| Grafana showing *No data*, or a panel answering `400` | [`grafana/README.md`](grafana/README.md) — the read-only token expires, and that is almost always it |
| The pygame front-end, and the pygbag web build | [`docs/agents/pygame.md`](docs/agents/pygame.md) |
| Research on open tiling problems (`research/`) | [`research/README.md`](research/README.md), then the direction's `HANDOFF.md` |
| The offline macOS app, for any game (`packaging.json`) | [`shells/desktop/README.md`](shells/desktop/README.md) |
| The iPhone app, and haptics | [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md); the mechanism both games share is [`packages/native/AGENTS.md`](packages/native/AGENTS.md) |
| Rep-tiles' iPhone and iPad app | [`apps/reptiles/ios/README.md`](apps/reptiles/ios/README.md) |
| The App Clip (one board, from the App Store) | "The App Clip" in [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md), and in [`apps/hypersweeper/docs/ui.md`](apps/hypersweeper/docs/ui.md) |
| The iMessage sticker pack (the boards as stickers) | "The sticker pack" in [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md); rendered by `apps/hypersweeper/scripts/make-stickers.mts` |
| Best times and achievements synced through iCloud | "iCloud" in [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md), and "The record in iCloud" in [`apps/hypersweeper/docs/ui.md`](apps/hypersweeper/docs/ui.md) |
| The Game Center achievement list and its images (`apps/hypersweeper/ios/GameCenter/`) | "Game Center" in [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md); written by `apps/hypersweeper/scripts/make-gamecenter.mts` |
| Uploading to App Store Connect / TestFlight (`app-store.yml`, run by hand) | "Releasing" in [`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md) |
| The public privacy policy (`/privacy`) | "The privacy policy" in [`apps/hypersweeper/docs/deploy.md`](apps/hypersweeper/docs/deploy.md) |

## Build and run

`make help` lists every target. CI runs `make test`, `make lint`, `research` (the solvers' tests), the
`data-sync` exporters, `web-checks` (typecheck, Prettier, unit tests, the packaged-bundle
and iOS-sync guards) and `web-e2e`, which shards the Playwright suite across
four runners. Those two are Hypersweeper's, independent of each other, and
skipped on a pull request that changes nothing outside the other games'
folders. Then there are:

- `game-checks (<game>)`, `game-unit (<game>, i/n)` and `game-e2e (<game>, i/n)`,
  one matrix entry per other game — the last two one per shard, as many as
  the game's `packaging.json` `ci` asks (Rep-tiles four each, Chromium only):
  typecheck, Prettier, build, the packaged offline check; the unit tests; and
  the Playwright smoke test;
- `packages-checks`: typecheck, Prettier and tests for `packages/*`;
- `template-check`: scaffolds a throwaway game and runs all of the above on
  it;
- `games`: lists the games for the other jobs and runs `scripts/test/`.

The game matrices — CI's, the deploy's, the PR previews' and the version
bump's — all come from `scripts/games.mjs`. That is the full
run; locally, run only what a change touches — see "Verifying a change" below.
No CI job builds the native app: `app-store.yml`, started by hand from
`master`, archives it and uploads it to App Store Connect.

**The TypeScript app — the deployed game, and what most changes touch.**

```sh
npm install                            # at the repo root: every app's dependencies (one npm workspace)
cd apps/hypersweeper
npm run dev                            # dev server at http://localhost:5173
npm run typecheck                      # tsc --noEmit (strict), app then functions/
npm run format                         # Prettier, in place (format:check is what CI runs)
npm run test                           # vitest unit tests
npm run build                          # typecheck + production bundle into apps/hypersweeper/dist
npm run preview                        # serve that bundle at http://localhost:4173
npm run e2e                            # Playwright e2e + visual regression
npm run e2e:docker                     # …the whole suite on Linux, in a container
```

`npm run dev` is the one to reach for while iterating; `build` + `preview` is
what the screenshot and e2e recipes drive, because it serves the real bundle
from disk. The visual baselines are Linux pixels, so `gallery.spec.ts` skips
itself elsewhere and `e2e:docker` (or `make web-e2e-docker`) is how the gallery
runs off Linux. To *look at* a change without a browser of your own, see
[`apps/hypersweeper/docs/testing.md`](apps/hypersweeper/docs/testing.md).

**The pygame game — the reference implementation.**

```sh
make venv                              # (re)create .venv — Python 3.13, per .python-version
make test                              # pytest, the whole suite (minutes)
make lint                              # ruff (E/F/W/I; long geometry/table lines allowed)
make run                               # the game (menu)
.venv/bin/python -m minesweeper --mode hexhex   # …or skip the menu
make web-run                           # the pygbag browser build, http://localhost:8000
```

The venv already has everything; `make install` refreshes it in place without
recreating it. Dependency groups in `pyproject.toml`: `web` (pygbag), `test`
(pytest, ruff), `all` (both); locked to `requirements[-web|-test|-all].txt` by
`make lock` (uv).

**The packaged builds** wrap a game's `VITE_PACKAGED=1` bundle. `GAME` picks
the game (default `hypersweeper`); Hypersweeper and Rep-tiles have iPhone apps:

```sh
make desktop-run                       # the Electron shell, on any OS
make desktop-run GAME=reptiles         # …with Rep-tiles in it
make mac-app                           # a signed Hypersweeper.app  (macOS only)
make mac-app GAME=reptiles             # a signed Rep-tiles.app     (macOS only)
make ios-app                           # build and open the iPhone project in Xcode (macOS)
make ios-app GAME=reptiles             # …Rep-tiles' iPhone and iPad project
```

See [`shells/desktop/README.md`](shells/desktop/README.md),
[`apps/hypersweeper/ios/README.md`](apps/hypersweeper/ios/README.md) and
[`apps/reptiles/ios/README.md`](apps/reptiles/ios/README.md). `make clean` removes every build artifact.

## Verifying a change

**Run only what your change touches, locally, in about four minutes; CI runs
everything.** The full suite no longer fits an agent's loop — `make test` alone
is over three minutes, `vitest run` a minute and a half, and the Playwright
suite is long enough that CI shards it across four runners — and CI already
runs all of it on every push. So pick the impacted checks, stay inside the
budget, and leave the full run to CI:

| Change touches | Run locally |
|---|---|
| Docs, comments, `README`s only | nothing (check any link you added resolves) |
| `apps/**` | `npm run format` in that app — Prettier, the config is the root `.prettierrc.json`; Claude sessions format each edit through a hook |
| `apps/hypersweeper/src/**`, `apps/hypersweeper/functions/**` | `npm run typecheck` (seconds — always), then `npx vitest related --run <changed files>` (the unit tests that import them) |
| `packages/**` | `npm run typecheck && npm run test` in that package (seconds), then the same in `apps/reptiles` and `npm run typecheck` in `apps/hypersweeper` — both games import it |
| `apps/reptiles/**`, or any other game | `npm run typecheck && npm run test` in that game (seconds); `npm run e2e` there too for a UI, build or `public/` change (seconds) |
| `templates/game/**`, `scripts/new-game.mjs`, `scripts/lib/**`, `scripts/games.mjs`, `scripts/build-site.mjs`, `site/**` | `node --test "scripts/test/*.test.mjs"`; for `site/` or `build-site.mjs`, also build the site and serve it the way Cloudflare does (`npx wrangler pages dev site/dist`); for a template change, also scaffold a throwaway game (`node scripts/new-game.mjs demo-game "Demo"`), run its typecheck, test and e2e, then remove it (`docs/agents/new-game.md`, "Removing a game"). CI's `template-check` does the same |
| UI, rendering, input behaviour | the e2e spec(s) that cover it — `npx playwright test hud.spec.ts`, narrowed with `-g "<title>"`. The topic docs name the spec that pins each behaviour |
| A visual baseline | only that slice — `npx playwright test gallery.spec.ts -g <board>` — then run it once more to confirm determinism |
| Python (`minesweeper/`, `scripts/`) | `make lint`, and the matching test file — `.venv/bin/pytest tests/test_game.py`, or `-k <name>` |
| `research/**` | `make lint`, and `research/.venv/bin/python -m pytest research` (seconds; its own venv, `research/README.md`) |
| Anything the `data/*.json` exporters read | the exporters, then `git diff --exit-code data/` — exactly what CI's `data-sync` checks |

If the impacted set will not fit the four minutes, run the part most likely to
break and say what you left to CI. Never widen a local run to "the whole suite
to be safe" — that is what CI is for.

**When the work is ready** — not after every edit — commit, push the branch and
open a pull request. CI's jobs (pytest, ruff, `research`, `data-sync`, `web-checks`, the
four e2e shards, `game-checks`, `game-unit`, `game-e2e`, `packages-checks`, `template-check`) are the authoritative full run; a red one is yours to fix on
the same branch, and the change is done when CI is green.

## Rules that apply to every change

- **`data/*.json` is generated, not authored.** `scripts/export_data.py` and
  `scripts/export_conformance.py` regenerate it from the Python side, and CI's
  `data-sync` job re-runs them and fails on any diff. Re-run the exporters
  rather than hand-editing. See
  [`docs/agents/shared-data.md`](docs/agents/shared-data.md).
- **Never invent a board's size or mine count.** Both are measured by
  `scripts/difficulty/`. A flat density is the one thing this game cannot get
  right by eye. See [`docs/agents/difficulty.md`](docs/agents/difficulty.md).
- **Never introduce a vertex id that relies on rounding** two
  nearby-but-distinct points to the same key — shared-vertex adjacency is exact.
- **Verify anything visual by looking at a real screenshot**, not just by the
  test suite passing. Headless recipes: `apps/hypersweeper/docs/testing.md` for the
  TypeScript app, `docs/agents/pygame.md` for the pygame one.
- Do not commit PR screenshots to `docs/screenshots/` (that folder holds only
  the curated README shots, a folder per game: `hypersweeper/`, rendered from
  the TypeScript app by `make web-screenshots`; `reptiles/`, a few of
  Rep-tiles' App Store shots (`DEVICES=iphone-6.3 npm run store-screenshots`)
  scaled to 603px wide; and the one pygame shot under `pygame/` from
  `make screenshots`).
