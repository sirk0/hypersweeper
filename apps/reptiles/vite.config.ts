import { analyticsFlag, buildFlags, gameConfig, STAMP_FILE, tallyStub } from "@tiling/vite-preset";
import { defineConfig } from "vite";

// The build every game shares is `@tiling/vite-preset` (packages/vite-preset):
// the VITE_BASE / VITE_PACKAGED / VITE_NO_SW flags, `__APP_VERSION__` and the
// rest, the version stamp, the link-preview tags, public/_headers on the dev
// and preview servers, and the PWA. What follows is Rep-tiles' own: where it is
// deployed (https://tiling-games.pages.dev/rep-tiles/, the shared site that
// scripts/build-site.mjs builds — which is also what sets VITE_BASE to
// /rep-tiles/ for it) and its web manifest.
//
// The geometry (`@tiling/geometry`, packages/geometry) and the shared data
// (`@tiling/data`, data/) are npm workspace packages, so nothing here aliases
// them; the dev server may serve their files because Vite's default
// `server.fs.allow` is the workspace root — the repo root.

// Where the build is mounted: "/" locally and in the packaged app,
// "/rep-tiles/" on the shared site.
const { base } = buildFlags();

// VITE_ANALYTICS=1 builds the bundle that carries the anonymous play counter
// (src/analytics.ts): the production site build (deploy-cloudflare.yml's `site`
// job) and the e2e run (playwright.config.ts) set it; `npm run dev`, a PR
// preview and — whatever the flag says — the packaged apps do not. Why it is
// opt-in per build is `analyticsFlag` in @tiling/vite-preset. `tallyStub`
// answers `/rep-tiles/api/tally` with the deployed Function's 204 on the dev
// and preview servers.
const analytics = analyticsFlag();

const DESCRIPTION =
  "Cover the board, tile by tile: a drag-and-drop puzzle on the uniform and Laves tilings.";

export default defineConfig(
  gameConfig({
    configUrl: import.meta.url,
    name: "Rep-tiles",
    // A text-only link card: there is no public/og.png (yet), so no imageAlt.
    site: { url: "https://tiling-games.pages.dev/rep-tiles/", description: DESCRIPTION },
    define: { __APP_ANALYTICS__: analytics },
    plugins: [tallyStub()],
    pwa: {
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Rep-tiles",
        short_name: "Rep-tiles",
        description: DESCRIPTION,
        theme_color: "#f5ead8",
        background_color: "#f5ead8",
        display: "standalone",
        orientation: "any",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icons/maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,json,ttf}"],
        // The version stamp names the build the *server* is on; a copy in the
        // precache could only ever name the build that installed the worker.
        // Keeping workbox's own default beside it.
        globIgnores: ["**/node_modules/**/*", STAMP_FILE],
        // The privacy policy (public/privacy.html) is a page of its own: the
        // precache answers /privacy with it already (Workbox's `cleanURLs`),
        // and this keeps the app shell from ever answering it instead. Under
        // the base the build is mounted at, as the worker sees full paths.
        // And the Pages Function under api/ (functions/api/tally.ts): a POST is
        // no navigation, so this only says so, and keeps it true if the
        // fallback is ever widened.
        navigateFallbackDenylist: [
          new RegExp(`^${escapeRegExp(base)}api/`),
          new RegExp(`^${escapeRegExp(base)}privacy(\\.html)?$`),
        ],
      },
    },
    overrides: {
      build: { target: "es2022", sourcemap: false },
      server: {
        // Hypersweeper's dev server is 5173; this one runs beside it.
        port: 5174,
        strictPort: true,
      },
      preview: { port: 4174, strictPort: true },
    },
  }),
);

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
