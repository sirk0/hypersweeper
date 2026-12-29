// The wire format between the app and the collector, and the one place either
// side decides what a valid event is. Both halves import this module — the
// browser shapes an event with `payloadFor` (src/analytics.ts), the Cloudflare
// Pages Function validates one with `parseEvent` (functions/api/tally.ts) — so
// the two cannot drift apart, and a board added to the catalog is understood by
// the collector the moment it is deployed.
//
// It also owns the *dataset* schema: `DATASET_BLOBS` and `DATASET_DOUBLES` are
// the collector's column layout as data rather than as a comment, so a column's
// position and its meaning are one thing. See docs/agents/metrics.md, whose
// table `tests/unit/analyticsSchema.test.ts` checks against these arrays.
//
// Pure by construction: no globals, no storage, no network, no DOM. That is
// what lets the node unit tests pin the whole contract (the round-trip test in
// tests/unit/analytics.test.ts is the contract), and what lets the same file
// compile for a Worker, which has no DOM at all.
//
// The shared data comes in as the `@tiling/data` workspace package, which both
// bundlers resolve the ordinary node way: this file is bundled twice, once by
// Vite and once by wrangler's esbuild for the Pages Function, so it must not
// lean on a Vite-only alias.
import catalogData from "@tiling/data/catalog.json";
import presetsData from "@tiling/data/presets.json";
import {
  count,
  DEVICES,
  MAX_SECONDS,
  oneOf,
  seconds,
  SHELLS,
  versionOf,
  type DatasetColumn as Column,
  type DeviceClass,
  type ShellKind,
} from "@tiling/tally";

export { MAX_SECONDS, type DeviceClass, type ShellKind };

/** Every board this build knows, as a set. A `Set` rather than `Object.hasOwn`
 * on the preset record, and emphatically not `in`: mode names arrive over the
 * network here, and `link.ts` already carries the scar of a lookup that walked
 * the prototype chain — `constructor`, `toString` and `__proto__` are not
 * boards, and a set built from `Object.keys` cannot think they are. */
const MODES: ReadonlySet<string> = new Set(Object.keys(presetsData.presets));

/** What a custom board (modes/custom.ts) reports as its difficulty. Its mine
 * count is the player's, so counted under the preset it borrows its size from
 * it would bend that preset's win rate; `cells` and `mines` say what it was. */
export const CUSTOM_DIFFICULTY = "custom";

const DIFFICULTIES: ReadonlySet<string> = new Set([...catalogData.difficulties, CUSTOM_DIFFICULTY]);

/** What the collector says a board *is*: the full name it goes by, and the
 * three taxonomy keys worth grouping by. */
export interface BoardInfo {
  label: string;
  tiling: string;
  surface: string;
  family: string;
}

/** mode -> its name and taxonomy, generated into `data/catalog.json` by
 * `scripts/export_data.py`. A `Map`, for the same reason `MODES` is a `Set`.
 * The cast keeps tsc from inferring a 179-key literal type for a table nothing
 * reads structurally. */
const BOARDS: ReadonlyMap<string, BoardInfo> = new Map(
  Object.entries(catalogData.modeInfo as Record<string, BoardInfo>),
);

/** The board behind a mode, or `null`. Only ever called with a mode that has
 * already passed `MODES`, so a miss means the two generated files disagree. */
export function boardInfo(mode: string): BoardInfo | null {
  return BOARDS.get(mode) ?? null;
}

/** Ceilings for the rest of the numbers, in the same spirit: past anything the
 * catalogue can produce, and low enough that a hand-posted row cannot move an
 * average. The largest shipped board is a few thousand cells. */
const MAX_CELLS = 100_000;
const MAX_MOVES = 100_000;
const MAX_FIRST_MOVE_MS = MAX_SECONDS * 1000;

/** Longest mode name accepted, well past the longest real one (19 characters)
 * and inside Analytics Engine's 96-byte index limit. */
const MAX_MODE_LENGTH = 48;

/** A game's two events. */
export type GameKind = "start" | "end";
/** Every event: a game's, or a player arriving from the game's old address
 * (src/migration.ts). */
export type EventKind = GameKind | "migrate";
export type Outcome = "won" | "lost";

/** What an arrival from the old address did. `redirect`: it carried no
 * record. `moved`: it carried one, imported — the first into this browser.
 * `repeat`: it carried one, left unread, because one already had been.
 * `failed`: it carried one that could not be read. */
export type MigrationOutcome = "redirect" | "moved" | "repeat" | "failed";

const MIGRATIONS: ReadonlySet<string> = new Set<MigrationOutcome>([
  "redirect",
  "moved",
  "repeat",
  "failed",
]);

/** The dataset index a migration is written under. Not a mode — no board is
 * called this, and `MODES` cannot contain it — so a per-board report never
 * mistakes it for one, and its own index keeps it out of the per-index
 * sampling of the boards being played. */
