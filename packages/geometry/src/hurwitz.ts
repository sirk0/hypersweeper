// Port of minesweeper/boards/hurwitz.py: the closed hyperbolic surfaces -- a
// regular {p,q} tiling glued up into a surface with no edge at all (the {7,3}
// Hurwitz surfaces: Klein's quartic, Macbeath's surface, one of the first
// Hurwitz triplet; the Bolza, Dyck and Bring surfaces and others; and two
// one-sided ones, each its double cover halved), drawn as a patch of the
// Poincaré disc that covers it. See that module's docstring for the
// construction; this file follows it step for step, and the conformance oracle
// holds the two to the same boards.
//
// In short: the surface's {p,q} map is read off its group exactly -- PSL(2,q)
// for a Hurwitz surface, a presentation enumerated by Todd--Coxeter for the
// others (darts are group elements, faces the cosets of <xy>, vertices of <y>); the
// disc's ring walk covers it, and the covering map is a breadth-first walk on
// ids alone; the board draws the shells out to where every cell has a copy,
// each face showing the cell it covers (`Board.faces`), with the surface's own
// adjacency and topology (`Board.quotient`). Each surface is a mode of its own,
// and grows from difficulty to difficulty by changing its tiling: a Wythoff
// tiling of it, or a Goldberg--Coxeter subdivision GC(n, 0) (`gcLoops`).
//
// What this port adds is the pan (`Board.disc.cover`): one step for each tile
// round the central one, the disc isometry that carries the central tile onto
// it and the symmetry of the surface that goes with it, so `render/disc.ts` can
// carry a view that has wandered a tile off centre back to it without the
// picture changing -- and the pan never ends.
import { cid, flatBoard, keepSymmetries, planeSymmetries, sharedVertexAdjacency } from "./core";
import type { Board, BoardSymmetry, CellId, DiscCover, SymmetryCandidate } from "./core";
import {
  ARC_SEGMENTS,
  arcPoints,
  centralPolygon,
  discDrawing,
  distance,
  drop,
  hyperbolicTiling,
  isometry,
  lift,
  shellGroups,
  toOrigin,
  wythoffLoops,
  type C,
  type V3,
  type WythoffOp,
  type WythoffOrigin,
} from "./hyperbolic";

/** A closed surface: its tiling {p,q}, its genus, and its group -- the order
 * of the field of a PSL(2,q) (a number), or the relator a presentation adds to
 * x^2, y^q and (xy)^p (a word in x, y and Y = y^-1). With `oneSided` the genus
 * and the group are those of its two-sided double cover, and the surface is
 * that divided by its antipodal map. Mirrors `Surface`. */
export interface ClosedSurface {
  p: number;
  q: number;
  genus: number;
  group: number | string;
  oneSided?: boolean;
}

/** The surfaces, by name, in order of genus, the one-sided last. Must match `CLOSED_SURFACES`. */
export const CLOSED_SURFACES: Record<string, ClosedSurface> = {
  bolza: { p: 8, q: 3, genus: 2, group: "xyxyxY".repeat(2) },
  genus2hex: { p: 6, q: 4, genus: 2, group: "xyy".repeat(2) },
  quartic: { p: 7, q: 3, genus: 3, group: 7 },
  dyck: { p: 8, q: 3, genus: 3, group: "xyxY".repeat(3) },
  schwarz: { p: 6, q: 4, genus: 3, group: "xYxyy".repeat(2) },
  bring: { p: 5, q: 4, genus: 4, group: "xyxY".repeat(3) },
  genus5: { p: 8, q: 3, genus: 5, group: "xYxYxYxyxy".repeat(2) },
  macbeath: { p: 7, q: 3, genus: 7, group: 8 },
  triplet: { p: 7, q: 3, genus: 14, group: 13 },
  doubleklein: { p: 6, q: 4, genus: 3, group: "xYxyy".repeat(2), oneSided: true },
  crosscap9: { p: 8, q: 3, genus: 8, group: "xYxy".repeat(4), oneSided: true },
};

/** The surface named `surface`, or an error. */
function surfaceOf(surface: string): ClosedSurface {
  const spec = CLOSED_SURFACES[surface];
  if (!spec) throw new Error(`unknown closed surface ${surface}`);
  return spec;
}

/** The surface's Euler characteristic, 2 - 2g, or half that on a one-sided
 * surface (which has 2 - chi crosscaps). Mirrors `Surface.euler`. */
export function surfaceEuler(surface: string): number {
  const { genus, oneSided } = surfaceOf(surface);
  return oneSided ? 1 - genus : 2 - 2 * genus;
}

/** How many copies of the surface the view holds: its area over the
 * surface's. That is what decides how a closed surface plays -- under one copy
 * and a flag at the view's edge has its twin near the opposite edge, so the
 * whole surface reads at a glance; well over one and every cell is on screen
 * two or three times over; well under and most of the surface is off screen.
 * Must match `COVER_COPIES` in hurwitz.py. */
export const COVER_COPIES = 0.75;

/** How far round the centre of the view the pan always has board to show for
 * `surface`, in hyperbolic distance (`DiscCover.view`): the radius v whose disc
 * holds `COVER_COPIES` copies of the surface, cosh v = 1 - COVER_COPIES chi --
 * a disc's area is 2 pi (cosh v - 1), a surface's -2 pi chi.
 * The tiling does not enter, so every difficulty of a surface shows the same
 * view, its cells smaller the harder it is. The pan keeps the view's centre on
 * the central tile and the patch reaches `patchReach` from its centre, so every
 * point this close to the view is drawn; the renderer hides what lies farther
 * out, which keeps the board's edge one fixed circle however the view steps
 * across the cover, and the board is framed to that circle. Mirrors
 * `cover_view`. */
export function coverView(surface: string): number {
  return Math.acosh(1 - COVER_COPIES * surfaceEuler(surface));
}

/** How far the view's centre can ever be from the patch's: the pan carries it
 * back onto the central p-gon of {p,q} (`discRecentre`), so its circumradius,
 * acosh(cot(pi/p) cot(pi/q)). Mirrors `view_shift`. */
export function viewShift(p: number, q: number): number {
  return Math.acosh(1 / (Math.tan(Math.PI / p) * Math.tan(Math.PI / q)));
}

/** How far from the centre the patch always reaches: the view, plus as far as
 * the view's centre can be from the patch's, plus the tiling's own tile
 * radius -- a tile whose centre is farther out cannot reach into the view.
 * Mirrors `patch_reach`. */
export function patchReach(surface: string, op: HurwitzOp): number {
  const { p, q } = surfaceOf(surface);
  return coverView(surface) + viewShift(p, q) + tileRadius(p, q, op);
}

const radiusCache = new Map<string, number>();

/** The farthest any tile's corner is from its own centre, in hyperbolic
 * distance, measured on the disc's first rings (the tiles are congruent by
 * type, so a few rings hold every kind). Mirrors `_tile_radius`. */
