// The polyform levels: a polyomino, polyiamond or polyhex, and copies of it
// filling a big copy of itself (the rep-tiles Hypersweeper has no board for)
// or a plain outline, a rectangle, a triangle, a hexagon (the packings). The covers
// were solved by research/reptiles/export-levels.py, which writes
// src/polyformLevels.json: each copy its grid cells. Here each cell is laid
// out exactly and each copy's cells joined into its one outline.
import { cyclotomic, type Cyc, type Ring } from "./geometry/cyclotomic";
import { outline } from "./geometry/outline";
import { realCorners } from "./geometry/shape";
import data from "./polyformLevels.json";

/** A cell: [x, y] on the square grid and the hexagon grid, [x, y, down] on
 * the triangle grid (down 0 for the triangle that points up). */
export type PolyformCell = readonly number[];

export interface PolyformSpec {
  key: string;
  name: string;
  group: "reptile" | "packing";
  grid: "square" | "triangle" | "hexagon";
  /** every copy of the shape on the board, as its cells */
  copies: PolyformCell[][];
}

export const POLYFORM_LEVELS = data as PolyformSpec[];

export interface PolyformBoard {
  ring: Ring;
  /** every copy as one exact polygon */
  copies: Cyc[][];
  /** every copy as its grid cells' polygons, for the tests */
  cells: Cyc[][][];
}

const Z4 = cyclotomic(4);
const Z12 = cyclotomic(12);

/** a + b·ζ^k. */
const at = (ring: Ring, a: number, b: number, k: number): Cyc =>
  ring.add(
    ring.one.map((c) => c * a),
    ring.zeta(k).map((c) => c * b),
  );

/** A cell's unit polygon. The hexagons stand on a point, in ℤ[ζ12], whose 30°
 * turns lay a tray tile of them on a side. */
function cellPolygon(grid: PolyformSpec["grid"], [x, y, down]: PolyformCell): Cyc[] {
  if (grid === "square")
    return [
      at(Z4, x!, y!, 1),
      at(Z4, x! + 1, y!, 1),
      at(Z4, x! + 1, y! + 1, 1),
      at(Z4, x!, y! + 1, 1),
    ];
  if (grid === "triangle")
    return down
      ? [at(Z12, x! + 1, y!, 2), at(Z12, x! + 1, y! + 1, 2), at(Z12, x!, y! + 1, 2)]
      : [at(Z12, x!, y!, 2), at(Z12, x! + 1, y!, 2), at(Z12, x!, y! + 1, 2)];
  // neighbours √3 apart, across a side: ζ + ζ⁻¹ along x, that turned 60°
  const across = Z12.add(Z12.zeta(1), Z12.zeta(11));
  const centre = Z12.mul(across, at(Z12, x!, y!, 2));
  return [1, 3, 5, 7, 9, 11].map((k) => Z12.add(centre, Z12.zeta(k)));
}

/** A polyform level's board, exactly. */
export function polyformBoard(key: string): PolyformBoard {
  const spec = POLYFORM_LEVELS.find((s) => s.key === key);
  if (!spec) throw new Error(`no polyform level ${key}`);
  const ring = spec.grid === "square" ? Z4 : Z12;
  const cells = spec.copies.map((copy) => copy.map((c) => cellPolygon(spec.grid, c)));
  const copies = cells.map((polys) => {
    const loops = outline(ring, polys);
    if (loops.length !== 1) throw new Error(`${key}: a copy is not one outline`);
    const real = realCorners(ring, loops[0]!);
    return loops[0]!.filter((_, i) => real[i]);
  });
  return { ring, copies, cells };
}
