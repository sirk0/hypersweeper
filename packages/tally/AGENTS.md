# `@tiling/tally` (`packages/tally/`)

Anonymous play counts, both ends, shared by every game that reports them
(Hypersweeper and Rep-tiles). Games import the index (`@tiling/tally`) alone —
from the page and from their Pages Function alike — so nothing here touches the
DOM lib: the package's `tsconfig.json` compiles it with `lib: ["ES2022"]`, and
what it needs from a browser it reaches through `globalThis` with interfaces of
its own.

- **The client** (`src/client.ts`): `createReporter(endpoint)` — the beacon,
  the keepalive-fetch fallback, the live Settings switch (`setEnabled`), and
  the client facts every event carries (`facts()`: device and shell). A game
  passes `__APP_ANALYTICS__ ? "<base>api/tally" : null`, so a build with no
  collector carries no endpoint string at all
  (`scripts/check-offline-assets.mjs`).
- **The client facts** (`src/device.ts`): `deviceClass()` — phone, tablet,
  desktop or unknown — and `shellKind()` — browser or standalone. Coarse on
  purpose; never a measurement.
- **The collector** (`src/collector.ts`): `handleTally(request, dataset, game)`
  — POST only, same-origin only, a 1 KiB cap, an empty 204 for junk and
  success alike, nothing about the request stored. `game` is the game's
  contract: `parse` (its validator) and `row` (the data point a valid event
  becomes).
- **The field validators** (`src/wire.ts`): `count`, `seconds`, `oneOf`,
  `versionOf`, the device and shell sets, and `DatasetColumn`, the shape every
  game's column table is written in.

What is **not** here: any game's event contract. Each game owns
`apps/<game>/src/analyticsEvent.ts` (what an event is, and its dataset's
column layout), `apps/<game>/src/analytics.ts` (its call sites' entry point)
and `apps/<game>/functions/api/tally.ts`; each writes a dataset of its own. The
build helpers (`analyticsFlag`, `tallyStub`) are in `@tiling/vite-preset`. The
schemas, the rules for changing them and the privacy line are in
[`docs/agents/metrics.md`](../../docs/agents/metrics.md).

```sh
cd packages/tally && npm run typecheck && npm run test
```
