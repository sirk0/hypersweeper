# The TypeScript app (`apps/hypersweeper/`)

This is **the deployed game** — `deploy-cloudflare.yml` publishes it on every
push to `master`, in its folder of the shared site,
<https://tiling-games.pages.dev/hypersweeper/>. The pygame build in
`minesweeper/` is the reference implementation and is not published.

**When a request does not say which front-end it means, it means this one.**
See "Which version to change" in the root [`AGENTS.md`](../../AGENTS.md).

## Build and run

```sh
npm install         # at the repo root, first time and after a dependency change
cd apps/hypersweeper
npm run dev         # dev server at http://localhost:5173 — iterate here
npm run test        # vitest unit tests
npm run typecheck   # tsc --noEmit (strict), app then functions/
npm run format      # Prettier, in place; CI runs format:check
npm run build       # typecheck + production bundle into dist/
npm run preview     # serve that bundle at http://localhost:4173
npm run e2e         # Playwright e2e + visual regression
npm run e2e:docker  # …the whole suite on Linux, in a container
```

Those are the full runs, and CI makes them. While working, run only what your
change touches — `npx vitest related --run <files>`, one spec with
`npx playwright test hud.spec.ts -g "<title>"` — within about four minutes; see
"Verifying a change" in the root [`AGENTS.md`](../../AGENTS.md).

The visual baselines are Linux pixels, so `gallery.spec.ts` skips itself
elsewhere and `npm run e2e:docker` is how the gallery runs off Linux — see
"Running the visual suite off Linux" in [`docs/testing.md`](docs/testing.md).

`npm run dev` serves the sources with HMR; `build` + `preview` serves the real
bundle from disk, which is what the screenshot recipe and Playwright drive and
the only way to exercise the PWA, the service worker or `VITE_PACKAGED`.
`vite preview` does not rebuild — re-run `npm run build` after every edit.

To *look at* a change without a browser of your own — ad-hoc screenshots, the
`window.__ms` seam, the menu-icon contact sheet — see
[`docs/testing.md`](docs/testing.md). The same bundle also runs inside the
macOS and iPhone apps (`make desktop-run`, `make mac-app`, `make ios-app` from
the repo root); see [`docs/deploy.md`](docs/deploy.md).

## Where to read next

| Working on | Read |
|---|---|
| Building, testing, screenshots, driving the app headless | [`docs/testing.md`](docs/testing.md) |
| Menu, settings, themes, dialogs, best times, achievements, share links | [`docs/ui.md`](docs/ui.md) |
| Cell shapes, picking, zoom, shape colours, 3D markers, the Klein clip | [`docs/render.md`](docs/render.md) |
| Board symmetries and the controls that drive them | [`docs/boards.md`](docs/boards.md) |
| Sound | [`docs/audio.md`](docs/audio.md) |
| Sharing, deploy, PR previews, the macOS/iOS bundles | [`docs/deploy.md`](docs/deploy.md) |
| Metrics — the events, the dataset schema, the dashboards | [`../docs/agents/metrics.md`](../../docs/agents/metrics.md) |
| Board geometry — tilings, surfaces, solids, adjacency | [`../docs/agents/geometry.md`](../../docs/agents/geometry.md) |
| Adding a board | [`../docs/agents/board-recipes.md`](../../docs/agents/board-recipes.md) |
| The `data/*.json` both front-ends read | [`../docs/agents/shared-data.md`](../../docs/agents/shared-data.md) |

[`README.md`](README.md) is the player-facing overview: what the game is, its
boards and controls, and the screenshots. When you need the reasoning behind a
design rather than the rule itself, `git log` on the file is the history.

## Rules that apply to every change here

- **Verify visual changes by looking at real screenshots**, not just by the test
  suite passing. [`docs/testing.md`](docs/testing.md) says how.
- **The WebGL canvas is transparent** so the field around the board, and what
  shows through a translucent opened cell, is the page background. Never give it
  an opaque clear colour.
- **New chrome colours must come from a `var(--…)`**, or they break the dark
  scheme. The `:root` block in `styles.css` is the boot default and must stay in
  step with it, as must the `prefers-color-scheme: dark` block beside it.
- **A colour scheme never reaches the board.** The tiles are lit head-on by a
  fixed rig and read the same either way.
