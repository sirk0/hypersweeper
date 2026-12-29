# Metrics — what the deployed game reports, and how to read it

**Two games report, each to a dataset of its own**: Hypersweeper to
`hypersweeper_game_events` (this file), Rep-tiles to `reptiles_game_events`
([`metrics-reptiles.md`](metrics-reptiles.md), which also says why the two are
not one table). What they share — the browser's post, the device and shell
facts, the collector's gates, and the privacy line below — is the
`@tiling/tally` package ([`packages/tally`](../../packages/tally)); the build
switch and the dev-server stub are `analyticsFlag` and `tallyStub` in
`@tiling/vite-preset`. The Grafana datasource, its token and the reading rules
below (`SUM(_sample_interval)`, the dialect) hold for both.

The hosted game counts what is played and how it goes. Two events per game go
to a Pages Function on the app's own origin, which writes one row each to a
Cloudflare Workers Analytics Engine dataset; a Grafana dashboard reads that
dataset back over Cloudflare's SQL API.

This file is the whole of it: the schema, the rules for changing it, the
queries, and the line the data must not cross. It is the one place any of that
is written — [`apps/hypersweeper/docs/deploy.md`](../../apps/hypersweeper/docs/deploy.md) covers only the
*deploy* side (which builds carry a collector, and the binding), and
[`shared-data.md`](shared-data.md) covers the generated `data/*.json` this
depends on.

## The pipeline

```
src/analytics.ts        names the game: @tiling/tally's wire (sendBeacon, else a keepalive fetch)
  ↑ names an event                     ↓ POST {app base}/api/tally
src/analyticsEvent.ts   the contract — imported by BOTH ends
  ↑ payloadFor                         ↓ parseEvent
functions/api/tally.ts  the Pages Function (one line) …
functions/api/_tally.ts … and its logic: @tiling/tally's gates and caps, one writeDataPoint
                                        ↓
        Workers Analytics Engine — dataset `hypersweeper_game_events`
                                        ↓ Cloudflare SQL API
        Grafana, and scripts/metrics.mjs
```

**Two events per game, and no third** (plus one per arrival from the game's old address — see *Moving address*). A `start` when a board opens
(`App.startGame`, last, after the session is built), an `end` on the move that
finishes it (`App.afterMove` → `trackFinish`). There is deliberately **no
abandon event**: a board opened and never finished is `plays − finished`, which
any report derives — so a `pagehide` hook that would also fire on every menu
return and every restart is not needed, and there is one less thing to keep
exactly-once.

A **restart counts as a new play**: the HUD smiley routes back through
`startGame`. "Boards opened" is the measure, not "distinct players" — nothing
here can count those, by design.

**The pure half and the transport half.** `analyticsEvent.ts` decides what an
event *is* and knows no globals; `analytics.ts` is the wire and owns everything
that needs a browser. The split is `audio/sound.ts`'s (`voicesFor` beside its
player), and it is what lets `tsconfig.functions.json` compile the contract with
no DOM lib at all — which is the proof it stayed pure — and what lets the node
unit tests pin the whole thing in one round-trip assertion.

## The schema

`index1` is the mode. It is the index because Analytics Engine samples *per
index*, so a board nobody plays keeps its fidelity while a popular one is being
sampled.

The layout is not a comment anywhere: `DATASET_BLOBS` and `DATASET_DOUBLES` in
`apps/hypersweeper/src/analyticsEvent.ts` **are** the layout, `_tally.ts` maps over them to
write, and `tests/unit/analyticsSchema.test.ts` checks the table below against
them. Change one, change all three.

> **Append only, never renumber.** Every dashboard panel and
> `scripts/metrics.mjs` address these by number, and nothing in the repo can
> notice a column that moved — the data just quietly changes meaning from the
> day of the deploy. A retired column is left in place and stops being written.