export const MIGRATION_INDEX = "_migrate";

/** How a board came to be opened. Crossed with `PreviousState` this is the
 * whole of "how the game started": a re-roll from the win card is
 * `random`/`won`, the smiley after stepping on a mine is `again`/`lost`. */
export type StartTrigger = "menu" | "random" | "again" | "link";

/** What the board *before* this one was doing when it was replaced. Empty when
 * there was no board before it — the first of a visit. */
export type PreviousState = "" | "playing" | "won" | "lost";

const TRIGGERS: ReadonlySet<string> = new Set<StartTrigger>(["menu", "random", "again", "link"]);
const PREVIOUS: ReadonlySet<string> = new Set<PreviousState>(["", "playing", "won", "lost"]);

/** How far a game got. Only an `end` carries these. */
export interface GameStats {
  /** Safe cells opened. The mine a loss stepped on is *not* one of them — see
   * `Game.reveal`, which reveals it without counting it. */
  opened: number;
  /** Flags the player had on mines when the game ended. Counted before a win
   * auto-flags the rest, which is the only way this number means anything. */
  flagsRight: number;
  /** …and on safe cells. */
  flagsWrong: number;
  reveals: number;
  chords: number;
  flagMoves: number;
  /** Board open to first move, in ms. */
  firstMoveMs: number;
  /** Whether the view was ever rotated or zoomed. */
  viewMoved: boolean;
}

/** What a call site names: a board opened, or a board finished. */
export interface GameEvent {
  kind: GameKind;
  mode: string;
  difficulty: string;
  trigger: StartTrigger;
  from: PreviousState;
  device: DeviceClass;
  shell: ShellKind;
  version: string;
  cells: number;
  mines: number;
  /** How an `end` finished. Ignored on a `start`. */
  outcome?: Outcome;
  /** Milliseconds on the clock, rounded to whole seconds on the wire — the
   * leaderboard needs the precision to break ties, a mean never does. */
  ms?: number;
  /** Ignored on a `start`. */
  stats?: GameStats;
}

/** What a call site in the app names: the game's own facts. The client
 * context — device, shell, build version — is filled in by `analytics.ts`,
 * which is where the globals live; this file stays pure. */
export type GameFacts = Omit<GameEvent, "device" | "shell" | "version">;

/** The JSON that goes over the wire. Short keys because this is sent on every
 * game and read by nobody; `v` so a future shape can be told from this one
 * rather than guessed at. */
export interface EventPayload {
  v: 2;
  e: GameKind;
  m: string;
  d: string;
  t: StartTrigger;
  f: PreviousState;
  dv: DeviceClass;
  sh: ShellKind;
  vr: string;
  c: number;
  n: number;
  o?: Outcome;
  s?: number;
  op?: number;
  fr?: number;
  fw?: number;
  rv?: number;
  ch?: number;
  fl?: number;
  fm?: number;
  vm?: 0 | 1;
}

/** The wire form of an arrival from the old address: what it did, and the
 * same three client facts a game carries. Nothing else — no board, no record,
 * nothing about what was moved. */
export interface MigrationPayload {
  v: 2;
  e: "migrate";
  g: MigrationOutcome;
  dv: DeviceClass;
  sh: ShellKind;
  vr: string;
}

/** A validated event, as the collector sees it: every field resolved to a total
 * value, so the write site has no branches left. The board columns are derived
 * here from the (already validated) mode rather than sent, which is what keeps
 * the collector's promise that it can only ever store values from its own
 * vocabulary. */
