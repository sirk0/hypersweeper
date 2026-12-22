import { describe, expect, it } from "vitest";
import { levelExtension, wantedReach } from "../../src/extension";
import type { Cyc } from "../../src/geometry/cyclotomic";
import { Frontier } from "../../src/geometry/frontier";
import { outline } from "../../src/geometry/outline";
import { signedArea } from "../../src/geometry/shape";
import { wedgePatch } from "../../src/geometry/wedge";
import { levelByKey } from "../../src/levels";

// The wedge spiral's oracle: Hypersweeper has no board for it.

describe("the wedge spiral", () => {
  const { ring, cells } = wedgePatch(3);

  it("overlaps nothing and leaves no gap", () => {
    expect(cells).toHaveLength(8 * 3 ** 2);
    const region = outline(ring, cells);
    expect(region).toHaveLength(1);
    let frontier = Frontier.ofRegion(ring, region);
    for (const verts of cells) {
      expect(signedArea(verts.map((v) => ring.toXY(v)))).toBeGreaterThan(0);
      const pieces = [{ verts }];
      expect(frontier.fits(pieces)).toBe(true);
      frontier = frontier.cover(pieces);
    }
    expect(frontier.empty).toBe(true);
  });

  it("has two arms: a half turn, and no smaller one, carries it onto itself", () => {
    const xy = (c: Cyc[]) => c.map((v) => ring.toXY(v));
    const keys = (polys: [number, number][][]) =>
      new Set(
        polys.map((p) =>
          p
            .map(([x, y]) => `${Math.round(x * 1e6) + 0},${Math.round(y * 1e6) + 0}`)
            .sort()
            .join("|"),
        ),
      );
    const all = cells.map(xy).flat();
    const mid = [0, 1].map((i) => all.reduce((s, p) => s + p[i]!, 0) / all.length);
    const centred = cells.map((c) =>
      xy(c).map(([x, y]): [number, number] => [x - mid[0]!, y - mid[1]!]),
    );
    const turned = (n: number) =>
      keys(
        centred.map((p) =>
          p.map(([x, y]): [number, number] => {
            const [c, s] = [Math.cos((2 * Math.PI) / n), Math.sin((2 * Math.PI) / n)];
            return [c * x - s * y, s * x + c * y];
          }),
        ),
      );
    expect(turned(2)).toEqual(keys(centred));
    for (const n of [4, 8]) expect(turned(n)).not.toEqual(keys(centred));
  });

  it("is a level of 32 tiles, never flipped, that goes on past its board", () => {
    const level = levelByKey("wedgespiral")!;
    expect(level.group).toBe("spiral");
    expect(level.cells).toHaveLength(32);
    expect(level.tiles).toHaveLength(1);
    expect(level.region).toHaveLength(1);
    expect(level.mirror).toBe(false);
    const ext = levelExtension(level);
    expect(ext!.reach).toBeGreaterThanOrEqual(wantedReach(level) * 0.5);
  });
});
