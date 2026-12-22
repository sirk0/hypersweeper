import { describe, expect, it } from "vitest";
import { sameFigure } from "../../src/geometry/congruent";
import { polygon, signedArea } from "../../src/geometry/shape";
import { LEVELS, levelByKey } from "../../src/levels";
import { cellKey } from "../../src/polyforms/grid";
import { POLYFORM_LEVELS, polyformBoard } from "../../src/polyformLevels";
import { boardFit } from "../../src/view/icons";

// The polyform levels' oracle: Hypersweeper has no board for them, so each is
// checked from its cells alone. That a rep-tile has no smaller big copy, and a
// packing no smaller rectangle or triangle, is the solver's to say
// (research/reptiles/export-levels.py).
describe.each(POLYFORM_LEVELS.map((s) => [s.key, s] as const))("%s", (key, spec) => {
  const { ring, copies, cells } = polyformBoard(key);

  it("lays every copy as the one shape, turned or mirrored, overlapping nowhere", () => {
    const shape = polygon(ring, copies[0]!);
    for (const copy of copies) expect(sameFigure(shape, polygon(ring, copy))).toBe(true);
    const all = cells.flat().map((c) => cellKey(ring, c));
    expect(new Set(all).size).toBe(all.length);
  });

  it("is a level of one tile and one outline, in its family", () => {
    const level = levelByKey(key)!;
    expect(level.group).toBe(spec.group);
    expect(level.tiles).toHaveLength(1);
    expect(level.need).toEqual([copies.length]);
    expect(level.region).toHaveLength(1);
  });
});

describe("the polyform rep-tiles", () => {
  const reptiles = POLYFORM_LEVELS.filter((s) => s.group === "reptile").map((s) => s.key);

  it("are eight, each filling a bigger copy of itself", () => {
    expect(reptiles).toHaveLength(8);
    for (const key of reptiles) expect(boardFit(levelByKey(key)!)!.miss, key).toBeLessThan(1e-6);
  });

  it("are shapes no other rep-tile level has", () => {
    const others = LEVELS.filter((l) => l.group === "reptile" && !l.decor);
    for (const key of reptiles) {
      const tile = levelByKey(key)!.tiles[0]!;
      const same = others.filter((l) => l.key !== key && sameFigure(l.tiles[0]!, tile));
      expect(
        same.map((l) => l.key),
        key,
      ).toEqual([]);
    }
  });
});

describe("the packings", () => {
  const size = (key: string) => {
    const { ring, region } = levelByKey(key)!;
    const xy = region[0]!.map((v) => ring.toXY(v));
    const span = (i: 0 | 1) => Math.max(...xy.map((p) => p[i])) - Math.min(...xy.map((p) => p[i]));
    return { area: Math.abs(signedArea(xy)), sides: [span(0), span(1)].sort((a, b) => a - b) };
  };

  it("fill a 5 × 10 and a 9 × 12 rectangle", () => {
    for (const [key, w, h] of [
      ["ypentomino", 5, 10],
      ["hexominorect", 9, 12],
    ] as const) {
      expect(size(key).sides[0]).toBeCloseTo(w, 9);
      expect(size(key).sides[1]).toBeCloseTo(h, 9);
      expect(size(key).area).toBeCloseTo(w * h, 9);
    }
  });

  it("fill a triangle of hexagons nine a side", () => {
    const { copies } = POLYFORM_LEVELS.find((s) => s.key === "conway")!;
    const cells = new Set(copies.flat().map(String));
    const triangle = [...Array(9).keys()].flatMap((a) =>
      [...Array(9 - a).keys()].map((b) => String([a, b])),
    );
    expect([...cells].sort()).toEqual(triangle.sort());
  });
});