export function tileRadius(p: number, q: number, op: HurwitzOp): number {
  const cacheKey = `${p},${q},${op}`;
  const hit = radiusCache.get(cacheKey);
  if (hit !== undefined) return hit;
  let loops: string[][];
  let where: Map<string, C>;
  let centres: C[];
  const n = gcOrder(op);
  if (n !== null) ({ loops, where, centres } = gcLoops(p, q, n, 3));
  else if (op === "none") {
    const t = hyperbolicTiling(p, q, 3);
    loops = t.faces.map((face) => face.map(String));
    where = new Map([...t.pos].map(([v, z]) => [String(v), z]));
    centres = t.centres;
  } else ({ loops, where, centres } = wythoffLoops(p, q, op as WythoffOp, 3));
  let far = 0;
  loops.forEach((loop, f) => {
    for (const k of loop)
      far = Math.max(far, 2 * Math.atanh(Math.hypot(...toOrigin(centres[f]!, where.get(k)!))));
  });
  radiusCache.set(cacheKey, far);
  return far;
}

/** How many device pixels a unit of the board's disc can be drawn as, at
 * most, for a view that strays up to `shift` from the centre (`viewShift`):
 * the pan's worst case (a translation by `shift` magnifies by at most
 * e^shift) on a disc a thousand device pixels in radius -- a retina desktop's
 * at more than twice the fitted zoom, a phone's at three times. Zoomed
 * further still, a rim edge drawn straight is off by about a pixel, under the
 * gap between two tiles. The web port's alone: the pygame game draws a static
 * disc, every edge at full curve. */
const drawnScale = (shift: number): number => Math.exp(shift) * 1000;

/**
 * How many segments draw the edge from a to b: as many as its curve needs,
 * at most `most`. A geodesic of the disc is a circular arc, and its chord
 * misses it by the sagitta; k segments miss it by about the sagitta over k^2.
 * The patch's view never comes closer to an edge than `shift`, so how big
 * the edge can ever be shown is known, and an edge whose miss could never
 * reach half a pixel is drawn straight. That is nearly every edge out at the
 * rim, which is most of a patch -- and every corner a cell's outline carries
 * is another run of the cell's bevel, so it is most of what the renderer
 * draws.
 */
export function edgeSegments(a: C, b: C, most: number, shift = viewShift(7, 3)): number {
  const [m] = arcPoints(a, b, 2);
  const sag = Math.hypot(m![0] - (a[0] + b[0]) / 2, m![1] - (a[1] + b[1]) / 2) * drawnScale(shift);
  for (let k = 1; k < most; k++) if (sag / (k * k) <= 0.5) return k;
  return most;
}

/** What each surface is called, for the info window. */
export const HURWITZ_LABELS: Record<string, string> = {
  bolza: "Double torus (Bolza surface)",
  genus2hex: "Double torus of hexagons",
  quartic: "Klein quartic",
  dyck: "Dyck's surface",
  schwarz: "Schwarz P surface",
  bring: "Bring's surface",
  genus5: "The most symmetric surface",
  macbeath: "Macbeath surface",
  triplet: "First Hurwitz triplet",
  doubleklein: "Double Klein bottle",
  crosscap9: "One-sided surface",
};

/** The surface a closed hyperbolic board is drawn on, named and with its genus
 * (or its crosscaps, on a one-sided surface) -- by its mode, since two surfaces can share a genus (Klein's quartic and
 * Dyck's surface are both genus 3). Null for a mode that is no surface here. */
export function hurwitzSurfaceLabel(mode: string): string | null {
  const name = Object.keys(SURFACE_MODES).find((s) => SURFACE_MODES[s] === mode);
  if (!name) return null;
  const { genus, oneSided } = CLOSED_SURFACES[name]!;
  const size = oneSided ? `${2 - surfaceEuler(name)} crosscaps` : `genus ${genus}`;
  return `${HURWITZ_LABELS[name]}, ${size}`;
}

/** `"none"` is {p,q} itself, then its Wythoff tilings (`WYTHOFF_OPS` bar
 * `truncate`: 3.14.14's triangles are tiny beside its 14-gons), then its
 * Goldberg--Coxeter subdivisions GC(n, 0) (`gcLoops`). Must match
 * `HURWITZ_OPS`. */
export const HURWITZ_OPS = [
  "none",
  "ambo",
  "zip",
  "expand",
  "bevel",
  "gc2",
  "gc3",
  "gc4",
  "gc5",
  "gc6",
  "gc7",
  "gc8",
  "gc9",
] as const;
export type HurwitzOp = (typeof HURWITZ_OPS)[number];

/** Each surface's mode: one surface a mode, whatever the difficulty, which
 * grows the board by changing the tiling, never the surface. Must match
 * `SURFACE_MODES`. */
export const SURFACE_MODES: Record<string, string> = Object.fromEntries(
  Object.keys(CLOSED_SURFACES).map((name) => [name, name]),
);

/** The n of a Goldberg--Coxeter tiling `gc<n>`, or null for any other. */
function gcOrder(op: HurwitzOp): number | null {
  return op.startsWith("gc") ? Number(op.slice(2)) : null;
}

// -- the group ----------------------------------------------------------------

/** Addition, multiplication and negation in GF(q). Mirrors `_field`. */
function field(q: number): {
  add: (a: number, b: number) => number;
  mul: (a: number, b: number) => number;
  neg: (a: number) => number;
} {
  if (q === 8) {
    return {
      add: (a, b) => a ^ b,
      mul: (a, b) => {
        let r = 0;
        for (let i = 0; i < 3; i++) if ((b >> i) & 1) r ^= a << i;
        for (const i of [4, 3]) if ((r >> i) & 1) r ^= 0b1011 << (i - 3);
        return r;
      },
      neg: (a) => a,
    };
  }
  return {
    add: (a, b) => (a + b) % q,
    mul: (a, b) => (a * b) % q,
    neg: (a) => (q - a) % q,
  };
}

export interface HurwitzGroup {
  /** The elements in order, each a matrix (a, b, c, d) packed as the number
   * a q^3 + b q^2 + c q + d -- the lesser of it and its negative -- so numeric
   * order is Python's tuple order. */
  elements: number[];
  times: (m: number, n: number) => number;
  x: number;
  y: number;
}

const groupCache = new Map<number, HurwitzGroup>();

/** PSL(2,q) and its Hurwitz generators: the first x of order 2 and y of order
 * 3, x then y in element order, with xy of order 7 that generate the whole
 * group. Mirrors `hurwitz_group`. */
