# Grafana dashboards

Dashboards over the Cloudflare Workers Analytics Engine datasets the deployed
games write to — one dataset per game, since each has its own column layout:
three over `hypersweeper_game_events`, two over `reptiles_game_events`. **These
files are the source of truth** — Grafana is where they are looked at, not
where they live.

| File | Dashboard | Answers |
|---|---|---|
| `hypersweeper-events.json` | Raw events | Every column, one row per event. The explorer — start here when a number on another dashboard looks wrong. |
| `hypersweeper-overview.json` | Overview & trends | Games per day and the trend, starts vs finishes, wins and losses, win rate, the easy/medium/hard split and its trend, device and shell mix, how a deploy rolls out. |
| `hypersweeper-boards.json` | Boards & engagement | Which boards get played, win rate and mean game per board, how games get started, how far a loss gets, whether the controls are being found. |
| `reptiles-events.json` | Rep-tiles · Raw events | Every column of Rep-tiles' dataset, one row per `start`, `end` or `leave`. |
| `reptiles-overview.json` | Rep-tiles · Overview & per day | Boards opened, finished and left per day, the share finished, time to finish and time played, a day-by-day table, levels by plays, the band split, how boards are opened, devices — and both games' starts side by side. |

The column maps they are built from are
[`docs/agents/metrics.md`](../docs/agents/metrics.md) (Hypersweeper) and
[`docs/agents/metrics-reptiles.md`](../docs/agents/metrics-reptiles.md)
(Rep-tiles); each game's `tests/unit/dashboards.test.ts` holds its own files to
its own schema. All five use the one datasource below — the SQL API reaches
every dataset in the account with the same token. Rep-tiles' panels error
("unknown table") until its first event has been written: Analytics Engine
creates a dataset on its first write.

## The datasource

There is no first-party Analytics Engine datasource. These dashboards use the
**Altinity ClickHouse** plugin (`vertamedia-clickhouse-datasource`) pointed at
Cloudflare's SQL API, which speaks a narrow ClickHouse subset over the same
plain-text-POST shape:

- **URL** `https://api.cloudflare.com/client/v4/accounts/<account>/analytics_engine/sql`
- **HTTP method** POST, **Access** Server (default)
- **Custom HTTP header**, name `Authorization`, value `Bearer <token>` — the
  literal word `Bearer`, a space, then a **read-only** token carrying
  *Account → Account Analytics: Read*. Not the deploy token. **Pasting the
  token on its own is the mistake to expect**: Grafana saves it happily and
  every panel then fails exactly like an expired token does.
- Leave *Default database* empty, and leave HTTP compression and the CORS
  header off; the plugin adds query-string parameters for those and the SQL API
  wants none.

The plugin appends `FORMAT JSON` to every statement itself, so no query here
writes it.

Every panel reads its datasource from a `ds` dashboard variable rather than a
hard-coded uid, so importing onto a stack whose datasource has a different uid
is a dropdown, not an edit.

### The read-only token

That `Authorization` header is the whole of the credentials, and it is the most
likely thing to be wrong when the dashboards look broken. A Cloudflare API
token can carry a **TTL**, and when that date passes nothing changes except
that every query starts failing: the header is still sent, the panels still
render, and they all say *No data*. There is no warning beforehand and no
notice in Grafana afterwards — a dead token and an empty week look the same on
screen.

**Making one.** In the Cloudflare dashboard, *My Profile → API Tokens →
Create Token → Custom token → Get started*:

| Field | Value |
|---|---|
| Name | anything; `hypersweeper grafana read` says what it is |
| Permissions | **Account** → **Account Analytics** → **Read** — that row, and nothing else |
| Account Resources | *Include* → the account that owns the Pages project |
| Client IP Address Filtering | leave empty — Grafana queries from its own servers, not from the browser |
| TTL | the expiry. Leave it blank for a token that does not expire, or set a date *and* a reminder |

*Continue to summary → Create Token*. The value is shown **once**; copy it then.

It is deliberately not the deploy token (`CLOUDFLARE_API_TOKEN` in the repo
secrets, *Cloudflare Pages: Edit*). That one can publish the game; this one can
only count what was played, which is the right power for a credential that
lives in a datasource config and in a shell profile.

**Rolling** an existing token is the shorter path and the one to reach for when
this one has expired: on the *API Tokens* list, the token's **⋯ → Roll** issues
a new value for the same token, keeping its name and permissions; **Edit** on
the same menu is where a TTL is extended or cleared. Rolling invalidates the old
value immediately, so have the Grafana datasource page open first.

**Where a new value has to be pasted.** Two places, and CI is not one of them —
the workflows only ever use the deploy token, so nothing in GitHub needs
touching:

1. **Grafana** → *Connections → Data sources* → the ClickHouse datasource → the
   `Authorization` custom HTTP header. Grafana stores header values as secure
   settings, so the field reads *configured* and ignores typing: click **Reset**
   beside it first, then paste

   ```
   Bearer <the value Cloudflare showed you>
   ```

   — **the word `Bearer`, a space, then the token**, not the token by itself.
   That prefix is the HTTP scheme, and it is the single easiest thing to get
   wrong here, because Cloudflare rejects a header without it in exactly the
   way it rejects an expired one. Then *Save & test*.
