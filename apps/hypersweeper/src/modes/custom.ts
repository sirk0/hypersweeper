import { readObject, storage } from "@tiling/platform";
import { DIFFICULTIES } from "./catalog";
import { hasMode, presetMineCount } from "./presets";
import { hasSides, sizeRow } from "./sizes";

// Custom boards: a size and a mine count of the player's own.
//
// The sizes a board can have are measured, like its presets
// (`scripts/difficulty/sizes.py` into data/sizes.json): a tiling only closes
// up, or fills a square, at certain windows. Classic is the exception, since
// any rectangle of squares is a board, so it takes a width and a height.
//
// A board is named by a `difficulty` and, unless it is one of the three preset
// sizes, a `size`. The difficulty is then the preset nearest to it, which is
// what an older build opens the link at and what a random board is dealt at
// afterwards.
//
// A setup equal to a preset is not custom at all: it is that preset, so it
// keeps its share link, its best times and its achievements. Anything else is
// a board no calibration has seen (scripts/difficulty/), and its wins are
// filed nowhere: one mine on a Hard board would otherwise be a record.
//
// The setup last played on each board is kept in a storage key of its own, as
// favourites and best times are: it grows with the boards played, and the
// settings record is meant to stay small.

/** One size a board can have. */
export interface BoardSize {
  /** The preset this is, or the nearest one to it. */
  difficulty: string;
  /** Which size it is, when it is not a preset's: the cell count, or
   * `<width>x<height>` on Classic. `null` on a preset. */
  size: string | null;
  cells: number;
}

/** What a player chose for one board. */
export interface CustomSetup extends BoardSize {
  mines: number;
}

/** The most of a board that may be mined. The densest preset is 30%, and past
 * this one an opening rarely opens anything. */
export const MAX_MINE_SHARE = 0.4;

/** How long a side of a Classic board may be. */
export const SIDE_MIN = 5;
export const SIDE_MAX = 32;

/** The most mines a board of `cells` tiles takes. */
export function maxMines(cells: number): number {
  return Math.max(1, Math.floor(cells * MAX_MINE_SHARE));
}

/** `mines` moved onto the range a board of `cells` tiles takes. */
export function clampMines(mines: number, cells: number): number {
  return Math.min(maxMines(cells), Math.max(1, Math.round(mines)));
}

function presetSizes(mode: string): BoardSize[] {
  return DIFFICULTIES.map((difficulty, i) => ({
    difficulty,
    size: null,
    cells: sizeRow(mode).presets[i]!,
  }));
}

/** The preset closest in size to a board of `cells` tiles. */
function nearestPreset(mode: string, cells: number): string {
  const off = (s: BoardSize): number => Math.abs(Math.log(s.cells / cells));
  return presetSizes(mode).reduce((a, b) => (off(b) < off(a) ? b : a)).difficulty;
}

/** Every size a board can have, smallest first. Two presets can be the same
 * patch and differ only in mines; they are one size, under the first's name. */
export function sizesOf(mode: string): BoardSize[] {
  const presets = presetSizes(mode).filter(
    (s, i, all) => all.findIndex((t) => t.cells === s.cells) === i,
  );
  const steps = sizeRow(mode).steps.map(([cells]) => ({
    difficulty: nearestPreset(mode, cells),
    size: String(cells),
    cells,
  }));
  return [...presets, ...steps].sort((a, b) => a.cells - b.cells);
}

/** Classic at a width and a height; one of its presets where they match it. */
export function sidesSize(width: number, height: number): BoardSize {
  const cells = width * height;
  const preset = presetSizes("square").find((s) => s.cells === cells && width === height);
  return (
    preset ?? { difficulty: nearestPreset("square", cells), size: `${width}x${height}`, cells }
  );
}

/** The width and height of a Classic size. */
export function sidesOf(size: BoardSize): [number, number] {
  const m = /^(\d+)x(\d+)$/.exec(size.size ?? "");
  if (m) return [Number(m[1]), Number(m[2])];
  const side = Math.round(Math.sqrt(size.cells)); // Classic's presets are square
  return [side, side];
}

/** The size a link or a stored setup names, or `null` for one this board does
 * not have. */