export function hurwitzGroup(q: number): HurwitzGroup {
  const hit = groupCache.get(q);
  if (hit) return hit;
  const { add, mul, neg } = field(q);
  const pack = (a: number, b: number, c: number, d: number) => ((a * q + b) * q + c) * q + d;
  const canon = (a: number, b: number, c: number, d: number) =>
    Math.min(pack(a, b, c, d), pack(neg(a), neg(b), neg(c), neg(d)));
  const unpack = (m: number): [number, number, number, number] => [
    Math.floor(m / (q * q * q)),
    Math.floor(m / (q * q)) % q,
    Math.floor(m / q) % q,
    m % q,
  ];
  const set = new Set<number>();
  for (let a = 0; a < q; a++)
    for (let b = 0; b < q; b++)
      for (let c = 0; c < q; c++)
        for (let d = 0; d < q; d++)
          if (add(mul(a, d), neg(mul(b, c))) === 1) set.add(canon(a, b, c, d));
  const elements = [...set].sort((u, v) => u - v);
  const size = q * q * q * q;
  const table = new Map<number, number>();
  const times = (m: number, n: number): number => {
    const key = m * size + n;
    let out = table.get(key);
    if (out === undefined) {
      const [a, b, c, d] = unpack(m);
      const [e, f, g, h] = unpack(n);
      out = canon(
        add(mul(a, e), mul(b, g)),
        add(mul(a, f), mul(b, h)),
        add(mul(c, e), mul(d, g)),
        add(mul(c, f), mul(d, h)),
      );
      table.set(key, out);
    }
    return out;
  };
  const identity = canon(1, 0, 0, 1);
  const order = (m: number): number => {
    let k = 1;
    let power = m;
    while (power !== identity) {
      power = times(power, m);
      k++;
    }
    return k;
  };
  const generates = (x: number, y: number): boolean => {
    const seen = new Set([identity]);
    let frontier = [identity];
    while (frontier.length) {
      const next: number[] = [];
      for (const g of frontier) {
        for (const h of [times(g, x), times(g, y)]) {
          if (!seen.has(h)) {
            seen.add(h);
            next.push(h);
          }
        }
      }
      frontier = next;
    }
    return seen.size === elements.length;
  };
  const involutions = elements.filter((m) => order(m) === 2);
  const triples = elements.filter((m) => order(m) === 3);
  for (const x of involutions) {
    for (const y of triples) {
      if (order(times(x, y)) === 7 && generates(x, y)) {
        const out = { elements, times, x, y };
        groupCache.set(q, out);
        return out;
      }
    }
  }
  throw new Error(`PSL(2,${q}) has no Hurwitz generators`);
}

const tcCache = new Map<string, readonly [number[], number[]]>();

/**
 * The group <x, y | x^2, y^q, (xy)^p, relator> acting on itself on the right:
 * x and y as permutations of its elements, numbered breadth-first from the
 * identity, x before y -- a numbering that depends only on the group and its
 * generators, so it is `todd_coxeter`'s whatever order either enumeration
 * runs in. Haselgrove--Leech--Trotter over the trivial subgroup; throws if it
 * outgrows `limit` cosets. Mirrors `todd_coxeter`.
 */
export function toddCoxeter(
  p: number,
  q: number,
  relator: string,
  limit = 100_000,
): readonly [number[], number[]] {
  const cacheKey = `${p},${q},${relator},${limit}`;
  const hit = tcCache.get(cacheKey);
  if (hit) return hit;
  // generator columns: x, x^-1, y, y^-1
  const inverse = [1, 0, 3, 2];
  const letter: Record<string, number> = { x: 0, X: 1, y: 2, Y: 3 };
  const relators = [
    [0, 0],
    Array<number>(q).fill(2),
    Array.from({ length: 2 * p }, (_, i) => (i % 2 === 0 ? 0 : 2)),
    [...relator].map((c) => letter[c]!),
  ];
  const table: (number | null)[][] = [[null, null, null, null]];
  const parent = [0];
  const find = (c: number): number => {
    while (parent[c] !== c) {
      parent[c] = parent[parent[c]!]!;
      c = parent[c]!;
    }
    return c;
  };
  const coincide = (a0: number, b0: number): void => {
    const pending: [number, number][] = [[a0, b0]];
    while (pending.length) {
      const [s, t0] = pending.pop()!;
      let a = find(s);
      let b = find(t0);
      if (a === b) continue;
      if (a > b) [a, b] = [b, a];
      parent[b] = a;
      for (let g = 0; g < 4; g++) {
        const t = table[b]![g];
        if (t === null || t === undefined) continue;
        table[b]![g] = null;
        if (table[t]![inverse[g]!] === b) table[t]![inverse[g]!] = null;
        const u = table[a]![g];
        if (u === null || u === undefined) {
          table[a]![g] = t;
          const back = table[t]![inverse[g]!];
          if (back === null || back === undefined) table[t]![inverse[g]!] = a;
          else pending.push([back, a]);
        } else {
          pending.push([u, t]);
          if (table[t]![inverse[g]!] === null) table[t]![inverse[g]!] = find(a);
        }
      }
    }
  };
  const define = (c: number, g: number): number => {
    if (table.length >= limit) throw new Error("the coset enumeration does not close");
    const n = table.length;
    table.push([null, null, null, null]);
    parent.push(n);
    table[c]![g] = n;
    table[n]![inverse[g]!] = c;
    return n;
  };
  const scan = (c: number, word: number[]): void => {
    // trace the relator forward from c, then backward, defining the gap
    let f = c;
    let i = 0;
    while (i < word.length && table[f]![word[i]!] !== null) f = table[f]![word[i++]!]!;
    if (i === word.length) {
      if (f !== c) coincide(f, c);
      return;
    }
    let b = c;
    let j = word.length - 1;
    while (j >= i && table[b]![inverse[word[j]!]!] !== null) b = table[b]![inverse[word[j--]!]!]!;
    if (j < i) {
      coincide(f, b);
      return;
    }
    while (i < j) f = define(f, word[i++]!);
    table[f]![word[i]!] = b;
    table[b]![inverse[word[i]!]!] = f;
  };
  for (let c = 0; c < table.length; c++) {
    for (const word of relators) {
      if (find(c) !== c) break;
      scan(c, word);
    }
    if (find(c) === c) for (let g = 0; g < 4; g++) if (table[c]![g] === null) define(c, g);
  }
  // renumber the live cosets breadth-first from the identity, x before y
  const number = new Map<number, number>([[0, 0]]);
  const order = [0];
  for (let k = 0; k < order.length; k++) {
    for (const g of [0, 2]) {
      const d = find(table[order[k]!]![g]!);
      if (!number.has(d)) {
        number.set(d, order.length);
        order.push(d);
      }
    }
  }
  const out = [
    order.map((c) => number.get(find(table[c]![0]!))!),
    order.map((c) => number.get(find(table[c]![2]!))!),
  ] as const;
  tcCache.set(cacheKey, out);
  return out;
}

const dartsCache = new Map<string, readonly [number[], number[]]>();

/** How x and y act on the surface's darts, numbered 0 .. |G| - 1: for a
 * Hurwitz group the elements of PSL(2,q) in order, times x or y on the right;
 * for a presentation the cosets `toddCoxeter` counts. Mirrors `_darts`. */
