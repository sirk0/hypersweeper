import { describe, expect, it } from "vitest";
import {
  ammannBeenkerBoard,
  kiteDartBoard,
  penroseBoard,
  spectreBoard,
} from "@tiling/geometry/aperiodic";
import { hatBoard, hatMetatilesBoard, turtleBoard } from "@tiling/geometry/hat";
import {
  boundaryComponents,
  eulerCharacteristic,
  type Board,
  type CellId,
} from "@tiling/geometry/core";
import { buildBoard, windowFor } from "../../src/modes/presets";
import windowsData from "@tiling/data/windows.json";

// The aperiodic substitution boards are a *family* per preset: `variant`
// picks which window onto the grown patch the board is, so a finished game
// followed by another is played somewhere else in the tiling. What the
// conformance oracle pins is that a given variant is the same board in both
// languages; what this file pins is that every variant is a board at all — the
// promised size, one connected piece, no hole — and that different variants are
// different boards. Mirrors TestAperiodicVariants in tests/test_boards.py.

/** The preset arguments, so these cases exercise the boards the game deals
 * rather than a size nothing plays at. Kept in step with data/presets.json. */
const CASES: [string, (variant: number) => Board, number][] = [
  ["penrose easy", (v) => penroseBoard(5, 437.727, 81, v), 81],
  ["penrose medium", (v) => penroseBoard(6, 500.0, 256, v), 256],
  ["penrose hard", (v) => penroseBoard(7, 769.119, 480, v), 480],
  ["kitedart easy", (v) => kiteDartBoard(4, 270.53, 81, v), 81],
  ["kitedart medium", (v) => kiteDartBoard(6, 500.0, 256, v), 256],
  ["kitedart hard", (v) => kiteDartBoard(6, 769.119, 450, v), 450],
  ["ammannbeenker easy", (v) => ammannBeenkerBoard(3, 35.891, 81, v), 81],
  ["ammannbeenker medium", (v) => ammannBeenkerBoard(3, 25.905, 280, v), 280],
  ["ammannbeenker hard", (v) => ammannBeenkerBoard(4, 25.319, 480, v), 480],
  ["spectre easy", (v) => spectreBoard(3, 81, 14.361, v), 81],
  ["spectre medium", (v) => spectreBoard(4, 256, 9.437, v), 256],
  ["spectre hard", (v) => spectreBoard(4, 480, 8.512, v), 480],
  ["hat easy", (v) => hatBoard(3, 81, 11.159, v), 81],
  ["hat medium", (v) => hatBoard(3, 256, 7.343, v), 256],
  ["hat hard", (v) => hatBoard(4, 480, 6.636, v), 480],
  ["turtle easy", (v) => turtleBoard(3, 81, 10.201, v), 81],
  ["turtle medium", (v) => turtleBoard(3, 256, 6.669, v), 256],
  ["turtle hard", (v) => turtleBoard(4, 480, 5.884, v), 480],
  ["hatmetatiles easy", (v) => hatMetatilesBoard(3, 81, 6.951, v), 81],
  ["hatmetatiles medium", (v) => hatMetatilesBoard(4, 256, 4.426, v), 256],
  ["hatmetatiles hard", (v) => hatMetatilesBoard(4, 480, 4.047, v), 480],
];

const cells = (board: Board): string => [...board.polygons.keys()].sort().join(" ");

/** A board by its tiles rather than its cell ids: the hat's family labels a
 * cell by its kind alone, so two windows can share every id. */
const tiles = (board: Board): string =>
  [...board.polygons.values()]
    .map((polygon) => polygon.map(([x, y]) => `${x},${y}`).join(" "))
    .sort()
    .join("|");

/** Every cell reachable from any one of them, over the board's own adjacency —
 * a window that slid off the patch would leave part of the board unplayable. */
