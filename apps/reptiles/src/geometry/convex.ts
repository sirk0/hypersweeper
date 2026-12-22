// Convex tilings Hypersweeper has no board for: two more of the fifteen types
// of convex pentagon that tile the plane, one hexagon of each of the three
// types that do (Reinhardt, 1918), and regular pentagons with the thin rhombi
// that fill the gaps they leave.
//
// Each is written down exactly, as the tiles of one period — a tile turned,
// maybe mirrored, and moved — and the two translations that repeat them. A
// tile with sides or corners free to vary is one whose corners are whole steps
// of a ring's ζ, so its tray turns by steps.
//
// `tests/unit/convex.test.ts` holds each to its type's conditions and shows
// that its period's tiles fill the period.

import { cyclotomic, type Cyc, type Ring } from "./cyclotomic";

/** A tile of the period: which of `tiles`, turned by ζ^turn — mirrored across
 * the real axis first, if `flip` — then moved. */
interface Placed {
  tile: number;
  turn: number;
  flip: boolean;
  move: Cyc;
}

export interface ConvexTiling {
  key: string;
  name: string;
  ring: Ring;
  /** each different tile, counter-clockwise from a corner at 0 */
  tiles: Cyc[][];
  period: Placed[];
  lattice: [Cyc, Cyc];
  family: "pentagonal" | "hexagonal";
  /** the board: every tile whole in a square of side `box` about `centre` */
  box: number;
  centre: [number, number];
}

/** What a tiling's builder leaves to `CONVEX_TILINGS`. */
type Window = "family" | "box" | "centre";

const Z12 = cyclotomic(12);
const Z16 = cyclotomic(16);
const Z20 = cyclotomic(20);

const times = (a: Cyc, k: number): Cyc => a.map((x) => x * k);

/** 2cos(2πk/n), a real length of the ring. */
const chord = (ring: Ring, k: number): Cyc => ring.add(ring.zeta(k), ring.zeta(-k));

/** The polygon whose sides, from 0, are these lengths in these directions
 * (powers of ζ). */
function walk(ring: Ring, sides: [length: Cyc, direction: number][]): Cyc[] {
  const verts: Cyc[] = [];
  let at = ring.zero;
  for (const [length, direction] of sides) {
    verts.push(at);
    at = ring.add(at, ring.mul(length, ring.zeta(direction)));
  }
  if (!ring.isZero(at)) throw new Error("a tile's sides do not close");
  return verts;
}

const placed = (turn: number, flip: boolean, move: Cyc, tile = 0): Placed => ({
  tile,
  turn,
  flip,
  move,
});

/** Type 3: a regular hexagon cut in three from its middle, to the middles of
 * every other side. Its corners are 120°, 90°, 120°, 120° and 90°. */
function pentagon3(): Omit<ConvexTiling, Window> {
  const ring = Z12;
  const root3 = chord(ring, 1);
  const tile = walk(ring, [
    [root3, 0],
    [ring.one, 3],
    [times(ring.one, 2), 5],
    [ring.one, 7],
    [root3, 10],
  ]);
  return {
    key: "pentagon3",
    name: "Type 3 (1918)",
    ring,
    tiles: [tile],
    period: [0, 4, 8].map((turn) => placed(turn, false, ring.zero)),
    lattice: [times(root3, 2), ring.mul(times(root3, 2), ring.zeta(2))],
  };
}

/** Type 7 (Kershner, 1968): B + 2E = 2C + D = 360° and four equal sides, here
 * with corners of 112½°, 90°, 135°, 135° and 67½° — whole steps of 22½° — and
 * a long side of 2cos 22½°. The tile lies eight ways in a period, four of them
 * mirrored. (It also tiles in plain rows, as a type 1; the board is a window
 * onto the type 7 tiling, where only three kinds of corner come up.) */
