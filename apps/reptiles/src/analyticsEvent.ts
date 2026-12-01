// The wire format between Rep-tiles and its collector, and the one place either
// side decides what a valid event is. Both halves import this module — the
// page shapes an event with `payloadFor` (src/analytics.ts), the Cloudflare
// Pages Function validates one with `parseEvent` (functions/api/tally.ts) — so
// the two cannot drift apart, and a level added to the index is understood by
// the collector the moment it is deployed.
//
// It also owns the *dataset* schema: `DATASET_BLOBS` and `DATASET_DOUBLES` are
// the collector's column layout for `reptiles_game_events`, as data rather than
// as a comment. See "Rep-tiles" in docs/agents/metrics.md, whose table
// `tests/unit/analyticsSchema.test.ts` checks against these arrays.
//
// Pure by construction: no globals, no storage, no network, no DOM, and
// nothing of the game's own but two JSON files — so the same file compiles for
// the Worker (`tsconfig.functions.json`, no DOM lib) and bundles small there.
// The wire itself, the client facts and the collector's gates are shared with
// Hypersweeper: `@tiling/tally`.
import {
  count,
  DEVICES,
  oneOf,
  SHELLS,
  versionOf,
  type DatasetColumn,
  type DeviceClass,
  type ShellKind,
} from "@tiling/tally";
import levelIndex from "./levelIndex.json";

/** Three per board at most: a `start` as it opens, an `end` as it is first
 * finished, and a `leave` when play stops short of that — another screen,
 * another level, or the page hidden. Unlike Hypersweeper there is no loss, and
 * a board left half-covered is kept and resumed, so how long people play and
 * where they give up is only seen through `leave`. */
export type EventKind = "start" | "end" | "leave";

/** How a board came to be opened: a level picked on a tiling's page or a
 * Tilings card (`menu`), dealt by Easy, Medium or Hard on home (`band`), by the
 * die (`random`), by the win panel's Next level (`next`), started again
 * (`restart`, Play again too), opened from its URL — a link, a reload, the
 * browser's Back (`link`) — or a step of the tutorial (`tutorial`). */
export type StartTrigger = "menu" | "band" | "random" | "next" | "restart" | "link" | "tutorial";

export type Band = "easy" | "medium" | "hard";

/** What a level is marked with: nothing, a matching rule, a colouring, a
 * jigsaw or a vertex rule — or a tutorial step, which is none of these. */
export type Marking = "plain" | "rules" | "colourings" | "jigsaw" | "vertex" | "tutorial";

const KINDS: ReadonlySet<string> = new Set<EventKind>(["start", "end", "leave"]);
const TRIGGERS: ReadonlySet<string> = new Set<StartTrigger>([
  "menu",
  "band",
  "random",
  "next",
  "restart",
  "link",
  "tutorial",
]);
const BANDS: ReadonlySet<string> = new Set<Band>(["easy", "medium", "hard"]);
const MARKINGS: ReadonlySet<string> = new Set(["rules", "colourings", "jigsaw", "vertex"]);

/** The tutorial's four boards (src/tutorial.ts), by key, and what they are
 * called. Never listed or measured, so not in the level index; the test that
 * holds this list to `tutorialSteps()` is `tests/unit/analytics.test.ts`. */
export const TUTORIAL: ReadonlyMap<string, string> = new Map([
  ["tutorial-drag", "Drag"],
  ["tutorial-turn", "Turn"],
  ["tutorial-flip", "Flip"],
  ["tutorial-remove", "Take off"],
]);

interface IndexEntry {
  key: string;
  label: string;
  group: string;
  decor?: { of: string };
}

/** Every first board, by key (`npm run levels` writes the file). A `Map`, not a
 * record lookup: keys arrive over the network, and `constructor` is no level. */
const FIRST_BOARDS: ReadonlyMap<string, IndexEntry> = new Map(
  (levelIndex as IndexEntry[]).map((entry) => [entry.key, entry]),
);

/** Longest level key accepted: well past the longest real one (about fifty
 * characters) and inside Analytics Engine's 96-byte index limit. */
const MAX_KEY_LENGTH = 80;
/** A board past the first: `<level>-<n>`. No tiling has more than eight. */
const BOARD_SUFFIX = /^(.+)-([2-9]|1\d)$/;

/** What the collector says a level *is*. */
export interface LevelInfo {
  /** Which board of its tiling, 1 for the first. */
  board: number;
  /** The plain tiling's key: `trihex` for `trihex.lines-2`. Empty in the
   * tutorial. */
  tiling: string;
  /** The plain tiling's family: `regular`, `uniform`, `laves`, `aperiodic`… */
  family: string;
  marking: Marking;
  /** The first board's label, `Trihexagonal, lines`: a title, never a key. */
  label: string;
}

