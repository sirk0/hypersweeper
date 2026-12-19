// A Grid in the form the SAT side works with: every cell of the infinite
// tiling is (orbit, i, j) — its orbit's representative moved by i·u + j·v —
// so translations are integer offsets and no window is needed. Each orbit
// lists its edge neighbours and its vertex neighbours (cells sharing a corner:
// the halo) as offsets. The lattice coordinates are solved in floats and
// checked exactly.
import type { Cyc } from "../geometry/cyclotomic";
import type { Grid } from "./grid";

export type Cell = [orbit: number, i: number, j: number];

export interface AbstractGrid {
  key: string;
  orbits: number;
  /** per orbit: the cells sharing an edge with its representative */
  edge: Cell[][];
  /** per orbit: the cells sharing at least a corner with it (not itself) */
  vertex: Cell[][];
  /** for drawing: each orbit representative's corners, and u, v */
  polygons: [number, number][][];
  u: [number, number];
  v: [number, number];
}

/** The translation carrying cell `c`'s orbit's residue cell (lattice point
 * (0, 0)) onto it. */
export function offsetOf(g: Grid, c: number): Cyc {
  const { ring } = g;
  const cell = g.cells[c]!;
  const m = cell.length;
  const sum = cell.reduce((s, v) => ring.add(s, v), ring.zero);
  const d = ring.sub(sum, g.residue[g.orbit[c]!]!);
  if (d.some((x) => x % m !== 0)) throw new Error("not a whole translation");
  return d.map((x) => x / m);
}

export function coordsOf(g: Grid): (c: number) => Cell {
  const { ring, lattice } = g;
  const [ux, uy] = ring.toXY(lattice.u),
    [vx, vy] = ring.toXY(lattice.v);
  const det = ux * vy - uy * vx;
  return (c: number): Cell => {
    const o = g.orbit[c]!;
    const t = offsetOf(g, c);
    const [x, y] = ring.toXY(t);
    const i = Math.round((x * vy - y * vx) / det),
      j = Math.round((ux * y - uy * x) / det);
    const back: Cyc = ring.add(
      lattice.u.map((a) => a * i),
      lattice.v.map((a) => a * j),
    );
    if (!ring.eq(back, t)) throw new Error("lattice coordinates do not check");
    return [o, i, j];
  };
}

export function abstractGrid(g: Grid): AbstractGrid {
  const at = coordsOf(g);
  const byVertex = new Map<string, number[]>();
  g.cells.forEach((c, i) =>
    c.forEach((v) => {
      const k = g.ring.key(v);
      byVertex.set(k, [...(byVertex.get(k) ?? []), i]);
    }),
  );
  const rel = (rep: number, w: number): Cell => {
    const [, ri, rj] = at(rep),
      [o, i, j] = at(w);
    return [o, i - ri, j - rj];
  };
  const edge: Cell[][] = [],
    vertex: Cell[][] = [];
  for (const rep of g.reps) {
    if (g.depth[rep]! < 2) throw new Error("an orbit representative too near the rim");
    edge.push(g.adj[rep]!.map((w) => rel(rep, w)));
    const near = new Set<number>();
    for (const v of g.cells[rep]!)
      for (const w of byVertex.get(g.ring.key(v))!) if (w !== rep) near.add(w);
    vertex.push([...near].map((w) => rel(rep, w)));
  }
  return {
    key: g.key,
    orbits: g.reps.length,
    edge,
    vertex,
    polygons: g.reps.map((r) => {
      const t = offsetOf(g, r);
      return g.cells[r]!.map((v) => g.ring.toXY(g.ring.sub(v, t)));
    }),
    u: g.ring.toXY(g.lattice.u),
    v: g.ring.toXY(g.lattice.v),
  };
}

/** V − E + F of a set of cells' closed union: 1 exactly when it is a disc
 * (connected, no hole — a hole closed at a corner counts). */
export function eulerCharacteristic(g: Grid, cells: number[]): number {
  const V = new Set<string>(),
    E = new Set<string>();
  for (const c of cells) {
    const p = g.cells[c]!;
    p.forEach((v, j) => {
      V.add(g.ring.key(v));
      E.add([g.ring.key(v), g.ring.key(p[(j + 1) % p.length]!)].sort().join("~"));
    });
  }
  return V.size - E.size + cells.length;
}