function pentagon7(): Omit<ConvexTiling, Window> {
  const ring = Z16;
  const tile = walk(ring, [
    [chord(ring, 1), 0],
    [ring.one, 3],
    [ring.one, 7],
    [ring.one, 9],
    [ring.one, 11],
  ]);
  const period: [turn: number, move: Cyc][] = [
    [8, [0, 0, 0, 1, 0, 0, 0, 0]],
    [2, [0, -1, 0, -1, 0, -1, 0, 0]],
    [0, [0, 0, 0, 0, 0, 0, 0, 0]],
    [10, [0, 1, 0, 2, 0, 1, 0, 0]],
  ];
  const mirrored: [turn: number, move: Cyc][] = [
    [0, [0, 0, 0, 0, 0, 0, 0, 0]],
    [8, [0, 0, 0, 1, 0, 0, 0, 0]],
    [2, [0, -1, 0, -1, 0, -1, 0, 0]],
    [10, [0, 1, 0, 0, 0, -1, 0, -2]],
  ];
  return {
    key: "pentagon7",
    name: "Type 7 (1968)",
    ring,
    tiles: [tile],
    period: [
      ...period.map(([turn, move]) => placed(turn, false, move)),
      ...mirrored.map(([turn, move]) => placed(turn, true, move)),
    ],
    lattice: [
      [0, 2, 0, 1, 0, 0, 0, -1],
      [0, 0, 0, 2, 0, 2, 0, 2],
    ],
  };
}

/** Regular pentagons in pairs, a half turn apart across a side, and the 36°
 * rhombi between them, in rows. (Dürer drew the two together in 1525.) */
function pentagonRhombi(): Omit<ConvexTiling, Window> {
  const ring = Z20;
  const pentagon = walk(
    ring,
    [0, 4, 8, 12, 16].map((k): [Cyc, number] => [ring.one, k]),
  );
  const rhombus = walk(
    ring,
    [0, 2, 10, 12].map((k): [Cyc, number] => [ring.one, k]),
  );
  return {
    key: "pentagonrhombi",
    name: "Pentagons and rhombi",
    ring,
    tiles: [pentagon, rhombus],
    period: [
      placed(0, false, ring.zero),
      placed(10, false, ring.one),
      // on the first pentagon's second side, from its far end
      placed(14, false, pentagon[2]!, 1),
    ],
    lattice: [
      [-1, 0, 0, 0, -1, 0, 1, 0],
      [0, 0, -1, 0, -1, 0, -1, 0],
    ],
  };
}

/** Type 1: two sides parallel and equal, and nothing else asked of it. Rows
 * joined along those sides, each row the next one a half turn round. */
function hexagon1(): Omit<ConvexTiling, Window> {
  const ring = Z12;
  const two = times(ring.one, 2);
  const tile = walk(ring, [
    [two, 0],
    [two, 2],
    [two, 4],
    [two, 6],
    [chord(ring, 1), 7],
    [times(ring.one, 3), 10],
  ]);
  /** the half turn about side i's middle takes 0 here */
  const over = (i: number): Cyc => ring.add(tile[i]!, tile[(i + 1) % 6]!);
  return {
    key: "hexagon1",
    name: "Hexagon type 1",
    ring,
    tiles: [tile],
    period: [placed(0, false, ring.zero), placed(6, false, over(1))],
    lattice: [tile[4]!, ring.sub(over(4), over(1))],
  };
}

/** Type 2: A + B + D = 360° and two pairs of equal sides. Four ways to lie in
 * a period, two of them mirrored. */
function hexagon2(): Omit<ConvexTiling, Window> {
  const ring = Z12;
  const root3 = chord(ring, 1);
  const long = ring.add(ring.one, root3);
  const tile = walk(ring, [
    [times(root3, 2), 0],
    [long, 3],
    [times(ring.one, 2), 5],
    [long, 6],
    [long, 8],
    [long, 11],
  ]);
  return {
    key: "hexagon2",
    name: "Hexagon type 2",
    ring,
    tiles: [tile],
    period: [
      placed(0, false, ring.zero),
      placed(6, false, [0, 4, 0, -2]),
      placed(5, true, [0, -2, -2, 0]),
      placed(11, true, [-6, 0, 4, 2]),
    ],
    lattice: [
      [2, -2, -4, -2],
      [-6, -6, 2, 4],
    ],
  };
}

/** Type 3: a triangle — here a 30-60-90 one — with a 120° corner raised on
 * each side. Three meet at every such corner, each a third of a turn on. */