export interface ParsedEvent {
  kind: EventKind;
  /** `""` on a migration, which names no board. */
  mode: string;
  difficulty: string;
  /** `null` on a start. */
  outcome: Outcome | null;
  /** 0 on a start. */
  seconds: number;
  board: string;
  tiling: string;
  surface: string;
  family: string;
  /** `""` on a v1 event, which predates the field. */
  trigger: StartTrigger | "";
  from: PreviousState;
  /** `""` on a v1 event — which is *not* `"unknown"`: one build could not tell,
   * the other never looked. */
  device: DeviceClass | "";
  shell: ShellKind | "";
  version: string;
  cells: number;
  mines: number;
  opened: number;
  flagsRight: number;
  flagsWrong: number;
  reveals: number;
  chords: number;
  flagMoves: number;
  firstMoveMs: number;
  /** 0 or 1 — a double, because Analytics Engine has no boolean. */
  viewMoved: number;
  /** What an arrival from the old address did; `""` on a game event. */
  migration: MigrationOutcome | "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The wire form of a game event, or `null` when there is nothing worth
 * sending — an unknown board, an unknown difficulty, an end with no outcome.
 * Dropping it here rather than at the collector means a build that has drifted
 * from the catalog stays silent instead of filling the dataset with rows no
 * report can name. */
export function payloadFor(event: GameEvent): EventPayload | null {
  if (!MODES.has(event.mode) || !DIFFICULTIES.has(event.difficulty)) return null;
  const base: EventPayload = {
    v: 2,
    e: event.kind,
    m: event.mode,
    d: event.difficulty,
    t: event.trigger,
    f: event.from,
    dv: event.device,
    sh: event.shell,
    vr: versionOf(event.version),
    c: count(event.cells, MAX_CELLS),
    n: count(event.mines, MAX_CELLS),
  };
  if (event.kind === "start") return base;
  if (event.outcome !== "won" && event.outcome !== "lost") return null;
  if (typeof event.ms !== "number" || !Number.isFinite(event.ms)) return null;
  const stats = event.stats;
  // Conditional spread rather than `{ o: undefined }`: `exactOptionalPropertyTypes`
  // is on, and an explicitly-undefined key is not the same as an absent one
  // (JSON.stringify drops it, but the type says otherwise).
  return {
    ...base,
    o: event.outcome,
    s: seconds(event.ms),
    op: count(stats?.opened, MAX_CELLS),
    fr: count(stats?.flagsRight, MAX_CELLS),
    fw: count(stats?.flagsWrong, MAX_CELLS),
    rv: count(stats?.reveals, MAX_MOVES),
    ch: count(stats?.chords, MAX_MOVES),
    fl: count(stats?.flagMoves, MAX_MOVES),
    fm: count(stats?.firstMoveMs, MAX_FIRST_MOVE_MS),
    vm: stats?.viewMoved ? 1 : 0,
  };
}

/** The wire form of an arrival from the old address. */
export function migrationPayload(
  outcome: MigrationOutcome,
  client: { device: DeviceClass; shell: ShellKind; version: string },
): MigrationPayload {
  return {
    v: 2,
    e: "migrate",
    g: outcome,
    dv: client.device,
    sh: client.shell,
    vr: versionOf(client.version),
  };
}

/** The index a parsed event is written under: its mode, or for a migration,
 * `MIGRATION_INDEX`. */
export function datasetIndex(event: ParsedEvent): string {
  return event.kind === "migrate" ? MIGRATION_INDEX : event.mode;
}

/** A migration body, validated: a closed outcome and the client facts, every
 * game column empty or zero. */
function parseMigrationEvent(body: Record<string, unknown>): ParsedEvent | null {
  if (body["v"] !== 2) return null;
  const outcome = oneOf<MigrationOutcome>(body["g"], MIGRATIONS);
  if (outcome === "") return null;
  const appVersion = body["vr"];
  return {
    kind: "migrate",
    mode: "",
    difficulty: "",
    outcome: null,
    seconds: 0,
    board: "",
    tiling: "",
    surface: "",
    family: "",
    trigger: "",
    from: "",
    device: oneOf<DeviceClass>(body["dv"], DEVICES),
    shell: oneOf<ShellKind>(body["sh"], SHELLS),
    version: versionOf(appVersion),
    cells: 0,
    mines: 0,
    opened: 0,
    flagsRight: 0,
    flagsWrong: 0,
    reveals: 0,
    chords: 0,
    flagMoves: 0,
    firstMoveMs: 0,
    viewMoved: 0,
    migration: outcome,
  };
}

/** The validated event in an unknown POST body, or `null`. Total: any junk —
 * a string, an array, a version this build does not speak, a board that does
 * not exist — answers `null` rather than throwing. Every field is checked on
 * its own and nothing unrecognised is carried through, so the collector can
 * only ever store values from this file's own vocabulary.
 *
 * **A `v: 1` body is still accepted, and must stay accepted.** The service
 * worker keeps older builds alive in players' caches for days after a deploy;
 * rejecting their posts would silently drop real games. A v1 event parses to
 * this same shape with the fields it predates left empty — and its board
 * columns still fill, because those are derived from the mode it does carry.
 */
export function parseEvent(body: unknown): ParsedEvent | null {
  if (!isRecord(body)) return null;
  const version = body["v"];
  if (version !== 1 && version !== 2) return null;
  const kind = body["e"];
  if (kind === "migrate") return parseMigrationEvent(body);
  if (kind !== "start" && kind !== "end") return null;
  const mode = body["m"];
  if (typeof mode !== "string" || mode.length > MAX_MODE_LENGTH || !MODES.has(mode)) {
    return null;
  }
  const difficulty = body["d"];
  if (typeof difficulty !== "string" || !DIFFICULTIES.has(difficulty)) return null;

  const board = boardInfo(mode);
  const appVersion = body["vr"];
  const context = {
    mode,
    difficulty,
    board: board?.label ?? mode,
    tiling: board?.tiling ?? "",
    surface: board?.surface ?? "",
    family: board?.family ?? "",
    trigger: oneOf<StartTrigger>(body["t"], TRIGGERS),
    from: oneOf<PreviousState>(body["f"], PREVIOUS),
    device: oneOf<DeviceClass>(body["dv"], DEVICES),
    shell: oneOf<ShellKind>(body["sh"], SHELLS),
    version: versionOf(appVersion),
    cells: count(body["c"], MAX_CELLS),
    mines: count(body["n"], MAX_CELLS),
  };

  if (kind === "start") {
    // An outcome or a clock on a start is noise from a hand-written post; drop
    // the fields, keep the event.
    return {
      kind,
      ...context,
      outcome: null,
      seconds: 0,
      opened: 0,
      flagsRight: 0,
      flagsWrong: 0,
      reveals: 0,
      chords: 0,
      flagMoves: 0,
      firstMoveMs: 0,
      viewMoved: 0,
      migration: "",
    };
  }
  const outcome = body["o"];
  if (outcome !== "won" && outcome !== "lost") return null;
  const s = body["s"];
  if (typeof s !== "number" || !Number.isFinite(s)) return null;
  return {
    kind,
    ...context,
    outcome,
    seconds: Math.min(MAX_SECONDS, Math.max(0, Math.round(s))),
    opened: count(body["op"], MAX_CELLS),
    flagsRight: count(body["fr"], MAX_CELLS),
    flagsWrong: count(body["fw"], MAX_CELLS),
    reveals: count(body["rv"], MAX_MOVES),
    chords: count(body["ch"], MAX_MOVES),
    flagMoves: count(body["fl"], MAX_MOVES),
    firstMoveMs: count(body["fm"], MAX_FIRST_MOVE_MS),
    viewMoved: body["vm"] === 1 ? 1 : 0,
    migration: "",
  };
}

/** One stored column: where it sits is its position in the array, what it means
 * is `note`, and what goes in it is `get`. */
export type DatasetColumn<T> = Column<ParsedEvent, T>;

/** `blob1…` in order. **Append only, never renumber** — the positions are the
 * contract with every dashboard and with `scripts/metrics.mjs`, which reads
 * them by number and has no way to notice they moved. */
export const DATASET_BLOBS: readonly DatasetColumn<string>[] = [
  { name: "kind", note: '"start" | "end" | "migrate"', get: (e) => e.kind },
  { name: "difficulty", note: '"easy" | "medium" | "hard"', get: (e) => e.difficulty },
  { name: "outcome", note: '"won" | "lost"; "" on a start', get: (e) => e.outcome ?? "" },
  { name: "board", note: 'full name ("Hexagons · Torus")', get: (e) => e.board },
  { name: "tiling", note: 'tiling key; "" for a one-off board', get: (e) => e.tiling },
  { name: "surface", note: '"flat" | "torus" | … | "solid"', get: (e) => e.surface },
  { name: "family", note: '"regular" | "uniform" | "platonic" | …', get: (e) => e.family },
  { name: "trigger", note: '"menu" | "random" | "again" | "link"', get: (e) => e.trigger },
  { name: "from", note: 'previous board: "" | "playing" | "won" | "lost"', get: (e) => e.from },
  { name: "device", note: '"phone" | "tablet" | "desktop" | "unknown"', get: (e) => e.device },
  { name: "shell", note: '"browser" | "standalone"', get: (e) => e.shell },
  { name: "version", note: 'build version ("0.2.83")', get: (e) => e.version },
  {
    name: "migration",
    note: '"redirect" | "moved" | "repeat" | "failed"; "" on a game',
    get: (e) => e.migration,
  },
];

/** `double1…` in order. Append only, exactly as above. */
export const DATASET_DOUBLES: readonly DatasetColumn<number>[] = [
  { name: "seconds", note: "seconds on the clock; 0 on a start", get: (e) => e.seconds },
  { name: "cells", note: "total cells on the board", get: (e) => e.cells },
  { name: "mines", note: "mines on the board", get: (e) => e.mines },
  { name: "opened", note: "safe cells opened; 0 on a start", get: (e) => e.opened },
  { name: "flagsRight", note: "player flags on mines at the end", get: (e) => e.flagsRight },
  { name: "flagsWrong", note: "player flags on safe cells at the end", get: (e) => e.flagsWrong },
  { name: "reveals", note: "reveal moves", get: (e) => e.reveals },
  { name: "chords", note: "chord moves", get: (e) => e.chords },
  { name: "flagMoves", note: "flag toggles", get: (e) => e.flagMoves },
  { name: "firstMoveMs", note: "board open to first move, ms", get: (e) => e.firstMoveMs },
  { name: "viewMoved", note: "1 if the view was rotated or zoomed", get: (e) => e.viewMoved },
];
