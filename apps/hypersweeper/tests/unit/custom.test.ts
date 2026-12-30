import { afterEach, describe, expect, it, vi } from "vitest";
import { boardLinkQuery, parseBoardLink } from "../../src/link";
import {
  clampMines,
  customSetup,
  findSize,
  maxMines,
  presetOf,
  resize,
  savedSetup,
  saveSetup,
  sidesSize,
  sizesOf,
  standardMines,
} from "../../src/modes/custom";
import { buildBoard, MODES, presetMineCount } from "../../src/modes/presets";
import { sizeRow } from "../../src/modes/sizes";
import { shareTextFor } from "../../src/share";

function withStorage(seed: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(seed));
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  });
  return map;
}

afterEach(() => vi.unstubAllGlobals());

const at = (mode: string, difficulty: string, size: string | null = null) =>
  findSize(mode, difficulty, size)!;

describe("the sizes", () => {
  // Every size of every board is built here, so the table can neither go stale
  // against the presets nor name a window the builders refuse.
  it.each([0, 1, 2, 3])(
    "are what the builders build (part %i of 4)",
    (part) => {
      for (const mode of MODES.filter((_, i) => i % 4 === part)) {
        const row = sizeRow(mode);
        ["easy", "medium", "hard"].forEach((d, i) => {
          // The closed surfaces take most of a second each; hurwitz.test.ts has them.
          if (row.steps.length === 0 && mode !== "square") return;
          expect(buildBoard(mode, d).adjacency.size, `${mode} ${d}`).toBe(row.presets[i]);
        });
        for (const [cells] of row.steps) {
          const { adjacency } = buildBoard(mode, "easy", 0, String(cells));
          expect(adjacency.size, `${mode} ${cells}`).toBe(cells);
        }
      }
    },
    120_000,
  );

  it("run upwards, each once, and open on a mine count that fits", () => {
    for (const mode of MODES) {
      const sizes = sizesOf(mode);
      sizes.forEach((size, i) => {
        if (i > 0) expect(size.cells, mode).toBeGreaterThan(sizes[i - 1]!.cells);
        const mines = standardMines(mode, size);
        expect(mines, `${mode} ${size.cells}`).toBeGreaterThanOrEqual(1);
        expect(mines, `${mode} ${size.cells}`).toBeLessThanOrEqual(maxMines(size.cells));
      });
    }
  });

  it("are a width and a height on Classic", () => {
    expect(sidesSize(9, 9)).toEqual({ difficulty: "easy", size: null, cells: 81 });
    expect(sidesSize(30, 16)).toEqual({ difficulty: "hard", size: "30x16", cells: 480 });
    const board = buildBoard("square", "hard", 0, "30x16");
    expect(board.adjacency.size).toBe(480);
    const xs = [...board.polygons.values()].flat().map((p) => p[0]!);
    const ys = [...board.polygons.values()].flat().map((p) => p[1]!);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(Math.max(...ys) - Math.min(...ys));
  });
});

describe("a custom setup", () => {
  it("takes a mine count the board can carry", () => {
    expect(customSetup("square", "medium", null, 1)?.mines).toBe(1);
    expect(customSetup("square", "medium", null, 102)?.mines).toBe(102); // 40% of 256
    expect(customSetup("square", "easy", "30x16", null)).toMatchObject({ cells: 480 });
  });

  it("is refused whole when any part does not fit", () => {
    for (const mines of [103, 0, -3, 2.5, NaN, null]) {
      expect(customSetup("square", "medium", null, mines), String(mines)).toBeNull();
    }
    for (const size of ["4x9", "33x9", "81", "9x", "x"]) {
      expect(customSetup("square", "easy", size, 5), size).toBeNull();
    }
    expect(customSetup("hex", "easy", "12345", 5)).toBeNull();
  });

  it("is a preset when it matches one, mines and all", () => {
    expect(presetOf("square", { ...at("square", "easy"), mines: 10 })).toBe("easy");
    expect(presetOf("square", { ...at("square", "easy"), mines: 11 })).toBeNull();
    expect(presetOf("square", { ...sidesSize(9, 10), mines: 10 })).toBeNull();
    // Two presets on one patch: the mines say which.
    const twins = { ...at("rightisosceles", "easy") };
    const medium = presetMineCount("rightisosceles", "medium");
    expect(presetOf("rightisosceles", { ...twins, mines: medium })).toBe("medium");
  });

  it("keeps the density when the size changes, and a standard count standard", () => {
    const easy = at("square", "easy");
    const hard = at("square", "hard");
    expect(resize("square", { ...easy, mines: 10 }, hard).mines).toBe(101);
    expect(resize("square", { ...easy, mines: 20 }, at("square", "medium")).mines).toBe(80);
    expect(resize("square", { ...easy, mines: 32 }, hard).mines).toBe(193);
    expect(clampMines(0, 81)).toBe(1);
  });
});

describe("the remembered setup", () => {
  it("round-trips per board, and carries unknown boards through", () => {
    const store = withStorage({
      "ms:custom": JSON.stringify({ version: 1, boards: { future: { x: 1 } } }),
    });
    saveSetup("square", { ...sidesSize(30, 16), mines: 99 });
    expect(savedSetup("square")).toEqual({ ...sidesSize(30, 16), mines: 99 });
    expect(savedSetup("hex")).toBeNull();
    expect(JSON.parse(store.get("ms:custom")!).boards.future).toEqual({ x: 1 });
  });

  it("reads anything unusable as nothing", () => {
    for (const hex of [
      null,
      3,
      { difficulty: "nope", mines: 3 },
      { difficulty: "easy" },
      { difficulty: "easy", size: "7", mines: 3 },
    ]) {
      withStorage({ "ms:custom": JSON.stringify({ boards: { hex } }) });
      expect(savedSetup("hex")).toBeNull();
    }
    withStorage({ "ms:custom": "{" });
    expect(savedSetup("hex")).toBeNull();
  });
});

describe("sharing a custom board", () => {
  it("carries the size and the mine count in the link", () => {
    const preset = boardLinkQuery("hex", "medium", 7, { size: null, mines: 60 });
    expect(preset).toBe("?mode=hex&difficulty=medium&seed=7&mines=60");
    const query = boardLinkQuery("square", "hard", 7, { size: "30x16", mines: 99 });
    expect(parseBoardLink(query)).toEqual({
      mode: "square",
      difficulty: "hard",
      seed: 7,
      size: "30x16",
      mines: 99,
    });
    for (const bad of ["0", "-1", "1.5", "x", ""]) {
      expect(parseBoardLink(`?mode=hex&mines=${bad}`).mines, bad).toBeNull();
    }
    for (const bad of ["big", "-9", "9x", "9x9x9", ""]) {
      expect(parseBoardLink(`?mode=hex&size=${bad}`).size, bad).toBeNull();
    }
  });

  it("says how big and how many mines", () => {
    const board = { mode: "square", difficulty: "easy", seed: 1 };
    const custom = { ...at("square", "easy"), mines: 1 };
    expect(shareTextFor({ ...board, custom })).toContain("81 tiles, 1 mine");
    expect(shareTextFor(board)).toContain("Easy");
  });
});