function hexagon3(): Omit<ConvexTiling, Window> {
  const ring = Z12;
  const root3 = chord(ring, 1);
  // the triangle grown √3 times, so the raised corners are in the ring
  const triangle = [ring.zero, times(ring.one, 3), ring.mul(root3, ring.zeta(3))];
  const raised = triangle.map((a, i) => {
    const b = ring.sub(triangle[(i + 1) % 3]!, a);
    // b turned back 30° and shrunk √3 times
    const third = ring.mul(ring.mul(b, ring.zeta(-1)), root3).map((x) => x / 3);
    return ring.add(a, third);
  });
  const tile = triangle.flatMap((v, i) => [v, raised[i]!]);
  /** a third of a turn about one raised corner, undone about another */
  const slide = (i: number): Cyc =>
    ring.mul(ring.sub(raised[0]!, raised[i]!), ring.sub(ring.one, ring.zeta(-4)));
  return {
    key: "hexagon3",
    name: "Hexagon type 3",
    ring,
    tiles: [tile],
    period: [0, 4, 8].map((turn) =>
      placed(turn, false, ring.sub(raised[0]!, ring.mul(raised[0]!, ring.zeta(turn)))),
    ),
    lattice: [slide(1), slide(2)],
  };
}

/** The tilings, and each one's window: the squarest and most solid of one
 * outline near two or three dozen tiles, found by scanning sizes and centres. */
export const CONVEX_TILINGS: ConvexTiling[] = [
  { ...pentagon3(), family: "pentagonal", box: 12.2, centre: [1.155, 1] },
  { ...pentagon7(), family: "pentagonal", box: 9.45, centre: [2.013, 2.576] },
  { ...pentagonRhombi(), family: "pentagonal", box: 6.75, centre: [-0.27, -0.83] },
  { ...hexagon1(), family: "hexagonal", box: 22.3, centre: [0, 1.732] },
  { ...hexagon2(), family: "hexagonal", box: 25.7, centre: [-7.663, -1.411] },
  { ...hexagon3(), family: "hexagonal", box: 16.3, centre: [1.25, -1.588] },
];

/** Every tile whole in a square about the board's centre: the board, or with
 * `scale` over 1 a wider patch round it, in the same coordinates. */
export function convexWindow(key: string, scale = 1): { ring: Ring; cells: Cyc[][] } {
  const tiling = CONVEX_TILINGS.find((t) => t.key === key);
  if (!tiling) throw new Error(`no convex tiling ${key}`);
  return cutConvex(tiling, scale * tiling.box, tiling.centre);
}

function cutConvex(
  { ring, tiles, period, lattice }: ConvexTiling,
  box: number,
  [cx, cy]: [number, number],
): { ring: Ring; cells: Cyc[][] } {
  const half = box / 2 + 1e-6;
  const own = period.map(({ tile, turn, flip, move }) => {
    const verts = tiles[tile]!.map((v) =>
      ring.add(ring.mul(flip ? ring.conj(v) : v, ring.zeta(turn)), move),
    );
    return flip ? verts.reverse() : verts;
  });
  const [[ax, ay], [bx, by]] = lattice.map((v) => ring.toXY(v)) as [
    [number, number],
    [number, number],
  ];
  const det = ax * by - ay * bx;
  const cells: Cyc[][] = [];
  for (const cell of own) {
    // the cell's first corner must land in the square: which steps can
    const [x0, y0] = ring.toXY(cell[0]!);
    const [dx, dy] = [cx - x0, cy - y0];
    const i0 = (dx * by - dy * bx) / det;
    const j0 = (ax * dy - ay * dx) / det;
    const di = (half * (Math.abs(by) + Math.abs(bx))) / Math.abs(det);
    const dj = (half * (Math.abs(ax) + Math.abs(ay))) / Math.abs(det);
    for (let i = Math.ceil(i0 - di); i <= i0 + di; i++) {
      for (let j = Math.ceil(j0 - dj); j <= j0 + dj; j++) {
        const step = ring.add(times(lattice[0], i), times(lattice[1], j));
        const moved = cell.map((v) => ring.add(v, step));
        const whole = moved.every((v) => {
          const [x, y] = ring.toXY(v);
          return Math.abs(x - cx) <= half && Math.abs(y - cy) <= half;
        });
        if (whole) cells.push(moved);
      }
    }
  }
  return { ring, cells };
}