- **`VITE_PACKAGED=1` is the only thing this app knows about being packaged**,
  and it only *removes* (no service worker, no update check). Resist adding a
  second branch; if a shell needs different behaviour, the shell should provide
  it. The flag, and everything else the build shares with the other games (the
  version stamp, the link-preview tags, the dev-server security headers, the
  PWA wiring), lives in `@tiling/vite-preset` ([`packages/vite-preset`](../../packages/vite-preset));
  `vite.config.ts` is a call to it plus what is Hypersweeper's own.
- **The app must reference nothing remote** — no CDN, no web font, no remote
  image. `scripts/check-offline-assets.mjs` fails the build over any URL it does
  not recognise, and the deployed site's Content-Security-Policy
  (`public/_headers`) now says the same thing to the browser: a remote
  reference that slipped past the check would be blocked rather than loaded.
  The policy also rules out inline `<script>` anywhere on the origin — see
  "Response headers" in [`docs/deploy.md`](docs/deploy.md) before adding one,
  because it cannot be excepted per page.
- **Board data is shared.** Anything under `data/*.json` is generated from the
  Python side; re-run the exporters rather than hand-editing, or CI's
  `data-sync` job fails.
- There is deliberately **no bundle-size budget or CI gate** — see "Bundle size"
  in [`docs/deploy.md`](docs/deploy.md).

## Layout

- `src/game.ts`, `src/rng.ts` — pure game rules (port of `game.py`) and a
  seedable RNG.
- **The geometry is not here** — it is the `@tiling/geometry` workspace
  package, [`packages/geometry`](../../packages/geometry) (it was `src/boards/`):
  `core.ts` (Board/Board3D, adjacency, topology, vector helpers), `tilings.ts`
  (the flat regular builders), `aperiodic.ts` / `fractal.ts` (the aperiodic
  tilings and the self-similar boards), `solids.ts` (the closed 3D boards),
  `surfaces.ts` (the torus/cylinder/Möbius/Klein wraps, the Klein `cellCycle`
  and its self-intersection `clip`), `clipSolid.ts` (what that clip cuts
  against — the region the *drawn* neck encloses, exactly; see "The Klein
  bottle's self-intersection" in [`docs/render.md`](docs/render.md)). **Pure
  geometry**, shared with Rep-tiles: no mine counts, no imports from outside
  the package, and this app imports it as `@tiling/geometry` — its `index.ts` —
  alone; `packages/geometry/tests/boundaries.test.ts` holds all three. A new
  name the app needs gets a line in that `index.ts`. Unit tests may reach a
  module directly (`@tiling/geometry/tilings`).
- `src/modes/` — the game's side of the boards: `presets.ts` (`buildBoard`,
  and `presetMineCount` — a preset is a size *and* a mine count, read from
  `data/presets.json`), `catalog.ts` (the menu catalogue, from
  `data/catalog.json`), `fairness.ts`, `distortion.ts`, `randomBoard.ts`.
- `src/render/` — one Three.js pipeline: `renderer.ts` (scene, ortho +
  perspective cameras, trackball rotation, resize, picking),
  `boardMesh.ts` (shared cell-visual vocabulary — the neutral palette, glyph
  map, and `isOpened`, the raised/sunken predicate both meshes cut their
  geometry from), `shapePalette.ts` (the shape colour code — see [`docs/render.md`](docs/render.md)),
  `cellStyle.ts` (the **board shape** × **theme** product a cell is cut and
  painted from — two settings, one `CellStyle`),
  `polygonBoard.ts` / `solidBoard.ts` (merged beveled cell geometry —
  flat plane vs. solid surface — per-cell colours, hover, glyph quads; a
  closed cell is a raised button, an opened one is re-cut in place as a
  recess, which is what makes the two tell apart on a flat board lit
  head-on, where colour alone shades every face identically; a two-sided
  surface carries that button on *both* faces), `glyphAtlas.ts`
  (canvas-baked digit/flag/mine texture, mipmapped), `clip.ts` (the renderer's face of
  the `SurfaceClip` — how the Klein bottle drops the sheet its own neck
  encloses, so looking into the hole shows the tube instead of a cap; the
  surface outside the neck is untouched, so the self-intersection still reads
  from every other angle — and the collar painted round the crossing, so the
  cells either side of it do not read as neighbours), `animations.ts` (the shared
  reveal-ripple / flag-drop / flag-pop / lose-shake / win-wave colour clock),
  `cellMotion.ts` + `motionShader.ts` (the tiles *moving* — sinking, pressing,
  hopping, assembling — evaluated on the CPU into a per-cell float texture the
  vertex shader applies), `particles.ts` (puffs, blast sparks, confetti) and
  `quality.ts` (whether those look-only effects run on this device). See
  "Motion and effects" in [`docs/render.md`](docs/render.md).
