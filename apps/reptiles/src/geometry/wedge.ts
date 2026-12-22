// The wedge spiral, which Hypersweeper has no board for: a bent wedge — a tile
// with two bent sides alike, an eighth of a turn apart — laid eight round a
// point in a wheel, then half the wheel slid one tile's side along a line
// through the middle, which makes two spiral arms of it.
//
// A sector of the wheel is the wedge and its half turn laid by turns in rows,
// each row one wedge longer than the last. Its two sides are the bent side
// repeated, so sectors fit side by side, and a slide of one repeat along the
// cut leaves the two halves fitting as they did.

import { cyclotomic, type Cyc } from "./cyclotomic";
import type { ExactPatch } from "./exact";

const FOLD = 8;
const Z16 = cyclotomic(2 * FOLD);

const plus = (...vs: Cyc[]): Cyc => vs.reduce((a, b) => Z16.add(a, b), Z16.zero);
const times = (a: Cyc, k: number): Cyc => a.map((x) => x * k);

/** The bent side of sector j's near edge: a leg out, one square on to it, and
 * a leg out again. */
const legs = (j: number): Cyc[] => [0, FOLD / 2, 0].map((bend) => Z16.zeta(2 * j + bend));

/** The spiral, `rows` rows of every sector: 8·rows² tiles. */
export function wedgePatch(rows: number): ExactPatch {
  const slide = plus(...legs(0));
  const cells: Cyc[][] = [];
  for (let j = 0; j < FOLD; j++) {
    const [near, far] = [legs(j), legs(j + 1)];
    const [a, b] = [plus(...near), plus(...far)];
    // out along one bent side, across the wide end, and back down the other
    const wedge = [Z16.zero];
    for (const leg of near) wedge.push(plus(wedge.at(-1)!, leg));
    wedge.push(b);
    for (const leg of [far[2]!, far[1]!]) wedge.push(Z16.sub(wedge.at(-1)!, leg));
    const from = j < FOLD / 2 ? slide : Z16.zero;
    for (let i = 0; i < rows; i++) {
      for (let k = 0; i + k < rows; k++) {
        const at = plus(from, times(a, i), times(b, k));
        cells.push(wedge.map((v) => Z16.add(at, v)));
        // the half-turned wedge between this one and its neighbours
        const over = plus(at, a, b);
        if (i + k < rows - 1) cells.push(wedge.map((v) => Z16.sub(over, v)));
      }
    }
  }
  return { ring: Z16, cells };
}