export function darts(surface: string): readonly [number[], number[]] {
  const hit = dartsCache.get(surface);
  if (hit) return hit;
  const { p, q, group } = surfaceOf(surface);
  let out: readonly [number[], number[]];
  if (typeof group === "string") out = toddCoxeter(p, q, group);
  else {
    const { elements, times, x, y } = hurwitzGroup(group);
    const index = new Map(elements.map((g, i) => [g, i]));
    out = [
      elements.map((g) => index.get(times(g, x))!),
      elements.map((g) => index.get(times(g, y))!),
    ];
  }
  dartsCache.set(surface, out);
  return out;
}

/** The surface's {p,q} map on its darts. Dart d leaves a corner along an edge
 * with a face on its left: `x[d]` is the same edge the other way, `turn[d]` the
 * next dart round the face, and `face`, `vertex` and `edge` number what d
 * belongs to. So d names, as well, the corner its face has where it leaves, and
 * the side its face has along it. Mirrors `DartMap`. */
interface DartMap {
  x: readonly number[];
  y: readonly number[];
  turn: readonly number[];
  face: readonly number[];
  vertex: readonly number[];
  edge: readonly number[];
}

const dartMapCache = new Map<string, DartMap>();

/** The map of `surface` -- of its two-sided cover, if it is one-sided. Faces,
 * vertices and edges are numbered in the order of the first dart of their
 * coset. Mirrors `_dart_map`. */
function dartMap(surface: string): DartMap {
  const hit = dartMapCache.get(surface);
  if (hit) return hit;
  const [x, y] = darts(surface);
  const turn = x.map((d) => y[d]!);
  const cosets = (step: readonly number[]): number[] => {
    const out: number[] = Array<number>(step.length).fill(-1);
    let k = 0;
    for (let d = 0; d < step.length; d++) {
      if (out[d] !== -1) continue;
      for (let h = d; out[h] === -1; h = step[h]!) out[h] = k;
      k++;
    }
    return out;
  };
  const out = { x, y, turn, face: cosets(turn), vertex: cosets(y), edge: cosets(x) };
  dartMapCache.set(surface, out);
  return out;
}

/** The darts round d's face, from d. Mirrors `_face_darts`. */
function faceDarts(m: DartMap, d: number): number[] {
  const out = [d];
  for (let h = m.turn[d]!; h !== d; h = m.turn[h]!) out.push(h);
  return out;
}

/** The surface's {p,q} map (its two-sided cover's, if it is one-sided): each
 * face as its p vertex ids in order. Mirrors `hurwitz_map`. */
export function hurwitzMap(surface: string): number[][] {
  const m = dartMap(surface);
  const faces: number[][] = [];
  m.face.forEach((f, d) => {
    faces[f] ??= faceDarts(m, d).map((e) => m.vertex[e]!);
  });
  return faces;
}

/** y^-1 on the darts. */
function inverseOf(step: readonly number[]): number[] {
  const out: number[] = Array<number>(step.length);
  step.forEach((e, d) => (out[e] = d));
  return out;
}

/** The length of the map's Petrie polygons, which tells the surfaces of the
 * first Hurwitz triplet apart. Mirrors `petrie_length`. */
export function petrieLength(surface: string): number {
  const m = dartMap(surface);
  const back = inverseOf(m.y);
  let d = 0;
  let steps = 0;
  do {
    // on along the face to the left, then along the one to the right
    d = back[m.x[m.turn[d]!]!]!;
    steps += 2;
  } while (d !== 0);
  return steps;
}

// -- the symmetries -----------------------------------------------------------

/** The symmetry of the map taking dart 0 to dart `image` -- the one that keeps
 * left and right, or with `mirror` the one that swaps them -- as a dart for
 * every dart; null if there is none. Mirrors `_carried`. */
function carried(m: DartMap, image: number, mirror = false): number[] | null {
  const spin = mirror ? inverseOf(m.y) : m.y;
  const out: number[] = Array<number>(m.x.length).fill(-1);
  out[0] = image;
  const stack = [0];
  while (stack.length) {
    const d = stack.pop()!;
    const to = out[d]!;
    for (const [e, f] of [
      [m.x[d]!, m.x[to]!],
      [m.y[d]!, spin[to]!],
    ] as const) {
      if (out[e] === -1) {
        out[e] = f;
        stack.push(e);
      } else if (out[e] !== f) return null;
    }
  }
  return out;
}

const antipodeCache = new Map<string, number[]>();

/** The antipodal map of a one-sided surface's two-sided cover, on its darts:
 * the symmetry that swaps left and right, is its own inverse, commutes with
 * every turn, and leaves no face, corner or edge where it was -- the first
 * there is, in dart order. Mirrors `_antipode`. */
export function antipode(surface: string): number[] {
  const hit = antipodeCache.get(surface);
  if (hit) return hit;
  const m = dartMap(surface);
  const turns = [carried(m, m.x[0]!)!, carried(m, m.y[0]!)!];
  for (let image = 0; image < m.x.length; image++) {
    const t = carried(m, image, true);
    if (!t || t.some((e, d) => t[e] !== d)) continue;
    if (turns.some((r) => t.some((e, d) => t[r[d]!] !== r[e]))) continue;
    const fixes = t.some(
      (e, d) =>
        m.vertex[e] === m.vertex[d] || m.edge[e] === m.edge[d] || m.face[m.x[e]!] === m.face[d],
    );
    if (fixes) continue;
    antipodeCache.set(surface, t);
    return t;
  }
  throw new Error(`${surface} has no antipodal map`);
}

/** A function carrying a name on the surface -- a cell's or a corner's, as
 * `patch` makes them -- by a symmetry of the map, given as where it takes the
 * side a face has along each dart and the corner it has at each. The `across`
 * of `_fold`. */
function mover(
  m: DartMap,
  side: readonly number[],
  corner: readonly number[],
): (name: string) => string {
  const face: number[] = [];
  const vertex: number[] = [];
  const edge: number[] = [];
  side.forEach((e, d) => {
    face[m.face[d]!] = m.face[e]!;
    vertex[m.vertex[d]!] = m.vertex[corner[d]!]!;
    edge[m.edge[d]!] = m.edge[e]!;
  });
  const move = (name: string): string => {
    const at = name.indexOf(",");
    const kind = name.slice(0, at);
    const rest = name.slice(at + 1);
    switch (kind) {
      case "F":
        return `F,${face[Number(rest)]}`;
      case "V":
        return `V,${vertex[Number(rest)]}`;
      case "E":
        return `E,${edge[Number(rest)]}`;
      case "S":
        return `S,${side[Number(rest)]}`;
      case "C":
        return `C,${corner[Number(rest)]}`;
      case "SC": {
        const [s, c] = rest.split(",").map(Number);
        return `SC,${side[s!]},${corner[c!]}`;
      }
      case "P":
        return polygonName(rest.split("|").map(move));
      default: {
        const step = kind === "GS" ? side : corner;
        return pointName(
          kind,
          rest.split(";").map((pair) => {
            const [d, w] = pair.split(":").map(Number);
            return [step[d!]!, w!];
          }),
        );
      }
    }
  };
  return move;
}