- `src/session.ts` — `GameSession`: Game ↔ mesh ↔ HUD.
- `src/input/controls.ts` — pointer/touch state machine (tap, long-press,
  right-click, drag-rotate on 3D boards, pinch-zoom and drag-pan on every
  board — a hyperbolic one at every zoom), plus `blockBrowserZoom` — the
  guard that keeps the *browser* from zooming the page (see "Zoom" in [`docs/render.md`](docs/render.md)).
- `src/render/curvedTiles.ts` — the tiles of every board in the Poincaré disc,
  measured per pixel instead of cut from triangles, so their edges are true curves.
- `src/render/zoom.ts` — the pure view-transform arithmetic (zoom bounds, the
  anchor that holds a point under the fingers, the pan clamp), unit tested
  without a WebGL context; `renderer.ts` owns the state and applies it to
  whichever camera the board uses. `src/render/disc.ts` is its hyperbolic twin:
  the Möbius view a hyperbolic board is dragged by (see "Hyperbolic panning" in
  [`docs/render.md`](docs/render.md)), applied by `polygonBoard.ts` through the
  vertex shader. `src/render/halfPlane.ts` is the binary tiling's: a drag on a
  board drawn in the upper half-plane becomes a zoom about its ideal line and a
  slide along it, applied by the ordinary flat camera.
- `src/ui/` — HTML/CSS overlay chrome: `hud.ts` (header — laid out like the
  pygame one: back + flag at the left edge, the smiley on the exact screen
  centre with an equal-height LED counter either side of it, and the Klein
  scroll chevrons at the right edge, all on a single row of 44pt-or-bigger
  controls that shrinks only where the row would not otherwise fit, and that
  keeps clear of a display's rounded corners — "The header's size" in
  [`docs/ui.md`](docs/ui.md); `tests/e2e/hud.spec.ts` pins that),
  `menu.ts` (home) and
  `icons.ts` (the menu glyphs as inline SVG, keyed the way the pygame menu
  keys them: a tiling key, a family key, a mode name or a home-page group key,
  painted in the board's shape colours. Most are **generated from the thing
  they stand for** rather than drawn — a uniform/Laves row from a patch of the
  real `_ArchTemplate` tiling (a tile with its ring of neighbours, a vertex
  rosette, or whole periods for a rectangle bond, per `PATCH_STYLE`), a sphere
  row from the real solid projected and
  back-face culled, a flat-manifold row from its easy board in squares on the
  board's own immersion, depth-sorted and flat-shaded — so they cannot drift
  from the boards),
  both **rendered from the shared UI-screen config**.
- **The viewport the app lays out in** is `--app-h` (`styles.css`), never
  `100vh`: on iOS Safari `100vh` is the *large* viewport — the toolbars
  retracted — so a full-height fixed layer runs on under the bottom toolbar and
  a board centred in it sits half the hidden strip too low, all its slack above
  it. `App.syncViewport` keeps the var on `visualViewport.height` (`100dvh` is
  the CSS fallback) and re-frames on the visual viewport's own resize — a mobile
  browser grows and shrinks its chrome without ever resizing the window.
  `tests/e2e/layout.spec.ts` pins it by stubbing a shorter visual viewport
  (headless Chromium has no toolbar). One trap: the canvas is a *replaced*
  element, so state both its width and height — an auto one resolves to the
  drawing buffer's size, not to the offsets.
- **`--app-top` is where that box *starts*, and it is not always 0.** A fixed
  layer's `top: 0` is the top of the **layout** viewport, and
  `viewport-fit=cover` (index.html) spans that across the whole screen — a
  mobile browser draws its toolbars *over* it rather than shortening it. So
  with the toolbars out, which is how every page opens, `top: 0` is up behind
  the address bar: on the reported iPhone 16 Pro (address bar at the top) the
  app was the right size and 112px too high, its menu title under Safari's
  chrome and a band of bare page below its bottom edge. `App.syncViewport`
  keeps `--app-top` / `--app-left` on `visualViewport.offsetTop` / `offsetLeft`
  — the visible viewport's place inside the layout one — and **every fixed
  layer starts there**: the canvas, `#ui`, the board-name layer, the dialog
  scrim. Two things to remember with it: the visual viewport's **`scroll`**
  event is what fires when that offset changes (its `resize` only covers the
  chrome changing size, so listen to both), and every `getBoundingClientRect`
  is in *layout* viewport coordinates — subtract the canvas's own `top` before
  handing a number to the renderer, as `onResize` does for the header inset.
