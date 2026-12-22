// Rhombus tilings by de Bruijn's multigrid: n families of parallel lines, one
// family across each of n directions, a line at every whole step — each
// crossing of two lines a rhombus with its sides along their two directions,
// laid where the counts of lines crossed on the way there say. Five
// directions make Penrose's rhombi; Rep-tiles grows the seven-fold tiling and
// the twelve-fold one, which Hypersweeper has no board for.
//
// Only the counts are read from floats: a crossing has to stand clear of every
// other line, which `offsets` must see to and the builder checks. The corners
// are sums of unit steps, exact in the ring.

import { cyclotomic, type Cyc } from "./cyclotomic";
import type { GrownPatch } from "./grown";

export interface Multigrid {
  /** the ring the tiles are held in, ℤ[ζ`order`] */
  order: number;
  /** direction j is ζ^(j·step) */
  step: number;
  /** how far each family of lines is moved off the middle, in steps between
   * its lines; as many as there are directions */
  offsets: readonly number[];
}

/** Seven directions round the whole turn, every family moved alike and by a
 * whole step in all: seven-fold about the middle, with three rhombi. */
export const SEVENFOLD: Multigrid = { order: 28, step: 4, offsets: Array(7).fill(1 / 7) };

/** Six directions over half a turn: squares, 60° rhombi and 30° ones. The
 * offsets are any that leave no three lines through a point. */
export const TWELVEFOLD: Multigrid = {
  order: 12,
  step: 1,
  offsets: [0.31, 0.17, 0.43, 0.29, 0.11, 0.37],
};

/** How near a whole number a count may come before it is called a tie. */
const TIE = 1e-6;

/** The rhombi of every crossing within `reach` steps of the middle. A tile's
 * kind is its shape: how many steps its sides' directions are apart. */
export function multigridPatch({ order, step, offsets }: Multigrid, reach: number): GrownPatch {
  const ring = cyclotomic(order);
  const sides = offsets.map((_, j) => ring.zeta(j * step));
  const across = sides.map((s) => ring.toXY(s));
  const half = order / (2 * step); // directions in half a turn, maybe not whole
  const cells: Cyc[][] = [];
  const kinds: number[] = [];
  for (let i = 0; i < sides.length; i++) {
    for (let j = i + 1; j < sides.length; j++) {
      const [ax, ay] = across[i]!;
      const [bx, by] = across[j]!;
      const det = ax * by - ay * bx;
      const last = Math.ceil(reach) + 1;
      for (let p = -last; p <= last; p++) {
        for (let q = -last; q <= last; q++) {
          // where line p of family i crosses line q of family j
          const [u, v] = [p - offsets[i]!, q - offsets[j]!];
          const x = (u * by - v * ay) / det;
          const y = (ax * v - bx * u) / det;
          if (Math.hypot(x, y) > reach) continue;
          let at = ring.zero;
          across.forEach(([cx, cy], k) => {
            const count = x * cx + y * cy + offsets[k]!;
            if (k !== i && k !== j && Math.abs(count - Math.round(count)) < TIE)
              throw new Error("three lines of the grid through one point");
            const steps = k === i ? p : k === j ? q : Math.ceil(count);
            at = ring.add(
              at,
              sides[k]!.map((c) => c * steps),
            );
          });
          const [a, b] = [sides[i]!, sides[j]!];
          const corners = [at, ring.add(at, a), ring.add(ring.add(at, a), b), ring.add(at, b)];
          cells.push(det > 0 ? corners : corners.reverse());
          // directions d apart make the rhombus of those half − d apart
          const d = (j - i) % (2 * half);
          kinds.push(Math.round(Math.min(d, Math.abs(half - d), 2 * half - d) * 2));
        }
      }
    }
  }
  return { ring, cells, kinds };
}
