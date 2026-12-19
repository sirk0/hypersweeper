// A periodic, edge-to-edge tiling as a cell graph with exact geometry, for
// polyforms on it (enumerate.ts, lattice.ts; research/polyforms and
// research/heesch use them): the
// cells of a big window of it (ℤ[ζn] corners, as Rep-tiles builds them), which
// cells share an edge, how far each is from the window's rim, the tiling's
// translation lattice, and each cell's translation orbit. Everything that
// decides identity is exact; floats only pick a lattice vector to try, and
// what they pick is checked exactly.
import type { Cyc, Ring } from "../geometry/cyclotomic";
import { cyclotomic } from "../geometry/cyclotomic";
import { templateWindow } from "../geometry/fromTemplate";
import { lavesWindow } from "../geometry/laves";
import { latticeOf, type Lattice } from "../colourings";
import type { Piece } from "../geometry/shape";
import { ARCH_TILINGS } from "@tiling/geometry";

export interface Grid {
  key: string;
  ring: Ring;
  cells: Cyc[][];
  /** cell index by `cellKey` */
  index: Map<string, number>;
  /** edge-sharing neighbours */
  adj: number[][];
  /** BFS distance to a rim cell (a cell with an unshared edge): 0 on the rim */
  depth: number[];
  /** the translation lattice, its basis canonical (`canonicalBasis`) */
  lattice: Lattice;
  /** each cell's translation orbit, and the orbit's representative cell (the
   * deepest in the window: what the enumeration grows from) */
  orbit: number[];
  reps: number[];
  /** each orbit's corner sum reduced into the basis' cell (scaled by its
   * corner count): where a cell of it sits at lattice point (0, 0). Orbits are
   * numbered in the order of these keys, so the numbering, and the (orbit, i,
   * j) coordinates measured from them (`coordsOf` in lattice.ts), depend on
   * the tiling alone and not on the window it was built in. */
  residue: Cyc[];
}

export const cellKey = (ring: Ring, verts: readonly Cyc[]): string =>
  verts
    .map((v) => ring.key(v))
    .sort()
    .join("|");

/** The regular tilings, built directly. */
function regular(key: string, r: number): { ring: Ring; cells: Cyc[][] } {
  if (key === "square") {
    const ring = cyclotomic(4);
    const at = (x: number, y: number) =>
      ring.add(
        ring.one.map((c) => c * x),
        ring.zeta(1).map((c) => c * y),
      );
    const cells: Cyc[][] = [];
    for (let x = -r; x < r; x++)
      for (let y = -r; y < r; y++)
        cells.push([at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]);
    return { ring, cells };
  }
  const ring = cyclotomic(6);
  const at = (x: number, y: number) =>
    ring.add(
      ring.one.map((c) => c * x),
      ring.zeta(1).map((c) => c * y),
    );
  const cells: Cyc[][] = [];
  if (key === "triangle") {
    for (let x = -r; x < r; x++)
      for (let y = -r; y < r; y++) {
        cells.push([at(x, y), at(x + 1, y), at(x, y + 1)]);
        cells.push([at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]);
      }
  } else if (key === "hexagon") {
    // hexagons centred on 3·(x, y), corners at 3·(x, y) + ζᵏ + ζᵏ⁺¹: the
    // whole tiling scaled by √3 so every corner is a lattice point
    const dirs: [number, number][] = [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ];
    for (let x = -r; x <= r; x++)
      for (let y = -r; y <= r; y++) {
        cells.push(
          dirs.map(([a, b], k) => {
            const [c, d] = dirs[(k + 1) % 6]!;
            return at(3 * x + a + c, 3 * y + b + d);
          }),
        );
      }
  } else throw new Error(`unknown regular tiling ${key}`);
  return { ring, cells };
}

function windowOf(key: string, size: number): { ring: Ring; cells: Cyc[][] } {
  if (["square", "triangle", "hexagon"].includes(key)) return regular(key, size);
  const spec = ARCH_TILINGS.find((t) => t.key === key);
  if (!spec) throw new Error(`unknown tiling ${key}`);
  if (spec.family === "dual") {
    const primal = ARCH_TILINGS.find(
      (t) => t.family === "uniform" && t.config.join() === spec.config.join(),
    )!;
    return lavesWindow(primal.key, size);
  }
  if (spec.family === "2-isohedral") return lavesWindow(key.replace(/dual$/, ""), size);
  const w = templateWindow(key, size);
  return { ring: w.ring, cells: w.cells };
}

/** Gauss's reduction: the same lattice, its basis as short and square as
 * can be (floats only choose the multiple to take off; the steps are exact
 * and change the lattice not at all). */
function reduced(ring: Ring, { u, v }: Lattice): Lattice {
  const len2 = (a: Cyc) => {
    const [x, y] = ring.toXY(a);
    return x * x + y * y;
  };
  const dot = (a: Cyc, b: Cyc) => {
    const [x, y] = ring.toXY(a),
      [p, q] = ring.toXY(b);
    return x * p + y * q;
  };
  for (let guard = 0; guard < 1000; guard++) {
    if (len2(v) < len2(u)) [u, v] = [v, u];
    const m = Math.round(dot(u, v) / len2(u));
    if (m === 0) return { u, v };
    v = ring.sub(
      v,
      u.map((x) => x * m),
    );
  }
  throw new Error("lattice reduction did not settle");
}

/** One basis for the lattice whatever basis it was found in: of a reduced
 * basis' short vectors (±u, ±v, ±(u + v), ±(u − v)), the shortest with the
 * least exact key, then the shortest of those anticlockwise of it, least key
 * again — a length tie goes to the key, never to a float. */