- **`--app-h` is the whole document, and every layer is measured off it.** That
  includes `html` and `body` themselves: `height: 100%` is the *large* viewport
  on iOS Safari just as `100vh` is, so with the toolbars out — which is how
  every page starts — the document stood one toolbar taller than the visible
  viewport and the page scrolled, though the app is nothing but fixed layers.
  One flick then dragged the lot up: the menu title off the top of the screen,
  a band of bare white web view under the bottom edge, and Safari, which
  re-expands its toolbars at the end of a scroll, left the page sitting there —
  the first open, and only the first open, broken. Same rule for anything that
  wants the bottom of the screen: a `position: fixed` layer's `bottom` is the
  layout viewport's, so give it `top: var(--app-top)` with
  `height: var(--app-h)` (the dialog scrim) or position it inside `#ui`, which
  already has both (the first-run hint). `html`/`body` are
  `calc(var(--app-top) + var(--app-h))`, so the field is painted across
  everything the player can see and the document still ends there.
- **The iOS status bar is opaque on purpose.** `index.html` ships
  `apple-mobile-web-app-status-bar-style: default`, not `black-translucent`.
  Translucent puts the page's own pixels in the status-bar inset, and from
  iOS 26 the system fills that inset with the Liquid Glass *scroll edge effect*
  wherever it cannot sample a flat colour at the page's top edge — which this
  app never offers, its field being a texture over a radial gradient. The blur
  band bleeds a row or two below the status bar and washed the menu header
  out. Nothing turns the effect off (no CSS property, no meta switch, and
  `env(safe-area-inset-*)` does not grow to account for it), so the only lever
  is not putting content up there. `viewport-fit=cover` stays — the notch and
  the home indicator still need clearing — and the opaque bar is tinted from
  `theme-color`, which `ui/theme.ts` rewrites on every theme change.
- **One measurement is not to be trusted: an iOS home-screen launch that draws
  under the status bar.** iOS reads that tag once, when the icon is added to
  the Home Screen, so every install made under the old `black-translucent`
  keeps drawing the page from the very top of the screen until it is deleted
  and re-added. There WebKit sizes the viewport as if the page started *below*
  the status bar: `visualViewport`, `innerHeight` **and `100dvh` alike** come
  back short by exactly the top safe-area inset (62px of an iPhone 16 Pro's 874), the app stops that far above
  the bottom of the screen, and WebKit fills the strip below it with the web
  view's own white — a band no theme touches, since the WebGL canvas is
  transparent. Two halves to the fix, and it needs both: `App.resolveHeight`
  lays the app out in the full screen height, and the `display-mode: standalone`
  rule in `styles.css` grows `html` by the same inset so the strip is painted.
  Correct *only* that exact signature — a standalone launch whose shortfall
  against `screen` **is** the top inset — because a shortfall otherwise means
  something really is covering the strip (a browser toolbar, an iPad PWA in
  Split View); both cases are pinned in `layout.spec.ts`. The inset reaches JS
  through the `--safe-top` custom property, read off a hidden probe element,
  which is also the seam the test stubs it through.
- **A solid is framed by its silhouette, not by its bounding sphere**
  (`BoardRenderer.frameSolid`). Boards are scaled to the unit sphere, but only
  a ball fills one: a cylinder or a Klein bottle covered about half the width
  of a phone screen and floated in a sea of background. The camera is instead
  fit to the board's hull points (`BoardView.hull`, collected by
  `solidBoard.ts`) under the *current* rotation — aimed at the centre of that
  rotated hull, since an immersed surface does not sit centred on the board's
  origin — and re-fit as it turns, so the board stays framed edge to edge
  instead of being cropped by a tighter-than-worst-case zoom. The fit is
  clamped between the old sphere fit (never smaller than before) and
  `MAX_SOLID_ZOOM` times closer (no fisheye on a board seen edge-on). **The
  framing does not breathe under the player's finger:** during a rotation drag
  (`beginDrag`/`endDrag`, from `controls.ts`) the aim and the distance are held
  — the camera only backs off, never comes in, and only if the board would
  otherwise be cropped — and on release it glides to the fresh fit
  (`stepFrame`, `FRAME_TAU`). A turn the board makes on its own (a coast, the
  victory spin, an arrow key) follows its fit the same gliding way. With motion
  off every re-fit snaps, as it always did, which is what the e2e suite sees.