/** The level behind a key, or `null` for one this build does not have. */
export function levelInfo(key: string): LevelInfo | null {
  if (typeof key !== "string" || key.length === 0 || key.length > MAX_KEY_LENGTH) return null;
  const tutorial = TUTORIAL.get(key);
  if (tutorial !== undefined) {
    return {
      board: 1,
      tiling: "",
      family: "",
      marking: "tutorial",
      label: `Tutorial · ${tutorial}`,
    };
  }
  const suffix = BOARD_SUFFIX.exec(key);
  const first = suffix ? suffix[1]! : key;
  const entry = FIRST_BOARDS.get(first);
  if (!entry) return null;
  const tiling = entry.decor?.of ?? entry.key;
  const plain = FIRST_BOARDS.get(tiling);
  return {
    board: suffix ? Number(suffix[2]) : 1,
    tiling,
    family: plain?.group ?? "",
    marking: entry.decor && MARKINGS.has(entry.group) ? (entry.group as Marking) : "plain",
    label: entry.label,
  };
}

/** Ceilings for the numbers: past anything a board can produce, and low enough
 * that a hand-posted row cannot move an average. */
const MAX_SECONDS = 36_000;
const MAX_TILES = 1_000;
const MAX_MOVES = 100_000;
const MAX_FIRST_MOVE_MS = MAX_SECONDS * 1000;

/** How far a board got. A `start` carries only `seconds`; `end` and `leave`
 * carry the rest. */
export interface PlayStats {
  /** The board's clock: first tile down to the finish, or to now — across
   * earlier visits too, as the win panel tells it. */
  ms: number;
  /** What this event adds to the clock since the last event reported for this
   * board on this page: summed over a day's `end` and `leave` rows, the time
   * played, counted once. */
  activeMs: number;
  /** Tiles down. */
  tiles: number;
  /** The board's area covered, 0 to 1. */
  coverage: number;
  hints: number;
  /** 0 to 3; only on an `end`. */
  stars: number;
  /** Piles not at 0 at the finish; only on an `end`. */
  pilesOff: number;
  /** Tiles laid, moved or taken off on this visit. */
  moves: number;
  /** Rotate presses and flip presses on this visit. */
  turns: number;
  flips: number;
  /** The board opening to the first move on this visit, in ms; 0 if none. */
  firstMoveMs: number;
}

/** What a call site names. */
export interface GameEvent {
  kind: EventKind;
  level: string;
  /** The level's difficulty band; ignored for a tutorial step. */
  band: Band;
  trigger: StartTrigger;
  /** Opened as it was left, from a kept board. */
  resumed: boolean;
  device: DeviceClass;
  shell: ShellKind;
  version: string;
  stats: PlayStats;
}

/** What a call site in the game names; the client facts are filled in by
 * `analytics.ts`, which is where the globals live. */
export type GameFacts = Omit<GameEvent, "device" | "shell" | "version">;

/** The JSON that goes over the wire: short keys, because this is sent on every
 * board and read by nobody; `v` so a future shape can be told from this one. */
export interface EventPayload {
  v: 1;
  e: EventKind;
  l: string;
  b: Band | "";
  t: StartTrigger;
  r: 0 | 1;
  dv: DeviceClass;
  sh: ShellKind;
  vr: string;
  s: number;
  a: number;
  tl: number;
  cv: number;
  h: number;
  st: number;
  po: number;
  mv: number;
  tn: number;
  fp: number;
  fm: number;
}

/** A validated event as the collector stores it: every field total, the level
 * columns derived here from the (validated) key rather than sent. */
export interface ParsedEvent extends LevelInfo {
  kind: EventKind;
  level: string;
  band: Band | "";
  trigger: StartTrigger | "";
  resumed: "fresh" | "resumed";
  device: DeviceClass | "";
  shell: ShellKind | "";
  version: string;
  seconds: number;
  activeSeconds: number;
  tiles: number;
  /** Whole percent, 0 to 100. */
  coverage: number;
  hints: number;
  stars: number;
  pilesOff: number;
  moves: number;
  turns: number;
  flips: number;
  firstMoveMs: number;
}

const wholeSeconds = (ms: number): number => count(ms / 1000, MAX_SECONDS);

/** The wire form of an event, or `null` when there is nothing worth sending —
 * a level this build does not know. Dropped here rather than at the collector,
 * so a build that has drifted stays silent rather than filling the dataset
 * with rows no report can name. */