2. **Wherever `CF_API_TOKEN` is set locally** for `make metrics` and
   `make dashboards-check` — a shell profile, a sourced `.env`, a password
   manager. Here it is the **bare token, with no `Bearer `**: the scripts build
   the header themselves. Same secret, two shapes, and that is exactly why a
   token that passes `make dashboards-check` can still fail in Grafana. Nothing
   in this repo reads a `.env`, and no token belongs in one.

**Check it before believing it**, from the repo, against the same endpoint the
datasource posts to:

```sh
CF_ACCOUNT_ID=... CF_API_TOKEN=... make dashboards-check
```

A token that passes that is a token Grafana can use. `make metrics` is the
one-query version of the same check.

## When the dashboards go blank

Every panel reading *No data*, with `Query error: 400` behind the warning
triangle, is the shape this failure takes — and a 400 rather than a 401 is why
it does not announce itself as a credential problem. Cloudflare returns its
authentication errors on this endpoint in the response *body*, and the
ClickHouse plugin surfaces only the status code, so the screen says nothing
useful.

Get the body. `make dashboards-check` posts the same SQL with the same header
and prints what comes back:

| What the body says | What it is |
|---|---|
| `Authentication error`, `Invalid API Token`, code `10000` | the token is expired, rolled or deleted — **or the header value is the bare token, missing its `Bearer ` prefix**. Check the prefix first; it costs nothing and is the commoner mistake right after a rotation |
| `Unauthorized to access requested resource`, code `9109` | the token is alive but is missing *Account Analytics: Read*, or is scoped to a different account |
| a message naming a function, a column or a type | the dialect, not the token — see [The SQL, and why it looks the way it does](#the-sql-and-why-it-looks-the-way-it-does) |

The scripts name the first two cases themselves and stop, rather than reporting
forty panels as dialect failures; `scripts/cf_token.mjs` holds the signatures.

Two things that are *not* the token, and both look like it:

- **One panel blank while the rest are fine.** A credential fails all of them
  identically. A single blank panel is that panel's SQL, or a filter with no
  matching rows.
- **Everything blank with no error at all.** Retention is about 14 days, so a
  range older than that is legitimately empty, as is any range with a filter
  combination nobody played. Check on *Raw events* with the filters at *all*.

## Uploading and downloading

**Into Grafana:** Dashboards → New → Import → paste the file's contents →
select the ClickHouse datasource for **Data source** → Import.

**Back out of Grafana**, after editing a panel in the UI: Export → **Export as
JSON**, and in the format radio pick **Classic**, then save over the file here
and commit. Grafana 13.2 defaults that radio to *V2 Resource*; taking the
default gives a completely different JSON shape and an unreadable diff. These
files are classic v1, `schemaVersion: 42` — the final v1 version, frozen when
the dashboard API moved to the app platform, so it will not drift.

`apps/hypersweeper/tests/unit/dashboards.test.ts` runs in CI over whatever is committed here
and will fail on a file that has lost its time filter, started counting with
`COUNT(*)`, or fallen behind the event schema.

## Reading the numbers

Four things will make you misread a panel if you do not know them. All four are
explained at length in [`docs/agents/metrics.md`](../docs/agents/metrics.md).

- **Every count is a floor.** The dataset is sampled, content blockers eat some
  posts, players can switch reporting off in Settings › Privacy, and the
  packaged macOS and iPhone apps report nothing at all. Every one of those errs
  the same way.
- **Counts are `SUM(_sample_interval)`, never `COUNT(*)`.** Analytics Engine
  stores a sample and each stored row stands for `_sample_interval` real
  events. The raw-events dashboard shows the unweighted row count next to the
  weighted one, so the sampling ratio is visible.
- **Blank is not `unknown`.** A blank `device`, `trigger` or `version` is a
  `v: 1` event from a build that predates the column, still alive in someone's
  service-worker cache. `unknown` is a current build that looked and could not
  tell. The panels label the first `(pre-0.2.83 build)`.
- **Abandonment is `started − finished`**, not a column. There is no abandon
  event; a restart counts as a new play, and "boards opened" is the measure
  rather than distinct players.

### Two populations, one dataset

`blob4..blob12` and `double2..double11` arrived in **0.2.83**. Every event older
than that deploy is still in the dataset with those columns empty, so a
`GROUP BY blob4` collects the whole pre-0.2.83 history into one nameless bucket
that buries everything real — which, while the deploy is young, is a good part
of what even a week's range contains.

So the panels that group by or average one of those columns are scoped with:

```sql
AND blob4 != ''
```

`blob4` is the marker because `parseEvent` writes `board?.label ?? mode` and
`mode` is validated non-empty — it is set on every event a current build sends,
including one naming a board the catalogue has never heard of. The obvious
alternatives are not equivalent: `blob5` (tiling) is legitimately empty for a
one-off board, and `blob12` (version) is empty when a build posts a version that
fails the shape check.

Deliberately **not** scoped: the trend panels on *Overview & trends* (games per
bucket, wins and losses, win rate, *This range*) and the whole **Difficulty**
row read `blob1`, `blob2`, `blob3` and `double1` only, which have always been
written and still mean what they meant. `blob2` in particular is never empty —
the collector rejects any event whose difficulty is not one of the catalogue's
tiers — so the difficulty split is the one breakdown that runs on the full
history rather than the 0.2.83+ slice, and *Overview & trends* is the only place
it is broken out.
Throwing that history away so two panels agree would be the worse error. The
consequence is that the device pies do not add up to the trend totals, and the
**Schema coverage** panel on *Overview & trends* is there to show exactly how
big that gap is. It closes on its own as 0.2.83+ traffic accumulates.

Retention is about 14 days in practice on the current plan, so every
dashboard opens on **Last 7 days** and the picker has little room past that.
They are also all set to the **UTC** timezone: the dataset buckets in UTC, and
rendering those buckets in browser-local time slices every day across two bars.

*Raw events* exports what it displays — *Inspect → Data → Download CSV* turns
`seconds` into `5 mins` and an empty `device` into `(pre-0.2.83 build)`; switch
*Formatted data* off there for the raw values. Its `t` column carries an
explicit `dateTimeAsIso` unit so the timestamp survives that trip: without one
it inherits the table's `short` and exports as `1.79 Tri`, which the panel's own
time rendering hides on screen.

## The SQL, and why it looks the way it does

The dialect is a **narrow ClickHouse subset**. Three rules follow, and every
panel obeys them.

**The time filter is core Grafana interpolation, not a plugin macro:**

```sql
WHERE timestamp >= toDateTime(${__from:date:seconds})
  AND timestamp <= toDateTime(${__to:date:seconds})
```

`${__from:date:seconds}` is a built-in Grafana variable — epoch seconds,
substituted before the query reaches the plugin — and `toDateTime` is
documented Analytics Engine. Nothing here depends on the plugin's
`dateTimeType`/`dateColDataType` being set correctly, which is what breaks
`$timeFilter`. The equivalent plugin macro, if you prefer it in the query
builder, is `$timeFilterByColumn(timestamp)` with `dateTimeType: "DATETIME"`
and `dateColDataType: ""` — a Date column would make it emit `toDate()`, which
Analytics Engine does not have.

**Buckets are arithmetic, not dates:**

```sql
intDiv(toUInt32(timestamp), $bucket) * $bucket * 1000 AS t
```

This is Cloudflare's own Grafana recipe. It hands Grafana epoch milliseconds as
a number, which sidesteps the one thing Cloudflare does not document: how a
`DateTime` is rendered in `FORMAT JSON`. `toStartOfInterval(timestamp, INTERVAL
'1' DAY)` is documented and would also work, but then the panel depends on
parsing whatever string comes back.

**Pivots are `sum(if(…))`, not `sumIf`:**

```sql
sum(if(blob1 = 'end' AND blob3 = 'won', _sample_interval, 0)) AS won
```

`sumIf`/`countIf`/`avgIf` were added to Analytics Engine in late 2025 and would
read better, but `if()` and `sum()` have been there all along. Using them keeps
each pivot in one query — no join, no `calculateField` chain — while resting
only on the part of the dialect that is certain.

**`if()` is strict about types**, and the error is worth recognising:

> the 2nd and 3rd arguments to IF function must have the same type but instead
> had Double and Integer

Both branches must be one type. A `blob`/`_sample_interval` count takes the
integer zero; anything multiplied by a `double` column takes `0.0`:

```sql
sum(if(blob1 = 'end', _sample_interval, 0))             -- Integer, Integer
sum(if(blob1 = 'end', double1 * _sample_interval, 0.0)) -- Double,  Double
```

Also avoided, deliberately: `JOIN` and `UNION` (Analytics Engine has neither —
a query runs against one table), `$table` (it emits a backtick-quoted
`db.table`; there are no databases here), and `$rate`/`$perSecond`/`$columns`
and the other plugin macros that generate window functions or `groupArray`.

## Checking the SQL still runs

```sh
node scripts/check_dashboards.mjs --print          # no credentials needed
CF_ACCOUNT_ID=... CF_API_TOKEN=... make dashboards-check
```

`--print` interpolates every variable and dumps the statements. With
credentials, `make dashboards-check` runs each one against the real API and
reports per panel. That is the check for *does this dialect accept it*; the
vitest guard is the check for *is it addressing the right columns*. Neither
tells you a panel is drawing the number you meant — for that, look at it.

If a query ever comes back rejected, the error names the function. The two
likely swaps, in order:

| Rejected | Replace with |
|---|---|
| `intDiv(toUInt32(timestamp), N) * N * 1000` | `toStartOfInterval(timestamp, INTERVAL '1' DAY)`, plus a `convertFieldType` on the panel to parse it as time |
| `sum(if(c, x, 0))` | `sumIf(x, c)` |