export function findSize(mode: string, difficulty: string, size: string | null): BoardSize | null {
  if (size === null) return presetSizes(mode).find((s) => s.difficulty === difficulty) ?? null;
  if (hasSides(mode)) {
    const m = /^(\d{1,2})x(\d{1,2})$/.exec(size);
    const sides = m ? [Number(m[1]), Number(m[2])] : [];
    if (!m || sides.some((n) => n < SIDE_MIN || n > SIDE_MAX)) return null;
    return sidesSize(sides[0]!, sides[1]!);
  }
  return sizesOf(mode).find((s) => s.size === size) ?? null;
}

/** The mine count to open a size on: the preset's own, or between two presets
 * the density between theirs. Not calibrated; a place to start the slider. */
export function standardMines(mode: string, at: BoardSize): number {
  if (at.size === null) return presetMineCount(mode, at.difficulty);
  const known = presetSizes(mode)
    .map((s) => ({ cells: s.cells, share: presetMineCount(mode, s.difficulty) / s.cells }))
    .sort((a, b) => a.cells - b.cells);
  const above = known.find((k) => k.cells >= at.cells) ?? known[known.length - 1]!;
  const below = known.filter((k) => k.cells <= at.cells).pop() ?? known[0]!;
  const span = Math.log(above.cells / below.cells);
  const t = span > 0 ? Math.log(at.cells / below.cells) / span : 0;
  return clampMines((below.share + t * (above.share - below.share)) * at.cells, at.cells);
}

/** `setup` moved to another size, about as dense for its size as it was; a
 * preset's own count becomes the next size's standard one. */
export function resize(mode: string, setup: CustomSetup, to: BoardSize): CustomSetup {
  const ratio = setup.mines / standardMines(mode, setup);
  return { ...to, mines: clampMines(ratio * standardMines(mode, to), to.cells) };
}

/** The preset a setup is, mines and all, or `null` for a custom board. */
export function presetOf(mode: string, setup: CustomSetup): string | null {
  if (setup.size !== null) return null;
  const same = presetSizes(mode).filter((s) => s.cells === setup.cells);
  const match = (d: string): boolean => presetMineCount(mode, d) === setup.mines;
  if (match(setup.difficulty)) return setup.difficulty;
  return same.find((s) => match(s.difficulty))?.difficulty ?? null;
}

/** The setup a link or a stored record names, or `null` where any part of it
 * is not one this board takes: an unusable value is dropped rather than
 * repaired (link.ts), and a mine count means nothing on another size. Without
 * a count, a size opens on its standard one. */
export function customSetup(
  mode: string,
  difficulty: string,
  size: string | null,
  mines: number | null,
): CustomSetup | null {
  if (size === null && mines === null) return null;
  const at = findSize(mode, difficulty, size);
  if (!at) return null;
  const count = mines ?? standardMines(mode, at);
  if (!Number.isInteger(count) || count < 1 || count > maxMines(at.cells)) return null;
  return { ...at, mines: count };
}

const KEY = "ms:custom";
const SCHEMA_VERSION = 1;

function readSetups(): Record<string, unknown> {
  const boards = readObject(KEY)?.["boards"];
  if (typeof boards !== "object" || boards === null || Array.isArray(boards)) return {};
  return boards as Record<string, unknown>;
}

/** The setup last played on a board, or `null`. */
export function savedSetup(mode: string): CustomSetup | null {
  const boards = readSetups();
  const raw = Object.hasOwn(boards, mode) ? boards[mode] : null;
  if (typeof raw !== "object" || raw === null) return null;
  const { difficulty, size, mines } = raw as Record<string, unknown>;
  if (typeof difficulty !== "string" || typeof mines !== "number") return null;
  return customSetup(mode, difficulty, typeof size === "string" ? size : null, mines);
}

/** Remember a board's setup. Boards this build does not know are carried
 * through, and a write the browser refuses costs only the memory. */
export function saveSetup(mode: string, { difficulty, size, mines }: CustomSetup): void {
  const store = storage();
  if (!store || !hasMode(mode)) return;
  const setup = { difficulty, ...(size !== null ? { size } : {}), mines };
  const boards = { ...readSetups(), [mode]: setup };
  try {
    store.setItem(KEY, JSON.stringify({ ...readObject(KEY), version: SCHEMA_VERSION, boards }));
  } catch {
    /* quota exceeded, or storage disabled mid-session */
  }
}