export function payloadFor(event: GameEvent): EventPayload | null {
  const info = levelInfo(event.level);
  if (!info) return null;
  const { stats } = event;
  const playing = event.kind !== "start";
  const ended = event.kind === "end";
  return {
    v: 1,
    e: event.kind,
    l: event.level,
    b: info.marking === "tutorial" ? "" : event.band,
    t: event.trigger,
    r: event.resumed ? 1 : 0,
    dv: event.device,
    sh: event.shell,
    vr: versionOf(event.version),
    s: wholeSeconds(stats.ms),
    a: playing ? wholeSeconds(stats.activeMs) : 0,
    tl: count(stats.tiles, MAX_TILES),
    cv: count(stats.coverage * 100, 100),
    h: count(stats.hints, MAX_MOVES),
    st: ended ? count(stats.stars, 3) : 0,
    po: ended ? count(stats.pilesOff, MAX_TILES) : 0,
    mv: playing ? count(stats.moves, MAX_MOVES) : 0,
    tn: playing ? count(stats.turns, MAX_MOVES) : 0,
    fp: playing ? count(stats.flips, MAX_MOVES) : 0,
    fm: playing ? count(stats.firstMoveMs, MAX_FIRST_MOVE_MS) : 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The validated event in an unknown POST body, or `null`. Total: any junk —
 * a string, an array, a version this build does not speak, a level that does
 * not exist — answers `null` rather than throwing, and nothing unrecognised is
 * carried through, so the collector only ever stores its own vocabulary. */
export function parseEvent(body: unknown): ParsedEvent | null {
  if (!isRecord(body) || body["v"] !== 1) return null;
  const kind = body["e"];
  if (typeof kind !== "string" || !KINDS.has(kind)) return null;
  const level = body["l"];
  if (typeof level !== "string") return null;
  const info = levelInfo(level);
  if (!info) return null;
  const playing = kind !== "start";
  const ended = kind === "end";
  return {
    kind: kind as EventKind,
    level,
    ...info,
    band: info.marking === "tutorial" ? "" : oneOf<Band>(body["b"], BANDS),
    trigger: oneOf<StartTrigger>(body["t"], TRIGGERS),
    resumed: body["r"] === 1 ? "resumed" : "fresh",
    device: oneOf<DeviceClass>(body["dv"], DEVICES),
    shell: oneOf<ShellKind>(body["sh"], SHELLS),
    version: versionOf(body["vr"]),
    seconds: count(body["s"], MAX_SECONDS),
    activeSeconds: playing ? count(body["a"], MAX_SECONDS) : 0,
    tiles: count(body["tl"], MAX_TILES),
    coverage: count(body["cv"], 100),
    hints: count(body["h"], MAX_MOVES),
    stars: ended ? count(body["st"], 3) : 0,
    pilesOff: ended ? count(body["po"], MAX_TILES) : 0,
    moves: playing ? count(body["mv"], MAX_MOVES) : 0,
    turns: playing ? count(body["tn"], MAX_MOVES) : 0,
    flips: playing ? count(body["fp"], MAX_MOVES) : 0,
    firstMoveMs: playing ? count(body["fm"], MAX_FIRST_MOVE_MS) : 0,
  };
}

/** `blob1…` in order. **Append only, never renumber** — every dashboard reads
 * them by number and has no way to notice they moved. */
export const DATASET_BLOBS: readonly DatasetColumn<ParsedEvent, string>[] = [
  { name: "kind", note: '"start" | "end" | "leave"', get: (e) => e.kind },
  { name: "band", note: '"easy" | "medium" | "hard"; "" in the tutorial', get: (e) => e.band },
  { name: "tiling", note: 'plain tiling key ("trihex"); "" in the tutorial', get: (e) => e.tiling },
  { name: "family", note: 'the tiling\'s family ("regular", "laves", …)', get: (e) => e.family },
  {
    name: "marking",
    note: '"plain" | "rules" | "colourings" | "jigsaw" | "vertex" | "tutorial"',
    get: (e) => e.marking,
  },
  { name: "label", note: 'the level\'s name ("Trihexagonal, lines")', get: (e) => e.label },
  {
    name: "trigger",
    note: '"menu" | "band" | "random" | "next" | "restart" | "link" | "tutorial"',
    get: (e) => e.trigger,
  },
  { name: "resumed", note: '"fresh" | "resumed"', get: (e) => e.resumed },
  { name: "device", note: '"phone" | "tablet" | "desktop" | "unknown"', get: (e) => e.device },
  { name: "shell", note: '"browser" | "standalone"', get: (e) => e.shell },
  { name: "version", note: 'build version ("0.4.81")', get: (e) => e.version },
];

/** `double1…` in order. Append only, exactly as above. */
export const DATASET_DOUBLES: readonly DatasetColumn<ParsedEvent, number>[] = [
  { name: "seconds", note: "the board's clock, all visits", get: (e) => e.seconds },
  {
    name: "activeSeconds",
    note: "clock added since the board's last event; 0 on a start",
    get: (e) => e.activeSeconds,
  },
  { name: "board", note: "which board of its tiling, 1 for the first", get: (e) => e.board },
  { name: "tiles", note: "tiles down", get: (e) => e.tiles },
  { name: "coverage", note: "percent of the board covered", get: (e) => e.coverage },
  { name: "hints", note: "hints shown on the board", get: (e) => e.hints },
  { name: "stars", note: "stars earned; 0 but on an end", get: (e) => e.stars },
  { name: "pilesOff", note: "piles not at 0; 0 but on an end", get: (e) => e.pilesOff },
  { name: "moves", note: "tiles laid, moved or taken off, this visit", get: (e) => e.moves },
  { name: "turns", note: "rotate presses, this visit", get: (e) => e.turns },
  { name: "flips", note: "flip presses, this visit", get: (e) => e.flips },
  { name: "firstMoveMs", note: "open to first move, this visit, ms", get: (e) => e.firstMoveMs },
];
