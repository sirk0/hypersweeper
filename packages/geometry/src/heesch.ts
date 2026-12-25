// The Heesch boards: a tile that cannot tile the plane, and the rings of its
// copies that go round it before they get stuck. Line-for-line port of
// minesweeper/boards/heesch.py; see that file for the fuller commentary.
//
// The tile is a pair of regular hexagons sharing an edge, five of whose ten
// outer edges bend out to a bump, four in to the notch a bump fits, and one
// neither. One bump too many, so it tiles nothing; yet four full rings of
// copies close round it, 78 in all.
//
// Exact in the Eisenstein integers: a point a + b·ω (ω a 60° turn) is the pair
// [a, b]. A hexagon's side is three units, which puts the bump's tip — the centre of
// the equilateral triangle on the edge — on the lattice too, and a bump and the
// notch it fills are the same point.

import { exactBoard } from "./aperiodic";
import { cid, type Board, type CellId, type Vertex } from "./core";

type EPoint = readonly [number, number];
/** A copy of the tile: mirrored, sixth-turns, and the hexagon-lattice cell its
 * first hexagon lands on. */
type Copy = readonly [number, number, number, number];

const ROOT3 = Math.sqrt(3);

/** The tile's outer edges, counterclockwise: which hexagon, which of its six
 * sides, and what the side carries — 1 a bump, -1 a notch, 0 neither. */
// prettier-ignore
const TILE_EDGES: readonly (readonly [number, number, number])[] = [
  [0, 1, 1], [0, 2, 1], [0, 3, 1], [0, 4, -1], [0, 5, -1],
  [1, 4, -1], [1, 5, -1], [1, 0, 0], [1, 1, 1], [1, 2, 1],
];

/** The patch, ring by ring from the middle tile out. */
// prettier-ignore
const RINGS: readonly (readonly Copy[])[] = [
  [
    [0, 0, 0, 0],
  ],
  [
    [1, 3, 0, -1], [1, 3, 1, -1], [1, 4, 2, -1], [0, 3, 3, 0], [1, 1, 1, 1],
    [1, 2, 0, 1], [1, 3, -1, 0],
  ],
  [
    [0, 1, -1, -3], [0, 1, 0, -4], [0, 1, 1, -4], [1, 4, 2, -3], [1, 4, 2, -2],
    [0, 2, 5, -4], [1, 5, 4, -2], [1, 5, 3, -1], [1, 0, 4, 0], [1, 0, 3, 1],
    [1, 0, 2, 1], [1, 1, 1, 2], [0, 5, -2, 4], [1, 2, -1, 2], [0, 0, -3, 1],
    [1, 3, -2, 0],
  ],
  [
    [0, 1, -2, -3], [1, 4, -1, -4], [1, 4, 1, -5], [1, 4, 2, -5], [1, 4, 2, -4],
    [0, 2, 5, -6], [0, 2, 5, -5], [1, 5, 6, -5], [1, 5, 6, -4], [1, 5, 5, -3],
    [0, 3, 7, -2], [0, 3, 6, -1], [1, 0, 5, 0], [0, 4, 4, 3], [0, 4, 3, 4],
    [0, 4, 2, 4], [1, 1, 1, 3], [0, 5, -2, 5], [1, 2, -3, 5], [1, 2, -2, 3],
    [1, 2, -3, 4], [0, 0, -4, 2], [1, 3, -4, 1], [1, 3, -3, 0],
  ],
  [
    [0, 1, -5, -1], [0, 1, -4, -2], [0, 1, -3, -3], [1, 4, -2, -4], [0, 2, 1, -7],
    [0, 2, 2, -7], [0, 2, 4, -8], [0, 2, 5, -8], [0, 2, 5, -7], [1, 5, 6, -7],
    [1, 5, 6, -6], [0, 3, 9, -6], [0, 3, 9, -5], [0, 3, 9, -4], [0, 3, 8, -3],
    [1, 0, 8, -2], [1, 0, 7, -1], [1, 0, 6, 0], [0, 4, 5, 3], [1, 1, 4, 4],
    [1, 1, 2, 5], [1, 1, 1, 4], [1, 1, 1, 5], [0, 5, -2, 6], [1, 2, -3, 6],
    [0, 0, -6, 6], [0, 0, -6, 5], [0, 0, -6, 4], [0, 0, -5, 3], [1, 3, -5, 2],
  ],
];

/** Rotate by k·60° about the origin. */
function turn([a, b]: EPoint, k: number): EPoint {
  for (let i = k % 6; i > 0; i--) [a, b] = [-b, a + b];
  return [a, b];
}

/** The centre of hexagon (x, y): the lattice on 3 + 3ω and its 60° turn. */
function hexagon(x: number, y: number): EPoint {
  return [3 * x - 3 * y, 3 * x + 6 * y];
}

const add = (p: EPoint, q: EPoint): EPoint => [p[0] + q[0], p[1] + q[1]];

/** The tile's corners, counterclockwise, bumps and notches included. */
function tileOutline(): EPoint[] {
  const points: EPoint[] = [];
  for (const [which, side, mark] of TILE_EDGES) {
    points.push(add(hexagon(which, 0), turn([3, 0], side)));
    // the edge bends to a point over its middle: the centre of the equilateral
    // triangle on it, outside for a bump and inside for a notch
    if (mark) points.push(add(hexagon(which, 0), turn(mark > 0 ? [2, 2] : [1, 1], side)));
  }
  return points;
}

/** An Eisenstein integer in the plane, turned 30° clockwise so the middle tile
 * lies level. */
function eToXy([a, b]: EPoint): Vertex {
  return [((a + b) * ROOT3) / 2, (b - a) / 2];
}

/**
 * The notched hexagon pair in its first `rings` full rings: 8, 24, 48 or 78
 * cells. `scale` is pixels per lattice unit, a third of a hexagon's side.
 */
export function heeschPairBoard(rings: number, scale = 10): Board {
  if (rings < 1 || rings >= RINGS.length) {
    throw new Error(`the tile has 1 to ${RINGS.length - 1} rings, not ${rings}`);
  }
  const outline = tileOutline();
  const rows: { id: CellId; ids: EPoint[]; twice: EPoint }[] = [];
  RINGS.slice(0, rings + 1).forEach((copies, ring) => {
    copies.forEach(([mirrored, turns, x, y], n) => {
      // mirrored across the line at 60°, then turned
      const put = (p: EPoint): EPoint => turn(mirrored ? [-p[0], p[0] + p[1]] : p, turns);
      const centre = hexagon(x, y);
      const ids = outline.map((p) => add(centre, put(p)));
      if (mirrored) ids.reverse();
      const twice = add(add(centre, centre), put(hexagon(1, 0)));
      rows.push({ id: cid(ring, n), ids, twice });
    });
  });
  const board = exactBoard("heeschpair", rows, (p) => eToXy(p as unknown as EPoint), scale);
  // The bumps pull a corner mean off the tile's middle, so its number is
  // centred there by hand: on the edge the two hexagons share.
  const xy = rows.flatMap((row) => row.ids.map(eToXy));
  const minX = Math.min(...xy.map((p) => p[0]));
  const minY = Math.min(...xy.map((p) => p[1]));
  board.glyphAnchor = new Map(
    rows.map(({ id, twice }) => {
      const [x, y] = eToXy(twice);
      return [id, [(x / 2 - minX) * scale, (y / 2 - minY) * scale] as Vertex];
    }),
  );
  return board;
}