/** A subdivision's point, named by its weights over the darts its faces have
 * there: `GS` for the two sides of an edge, `GC` for the corners at a vertex. */
function pointName(kind: string, pairs: [number, number][]): string {
  const held = pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return `${kind},${held.map(([d, w]) => `${d}:${w}`).join(";")}`;
}

/** A subdivision's small polygon, named by its points. */
function polygonName(points: string[]): string {
  return `P,${points.sort().join("|")}`;
}

/** A function sending a name on the two-sided cover to its name on the
 * surface: itself, or on a one-sided surface the lesser of it and its
 * antipode's. Mirrors `_fold`. */
function folder(surface: string): (name: string) => string {
  if (!surfaceOf(surface).oneSided) return (name) => name;
  const m = dartMap(surface);
  const t = antipode(surface);
  // Left and right swapped, the face on d's left is the one on t(d)'s right:
  // the side it has along d goes to x(t(d)), and its corner at d, which lies
  // between y^-1(d) and d, to the one between t(d) and y(t(d)).
  const across = mover(
    m,
    t.map((e) => m.x[e]!),
    t.map((e) => m.y[e]!),
  );
  const names = new Map<string, string>();
  return (name) => {
    let out = names.get(name);
    if (out === undefined) {
      const other = across(name);
      names.set(name, (out = other < name ? other : name));
    }
    return out;
  };
}

// -- the cover ----------------------------------------------------------------

interface Cover {
  /** Each disc face's darts on the surface, corner by corner. */
  darts: number[][];
  /** Each disc vertex's surface vertex. */
  phi: Map<number, number>;
}

const coverCache = new Map<string, Cover>();

/** The covering map from the {p,q} disc out to `rings` rings onto the surface
 * (onto its two-sided cover, if it is one-sided): the central p-gon onto face
 * 0's darts, and every face across an edge from one already carried onto the
 * face across that edge's dart. Mirrors `_cover`. */
function cover(surface: string, rings: number): Cover {
  const cacheKey = `${surface},${rings}`;
  const hit = coverCache.get(cacheKey);
  if (hit) return hit;
  const { p, q } = surfaceOf(surface);
  const m = dartMap(surface);
  const base = hyperbolicTiling(p, q, rings).faces;
  const discSide = new Map<string, readonly [number, number]>();
  base.forEach((face, f) => {
    for (let i = 0; i < p; i++) discSide.set(`${face[i]}>${face[(i + 1) % p]}`, [f, i]);
  });
  const carriedFaces: number[][] = Array<number[]>(base.length);
  carriedFaces[0] = faceDarts(m, 0);
  const stack = [0];
  while (stack.length) {
    const f = stack.pop()!;
    const face = base[f]!;
    for (let i = 0; i < p; i++) {
      const there = discSide.get(`${face[(i + 1) % p]}>${face[i]}`);
      if (!there || carriedFaces[there[0]]) continue;
      const [g, k] = there;
      const round = faceDarts(m, m.x[carriedFaces[f]![i]!]!);
      carriedFaces[g] = round.map((_, s) => round[(s - k + p) % p]!);
      stack.push(g);
    }
  }
  const phi = new Map<number, number>();
  base.forEach((face, f) => {
    face.forEach((v, i) => {
      const w = m.vertex[carriedFaces[f]![i]!]!;
      if ((phi.get(v) ?? w) !== w) throw new Error("the disc does not cover the surface");
      phi.set(v, w);
    });
  });
  const out = { darts: carriedFaces, phi };
  coverCache.set(cacheKey, out);
  return out;
}

interface Patch {
  loops: string[][];
  where: Map<string, C>;
  centres: C[];
  cells: string[];
  key: (k: string) => string;
}

// -- the subdivided tilings: Goldberg--Coxeter GC(n, 0) ------------------------
//
// Port of the section of the same name in hurwitz.py, which says why: the
// dual {q,p} cut into small triangles (q = 3) or an n x n grid of squares
// (q = 4), and the dual taken again -- a p-gon round every p-gon's centre,
// hexagons or squares everywhere else. A point of the cut is named by what it
// lies inside (nothing for a face's centre, `u,v` for the edge a point on a
// side crosses, `v` for the corner a point inside a dual polygon stands on)
// and its weights over its dual polygon's corners (the ring walk's faces),
// `face:weight` pairs sorted and joined by `;` -- the two parts joined by
// `/`. A small polygon is named by its points, sorted and joined by `|`.

interface GcLoops {
  loops: string[][];
  where: Map<string, C>;
  centres: C[];
  origins: string[];
}

const gcCache = new Map<string, GcLoops>();

/** A point's name from what it lies inside and its (face, weight) pairs, zero
 * weights dropped. */
function pointKey(support: readonly number[], pairs: [number, number][]): string {
  const held = pairs
    .filter(([, w]) => w > 0)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([f, w]) => `${f}:${w}`)
    .join(";");
  return `${[...support].sort((a, b) => a - b).join(",")}/${held}`;
}

/** The dual {q,p} of the {p,q} disc out to `rings` rings: for every vertex
 * with all q of its faces, the vertex, its faces counterclockwise from the
 * least, and the far end of the edge each face shares with the next. Mirrors
 * `_stars`. */
function stars(p: number, q: number, rings: number): [number, number[], number[]][] {
  const { faces } = hyperbolicTiling(p, q, rings);
  const star = new Map<number, [number, number, number][]>();
  faces.forEach((face, f) => {
    face.forEach((v, i) => {
      const entry: [number, number, number] = [f, face[(i + p - 1) % p]!, face[(i + 1) % p]!];
      const round = star.get(v);
      if (round) round.push(entry);
      else star.set(v, [entry]);
    });
  });
  const out: [number, number[], number[]][] = [];
  for (const v of [...star.keys()].sort((a, b) => a - b)) {
    const round = star.get(v)!;
    if (round.length < q) continue;
    // counterclockwise round v, face g is followed by the face whose corner
    // after v is g's corner before v: the two share that edge
    const prev = new Map(round.map(([f, u]) => [f, u]));
    const byNext = new Map(round.map(([f, , w]) => [w, f]));
    const order = [Math.min(...prev.keys())];
    while (order.length < q) order.push(byNext.get(prev.get(order[order.length - 1]!)!)!);
    out.push([v, order, order.map((f) => prev.get(f)!)]);
  }
  return out;
}

/** GC(n, 0) of the {p,q} disc out to `rings` rings (q of 3 or 4): each cell
 * as the loop of the small polygons round its point, counterclockwise, their
 * positions, each cell's centre (its point) and its point's key. Mirrors
 * `gc_loops`. */
