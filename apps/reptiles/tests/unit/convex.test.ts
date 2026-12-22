import { describe, expect, it } from "vitest";
import { CONVEX_TILINGS, convexWindow } from "../../src/geometry/convex";
import { levelExtension, wantedReach } from "../../src/extension";
import { realCorners, signedArea } from "../../src/geometry/shape";
import { LEVELS, levelByKey } from "../../src/levels";

// The convex tilings' oracle: Hypersweeper has no board for them, so each is
// held to its type's conditions on sides and corners, and its period's tiles
// are shown to fill the period.

type XY = [number, number];

const tiling = (key: string) => CONVEX_TILINGS.find((t) => t.key === key)!;
const drawn = (key: string, tile = 0): XY[] => {
  const { ring, tiles } = tiling(key);
  return tiles[tile]!.map((v) => ring.toXY(v));
};

/** Each corner in degrees and the side that leaves it, counter-clockwise. */
function measured(xy: XY[]): { angles: number[]; sides: number[] } {
  const n = xy.length;
  const angles = xy.map(([x, y], i) => {
    const [px, py] = xy[(i + n - 1) % n]!;
    const [qx, qy] = xy[(i + 1) % n]!;
    const turn = Math.atan2(py - y, px - x) - Math.atan2(qy - y, qx - x);
    return (((turn * 180) / Math.PI) % 360) + (turn < 0 ? 360 : 0);
  });
  const sides = xy.map(([x, y], i) => {
    const [qx, qy] = xy[(i + 1) % n]!;
    return Math.hypot(qx - x, qy - y);
  });
  return { angles, sides };
}

/** Whether some way of lettering the tile's corners A, B, C… — from any
 * corner, either way round, each side the one that ends at its letter's
 * corner — meets a type's conditions: sums that are 0. */
function isOfType(xy: XY[], conditions: (corner: number[], side: number[]) => number[]): boolean {
  const { angles, sides } = measured(xy);
  const n = xy.length;
  const ways = xy.flatMap((_, s) => [
    [...angles.keys()].map((i) => [angles[(s + i) % n]!, sides[(s + i + n - 1) % n]!]),
    [...angles.keys()].map((i) => [angles[(s - i + n) % n]!, sides[(s - i + n) % n]!]),
  ]);
  return ways.some((way) =>
    conditions(
      way.map((w) => w[0]!),
      way.map((w) => w[1]!),
    ).every((x) => Math.abs(x) < 1e-9),
  );
}

describe("the convex tilings", () => {
  it("are levels, each in its family", () => {
    for (const { key, name, family } of CONVEX_TILINGS) {
      const level = levelByKey(key)!;
      expect([level.name, level.group, level.convex]).toEqual([name, family, true]);
    }
    expect(LEVELS.filter((l) => l.group === "hexagonal").map((l) => l.key)).toEqual([
      "hexagon1",
      "hexagon2",
      "hexagon3",
    ]);
  });

  it("are of the types they are named for", () => {
    const types: Record<string, (c: number[], s: number[]) => number[]> = {
      // A = C = D = 120°, a = b, d = c + e
      pentagon3: ([A, , C, D], [a, b, c, d, e]) => [
        A! - 120,
        C! - 120,
        D! - 120,
        a! - b!,
        d! - c! - e!,
      ],
      // B + 2E = 2C + D = 360°, b = c = d = e
      pentagon7: ([, B, C, D, E], [, b, c, d, e]) => [
        B! + 2 * E! - 360,
        2 * C! + D! - 360,
        b! - c!,
        c! - d!,
        d! - e!,
      ],
      // B + C + D = 360°, b = e
      hexagon1: ([, B, C, D], [, b, , , e]) => [B! + C! + D! - 360, b! - e!],
      // B + C + E = 360°, b = e, d = f
      hexagon2: ([, B, C, , E], [, b, , d, e, f]) => [B! + C! + E! - 360, b! - e!, d! - f!],
      // B = D = F = 120°, a = f, b = c, d = e, as sides meet at B, D and F
      hexagon3: ([, B, , D, , F], [a, b, c, d, e, f]) => [
        B! - 120,
        D! - 120,
        F! - 120,
        b! - c!,
        d! - e!,
        f! - a!,
      ],
    };
    for (const [key, conditions] of Object.entries(types))
      expect(isOfType(drawn(key), conditions), key).toBe(true);
    const pentagon = measured(drawn("pentagonrhombi"));
    for (const a of pentagon.angles) expect(a).toBeCloseTo(108, 9);
    const rhombus = measured(drawn("pentagonrhombi", 1));
    expect(Math.min(...rhombus.angles)).toBeCloseTo(36, 9);
    for (const s of [...pentagon.sides, ...rhombus.sides]) expect(s).toBeCloseTo(1, 9);
  });

  it.each(CONVEX_TILINGS.map((t) => t.key))("%s: convex, whole, and its period is full", (key) => {
    const { ring, tiles, period, lattice } = tiling(key);
    const area = (tile: number): number => signedArea(drawn(key, tile));
    for (const [i, tile] of tiles.entries()) {
      expect(tile.flat().every(Number.isInteger)).toBe(true);
      expect(realCorners(ring, tile).every(Boolean)).toBe(true);
      expect(measured(drawn(key, i)).angles.every((a) => a < 180)).toBe(true);
    }
    const [a, b] = lattice.map((v) => ring.toXY(v)) as [XY, XY];
    const cell = Math.abs(a[0] * b[1] - a[1] * b[0]);
    expect(period.reduce((sum, p) => sum + area(p.tile), 0)).toBeCloseTo(cell, 9);

    // a patch round the board, and no two of its tiles overlapping: with the
    // areas equal, the tiling covers the plane
    const patch = convexWindow(key, 1.5).cells.map((c) => c.map((v) => ring.toXY(v)));
    const apart = (p: XY[], q: XY[]): boolean =>
      [
        [p, q],
        [q, p],
      ].some(([m, n]) =>
        m!.some(([x, y], i) => {
          const [u, v] = m![(i + 1) % m!.length]!;
          return n!.every(([s, t]) => (u - x) * (t - y) - (v - y) * (s - x) < 1e-9);
        }),
      );
    for (const [i, p] of patch.entries())
      for (const q of patch.slice(i + 1)) expect(apart(p, q)).toBe(true);
  });

  it.each([
    ["pentagon3", 30, false],
    ["pentagon7", 28, true],
    ["pentagonrhombi", 24, false],
    ["hexagon1", 31, false],
    ["hexagon2", 25, true],
    ["hexagon3", 30, false],
  ])("%s: %i tiles in one outline, flipped: %s", (key, count, mirror) => {
    const level = levelByKey(key)!;
    expect(level.cells).toHaveLength(count);
    expect(level.region).toHaveLength(1);
    expect(level.mirror).toBe(mirror);
    expect(level.tiles).toHaveLength(key === "pentagonrhombi" ? 2 : 1);
  });

  it.each(CONVEX_TILINGS.map((t) => t.key))("%s goes on past its board", (key) => {
    const level = levelByKey(key)!;
    const ext = levelExtension(level);
    expect(ext).not.toBeNull();
    expect(ext!.reach).toBeGreaterThanOrEqual(wantedReach(level) * 0.5);
  });
});
