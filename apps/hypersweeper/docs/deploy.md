# Sharing, analytics, deploy and the packaged builds

Everything about getting the app *out* — the link preview, the play counter,
Cloudflare Pages, PR previews, and the macOS/iOS bundles.

## Sharing the game

Three pieces, all aimed at the same thing: a board someone can hand to
someone else.

**The link preview.** `index.html` carries no social tags of its own — they are
injected at build time by the `socialMeta` plugin of `@tiling/vite-preset`
(`packages/vite-preset`, which `vite.config.ts` calls with the site URL and
description), because
`og:image` and `og:url` have to be **absolute** (a crawler runs no JavaScript
and will not resolve a relative one) and only the build knows where it is being
published. That comes from **`VITE_SITE_URL`**, origin *and* base path with a
trailing slash; the deploy workflow sets it from the repository variable
`SITE_URL`, and the default is the deployed host so a local build emits the
same tags it will. The plugin is not applied to packaged builds: inside the
macOS and iOS bundles there is no crawler to read the tags, and an absolute
`https://` URL in the HTML is exactly what
`scripts/check-offline-assets.mjs` exists to reject.

The card itself is `public/og.png`, 1200×630, written by `npm run og`
(`scripts/make-og-image.mts`) — rendered from the real app through the same
`window.__ms` seam and SwiftShader launch args the screenshot script uses, from
a fixed seed, so it is reproducible and cannot drift from what the game looks
like. It is a *solid* mid-game, because "minesweeper but on shapes" is the pitch
and a flat grid does not say it.

**The share button**, `src/share.ts`, split pure/impure like `sound.ts`:
`shareUrlFor`/`shareTextFor` hold every rule and are what the unit tests pin,
`shareBoard` wraps the browser. `navigator.share` first (on a phone that is the
share sheet), else the clipboard; a share sheet the player *cancels* falls
through to the clipboard rather than reporting failure, since dismissing one is
a normal outcome. The trap fixed there: `nav.clipboard?.writeText(…)` on a
platform with no clipboard evaluates to `undefined`, which awaits happily — so
the button would have said "Link copied" having copied nothing. **Where the link
points** is `shareBaseFor`'s call: the page's own address in a browser, so a PR
preview shares preview links, but `__APP_SITE_URL__` in a packaged build. That
is the same `VITE_SITE_URL` the build stamps into `og:url`, because an app's own
address (`capacitor://localhost/`, `app://local/`) opens nothing for anyone
else. That one exact URL is on `check-offline-assets.mjs`'s allow list, since
it is handed out, never fetched. A path under it still fails the build. It is offered in
**one** place, the record window — as the icon in its top-left corner, see "Best
times" in [`ui.md`](ui.md) — and passes the session's seed and the winning time. The game header carried one too and does not any more: a link is worth
sending when it comes with a time, and the header's two right-hand slots are all
that fits at 320px. They hold the **die** (another board at random, see below)
and the **ⓘ** (what this board is).

**The seed** is what makes any of it mean anything — see "Shareable board
links" in [`ui.md`](ui.md).

## Bundle size

There is **no size budget and no CI gate**. The app is a one-time download that
the service worker then caches, so first-load kilobytes are worth less here than
the board looking right; a change that costs bundle size and buys appearance is
a change worth making. What the build does keep is one piece of hygiene: `three`
is a `manualChunks` entry of its own (`vite.config.ts`), so it keeps its hash
when app code changes and a redeploy re-downloads only the app chunk. The
chunk-size warning limit sits above both chunks — deliberately, so the build log
carries no standing warning nobody intends to act on.

## Analytics

The deployed game counts what is played and how it goes: two events per game to
a Pages Function on this app's own origin, which writes one row each to a
Workers Analytics Engine dataset. It is the only outbound request the app makes;
everything else it knows lives in `localStorage`.

**The events, the dataset schema, the queries and the privacy line are in
[`../../docs/agents/metrics.md`](../../../docs/agents/metrics.md)** — one place, so
a positional schema has one description. What belongs *here* is the deploy side
of it: which builds carry a collector, and the binding they need.