export function gcLoops(p: number, q: number, n: number, rings: number): GcLoops {
  const cacheKey = `${p},${q},${n},${rings}`;
  const hit = gcCache.get(cacheKey);
  if (hit) return hit;
  if (n < 2) throw new Error("a subdivision needs n of at least 2");
  if (q !== 3 && q !== 4) throw new Error("a subdivision needs a tiling of valence 3 or 4");
  const { centres } = hyperbolicTiling(p, q, rings);
  const lifted = centres.map(lift);
  const blend = (points: readonly V3[], weights: readonly number[]): C =>
    drop(
      [0, 1, 2].map((axis) =>
        points.reduce((sum, pt, i) => sum + weights[i]! * pt[axis]!, 0),
      ) as unknown as V3,
    );
  const pointAt = new Map<string, C>();
  const around = new Map<string, string[]>();
  const where = new Map<string, C>();
  const order: string[] = [];
  for (const [v, corners, shared] of stars(p, q, rings)) {
    const point = (weights: number[]): string => {
      const held = weights.flatMap((w, i) => (w ? [i] : []));
      let support: number[];
      if (held.length === 1) support = [];
      else if (held.length === 2) {
        // corners i and i + 1 (cyclically) share the edge to shared[i]
        const i = held[0] === 0 && held[1] === q - 1 ? held[1]! : held[0]!;
        support = [v, shared[i]!];
      } else support = [v];
      const key = pointKey(
        support,
        held.map((i) => [corners[i]!, weights[i]!] as [number, number]),
      );
      if (!pointAt.has(key)) {
        pointAt.set(
          key,
          blend(
            corners.map((f) => lifted[f]!),
            weights,
          ),
        );
        order.push(key);
      }
      return key;
    };
    const smalls: string[][] = [];
    if (q === 3) {
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n - a; b++) {
          smalls.push([
            point([n - a - b, a, b]),
            point([n - a - 1 - b, a + 1, b]),
            point([n - a - b - 1, a, b + 1]),
          ]);
          if (a + b <= n - 2) {
            smalls.push([
              point([n - a - b - 1, a + 1, b]),
              point([n - a - b - 2, a + 1, b + 1]),
              point([n - a - b - 1, a, b + 1]),
            ]);
          }
        }
      }
    } else {
      const grid = (i: number, j: number) =>
        point([(n - i) * (n - j), i * (n - j), i * j, (n - i) * j]);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          smalls.push([grid(i, j), grid(i + 1, j), grid(i + 1, j + 1), grid(i, j + 1)]);
    }
    for (const small of smalls) {
      const key = [...small].sort().join("|");
      if (where.has(key)) continue;
      where.set(
        key,
        blend(
          small.map((k) => lift(pointAt.get(k)!)),
          small.map(() => 1),
        ),
      );
      for (const k of small) {
        const list = around.get(k);
        if (list) list.push(key);
        else around.set(k, [key]);
      }
    }
  }
  const out: GcLoops = { loops: [], where, centres: [], origins: [] };
  for (const key of order) {
    const smalls = around.get(key)!;
    const corner = !key.includes(";");
    if (smalls.length !== (corner ? p : q === 3 ? 6 : 4)) continue; // a small polygon round it was not built
    const z = pointAt.get(key)!;
    const angle = (t: string) => {
      const w = toOrigin(z, where.get(t)!);
      return Math.atan2(w[1], w[0]);
    };
    out.loops.push([...smalls].sort((s, t) => angle(s) - angle(t)));
    out.centres.push(z);
    out.origins.push(key);
  }
  gcCache.set(cacheKey, out);
  return out;
}

/** GC(n, 0) of {p,q} on its own, in the disc -- no surface, no cover --
 * trimmed to the cells at the `shells` smallest distances from the centre: a
 * picture of the subdivided tiling for a menu card, which the board itself is
 * too costly to build for. */
export function gcDisc(p: number, q: number, n: number, shells: number, scale: number): Board {
  for (let rings = 2; rings <= 8; rings++) {
    const g = gcLoops(p, q, n, rings);
    const groups = shellGroups(g.centres);
    if (groups.length <= shells) continue;
    const base = hyperbolicTiling(p, q, rings);
    let outer = Infinity;
    base.centres.forEach((z, f) => {
      if (base.ringOf[f] === rings) outer = Math.min(outer, distance(z));
    });
    if (outer <= distance(g.centres[groups[shells - 1]![0]!]!) + 1.0) continue;
    const ids = new Map<string, number>();
    const faces = groups
      .slice(0, shells)
      .flat()
      .map((f) =>
        g.loops[f]!.map((k) => {
          let id = ids.get(k);
          if (id === undefined) ids.set(k, (id = ids.size));
          return id;
        }),
      );
    const pos = new Map<number, C>();
    for (const [k, id] of ids) pos.set(id, g.where.get(k)!);
    const drawing = discDrawing(
      faces,
      faces.map((_, i) => i),
      pos,
      scale,
      ARC_SEGMENTS,
    );
    const size = 2 * drawing.extent * scale;
    return flatBoard({
      mode: `gc${n}`,
      polygons: drawing.polygons,
      adjacency: sharedVertexAdjacency(drawing.cells),
      width: size,
      height: size,
      cornerMask: drawing.cornerMask,
      curved: true,
      regularTiles: true,
    });
  }
  throw new Error("too many shells");
}

/** The disc out to `rings` rings in tiling `op`, and how it covers the
 * surface. Names on the surface are made of darts; `_patch` lists them. Mirrors
 * `_patch`. */
