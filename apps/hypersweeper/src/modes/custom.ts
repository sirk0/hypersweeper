import { readObject, storage } from "@tiling/platform";
import { hasDifficulty } from "../config/screens";
import { buildBoard, hasMode, presetMineCount } from "./presets";

// Custom boards: a preset's board with a mine count of the player's own.
//
// A custom board is named by the preset it is cut from — the `difficulty`,
// which here means only its *size* — and how many mines it carries. A count
// equal to the preset's own is not custom at all: it is that preset, so it
// keeps its share link, its best times and its achievements. Anything else is
// a board no calibration has seen (scripts/difficulty/), and its wins are
// filed nowhere: one mine on a Hard board would otherwise be a record.
//
// The setup last played on each board is kept in a storage key of its own, as
// favourites and best times are: it grows with the boards played, and the
// settings record is meant to stay small.

/** What a player chose for one board. */
export interface CustomSetup {
  /** The preset whose board this is: its size. */
  difficulty: string;
  mines: number;
}

/** The most of a board that may be mined. The densest preset is 30%, and past
 * this one an opening rarely opens anything. */
export const MAX_MINE_SHARE = 0.4;

/** The most mines a board of `cells` tiles takes. */
export function maxMines(cells: number): number {
  return Math.max(1, Math.floor(cells * MAX_MINE_SHARE));
}

/** `mines` moved onto the range a board of `cells` tiles takes. */
export function clampMines(mines: number, cells: number): number {
  return Math.min(maxMines(cells), Math.max(1, Math.round(mines)));
}

/** The mine count to deal a board with, or `undefined` for the preset's own —
 * which is also the answer for a count this board cannot take. Those arrive
 * from links, where an unusable value is dropped rather than repaired
 * (link.ts). */
export function customMineCount(
  mode: string,
  difficulty: string,
  mines: number | null | undefined,
  seed = 0,
): number | undefined {
  if (mines === null || mines === undefined || !Number.isInteger(mines) || mines < 1) {
    return undefined;
  }
  if (mines === presetMineCount(mode, difficulty)) return undefined;
  // `buildBoard` keeps what it builds, so the game about to start reuses this.
  const cells = buildBoard(mode, difficulty, seed).adjacency.size;
  return mines <= maxMines(cells) ? mines : undefined;
}

/** The count that is to the `to` preset what `mines` is to the `from` one, so
 * that changing the size keeps the board about as dense, and a preset's own
 * count becomes the next preset's own. */
export function rescaleMines(mode: string, from: CustomSetup, to: string, cells: number): number {
  const ratio = from.mines / presetMineCount(mode, from.difficulty);
  return clampMines(ratio * presetMineCount(mode, to), cells);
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
  const { difficulty, mines } = raw as Record<string, unknown>;
  if (typeof difficulty !== "string" || !hasDifficulty(difficulty)) return null;
  if (typeof mines !== "number" || !Number.isInteger(mines) || mines < 1) return null;
  return { difficulty, mines };
}

/** Remember a board's setup. Boards this build does not know are carried
 * through, and a write the browser refuses costs only the memory. */
export function saveSetup(mode: string, setup: CustomSetup): void {
  const store = storage();
  if (!store || !hasMode(mode)) return;
  const boards = { ...readSetups(), [mode]: setup };
  try {
    store.setItem(KEY, JSON.stringify({ ...readObject(KEY), version: SCHEMA_VERSION, boards }));
  } catch {
    /* quota exceeded, or storage disabled mid-session */
  }
}