| column | name | what it holds |
| --- | --- | --- |
| `index1` | mode | the mode id, `torushexhex` |
| `blob1` | kind | `start`, `end`, or `migrate` (see *Moving address* below) |
| `blob2` | difficulty | `easy`, `medium`, `hard`, or `custom` — a mine count of the player's own (`cells` and `mines` say which) |
| `blob3` | outcome | `won`, `lost`; empty on a start |
| `blob4` | board | the full name, `Hexagons · Torus` |
| `blob5` | tiling | tiling key; empty for a one-off board |
| `blob6` | surface | `flat`, `cylinder`, `mobius`, `klein`, `torus`, `solid` |
| `blob7` | family | `regular`, `uniform`, `dual`, `2-uniform`, `2-isohedral`, `pentagonal`, `isogonal`, `rectangle`, `other`, `aperiodic`, `spiral`, `reptile`, `fractal`, `hyperbolic`, `sphere`, `platonic`, `archimedean`, `catalan`, `polyhedra`, `volume` |
| `blob8` | trigger | how it was dealt: `menu`, `random`, `again`, `link` |
| `blob9` | from | what the *previous* board was doing: empty, `playing`, `won`, `lost` |
| `blob10` | device | `phone`, `tablet`, `desktop`, `unknown` |
| `blob11` | shell | `browser`, `standalone` |
| `blob12` | version | the build, `0.2.83` |
| `blob13` | migration | `redirect`, `moved`, `repeat`, `failed`; empty on a game |
| `double1` | seconds | on the clock; 0 on a start |
| `double2` | cells | total cells on the board |
| `double3` | mines | mines on the board |
| `double4` | opened | safe cells opened; 0 on a start |
| `double5` | flagsRight | the player's flags on mines, at the end |
| `double6` | flagsWrong | the player's flags on safe cells, at the end |
| `double7` | reveals | reveal moves |
| `double8` | chords | chord moves |
| `double9` | flagMoves | flag toggles |
| `double10` | firstMoveMs | board open to first move, in ms |
| `double11` | viewMoved | 1 if the view was ever rotated or zoomed |

Four of those read wrong if taken at face value.

- **`opened` does not count the mine a loss stepped on.** `Game.reveal` marks it
  revealed without counting it, so this stays *safe cells opened* — which is the
  honest measure of how far a lost game got. `opened / cells` is progress;
  `opened / (cells - mines)` is the fraction of the actual job done.
- **`flagsRight` is a snapshot, not a count of the flags on the board.** Winning
  auto-flags every mine still hidden, so a count taken afterwards says every win
  was flagged perfectly. `Game` freezes the tally at the instant the state
  leaves `playing` — before the auto-flag — and that frozen pair is what is
  reported. `tests/unit/game.test.ts` pins it.
- **`blob5..7` are keys, `blob4` is a label.** Group by the keys; title panels
  with the label. A label rewording must never break a dashboard.
- **Empty is not `unknown`.** An empty `device`, `trigger` or `version` means a
  `v: 1` event — an older build, still alive in a player's service-worker cache,
  from before the field existed. `unknown` means a current build looked and
  could not tell. They are different populations and the difference matters
  while a deploy rolls out. A dashboard separating them should test **`blob4`**:
  `parseEvent` writes `board?.label ?? mode` and `mode` is validated non-empty,
  so `blob4 != ''` is exactly "this event carries the wide schema". `blob5` is
  legitimately empty for a one-off board and `blob12` is empty for a malformed
  version, so neither is a substitute.

The board columns (`blob4..7`) are **derived at the collector** from the mode,
not sent. Two reasons: the wire stays small, and the collector keeps the
property that it can only ever store strings from its own vocabulary — nothing
a poster chooses reaches a dashboard. The lookup is `modeInfo` in
`data/catalog.json`, generated by `scripts/export_data.py`; see
[`shared-data.md`](shared-data.md).

## Moving address — the `migrate` event

The game moved from `hypersweeper.pages.dev` to
`tiling-games.pages.dev/hypersweeper/`, and a player's record is the old
origin's `localStorage`, which the new one cannot read. The old address's page
(`apps/hypersweeper/moved/handoff.js`, published there by
`scripts/build-site.mjs moved`) therefore redirects with the record in the
fragment, and the app imports it on arrival
(`apps/hypersweeper/src/migration.ts`). The collector moved with the game, to
the shared site's `/hypersweeper/api/tally`, writing to the same dataset. Each such arrival sends **one**
`migrate` event, and that is the whole of it: no board, no record, nothing about
what was moved — `blob13` and the three client columns (`blob10..12`), every
game column empty or zero.

- It is written under `index1 = '_migrate'` — not a mode, so no per-board
  report mistakes it for one, and its own index keeps it out of the boards'
  per-index sampling.