function patch(surface: string, op: HurwitzOp, rings: number): Patch {
  const { p, q } = surfaceOf(surface);
  const { darts: carriedFaces, phi } = cover(surface, rings);
  const m = dartMap(surface);
  const fold = folder(surface);
  const base = hyperbolicTiling(p, q, rings);
  const faceName = (f: number) => `F,${m.face[carriedFaces[f]![0]!]}`;
  if (op === "none") {
    const where = new Map<string, C>();
    for (const [v, z] of base.pos) where.set(String(v), z);
    return {
      loops: base.faces.map((face) => face.map(String)),
      where,
      centres: base.centres,
      cells: base.faces.map((_, f) => fold(faceName(f))),
      key: (k) => fold(`V,${phi.get(Number(k))}`),
    };
  }
  const corner = (f: number, v: number) => carriedFaces[f]![base.faces[f]!.indexOf(v)]!;
  const side = (f: number, u: number, v: number) => {
    const i = base.faces[f]!.indexOf(u);
    return carriedFaces[f]![base.faces[f]![(i + 1) % p] === v ? i : (i + p - 1) % p]!;
  };
  const n = gcOrder(op);
  if (n !== null) {
    const g = gcLoops(p, q, n, rings);
    const names = new Map<string, string>();
    const down = (point: string): string => {
      let name = names.get(point);
      if (name !== undefined) return name;
      const [support, held] = point.split("/");
      const pairs = held!.split(";").map((pair) => pair.split(":").map(Number));
      if (!support) name = faceName(pairs[0]![0]!);
      else {
        const [u, v] = support.split(",").map(Number);
        name = pointName(
          v === undefined ? "GC" : "GS",
          pairs.map(([f, w]) => [v === undefined ? corner(f!, u!) : side(f!, u!, v), w!]),
        );
      }
      names.set(point, name);
      return name;
    };
    return {
      loops: g.loops,
      where: g.where,
      centres: g.centres,
      cells: g.origins.map((o) => fold(down(o))),
      key: (k) => fold(polygonName(k.split("|").map(down))),
    };
  }
  const w = wythoffLoops(p, q, op as WythoffOp, rings);
  const edges = new Map<string, number>();
  base.faces.forEach((face, f) => {
    face.forEach((u, i) => {
      const v = face[(i + 1) % p]!;
      edges.set(`${Math.min(u, v)},${Math.max(u, v)}`, m.edge[carriedFaces[f]![i]!]!);
    });
  });
  const cell = (origin: WythoffOrigin): string => {
    if (origin[0] === "F") return faceName(origin[1]);
    if (origin[0] === "V") return `V,${phi.get(origin[1])}`;
    return `E,${edges.get(`${origin[1]},${origin[2]}`)}`;
  };
  const key = (k: string): string => {
    if (op === "ambo") return `E,${edges.get(k)}`;
    const [f, u, v] = k.split(",").map(Number);
    if (op === "zip") return `S,${side(f!, u!, v!)}`;
    if (op === "expand") return `C,${corner(f!, u!)}`;
    return `SC,${side(f!, v!, u!)},${corner(f!, u!)}`;
  };
  return {
    loops: w.loops,
    where: w.where,
    centres: w.centres,
    cells: w.origins.map((o) => fold(cell(o))),
    key: (k) => fold(key(k)),
  };
}

/** Whether two loops are the same cycle, read from any start and either way
 * round: two copies of a one-sided surface's cell can be mirror images. */
function sameLoop(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const i = b.indexOf(a[0]!);
  if (i < 0) return false;
  const n = b.length;
  return a.every((k, j) => k === b[(i + j) % n]) || a.every((k, j) => k === b[(i - j + n) % n]);
}

/** How many cells the surface has in tiling `op`: F, V and E are its map's,
 * so this is arithmetic, not a build. Mirrors `cell_count`. */
export function cellCount(surface: string, op: HurwitzOp): number {
  const { p, q } = surfaceOf(surface);
  // chi = V - E + F with pF = 2E = qV
  const faces = (surfaceEuler(surface) * 2 * q) / (2 * q - p * q + 2 * p);
  const edges = (p * faces) / 2;
  const vertices = (p * faces) / q;
  const n = gcOrder(op);
  if (n !== null) {
    return q === 3
      ? faces + edges * (n - 1) + (vertices * (n - 1) * (n - 2)) / 2
      : faces + edges * (n - 1) + vertices * (n - 1) ** 2;
  }
  const extra: Record<string, number> = {
    none: 0,
    ambo: vertices,
    zip: vertices,
    expand: vertices + edges,
    bevel: vertices + edges,
  };
  return faces + extra[op]!;
}

const cellsCache = new Map<string, Map<string, string[]>>();

/** The surface's cells in tiling `op`, each as its corners' surface vertex ids
 * in order. Mirrors `hurwitz_cells`. */
export function hurwitzCells(surface: string, op: HurwitzOp): Map<string, string[]> {
  const cacheKey = `${surface},${op}`;
  const hit = cellsCache.get(cacheKey);
  if (hit) return hit;
  if (!HURWITZ_OPS.includes(op)) throw new Error(`unknown tiling ${op}`);
  if (gcOrder(op) !== null && ![3, 4].includes(surfaceOf(surface).q))
    throw new Error(`${surface} has no subdivision`);
  const want = cellCount(surface, op);
  for (let rings = 2; rings <= 12; rings++) {
    const { loops, cells, key } = patch(surface, op, rings);
    const out = new Map<string, string[]>();
    loops.forEach((loop, f) => {
      const corners = loop.map(key);
      const was = out.get(cells[f]!);
      if (was) {
        if (!sameLoop(was, corners)) throw new Error("two copies of a cell disagree");
      } else out.set(cells[f]!, corners);
    });
    if (out.size === want) {
      cellsCache.set(cacheKey, out);
      return out;
    }
    if (out.size > want) throw new Error("the surface has more cells than its map counts");
  }
  throw new Error("the disc never reaches every cell");
}

/** Grow the disc until it holds every face out to the shells the patch keeps:
 * the first to reach every cell or out to `patchReach`, whichever is farther,
 * and `margin` more. Mirrors `_patch_for`. */
function patchFor(
  surface: string,
  op: HurwitzOp,
  margin: number,
): { patch: Patch; groups: number[][]; rings: number } {
  const { p: sides, q } = surfaceOf(surface);
  const target = hurwitzCells(surface, op).size;
  for (let rings = 2; rings <= 12; rings++) {
    const p = patch(surface, op, rings);
    const groups = shellGroups(p.centres);
    const seen = new Set<string>();
    let reach = -1;
    for (let s = 0; s < groups.length; s++) {
      for (const f of groups[s]!) seen.add(p.cells[f]!);
      if (seen.size === target) {
        reach = s + 1;
        break;
      }
    }
    if (reach < 0) continue;
    const far = patchReach(surface, op);
    const near = groups.filter((group) => distance(p.centres[group[0]!]!) <= far).length;
    const keep = Math.max(reach, near) + margin;
    if (groups.length <= keep) continue;
    const base = hyperbolicTiling(sides, q, rings);
    let outer = Infinity;
    base.centres.forEach((z, f) => {
      if (base.ringOf[f] === rings) outer = Math.min(outer, distance(z));
    });
    const cut = distance(p.centres[groups[keep - 1]![0]!]!);
    if (outer > cut + 1.0 && outer > far + 1.0) {
      return { patch: p, groups: groups.slice(0, keep), rings };
    }
  }
  throw new Error("the patch needs too many rings");
}

// -- the pan ------------------------------------------------------------------

/**
 * One step per tile round the central p-gon of the {p,q} disc: the
 * isometry carrying the central tile onto it, as a view-shaped pair (c, rot) --
 * z -> rot (z - c) / (1 - conj(c) z) -- and the symmetry of the surface it
 * covers, carried to the board's cells: for each cell, the cell the step puts
 * where it was (`cells.get(x)` is the cell that stands at x's place once the
 * view has been stepped). See `DiscCover`.
 */
