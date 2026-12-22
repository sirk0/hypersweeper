# Metrics — Rep-tiles

What the deployed Rep-tiles reports, the schema of `reptiles_game_events`, and
how to read it. The shared parts — the pipeline, the privacy line, Grafana's
datasource and its token, and why every count is `SUM(_sample_interval)` — are
in [`metrics.md`](metrics.md); this file is only what is Rep-tiles' own.

## Why a dataset of its own

Analytics Engine columns are numbered, not named (`blob1…`, `double1…`), and a
dataset is one positional layout. Hypersweeper's columns are mines, flags,
chords, won or lost; Rep-tiles has no mines and no loss, and has stars, hints,
tiles, turns and flips. In one table every `double3` would mean "mines" on some
rows and "hints" on others, every Hypersweeper panel and `scripts/metrics.mjs`
would need a game filter that any query could forget — silently counting
Rep-tiles games as Hypersweeper's — and nothing in the repo could tell. Two
datasets cost nothing (they are created on their first write) and a Grafana
panel can hold one query per dataset, which is how the overview shows both
games side by side. The dialect has no `JOIN` or `UNION`, so one table would
have bought nothing there either.

## The pipeline

```
apps/reptiles/src/main.ts         report() / leave(): start, end, leave
  ↓ trackPlay
apps/reptiles/src/analytics.ts    the game's entry point
apps/reptiles/src/analyticsEvent.ts   the contract — imported by BOTH ends
  ↓ @tiling/tally (packages/tally): beacon, else keepalive fetch
  ↓ POST /rep-tiles/api/tally on tiling-games.pages.dev
site/functions/rep-tiles/api/tally.ts   re-export (a Function runs only from the project's folder)
apps/reptiles/functions/api/tally.ts    the Function: binding REPTILES_EVENTS
apps/reptiles/functions/api/_tally.ts   parseEvent → one writeDataPoint, via @tiling/tally's gates
  ↓
Workers Analytics Engine — dataset `reptiles_game_events`
  ↓ Cloudflare SQL API
grafana/reptiles-events.json, grafana/reptiles-overview.json
```

Only the production build of the shared site carries the counter:
`packaging.json` `web.analytics` makes `scripts/build-site.mjs` build the
folder with `VITE_ANALYTICS=1` in production and never in a preview. `npm run
dev`, a PR preview and the packaged desktop and iPhone apps carry no endpoint
at all (`scripts/check-offline-assets.mjs` checks the packaged bundles). The
e2e run sets it (`playwright.config.ts`), and `vite preview` answers the posts
204 (`tallyStub`, `@tiling/vite-preset`). The binding is declared in
`site/wrangler.toml`; if the dashboards stay empty after a deploy, check it is
listed under the `tiling-games` project → Settings → Functions → Bindings. A
dataset that has never been written to reads as an unknown table, not as an
empty one, so every panel errors until the first event lands.

## The events

**Up to three per board.** Unlike Hypersweeper there is no loss, and a board
left half-covered is kept and resumed — so where people give up, and how long
they play, is only visible through a third event.

- **`start`** — a board opens (`open` in `main.ts`, last, after the session is
  built): a level picked, dealt, restarted, resumed from where it was left, a
  link, a tutorial step. A resumed board is a start too, `resumed` = `resumed`.
- **`end`** — the board is first finished (`changed`, the move that covers
  it). Every end is a win; a finished board is locked, so there is at most one
  per start.
- **`leave`** — play stops on an unfinished board: another level opened,
  another screen shown, or the page hidden (`pagehide`, `visibilitychange`).
  Sent **once until play comes back**: hiding the tab and closing it is one
  leave, and a tab shown again re-arms it.

**Time is reported twice, and the two answer different questions.**

- `seconds` is **the board's clock**, as the win panel tells it: first tile
  down to the finish (or to now), across every visit. On an `end` it is *time
  to finish*. The clock runs on while a tab is hidden, as the game's own does,
  so it is long-tailed.
- `activeSeconds` is **what this event adds** to the clock since the board's
  last event on this page — and, after a hidden tab comes back, only from its
  return. Summed over a day's `end` and `leave` rows it is **time played**,
  each second counted once. It is 0 on a start.

So, per day:

| question | how |
| --- | --- |
| games started | `start` rows (a resumed board counts again; `blob8 = 'fresh'` for new boards only) |
| games won | `end` rows |
| time to finish a game | mean `double1` over `end` rows |
| time played | sum of `double2` over `end` and `leave` rows |
| time played per game | that sum over `start` rows |
| abandoned | `start − end` for boards; where they stop is `double5` (coverage) on `leave` |

## The schema

`index1` is the level key — `trihex.lines-2` — so Analytics Engine samples per
level, and a level nobody plays keeps its fidelity. `DATASET_BLOBS` and
`DATASET_DOUBLES` in `apps/reptiles/src/analyticsEvent.ts` **are** the layout;
`apps/reptiles/tests/unit/analyticsSchema.test.ts` checks the table below
against them. **Append only, never renumber** — the dashboards address columns
by number. A retired column is left in place and stops being written.

