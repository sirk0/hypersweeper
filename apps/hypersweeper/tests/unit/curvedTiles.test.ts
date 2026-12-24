import { describe, expect, it } from "vitest";
import { hyperbolicBoard } from "@tiling/geometry";
import {
  curvedTile,
  discCorners,
  edgeDistance,
  hyperbolicCentre,
  type CurvedTile,
} from "../../src/render/curvedTiles";
import { discMap, type Cx } from "../../src/render/disc";

// The measurements the curved-tile shader reads its outline, bevel and shadow
// off (render/curvedTiles.ts), checked against the board's own arc points.

const board = hyperbolicBoard(5, 4, 8);
const { cx, cy, radius } = board.disc!;
const tiles = [...board.polygons].map(([cell, poly]) => {
  const points = discCorners(poly, { x: cx, y: cy, r: radius });
  const mask = board.cornerMask!.get(cell)!;
  return { points, mask, tile: curvedTile(points.filter((_, i) => mask[i])) };
});

const inFrame = (t: CurvedTile, z: Cx): Cx => discMap({ c: t.center, rot: [1, 0] }, z);

describe("curved tiles", () => {
  it("run each edge along the geodesic the board draws", () => {
    for (const { points, mask, tile } of tiles) {
      let edge = -1;
      points.forEach((p, i) => {
        if (mask[i]) edge++;
        expect(edgeDistance(inFrame(tile, p), tile.edges[edge]!)).toBeCloseTo(0, 6);
      });
    }
  });

  it("hold their centre and measure alike wherever they lie", () => {
    const first = tiles[0]!.tile;
    for (const { tile } of tiles) {
      for (const n of tile.edges) expect(edgeDistance([0, 0], n)).toBeCloseTo(first.inradius, 6);
      expect(tile.radius).toBeCloseTo(first.radius, 6);
      expect(tile.bend).toBeCloseTo(first.bend, 6);
      expect(tile.mitre).toBeCloseTo(first.mitre, 6);
      expect(tile.reach).toBeCloseTo(first.reach, 6);
    }
  });

  it("put the centre where an isometry carries it", () => {
    const corners = tiles[0]!.points.filter((_, i) => tiles[0]!.mask[i]);
    const view = { c: [0.4, -0.3] as Cx, rot: [0.6, 0.8] as Cx };
    const moved = hyperbolicCentre(corners.map((p) => discMap(view, p)));
    const want = discMap(view, hyperbolicCentre(corners));
    expect(moved[0]).toBeCloseTo(want[0], 9);
    expect(moved[1]).toBeCloseTo(want[1], 9);
  });
});
