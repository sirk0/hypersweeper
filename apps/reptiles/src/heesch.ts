// The Heesch levels: a polyform that tiles nothing, ringed by as many coronas
// of copies of itself as it can be, without a hole — its Heesch number. The
// shapes and their coronas were found by research/heesch (Kaplan's SAT
// formula; `export-levels.py` writes src/heesch.json), each copy listed as
// its grid cells (orbit, i, j) in the canonical frame of src/polyforms. Here
// each cell is laid out exactly — its orbit's residue cell moved by i·u + j·v
// — and each copy's cells joined into its one outline.
import { cyclotomic, type Cyc, type Ring } from "./geometry/cyclotomic";
import { outline } from "./geometry/outline";
import { realCorners } from "./geometry/shape";
import { buildGrid, type Grid } from "./polyforms/grid";
import { offsetOf } from "./polyforms/lattice";
import data from "./heesch.json";

export type GridCell = [orbit: number, i: number, j: number];

export interface HeeschSpec {
  key: string;
  /** the shape, in words: "fanned hexiform" */
  name: string;
  /** the grid it is a polyform of (a key `buildGrid` takes), its size, and
   * its index among that size's free forms (research/polyforms) */
  tiling: string;
  n: number;
  index: number;
  heesch: number;
  /** the shape itself, then each corona: every copy as its cells */
  rings: GridCell[][][];
}

export const HEESCH: readonly HeeschSpec[] = data as HeeschSpec[];

export interface HeeschPatch {
  ring: Ring;
  /** every copy as one exact polygon, ring by ring (the shape first) */
  copies: Cyc[][];
  /** which corona each copy is in: 0 for the shape itself */
  level: number[];
  /** every copy as its grid cells' polygons, for the tests */
  cells: Cyc[][][];
}

const grids = new Map<string, Grid>();

/** A grid of `tiling` deep enough to read every orbit's residue cell off. */
function gridOf(tiling: string): Grid {
  let g = grids.get(tiling);
  if (!g) {
    g = buildGrid(tiling, ["square", "triangle", "hexagon"].includes(tiling) ? 4 : 12);
    grids.set(tiling, g);
  }
  return g;
}

/** The cell (orbit, i, j) of a grid, exactly: its orbit's representative
 * moved onto the residue, then by i·u + j·v. */
export function cellPolygon(g: Grid, [o, i, j]: GridCell): Cyc[] {
  const { ring, lattice } = g;
  const rep = g.reps[o];
  if (rep === undefined) throw new Error(`${g.key} has no orbit ${o}`);
  const t = ring.sub(
    ring.add(
      lattice.u.map((x) => x * i),
      lattice.v.map((x) => x * j),
    ),
    offsetOf(g, rep),
  );
  return g.cells[rep]!.map((v) => ring.add(v, t));
}

/** A polyform's outline: its cells' one boundary loop, cut to its real
 * corners (the cells' corners along a straight side dropped). */
function outlineOf(ring: Ring, key: string, cells: Cyc[][]): Cyc[] {
  const loops = outline(ring, cells);
  if (loops.length !== 1) throw new Error(`${key}: a copy is not one outline`);
  const loop = loops[0]!;
  const real = realCorners(ring, loop);
  return loop.filter((_, k) => real[k]);
}

/** `a` of ℤ[ζn] as an element of ℤ[ζN], n dividing N: ζn is ζN^(N/n). */
function liftInto(from: Ring, to: Ring, a: Cyc): Cyc {
  if (from === to) return a;
  const step = to.n / from.n;
  return a.reduce<Cyc>(
    (out, c, j) =>
      c === 0
        ? out
        : to.add(
            out,
            to.zeta(j * step).map((x) => x * c),
          ),
    to.zero,
  );
}

const patches = new Map<string, HeeschPatch>();

/** A Heesch level's patch: the shape and its coronas, exactly. */
export function heeschPatch(key: string): HeeschPatch {
  const hit = patches.get(key);
  if (hit) return hit;
  const spec = HEESCH.find((s) => s.key === key);
  if (!spec) throw new Error(`no Heesch level ${key}`);
  const g = gridOf(spec.tiling);
  const copies: Cyc[][] = [];
  const level: number[] = [];
  const cells: Cyc[][][] = [];
  spec.rings.forEach((ring, k) =>
    ring.forEach((copy) => {
      const polys = copy.map((c) => cellPolygon(g, c));
      cells.push(polys);
      copies.push(outlineOf(g.ring, key, polys));
      level.push(k);
    }),
  );
  // A polyhex's grid is ℤ[ζ6], its hexagons pointy-top: no turn there lays
  // one on a side, and a tray tile rests on one (`restFlat`), so it is lifted
  // into ℤ[ζ12], whose 30° turns do — as the game's own hexagons are built.
  const to = g.ring.n % 4 === 0 ? g.ring : cyclotomic(12, g.ring.unit);
  const up = (poly: Cyc[]): Cyc[] => poly.map((v) => liftInto(g.ring, to, v));
  const patch = {
    ring: to,
    copies: copies.map(up),
    level,
    cells: cells.map((polys) => polys.map(up)),
  };
  patches.set(key, patch);
  return patch;
}