| column | name | what it holds |
| --- | --- | --- |
| `index1` | level | the level key, `trihex.lines-2`; a tutorial step is `tutorial-drag` |
| `blob1` | kind | `start`, `end` or `leave` |
| `blob2` | band | `easy`, `medium`, `hard`; empty in the tutorial |
| `blob3` | tiling | the plain tiling's key, `trihex`; empty in the tutorial |
| `blob4` | family | the plain tiling's family: `regular`, `uniform`, `2-uniform`, `star-angle`, `star`, `laves`, `2-isohedral`, `pentagonal`, `hexagonal`, `girih`, `isogonal`, `rectangle`, `reptile`, `packing`, `spiral`, `aperiodic`, `heesch` |
| `blob5` | marking | `plain`, `rules`, `colourings`, `jigsaw`, `vertex`, `tutorial` |
| `blob6` | label | the first board's name, `Trihexagonal, lines` — a title, never a key |
| `blob7` | trigger | how it was opened: `menu`, `band`, `random`, `next`, `restart`, `link`, `tutorial` |
| `blob8` | resumed | `fresh` or `resumed` (a kept board laid back) |
| `blob9` | device | `phone`, `tablet`, `desktop`, `unknown` |
| `blob10` | shell | `browser`, `standalone` |
| `blob11` | version | the build, `0.4.81` |
| `double1` | seconds | the board's clock, every visit; 0 on a fresh start |
| `double2` | activeSeconds | clock this event adds since the board's last event; 0 on a start |
| `double3` | board | which board of its tiling, 1 for the first |
| `double4` | tiles | tiles down |
| `double5` | coverage | percent of the board covered, 0–100 |
| `double6` | hints | hints shown on the board (kept with it across visits) |
| `double7` | stars | 0–3 on an `end`; 0 otherwise |
| `double8` | pilesOff | piles not at 0 at the finish; 0 but on an `end` |
| `double9` | moves | tiles laid, moved or taken off, this visit |
| `double10` | turns | rotate presses, this visit |
| `double11` | flips | flip presses, this visit |
| `double12` | firstMoveMs | the board opening to the first move, this visit, in ms; 0 if none |

What can read wrong:

- **`trigger` names how a board was opened, not how the visit began.** `link`
  covers a shared URL, a reload and the browser's Back alike; `band` is home's
  Easy, Medium and Hard, and the tutorial's closing "Play a level".
- **`moves`, `turns`, `flips` and `firstMoveMs` are this visit's**, but
  `seconds`, `hints`, `tiles` and `coverage` are the board's, across visits.
- **`blob3..6` are derived at the collector** from the level key
  (`levelInfo`, read from `apps/reptiles/src/levelIndex.json`), never sent: the
  collector can only store names from its own vocabulary, and a key it does not
  know is dropped. `band` is sent, from a closed set.
- **Group by the keys, title with `label`.**

## Reading it

The dashboards, in `grafana/` and checked by
`apps/reptiles/tests/unit/dashboards.test.ts`:

- `reptiles-events.json` — **raw events**: every column, one row per event,
  filterable by kind, band, family, marking, device, shell, level and version.
- `reptiles-overview.json` — **per day**: boards opened, finished and left;
  the share finished; time to finish and time played (per bucket and per board
  opened); a day-by-day table; levels by plays with where unfinished boards are
  left; the band split; how boards are opened; the device mix; and **both
  games' starts side by side** (one query per dataset).

Queries worth having — every count weighted, every one bounded in time:

```sql
-- per day: started, won, time to finish, time played
SELECT intDiv(toUInt32(timestamp), 86400) * 86400 AS day,
       sum(if(blob1 = 'start', _sample_interval, 0)) AS started,
       sum(if(blob1 = 'end', _sample_interval, 0)) AS won,
       sum(if(blob1 = 'end', double1 * _sample_interval, 0.0))
         / sum(if(blob1 = 'end', _sample_interval, 0)) AS mean_seconds_to_finish,
       sum(if(blob1 = 'end' OR blob1 = 'leave', double2 * _sample_interval, 0.0)) AS seconds_played
FROM reptiles_game_events
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY day
ORDER BY day
```

```sql
-- where unfinished boards are left, by band
SELECT blob2 AS band,
       sum(double5 * _sample_interval) / sum(_sample_interval) AS mean_coverage,
       sum(_sample_interval) AS leaves
FROM reptiles_game_events
WHERE blob1 = 'leave' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY band
```

A median time would be a better summary than a mean for a long-tailed clock;
the dashboards use means because they rest only on the part of the dialect
that is certain. `make dashboards-check` (with the read-only token) is how to
try a quantile function before relying on it.

## Adding a field

As for Hypersweeper ([`metrics.md`](metrics.md), "Adding a field"), in
Rep-tiles' files: `src/analyticsEvent.ts` (the payload key, `payloadFor`,
`parseEvent`, and an **appended** `DATASET_BLOBS`/`DATASET_DOUBLES` entry), the
producer (`report` in `src/main.ts`), this file's table, the raw-events
dashboard's query, the tests (`analytics.test.ts`, `collector.test.ts`,
`analyticsSchema.test.ts`, `dashboards.test.ts`) and `public/privacy.html`,
which lists every field an event holds. Do not bump `v` unless the shape
changes incompatibly, and keep the old version parsing if you do.