**The counter is opt-in per build**, via `VITE_ANALYTICS=1` → the
`__APP_ANALYTICS__` define. Only one place this app runs has the Pages Function
to post to:

| build | counter | why |
| --- | --- | --- |
| shared site, production | **yes** | the host that serves the Function |
| e2e (`playwright.config.ts` sets it) | **yes** | `analytics.spec.ts` drives it |
| `npm run dev` | no | your own clicks are not data |
| packaged (macOS, iOS) | no | vetoed by `packaged`, whatever the flag says |

This is not tidiness. A post to a host without the Function 404s, and **the
browser logs that failure to the console itself** — no care taken in
`analytics.ts` can swallow it, so a build with nowhere to report to must not
carry a reporter. (`sound.spec.ts` asserts a played board logs no console errors
and is what caught this.) A build that does carry it is served locally by the
`tallyStub` middleware (`@tiling/vite-preset`, used in `vite.config.ts`), which answers `204` exactly as the
Function does, so `vite preview` and `npm run dev` behave like the deployed
host; to exercise the real Function, `wrangler pages dev` on the built shared
site (see "Deploy").

Where the flag is off, `COLLECTING` is a false constant and the compiler removes
the transport, the endpoint string and the Privacy row along with it. For the
packaged builds that is asserted rather than assumed:
`scripts/check-offline-assets.mjs` gained a second pass over a `FORBIDDEN` list
of same-origin paths, because its URL scan only ever saw absolute `https?://`
ones and would have let a relative endpoint straight through.

The `GAME_EVENTS` binding the collector writes through is declared in the
shared site's `site/wrangler.toml`; "Deploy" below says why it lives there and
what to check after a deploy. Analytics Engine datasets are created on
their **first write** — there is nothing to provision, and a dataset that does
not exist reads as an unknown table rather than as an empty result.

## Deploy

CI (`.github/workflows/ci.yml`, `web` job) typechecks, unit-tests, builds and
runs the e2e/visual suite. `deploy-cloudflare.yml` then publishes this app to
Cloudflare Pages on every push to `master` — **it is the deployed game**; the
pygbag build of the pygame version is no longer published (it is still
buildable locally with `make web-package`).