function canonicalBasis(ring: Ring, { u, v }: Lattice): Lattice {
  const neg = (a: Cyc): Cyc => a.map((x) => -x);
  const short = [u, v, ring.add(u, v), ring.sub(u, v)].flatMap((a) => [a, neg(a)]);
  const len2 = (a: Cyc) => {
    const [x, y] = ring.toXY(a);
    return x * x + y * y;
  };
  const least = (cands: Cyc[]): Cyc => {
    const min = Math.min(...cands.map(len2));
    return cands
      .filter((a) => len2(a) <= min * (1 + 1e-9))
      .reduce((a, b) => (ring.key(b) < ring.key(a) ? b : a));
  };
  const cu = least(short);
  const [ux, uy] = ring.toXY(cu);
  const area = Math.abs(ring.toXY(u)[0] * ring.toXY(v)[1] - ring.toXY(u)[1] * ring.toXY(v)[0]);
  // a lattice vector not along cu is at least the cell's area across it
  const cv = least(
    short.filter((a) => {
      const [x, y] = ring.toXY(a);
      return ux * y - uy * x > area / 2;
    }),
  );
  return { u: cu, v: cv };
}

export function buildGrid(key: string, size: number): Grid {
  const { ring, cells } = windowOf(key, size);
  const index = new Map(cells.map((c, i) => [cellKey(ring, c), i]));
  const byEdge = new Map<string, number[]>();
  cells.forEach((c, i) =>
    c.forEach((v, j) => {
      const e = [ring.key(v), ring.key(c[(j + 1) % c.length]!)].sort().join("~");
      byEdge.set(e, [...(byEdge.get(e) ?? []), i]);
    }),
  );
  const adj = cells.map(() => [] as number[]);
  const rim = new Set<number>();
  for (const owners of byEdge.values()) {
    if (owners.length === 2) {
      adj[owners[0]!]!.push(owners[1]!);
      adj[owners[1]!]!.push(owners[0]!);
    } else if (owners.length === 1) rim.add(owners[0]!);
    else throw new Error("an edge with three owners");
  }
  const depth = cells.map(() => -1);
  const queue = [...rim];
  for (const r of queue) depth[r] = 0;
  for (let i = 0; i < queue.length; i++)
    for (const w of adj[queue[i]!]!)
      if (depth[w]! < 0) {
        depth[w] = depth[queue[i]!]! + 1;
        queue.push(w);
      }
  const lattice = canonicalBasis(
    ring,
    reduced(
      ring,
      latticeOf(
        ring,
        cells.map((verts): Piece[] => [{ verts }]),
      ),
    ),
  );
  // orbits: each cell's corner sum reduced modulo m·lattice (m corners)
  const [ux, uy] = ring.toXY(lattice.u),
    [vx, vy] = ring.toXY(lattice.v);
  const det = ux * vy - uy * vx;
  const scale = (a: Cyc, k: number): Cyc => a.map((x) => x * k);
  const residues = new Map<string, Cyc>();
  const orbitKeys = cells.map((c) => {
    const m = c.length;
    const sum = c.reduce((s, v) => ring.add(s, v), ring.zero);
    const [x, y] = ring.toXY(sum);
    const a = Math.floor((x * vy - y * vx) / det / m),
      b = Math.floor((ux * y - uy * x) / det / m);
    let best: string | undefined;
    let bestR: Cyc | undefined;
    for (let i = -1; i <= 2; i++)
      for (let j = -1; j <= 2; j++) {
        const r = ring.sub(
          sum,
          ring.add(scale(lattice.u, m * (a + i)), scale(lattice.v, m * (b + j))),
        );
        const [rx, ry] = ring.toXY(r);
        const p = (rx * vy - ry * vx) / det / m,
          q = (ux * ry - uy * rx) / det / m;
        if (p < -1e-6 || p >= 1 + 1e-6 || q < -1e-6 || q >= 1 + 1e-6) continue;
        const k = `${m}:${ring.key(r)}`;
        if (best === undefined || k < best) [best, bestR] = [k, r];
      }
    residues.set(best!, bestR!);
    return best!;
  });
  const sortedKeys = [...residues.keys()].sort();
  const orbitIds = new Map(sortedKeys.map((k, i) => [k, i]));
  const residue = sortedKeys.map((k) => residues.get(k)!);
  const orbit = orbitKeys.map((k) => orbitIds.get(k)!);
  const reps: number[] = Array(orbitIds.size).fill(-1);
  cells.forEach((_, i) => {
    const o = orbit[i]!,
      r = reps[o]!;
    if (r < 0 || depth[i]! > depth[r]!) reps[o] = i;
  });
  return { key, ring, cells, index, adj, depth, lattice, orbit, reps, residue };
}

/** The translation carrying cell `from` onto cell `to` (same orbit). */
export function translationBetween(g: Grid, from: number, to: number): Cyc {
  const { ring } = g;
  const a = g.cells[from]!,
    b = g.cells[to]!;
  const sum = (c: Cyc[]) => c.reduce((s, v) => ring.add(s, v), ring.zero);
  const d = ring.sub(sum(b), sum(a));
  const m = a.length;
  if (d.some((x) => x % m !== 0)) throw new Error("not a whole translation");
  return d.map((x) => x / m);
}

/** Cell `c` moved by `t`, as a window cell, or -1 if it is not in the window. */
export function moved(g: Grid, c: number, t: Cyc): number {
  return (
    g.index.get(
      cellKey(
        g.ring,
        g.cells[c]!.map((v) => g.ring.add(v, t)),
      ),
    ) ?? -1
  );
}