function isConnected(board: Board): boolean {
  const start = board.adjacency.keys().next().value as CellId;
  const seen = new Set([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const neighbor of board.adjacency.get(queue[head]!) ?? []) {
      if (!seen.has(neighbor)) {
        seen.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return seen.size === board.adjacency.size;
}

describe("aperiodic patch variants", () => {
  for (const [name, build, keep] of CASES) {
    it(`${name} is a board of ${keep} cells at every variant`, () => {
      const seen = new Set<string>();
      for (let variant = 0; variant < 16; variant++) {
        const board = build(variant);
        expect(board.polygons.size).toBe(keep);
        expect(isConnected(board)).toBe(true);
        // A disc: an island would be 2, a hole 0.
        expect(eulerCharacteristic(board)).toBe(1);
        expect(boundaryComponents(board)).toBe(1);
        seen.add(tiles(board));
      }
      // …and different boards, not one board eight times. Not necessarily
      // eight of them: a variant whose own window is rejected (bitten into by
      // the end of the patch, or not a disc) walks on to the next candidate,
      // so two neighbouring variants can land on the same window. What the game
      // deals is deduplicated — see "deals only windows the solver measured".
      // Sixteen of them, because the stride can alias with a pool: the hat
      // metatiles' medium pool is 1129 centres, and 65537 is −3 modulo 1130,
      // so the first few variants walk off its end back to the centred window.
      expect(seen.size).toBeGreaterThanOrEqual(6);
    });

    it(`${name} builds the same board twice for the same variant`, () => {
      expect(cells(build(3))).toBe(cells(build(3)));
    });
  }

  it("variant 0 is the centred patch the game shipped with", () => {
    // The default argument and an explicit 0 are the same board, so a caller
    // that knows nothing about variants (the exporters, the pygame menu icons)
    // keeps the classic patch.
    expect(cells(penroseBoard(5, 437.727, 81))).toBe(cells(penroseBoard(5, 437.727, 81, 0)));
    expect(cells(spectreBoard(3, 81, 14.361))).toBe(cells(spectreBoard(3, 81, 14.361, 0)));
    expect(cells(kiteDartBoard(4, 270.53, 81))).toBe(cells(kiteDartBoard(4, 270.53, 81, 0)));
  });

  it("takes any integer, wrapping into the pool of windows", () => {
    // The builder's own argument is the raw window selector, and the app hands
    // it a number derived from a uint32 seed rather than a small index — a
    // negative one must not fall off the end of the pool either (JS `%` keeps
    // the sign; Python's does not).
    for (const variant of [2 ** 32 - 1, 2 ** 31, -7]) {
      const board = penroseBoard(5, 437.727, 81, variant);
      expect(board.polygons.size).toBe(81);
      expect(eulerCharacteristic(board)).toBe(1);
    }
  });

  it("deals only windows the solver measured", () => {
    // A window is a board of its own, so which ones a difficulty may deal is
    // measured (scripts/difficulty/windows.py) rather than taken from the whole
    // pool. Every seed has to land in that list, and the centred window — the
    // one the mine count was fitted on — has to be the first of them.
    for (const [mode, byDifficulty] of Object.entries(windowsData.modes)) {
      for (const [difficulty, row] of Object.entries(byDifficulty)) {
        const windows = row.windows as number[];
        expect(windows[0]).toBe(0);
        expect(new Set(windows).size).toBe(windows.length);
        expect(windows.length).toBeGreaterThanOrEqual(8);
        // no window is in the list twice, so no board is dealt under two seeds
        expect(new Set(windows).size).toBe(windows.length);
        const dealt = new Set(
          Array.from({ length: 500 }, (_, seed) => windowFor(mode, difficulty, seed)),
        );
        expect([...dealt].sort((a, b) => a - b)).toEqual([...windows].sort((a, b) => a - b));
      }
    }
  });

  it("leaves every other board alone", () => {
    // Only the substitution tilings vary. The spiral and the brick rings
    // are nonperiodic by symmetry — one distinguished centre, no second window
    // — and everything else is periodic, so a variant must change nothing.
    for (const mode of [
      "phyllotaxis",
      "klaassen",
      "pentaspiral5",
      "pentaspiral6",
      "pentaspiral7",
      "brickrings",
      "square",
      "hexhex",
      "sphinx",
      "heeschpair",
    ]) {
      expect(cells(buildBoard(mode, "easy", 12345) as Board)).toBe(
        cells(buildBoard(mode, "easy") as Board),
      );
    }
  });

  it("deals a different patch per seed through buildBoard", () => {
    // The seam the app actually uses: GameSession passes the game's seed as the
    // variant, so a re-deal is a new patch rather than new mines on the old one.
    const patches = new Set(
      [1, 2, 3, 4, 5].map((seed) => cells(buildBoard("spectre", "easy", seed) as Board)),
    );
    expect(patches.size).toBe(5);
  });
});
