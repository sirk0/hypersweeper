import { afterEach, describe, expect, it, vi } from "vitest";
import { boardLinkQuery, parseBoardLink } from "../../src/link";
import {
  clampMines,
  customMineCount,
  maxMines,
  rescaleMines,
  savedSetup,
  saveSetup,
} from "../../src/modes/custom";
import { buildBoard, MODES, presetMineCount } from "../../src/modes/presets";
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

describe("custom mine counts", () => {
  it("takes a count the board can carry", () => {
    expect(customMineCount("square", "medium", 1)).toBe(1);
    expect(customMineCount("square", "medium", 102)).toBe(102); // 40% of 256
  });

  it("is the preset's board at the preset's count, or at one that does not fit", () => {
    for (const mines of [40, 103, 0, -3, 2.5, NaN, null, undefined]) {
      expect(customMineCount("square", "medium", mines), String(mines)).toBeUndefined();
    }
  });

  it("leaves every board's easy preset inside the slider's range", () => {
    for (const mode of MODES) {
      const cells = buildBoard(mode, "easy").adjacency.size;
      expect(presetMineCount(mode, "easy"), mode).toBeLessThanOrEqual(maxMines(cells));
    }
  });

  it("keeps the density when the size changes, and a preset a preset", () => {
    expect(rescaleMines("square", { difficulty: "easy", mines: 10 }, "hard", 484)).toBe(101);
    expect(rescaleMines("square", { difficulty: "easy", mines: 20 }, "medium", 256)).toBe(80);
    expect(rescaleMines("square", { difficulty: "easy", mines: 32 }, "hard", 484)).toBe(193);
    expect(clampMines(0, 81)).toBe(1);
  });
});

describe("the remembered setup", () => {
  it("round-trips per board, and carries unknown boards through", () => {
    const store = withStorage({
      "ms:custom": JSON.stringify({ version: 1, boards: { future: { x: 1 } } }),
    });
    saveSetup("hex", { difficulty: "hard", mines: 12 });
    expect(savedSetup("hex")).toEqual({ difficulty: "hard", mines: 12 });
    expect(savedSetup("square")).toBeNull();
    expect(JSON.parse(store.get("ms:custom")!).boards.future).toEqual({ x: 1 });
  });

  it("reads anything unusable as nothing", () => {
    for (const hex of [null, 3, { difficulty: "nope", mines: 3 }, { difficulty: "easy" }]) {
      withStorage({ "ms:custom": JSON.stringify({ boards: { hex } }) });
      expect(savedSetup("hex")).toBeNull();
    }
    withStorage({ "ms:custom": "{" });
    expect(savedSetup("hex")).toBeNull();
  });
});

describe("sharing a custom board", () => {
  it("carries the mine count in the link", () => {
    const query = boardLinkQuery("hex", "medium", 7, 60);
    expect(query).toBe("?mode=hex&difficulty=medium&seed=7&mines=60");
    expect(parseBoardLink(query)).toEqual({
      mode: "hex",
      difficulty: "medium",
      seed: 7,
      mines: 60,
    });
    for (const bad of ["0", "-1", "1.5", "x", ""]) {
      expect(parseBoardLink(`?mode=hex&mines=${bad}`).mines, bad).toBeNull();
    }
  });

  it("says how many mines", () => {
    const board = { mode: "square", difficulty: "easy", seed: 1 };
    expect(shareTextFor({ ...board, mines: 1 })).toContain("Easy, 1 mine");
    expect(shareTextFor({ ...board, mines: null })).not.toContain("mine,");
  });
});