function coverSteps(
  surface: string,
  op: HurwitzOp,
  rings: number,
  nameOf: Map<string, CellId>,
): DiscCover {
  const { p, q } = surfaceOf(surface);
  const t = hyperbolicTiling(p, q, rings);
  const { darts: carriedFaces } = cover(surface, rings);
  const m = dartMap(surface);
  const fold = folder(surface);
  const centre = centralPolygon(p, q);
  const surfaceCells = hurwitzCells(surface, op);
  const steps: DiscCover["steps"][number][] = [];
  const disc = new Map<string, number>();
  t.faces.forEach((face, f) => {
    for (let i = 0; i < p; i++) disc.set(`${face[i]}>${face[(i + 1) % p]}`, f);
  });
  const central = t.faces[0]!;
  for (let k = 0; k < p; k++) {
    // the tile across the central p-gon's edge k, its corners lined up so
    // that the central corner k + 1 lands on the corner the two tiles share
    const a = central[k]!;
    const b = central[(k + 1) % p]!;
    const g = disc.get(`${b}>${a}`)!;
    const neighbour = t.faces[g]!;
    const j = (neighbour.indexOf(b) - (k + 1) + 2 * p) % p;
    const map = isometry(
      centre[0]!,
      centre[1]!,
      t.pos.get(neighbour[j]!)!,
      t.pos.get(neighbour[(j + 1) % p]!)!,
    );
    const back = isometry(
      t.pos.get(neighbour[j]!)!,
      t.pos.get(neighbour[(j + 1) % p]!)!,
      centre[0]!,
      centre[1]!,
    );
    const c = back([0, 0]);
    const w = map([0, 0]);
    // w = rot * (0 - c), so rot = -w / c
    const d = c[0] * c[0] + c[1] * c[1];
    const rot: C = [-(w[0] * c[0] + w[1] * c[1]) / d, -(w[1] * c[0] - w[0] * c[1]) / d];
    // The surface's symmetry that goes with it: dart 0, the central tile's at
    // its corner 0, onto the neighbour's at its corner j. (On a one-sided
    // surface, its cover's -- which the antipodal map commutes with.)
    const step = carried(m, carriedFaces[g]![j]!)!;
    const moved = mover(m, step, step);
    const cells = new Map<CellId, CellId>();
    for (const key of surfaceCells.keys())
      cells.set(nameOf.get(key)!, nameOf.get(fold(moved(key)))!);
    steps.push({ c, rot, cells });
  }
  return { steps, view: coverView(surface) };
}

// -- the board ----------------------------------------------------------------

/**
 * The closed surface `surface` in tiling `op`, drawn as a patch of the
 * Poincaré disc that covers it: the shells out to where every cell has a copy,
 * and `margin` more. Mirrors `hurwitz_board`.
 */
export function hurwitzBoard(
  surface: string,
  op: HurwitzOp,
  margin: number,
  scale = 300,
  arc = ARC_SEGMENTS,
): Board {
  if (margin < 0) throw new Error("margin must not be negative");
  const { p: sides, q } = surfaceOf(surface);
  const shift = viewShift(sides, q);
  const surfaceCells = hurwitzCells(surface, op);
  const { patch: p, groups, rings } = patchFor(surface, op, margin);
  const drawn = groups.flatMap((group) => [...group].sort((a, b) => a - b));
  const ids = new Map<string, number>();
  const faces = drawn.map((f) =>
    p.loops[f]!.map((k) => {
      let id = ids.get(k);
      if (id === undefined) ids.set(k, (id = ids.size));
      return id;
    }),
  );
  const pos = new Map<number, C>();
  for (const [k, id] of ids) pos.set(id, p.where.get(k)!);
  const { polygons, cornerMask, extent, rim } = discDrawing(
    faces,
    faces.map((_, i) => i),
    pos,
    scale,
    (a, b) => edgeSegments(a, b, arc, shift),
  );
  // each cell is named after its copy nearest the centre: the first drawn
  const nameOf = new Map<string, CellId>();
  drawn.forEach((f, face) => {
    if (!nameOf.has(p.cells[f]!)) nameOf.set(p.cells[f]!, cid(face));
  });
  const faceCell = new Map<CellId, CellId>();
  drawn.forEach((f, face) => faceCell.set(cid(face), nameOf.get(p.cells[f]!)!));
  const quotient = new Map<CellId, string[]>();
  for (const [key, corners] of surfaceCells) quotient.set(nameOf.get(key)!, corners);
  const adjacency = sharedVertexAdjacency(quotient);
  const coverSteps_ = coverSteps(surface, op, rings, nameOf);
  // Framed to the circle the view shows (`coverClip`), not to the whole patch:
  // past it nothing is ever drawn, so the board fills its frame as a disc
  // board does. The patch's polygons run on past the frame, hidden. The clip
  // keeps a tile by its centre, so one just inside it reaches out by a tile
  // radius more -- a sliver at the triplet's view, half a heptagon at the
  // quartic's -- and the frame takes that in too.
  const shown = Math.tanh((coverView(surface) + tileRadius(sides, q, op)) / 2);
  const offset = (shown - extent) * scale;
  for (const poly of polygons.values()) {
    for (const p of poly) {
      p[0] += offset;
      p[1] += offset;
    }
  }
  const size = 2 * shown * scale;
  // Faces the pan can never bring into the view: farther from the centre than
  // the view's reach plus the most its centre strays plus a tile. They stay
  // on the board -- every cell has a copy, which the pygame game and the cell
  // names need -- but the renderer builds nothing for them.
  const reach = patchReach(surface, op);
  const unseen = new Set<CellId>();
  drawn.forEach((f, face) => {
    if (distance(p.centres[f]!) > reach) unseen.add(cid(face));
  });
  const board = flatBoard({
    mode: SURFACE_MODES[surface]!,
    polygons,
    adjacency,
    width: size,
    height: size,
    cornerMask,
    curved: true,
    regularTiles: true,
    disc: { cx: shown * scale, cy: shown * scale, radius: scale, rim, cover: coverSteps_ },
    faces: faceCell,
    quotient,
    unseen,
  });
  let measured: BoardSymmetry[] | null = null;
  return Object.defineProperty(board, "symmetries", {
    get: () => (measured ??= coverSymmetries(polygons, faceCell, adjacency)),
  });
}

/** The patch's own point group (the central p-gon's turns and mirrors),
 * measured off the drawing and carried down to the cells through `faces`; what
 * the surface does not carry -- a mirror of a chiral one -- `keepSymmetries`
 * drops. The projective plane's recipe (`antipodalSymmetries`). */
function coverSymmetries(
  polygons: Map<CellId, [number, number][]>,
  faces: Map<CellId, CellId>,
  adjacency: Map<CellId, CellId[]>,
): BoardSymmetry[] {
  // the drawing's own adjacency, by shared (quantized) corners
  const keyed = new Map<CellId, string[]>();
  for (const [face, polygon] of polygons) {
    keyed.set(
      face,
      polygon.map(([x, y]) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`),
    );
  }
  const drawn = planeSymmetries(polygons, sharedVertexAdjacency(keyed));
  const candidates: SymmetryCandidate[] = drawn.map(({ id, cycle }) => ({
    id,
    build: () => {
      const down = new Map<CellId, CellId>();
      for (const cell of adjacency.keys()) down.set(cell, faces.get(cycle.get(cell)!)!);
      return down;
    },
  }));
  return keepSymmetries(adjacency, candidates);
}