Every game lives on the shared site, <https://tiling-games.pages.dev/>
(`site/`, built by `scripts/build-site.mjs`, published by the workflow's `site`
job): a landing page linking every game, and each game in a folder of its own —
Hypersweeper at [`/hypersweeper/`](https://tiling-games.pages.dev/hypersweeper/),
Rep-tiles at [`/rep-tiles/`](https://tiling-games.pages.dev/rep-tiles/).
`packaging.json`'s `web` says so: `url` is the folder, and `movedFrom` names the
Pages project the game had before, `hypersweeper`, which the `moved` job
republishes as the way to the new address.

The build is `build-site.mjs`'s: `VITE_BASE=/hypersweeper/`,
`VITE_SITE_URL=https://tiling-games.pages.dev/hypersweeper/` (the link-preview
tags, and `vite.config.ts`'s default too, which is where a packaged app's share
links point) and, in production only, `VITE_ANALYTICS=1`. The base is baked into
the bundle — asset URLs, the PWA manifest, the service worker scope all derive
from it — and the app is subpath-clean for it: the code reads
`import.meta.env.BASE_URL`, Vite rewrites the fonts' `url("/fonts/…")`,
`privacy.html` links relatively, and the worker's `navigateFallbackDenylist` is
built from the base. Two things in `public/` are plain files Vite does not
rewrite, so the site build moves them under the folder: the `_headers` rules
(`prefixHeaders`, every pattern gains `/hypersweeper`) and `404.html`'s
root-relative links (`prefixRootLinks`). Locally, `vite preview` and the
packaged apps still serve the game from `/`, where those need nothing.

**The play counter.** A Pages Function runs only from the deployed project's
own `functions/` folder, so the collector stays in `functions/api/tally.ts`,
beside the contract it validates against, and the shared site re-exports it as
`site/functions/hypersweeper/api/tally.ts` — `/hypersweeper/api/tally`, which is
where the app posts (`${BASE_URL}api/tally`). Its `GAME_EVENTS` binding is in
`site/wrangler.toml`, writing to the same `hypersweeper_game_events` dataset as
before the move, so the dashboards read one table across it. `npm run
typecheck` compiles the re-export with the function (`tsconfig.functions.json`).

After a deploy, check that **tiling-games → Settings → Functions → Bindings**
lists `GAME_EVENTS` beside `REPTILES_EVENTS`. That is the most likely thing to
be wrong, and its failure is silent — the Function still answers `204` by
design, and the report simply stays empty. If config-file bindings are not
honoured for the project, add it in the dashboard for Production *and* Preview.

Locally, `npm run dev` does not serve `/api/tally`: `tallyStub` answers it as
the Function does. To run the real one, build the shared site and serve it the
way Cloudflare does — `node scripts/build-site.mjs site --mode production`, then
`npx wrangler pages dev` from `site/` — but Analytics Engine writes are a no-op
in local dev, so verifying a write end to end takes a real deploy.

**The old address, hypersweeper.pages.dev.** Progress does not follow a game to
a new origin by itself: the record is the old origin's `localStorage`, which the
new one cannot read. So the old project does not answer `/` with a bare 301, as
`rep-tiles.pages.dev` does; `build-site.mjs moved` publishes
`apps/hypersweeper/moved/` there instead — `index.html`, served at `/` and as
the 404 page, so every old path hands over, and `handoff.js`, a module script
that reads the four `ms:*` keys and sends the player to
`<new address>?<query>#migrate=<token>` (bare `#migrate` when there is nothing
to send). The query rides along, so a shared board link still opens its board.
The app imports the record on arrival, at most once per browser, with nothing
shown to the player — the format, the merge and the once-only rule are in
`src/migration.ts`, and `tests/unit/handoff.test.ts` decodes what `handoff.js`
writes with that module's own decoder — and reports every arrival as a
`migrate` event, so the overview dashboard tells redirects from records
actually moved ("Moving address" in
[`metrics.md`](../../../docs/agents/metrics.md)). `/privacy` and
`/privacy.html` still 301 to the new policy, and `/sw.js` is the kill switch
that retires the old service worker, so an installed copy reloads onto the
handoff page rather than showing the old build.

The `moved` job runs after `site`: on the first deploy after a move, the shared
site's folder was still a 302 back to the old project until `site` replaced it,
and a handoff to it would have looped. When records moved has read 0 for 14
days, the handoff page can go — delete `apps/hypersweeper/moved/`, and the old
project becomes the same plain 301s as `rep-tiles.pages.dev`. Keep the
`hypersweeper` Pages project itself: it is what the old links still reach.

The `deploy` job (a game with a Pages project of its own, `web.project`,
deployed from its folder with its own `wrangler.toml`) has no entries now and
is skipped; it stays for a game that needs its own project. Both jobs need two
repository secrets, `CLOUDFLARE_API_TOKEN` (a token with the *Cloudflare Pages:
Edit* permission) and `CLOUDFLARE_ACCOUNT_ID`, and Pages projects that already
exist — `wrangler pages deploy` does not create one in CI.

### Response headers

`apps/hypersweeper/public/_headers` is the policy the site is served with: a
Content-Security-Policy, HSTS, `Permissions-Policy`, COOP and
`frame-ancestors 'none'`. Vite copies `public/` into `dist/` verbatim, and
Cloudflare reads the file from the root of the build output — that is the whole
mechanism.

Two properties of the format are worth knowing before editing it, because both
fail silently and both cost a deploy to learn:

- **Rules with different patterns are merged**, and a header named by two of
  them is sent twice. A browser enforces every CSP it is sent, so two policies
  *intersect*: a looser rule for a subpath cannot widen the site-wide one. The
  format has no negation either, so a path cannot be carved out of `/*`. A page
  that needs something the policy withholds therefore cannot be given an
  exception — it has to stop needing it, which is why the `/next/` shim's
  redirect is `public/next/redirect.js` and not an inline `<script>`.
- **Two rules with the same pattern do not merge**: the later replaces the
  earlier wholesale. This is why the PR preview edits the `/*` block instead of
  appending one, and why it greps for its own edit afterwards.

The file declares a single `/*` rule, and `tests/unit/headers.test.ts` asserts
it stays that way — adding a second means reasoning about the intersection.

Cloudflare applies it only at the edge, so neither `vite dev` nor
`vite preview` would serve it on their own. The `securityHeaders` plugin of
`@tiling/vite-preset` (`packages/vite-preset`) parses *this same file* and applies it to both, which is what
lets `tests/e2e/headers.spec.ts` assert that the app loads and plays with no
violation. The one gap: a PR preview builds with `VITE_NO_SW=1`, so the policy
meets the service worker locally and in production but never on a preview.

`public/404.html` belongs to the same story. Without it Pages falls back to
`index.html` and answers *every* unknown path 200 — a scanner probing for
`/wp-login.php` got the whole app and a success code. It is kept out of the
precache (`globIgnores`), because the worker's navigation fallback means an
installed visitor never reaches it and the callers it is for have no worker.
Expect the 4xx figures in the Cloudflare dashboard to *rise* once it ships:
that traffic was always there, miscounted as success.

### The privacy policy

`public/privacy.html` is the game's privacy policy, at
<https://tiling-games.pages.dev/hypersweeper/privacy>. App Store Connect may
still link the old `https://hypersweeper.pages.dev/privacy`, which 301s there. It is a static page with no script,
styled with the Sand theme's palette and fonts in both colour schemes. It is
a flat `privacy.html` rather than `privacy/index.html` because then every
server this app meets resolves the bare `/privacy` to it, with no redirect and
without the app answering instead. Cloudflare Pages serves `privacy.html` at
`/privacy`. `vite preview` rewrites `/privacy` to `/privacy.html` before its
SPA fallback. Workbox's `cleanURLs` matches the navigation to the precached
file, and `navigateFallbackDenylist` keeps the path off the app shell in case
that ever stops matching. `tests/e2e/privacy.spec.ts` checks the page with
and without an installed worker, and under the site's CSP.

Its content is a set of claims about the code: the event fields listed under
"Anonymous play counts" are the schema in
[`../../docs/agents/metrics.md`](../../../docs/agents/metrics.md), and "the apps
collect nothing" is `VITE_PACKAGED=1` vetoing analytics, and its "Game Center"
section is what `src/gameCenter.ts` sends and `GameCenterPlugin.swift` reads
back. Change the page in the same commit as any of them. The file also ships, unused, inside the packaged bundles,
so `scripts/check-offline-assets.mjs` scans it. That is why the only absolute
URL in it is the repository's issues page.
Settings › Privacy links to it, in the web build only. The packaged apps have no
Privacy section and no outward links.

**Not configured in this repo:** `/api/tally` takes unauthenticated writes and
nothing throttles them. `parseEvent` caps every field, so no single forged row
can drag an average, but volume is unbounded and the dashboards are what it
would spoil. A rate-limiting rule on the path (Cloudflare dashboard → Security →
WAF → Rate limiting rules; ~20 requests/minute per IP is far above real play) is
the mitigation, and it lives in the dashboard rather than here.

### PR previews

Every pull request gets its own live build of the whole shared site — the
landing page and every game, Hypersweeper included — at a URL that does not
change as the branch does:

```
https://pr-<number>.tiling-games.pages.dev/hypersweeper/
https://pr-<number>.tiling-games.pages.dev/rep-tiles/
```

The same build is also deployed under the branch `alpha`, so
<https://alpha.tiling-games.pages.dev/> is a constant link to the latest push to
any pull request (`site/site.json` `previewAlias`; the teardown never touches
it). Previews used to be one per game, on each game's own project
(`pr-<number>.hypersweeper.pages.dev`); the teardown and the sweep still clean
those projects too.

`pr-preview.yml` publishes it on every push to the PR, so the change can be
checked on a phone rather than on a laptop with the branch checked out. Both
URLs are fixed, so nothing is posted on the pull request: the run's summary
lists them, with the immutable per-deploy URL. `pr-<number>` is also the
Cloudflare `--branch`, which is both what classifies the deploy as a preview rather than
production and what the alias above is derived from. The git branch name is
deliberately *not* used: Cloudflare lowercases, substitutes and truncates a
branch into an alias, and a name like `claude/pr-deploy-cloudflare-71qkmu` comes
back mangled.

It does not wait for CI — the `web` job installs Chromium and runs the whole
visual suite, and gating on that would put the phone minutes behind the push.
Two things differ from the production bundle, both on purpose. There is no
`VITE_ANALYTICS`, so a preview carries no play counter and preview games stay
out of the real numbers. And `VITE_NO_SW=1` leaves the service worker out: a PR
reuses one URL across pushes, and a root-scoped precache there is a phone
showing the push before last, which is the one failure mode a preview must not
have. `VITE_NO_SW` is the narrow knob for that — `VITE_PACKAGED` also drops the
worker but takes `socialMeta`, `tallyStub`, `versionStamp` and the update row
with it, which is the offline-app build, not this. A preview still emits its
`version.json`, so Settings › Check for updates answers there too — commit
against commit, which is the only comparison that says anything on a URL that
serves many builds under one version number — and with no worker registered the
reload it then performs is the whole update. `scripts/build-site.mjs` also adds
`X-Robots-Tag: noindex`, so a preview stays out of search results while
production stays indexable. On the shared site that *is* a rule of its own, a
`/*` block: Cloudflare reads only the root `_headers`, and the script moves
each game's rules under its folder (`/*` becomes `/hypersweeper/*`), so no
other `/*` rule is left for the noindex one to replace. It passes the preview's
own address as `VITE_SITE_URL` too
(`https://pr-<number>.tiling-games.pages.dev/hypersweeper/`), or every
preview's `og:url` and `<link rel="canonical">` would point at production.

Closing or merging the PR deletes every deployment made under `pr-<number>`,
which is what takes the alias with it. wrangler has no
`pages deployment delete`, so the `destroy` job calls the REST API directly:
`force=true` is required for the branch's latest deployment, and the ids are
collected across every page *before* any deletion, since deleting mid-pagination
shifts the pages. **The one thing that can go wrong is the token**: a Cloudflare
API token narrower than *Cloudflare Pages: Edit* deploys perfectly happily and
then fails to delete, so the step reports the API's own errors and exits
non-zero rather than swallowing them. `pr-preview-sweep.yml` is the safety net
under all of this — daily, plus a `workflow_dispatch` button, it deletes the
previews of every `pr-<number>` the GitHub API reports as `closed`, because the
teardown is event-driven and events get missed (a cancelled run, a closed PR
while Actions were off, a deploy landing just after its own cancellation). It
deletes only on an explicit `closed`: an open PR, a number that no longer
exists, or an API hiccup are all left alone, since a stale preview living
another day costs nothing and deleting a live one out from under someone testing
on their phone is the failure that matters.

**Why a fork's pull request gets no preview, and why that guard must stay.**
Both jobs are gated on
`github.event.pull_request.head.repo.full_name == github.repository`. Two
independent things stop a stranger, either sufficient: a fork cannot push a
branch to this repository, and GitHub withholds `secrets.*` from a
`pull_request` run whose head is a fork, so the deploy could not authenticate
even with the guard removed. A job whose `if` is false is skipped before a
runner is allocated, so a hundred drive-by pull requests cost this workflow no
minutes at all. Only someone who can already push a branch here — write access,
which already grants the token and `master` — can cause a preview.

Which is also why the workflow must **never** be moved to
`pull_request_target`: that runs with the secrets *and* a writable token against
fork-authored code, and the build step runs `npm ci`, which executes lifecycle
scripts out of the pull request's own `package.json`. That is a straight
handover of the deploy token to anyone who opens a PR.

Two repository settings do the rest, and they are worth re-checking because
nothing in the repo can enforce them. Settings → Actions → General → *Fork pull
request workflows from outside collaborators* should be **"Require approval for
all outside collaborators"**; the default gates first-time contributors only,
which lets anyone with one merged PR in the past run workflows unprompted
forever after — and the real cost surface for a flood is `ci.yml`, which runs
Python, Node and a Playwright Chromium install on every pull request including
forks. And *Workflow permissions* should default to read-only, with each
workflow granting what it needs in its own `permissions:` block, which is how
they are all written here already.

**The retired GitHub Pages deploy.** The game was published to the project site
as well, under `/hypersweeper/`, while it moved between the two hosts. That
workflow is gone; `redirect-pages.yml` now publishes
`.github/pages-redirect/index.html` there instead — a static page that redirects
to the Cloudflare site, so old links still land on the game. It is deliberately
plain: no script, so a shared board link's query is dropped, and it does not
clear the service worker the last app deploy registered at `/hypersweeper/sw.js`
(the browser drops that registration itself once its update check for `sw.js`
404s, so a returning visitor may see the cached old app one more time). Being
static, it publishes on a change to itself rather than on every push.

During the rewrite this app mounted under `/next/` instead, so
`public/next/index.html` redirects that path to the root, carrying the board
link's query and hash over and unregistering the service worker that was scoped
there; `app.spec.ts` pins it. Visual baselines are only authoritative under the pinned
Chromium build (software WebGL / SwiftShader): CI, a cloud session, or the Linux
container in `docker-compose.e2e.yml`.

### The packaged builds (macOS, iOS)

This same bundle ships inside the macOS app (`make mac-app`, see
[`shells/desktop/README.md`](../../../shells/desktop/README.md)), where it is served from an `app://` scheme, and inside the
iPhone app (`make ios-app`, see [`../../ios/README.md`](../ios/README.md)), where a Capacitor WKWebView
serves it from `capacitor://localhost`. Two things about that are worth knowing
while working here:

- **`VITE_PACKAGED=1`** is the variant of the build that ships *inside* an app.
  It drops the service worker (nothing to update from inside a bundle) and, via
  `__APP_PACKAGED__`, the "Check for updates" row on the settings page. It is
  the *only* build-time thing this app knows about either shell — resist adding
  a second branch; if a shell needs different behaviour, the shell should
  provide it. (Runtime is a different matter: `haptics.ts`, through `@tiling/native`, asks Capacitor at
  call time whether it is running natively, because the *same* bundle has to
  work in a browser tab and on a phone. What the page cannot detect, the shell
  tells it: the iOS shell sets `window.hypersweeperDevice` and, on the Mac,
  `window.hypersweeperShell` before any script runs; see
  `apps/hypersweeper/ios/App/App/BridgeViewController.swift`. The App Clip is the same move: its
  shell sets `window.hypersweeperClip` — see "The App Clip" in
  [`ui.md`](ui.md).)
- **The app must reference nothing remote.** No CDN, no web font, no remote
  image: `scripts/check-offline-assets.mjs` scans the built output and fails
  the build (and the `web` CI job) over any URL that is not an XML namespace,
  the settings page's source-code link, or the published site's exact address
  that share links point at. Anything the app draws goes in
  `public/` or gets imported. A request need not name a host, though — the
  analytics collector is a *relative* path on whatever origin serves the app —
  so the script has a second pass over a `FORBIDDEN` list of same-origin paths.
  That pass is the only automated proof that `__APP_PACKAGED__` really folded
  the collector out — and, since the update check joined it, the build stamp
  `version.json` too; add to the list, not just to `ALLOWED`, when a same-origin
  endpoint appears.

The README gallery at the repo root is rendered from this app by
`npm run screenshots` (`scripts/make-screenshots.mts`): it builds, serves
`dist/`, and drives each shot through the `window.__ms` seam with an explicit
mine layout, one theme per shot. Add a row to its `SHOTS` table to add a
picture; `SHOTS=menu.png npm run screenshots` re-renders just one.
