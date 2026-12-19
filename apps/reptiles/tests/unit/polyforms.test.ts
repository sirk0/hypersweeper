import { describe, expect, it } from "vitest";
import { ARCH_TILINGS } from "@tiling/geometry";
import { buildGrid, cellKey } from "../../src/polyforms/grid";
import { enumerate } from "../../src/polyforms/enumerate";
import { abstractGrid, coordsOf, eulerCharacteristic } from "../../src/polyforms/lattice";

// The enumerator against the counts OEIS has, fixed (up to translation) and
// free (up to congruence). Small n only: the research sweeps take it further
// (research/polyforms).
const KNOWN: [key: string, size: number, free: number[], fixed?: number[]][] = [
  // polyominoes A000105 / A001168
  ["square", 9, [1, 1, 2, 5, 12, 35], [1, 2, 6, 19, 63, 216]],
  // polyiamonds A000577 / A001420
  ["triangle", 9, [1, 1, 1, 3, 4, 12], [2, 3, 6, 14, 36, 94]],
  // polyhexes A000228 / A001207
  ["hexagon", 8, [1, 1, 3, 7, 22], [1, 3, 11, 44, 186]],
  // polykites A057786: the deltoidal trihexagonal tiling, the hat's grid
  ["deltoidal", 18, [1, 2, 4, 10, 27]],
];

function counts(key: string, size: number, nMax: number) {
  const free: number[] = [];
  const fixed: number[] = [];
  for (const level of enumerate(buildGrid(key, size), nMax)) {
    free.push(level.free);
    fixed.push(level.fixed);
  }
  return { free, fixed };
}

describe("polyform enumeration", () => {
  it.each(KNOWN)("counts the %s polyforms as OEIS does", (key, size, free, fixed) => {
    const got = counts(key, size, free.length);
    expect(got.free).toEqual(free);
    if (fixed) expect(got.fixed).toEqual(fixed);
  });

  it("counts on a 2-isohedral grid: two monoforms, one per tile", () => {
    expect(buildGrid("fannedhexdual", 16).reps.length).toBe(7);
    // as research/polyforms/results/polyform-counts.json records them
    const got = counts("fannedhexdual", 16, 4);
    expect(got.free).toEqual([2, 3, 6, 14]);
    expect(got.fixed).toEqual([7, 15, 39, 107]);
  });

  it("knows every Laves and 2-isohedral tiling", () => {
    const keys = ARCH_TILINGS.filter((t) => t.family === "dual" || t.family === "2-isohedral");
    expect(keys.length).toBe(28);
    for (const t of keys) expect(buildGrid(t.key, 12).reps.length).toBeGreaterThan(0);
  });
});

describe("lattice coordinates", () => {
  it("gives every window cell an exact (orbit, i, j)", () => {
    for (const key of ["square", "hexagon", "kisrhombille", "fannedhexdual"]) {
      const g = buildGrid(key, 12);
      const at = coordsOf(g);
      const seen = new Set<string>();
      g.cells.forEach((_, c) => {
        const k = at(c).join();
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      });
    }
  });

  it("gives a cell the same coordinates whatever window it was built in", () => {
    // research results are cell lists in these coordinates: a frame that moved
    // with the window size would leave them naming other shapes
    for (const [key, small, big] of [
      ["fannedhexdual", 14, 26],
      ["kisrhombille", 12, 20],
      ["triangle", 6, 9],
    ] as const) {
      const a = buildGrid(key, small),
        b = buildGrid(key, big);
      const atA = coordsOf(a),
        atB = coordsOf(b);
      expect(b.lattice).toEqual(a.lattice);
      expect(b.residue).toEqual(a.residue);
      let shared = 0;
      a.cells.forEach((cell, c) => {
        const d = b.index.get(cellKey(a.ring, cell));
        if (d === undefined) return;
        shared++;
        expect(atB(d)).toEqual(atA(c));
      });
      expect(shared).toBeGreaterThan(a.cells.length / 2);
    }
  });

  it("lists each orbit's edge and corner neighbours", () => {
    const sq = abstractGrid(buildGrid("square", 8));
    expect(sq.orbits).toBe(1);
    expect(sq.edge[0]!.length).toBe(4);
    expect(sq.vertex[0]!.length).toBe(8);
    const tri = abstractGrid(buildGrid("triangle", 8));
    expect(tri.orbits).toBe(2);
    expect(tri.vertex.map((v) => v.length)).toEqual([12, 12]);
  });

  it("tells a disc from a ring by its Euler characteristic", () => {
    const g = buildGrid("square", 8);
    const at = (x: number, y: number) => {
      const cell = g.cells.findIndex((c) => {
        const [px, py] = g.ring.toXY(c[0]!);
        return Math.abs(px - x) < 1e-9 && Math.abs(py - y) < 1e-9;
      });
      expect(cell).toBeGreaterThanOrEqual(0);
      return cell;
    };
    const ring = [0, 1, 2].flatMap((x) => [0, 1, 2].map((y) => [x, y] as const));
    const solid = ring.map(([x, y]) => at(x, y));
    expect(eulerCharacteristic(g, solid)).toBe(1);
    const holed = ring.filter(([x, y]) => x !== 1 || y !== 1).map(([x, y]) => at(x, y));
    expect(eulerCharacteristic(g, holed)).toBe(0);
  });
});