- `blob13` says what the arrival did:
  - `redirect`: the old address had no record to send;
  - `moved`: a record came and was imported — **at most once per browser**
    (the app sets `ms:migrated` and reads no record after it);
  - `repeat`: a record came after one already had, and was left unread;
  - `failed`: a record came that could not be read.
- **Redirects** are every `migrate` row; **records moved** are `blob13 = 'moved'`.
  The overview dashboard's *Moving from hypersweeper.pages.dev* row shows both,
  and a stat fixed to the last 14 days. When that stat reads 0 for its whole
  window, every player with a record at the old address who was coming back
  has come back, and its handoff page can give way to a plain redirect.
- Every game query filters on `blob1`, so these rows never count as plays.
  `scripts/metrics.mjs` keeps to `start` and `end` too.

```sql
SELECT blob13 AS migration, SUM(_sample_interval) AS arrivals
FROM hypersweeper_game_events
WHERE blob1 = 'migrate' AND timestamp > NOW() - INTERVAL '14' DAY
GROUP BY migration
```

## Reading it

Retention is about **14 days** in practice on the current plan, which is why
every dashboard opens on a week and every query below asks for one. Two traps,
in order of how much damage they do.

**Every count is `SUM(_sample_interval)`, never `COUNT(*)`.** Analytics Engine
stores a *sample* of rows under load and gives each stored row a
`_sample_interval`: how many real events it stands for. Getting this wrong
produces numbers that look entirely plausible and are wrong by whatever the
sampling rate happened to be — silently, and worst for exactly the popular
boards worth reading. Every mean is weighted the same way:
`SUM(value * _sample_interval) / SUM(_sample_interval)`.

**The dialect is a narrow ClickHouse subset.** A plain `GROUP BY` is the part of
it that is certain. There is no `JOIN` and no `UNION` — a query runs against one
table — and the function list is short enough to read in a sitting. `sumIf` and
`countIf` were added to it in late 2025, but `if()` and `sum()` have been there
all along, so the committed dashboards pivot with `sum(if(cond, x, 0))`: same
result, one query instead of a join, and it rests only on the certain part.

**Read every count as a floor.** It is sampled; content blockers eat some posts;
players can switch it off in Settings › Privacy; and the packaged macOS and
iPhone apps report nothing at all. All four err the same way.

### From Grafana

There is no first-party Analytics Engine datasource. What is in use is the
**Altinity ClickHouse** datasource (`vertamedia-clickhouse-datasource`) pointed
at the SQL API, which speaks the same plain-text-POST shape:

- URL `https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql`
- method POST, the SQL as the raw body — not a JSON envelope
- header name `Authorization`, value `Bearer <token>` — the word `Bearer`, a
  space, then a **read-only** token carrying *Account → Account Analytics:
  Read*, and not the deploy token. The token pasted on its own, without that
  prefix, fails identically to an expired one

**That token is the thing that breaks**, and it breaks silently: a Cloudflare
API token created with a TTL stops working on its expiry date, and every panel
goes to *No data* behind a `Query error: 400` — a 400, not a 401, because
Cloudflare puts the authentication error in the body and the plugin shows only
the status. Making a new one, rolling the existing one, where the value has to
be pasted, and how to tell an expired token from a rejected query are all in
[`grafana/README.md`](../../grafana/README.md) — *The read-only token*, then
*When the dashboards go blank*. `make dashboards-check` prints the body the
dashboard hides and names that case rather than blaming the SQL.

The plugin appends `FORMAT JSON` itself, so no query should write it. The
**Infinity** datasource works too (body type `text/plain`, parser JSON, rows at
`data`) and is the fallback if the ClickHouse plugin is unavailable.

One thing to know about the results either way: 64-bit integers come back as
**strings**, so cast or set the field type in the panel.

### The dashboards

They live in [`grafana/`](../../grafana), as classic v1 JSON, and **those files
are the source of truth** — Grafana is where they are looked at, not where they
live. Three of them: raw events (every column), overview and trends (games per
day, device mix, deploy rollout), and boards and engagement (what gets played
and how it goes). [`grafana/README.md`](../../grafana/README.md) has the
datasource setup, the upload/download loop, and why the SQL is shaped the way it
is.

Two guards, because a dashboard is the one place in this repo that addresses
these columns by number and cannot notice one that moved:

- `apps/hypersweeper/tests/unit/dashboards.test.ts` — offline, runs in CI. The raw-events
  panel still selects every `blob`/`double` this schema defines and still gives
  its timestamp a date unit; every query still filters on the time range;
  nothing counts with `COUNT(*)`; every taxonomy filter offers exactly the
  difficulties, surfaces and families `data/catalog.json` defines; and all three
  dashboards open on the same window.
- `make dashboards-check` — needs the read-only token, and asks Analytics Engine
  whether each panel's SQL is actually accepted. `--print` dumps the
  interpolated statements without credentials.

**Exporting the raw-events table.** *Inspect → Data → Download CSV* writes what
the panel *displays*, so `seconds` comes out `5 mins`, `first_move_ms` `2 s`, and
an empty `device` `(pre-0.2.83 build)`. Switch *Formatted data* off in that pane
for the underlying numbers and the empty strings. The `t` column carries an
explicit `dateTimeAsIso` unit for this reason: without one it inherits the
table's `short` and every timestamp exports as `1.79 Tri`, which the panel's own
time rendering hides on screen.

The time filter every panel uses is core Grafana interpolation rather than a
plugin macro, so it depends on nothing being configured right:

```sql
WHERE timestamp >= toDateTime(${__from:date:seconds})
  AND timestamp <= toDateTime(${__to:date:seconds})
```

### Queries worth having

Plays, wins and win rate per board — the original question:

```sql
SELECT blob4 AS board, blob2 AS difficulty, blob1 AS kind, blob3 AS outcome,
       SUM(_sample_interval) AS events
FROM hypersweeper_game_events
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY board, difficulty, kind, outcome
```

Where the game is played, and how it goes there:

```sql
SELECT blob10 AS device, blob11 AS shell, blob3 AS outcome,
       SUM(_sample_interval) AS games
FROM hypersweeper_game_events
WHERE blob1 = 'end' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY device, shell, outcome
```

How games get started — the five categories are `trigger` × `from`: a re-roll
from the win card is `random`/`won`, the smiley after a loss is `again`/`lost`,
a mid-board re-roll is `random`/`playing`, a menu pick is `menu`/``:

```sql
SELECT blob8 AS trigger, blob9 AS from_state, SUM(_sample_interval) AS starts
FROM hypersweeper_game_events
WHERE blob1 = 'start' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY trigger, from_state
```

How far a loss gets, by surface — the shape of a board's difficulty, which the
win rate alone hides:

```sql
SELECT blob6 AS surface,
       SUM(double4 * _sample_interval) / SUM(double2 * _sample_interval) AS opened_fraction,
       SUM(_sample_interval) AS losses
FROM hypersweeper_game_events
WHERE blob1 = 'end' AND blob3 = 'lost' AND double2 > 0
  AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY surface
```

Whether the controls are being found — chording on any board, rotation on a 3D
one:

```sql
SELECT blob6 AS surface,
       SUM(double8 * _sample_interval) / SUM(_sample_interval) AS chords_per_game,
       SUM(double11 * _sample_interval) / SUM(_sample_interval) AS rotated_fraction,
       SUM(_sample_interval) AS games
FROM hypersweeper_game_events
WHERE blob1 = 'end' AND timestamp > NOW() - INTERVAL '7' DAY
GROUP BY surface
```

Version over version, for the deploy that changed something — the one query
here that reaches past a week, because a rollout is only legible against the
build it replaced:

```sql
SELECT blob12 AS version, blob3 AS outcome,
       SUM(double1 * _sample_interval) / SUM(_sample_interval) AS mean_seconds,
       SUM(_sample_interval) AS games
FROM hypersweeper_game_events
WHERE blob1 = 'end' AND blob12 != '' AND timestamp > NOW() - INTERVAL '14' DAY
GROUP BY version, outcome
```

Abandonment needs no column: it is `starts − ends` for the same board, which is
why there is no abandon event to send.

### From the command line

`make metrics` (or `node scripts/metrics.mjs`) still prints the original
per-board table — it reads `blob1..3` and `double1`, which the append-only rule
keeps meaning what they meant. `node scripts/metrics.mjs --schema` prints the
column map. Flags: `--days=N`, `--mode=TEXT`, `--min=N`, `--json`.

## Adding a field

In this order, because each step is checked by the next:

1. **`apps/hypersweeper/src/analyticsEvent.ts`** — add the key to `EventPayload` (short, this
   is sent on every game), write it in `payloadFor`, validate and total it in
   `parseEvent`, and **append** an entry to `DATASET_BLOBS` or
   `DATASET_DOUBLES`. Validate against a closed `Set` if it is an enum; clamp it
   with `count()` if it is a number. Never carry an unrecognised value through.
2. **Do not bump `v` unless the shape changes incompatibly**, and if you do,
   keep the old version parsing. The service worker keeps older builds alive in
   players' caches for days after a deploy; rejecting their posts silently drops
   real games. A field a v1 event does not have is empty or zero, not absent.
3. **Produce it** — `game.ts` / `session.ts` for something about the game,
   `packages/tally/src/device.ts` for something about the client (both games
   carry it then), `main.ts` for something only
   `App` knows. Anything measured at the end of a game belongs in
   `GameSession.stats()`.
4. **`docs/agents/metrics.md`** — this file: a row in the schema table, and a
   note under it if the value can be read wrong.
5. **`grafana/hypersweeper-events.json`** — add the column to the raw-events
   query. `tests/unit/dashboards.test.ts` fails until you do, naming the blob
   nobody added; the other two dashboards only need touching if the new column
   is worth a panel of its own.
6. **Tests** — `tests/unit/analytics.test.ts` for the round trip and the
   validation, `tests/unit/tally.test.ts` for the exact column vector,
   `tests/unit/analyticsSchema.test.ts` for the doc, and
   `tests/unit/dashboards.test.ts` for the dashboards.
7. **The privacy copy**: `apps/hypersweeper/public/privacy.html` lists every field an event
   holds, so any new field goes there. If the field is about the client,
   `apps/hypersweeper/README.md` and the Privacy note in `apps/hypersweeper/src/ui/settings.ts` also say what is
   sent. All three must stay true.

`npm run typecheck` runs twice — the second pass compiles the contract with no
DOM lib, and is what catches a browser-only import sneaking into the Worker
bundle. `MAX_BODY` in `_tally.ts` is 1024; the widest real `end` is about 210
bytes.

## What must never be sent

The collector stores **nothing about the request**: no IP, no country, no colo,
no user agent, no referrer, nothing from `request.cf`. A rare board plus a
country is an identifier, and not being one is the entire promise of this
feature. The client facts it does carry are deliberately coarse — four device
values, two shell values, a build number — and none is a measurement: no screen
size, no pixel ratio, no language, no timezone.

Also absent, and to stay absent: any identifier of any kind (no cookie, no
session id, no visitor hash), the board's seed or layout, and the player's
settings. There is no way to link two events, which is what makes the counts
safe and is also why "distinct players" is not a number this dataset has.

The endpoint is called `tally` rather than `event`, `track` or `collect`,
because those are the words filter lists match on and a blocked request is a
lost count.

## Cloudflare Web Analytics

Web Analytics is enabled on the Pages project and answers a different set of
questions: visits and page views, referrers, browser and OS, country. It knows
nothing about a game, and this dataset knows nothing about a visit; the two do
not join.

Three things to know about it here:

- **Its beacon is injected at the edge**, by Pages, not built into the bundle.
  So it is not in the repo, `scripts/check-offline-assets.mjs` does not see it,
  and the "reference nothing remote" rule is not violated by it. It is also
  absent from the packaged macOS and iPhone apps, which serve their own files.
- **Grafana reaches it over the GraphQL API**
  (`rumPageloadEventsAdaptiveGroups`), not the SQL API this dataset uses — a
  second datasource, not a second query.
- **For "phone or desktop", prefer `blob10` here.** Web Analytics can tell you
  the same thing about *visits*; only this dataset can tell you it about *games
  won*.

## Worth adding later

Considered for the current round and left out, each with the reason:

- **Session depth** — an n-th-board-this-page-load counter. No identifier, and
  it would show how many boards a visit plays and where people stop. The only
  one of these with real value; left out to keep the privacy statement short.
- **Input type per move** (touch vs mouse, from `pointerType`) — a better "how
  is it played" signal than device class on a hybrid machine.
- **Orientation at start** — portrait/landscape, for layout decisions.
- **A settings snapshot** (theme, sound, animations) — would say which settings
  are worth keeping, and is the one on this list that meaningfully widens the
  fingerprint. If it is ever added, add it as a small number of coarse values,
  never as a blob of the whole settings record.
