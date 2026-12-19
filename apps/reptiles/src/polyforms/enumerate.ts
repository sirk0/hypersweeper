// Polyforms on a Grid: every connected set of n cells, counted fixed (up to the
// tiling's translations) and free (up to congruence, exact `congruenceKey`).
// Grown a cell at a time from one cell of each translation orbit. A placement
// is stored canonically: of its translates that carry one of its cells onto
// that cell's orbit representative, the one with the least key.
import { congruenceKey } from "../geometry/congruent";
import { moved, translationBetween, type Grid } from "./grid";

export interface Level {
  n: number;
  fixed: number;
  free: number;
  /** one placement (cell indices) per free polyform */
  forms: number[][];
  /** for each free polyform, every fixed placement of it (one per
   * translation class): its orientations on the grid */
  orientations: number[][][];
}

const keyOf = (cells: number[]): string => [...cells].sort((a, b) => a - b).join(",");

function canonical(g: Grid, cells: number[]): number[] {
  let best: number[] | undefined;
  let bestKey = "";
  for (const c of cells) {
    const rep = g.reps[g.orbit[c]!]!;
    const t = translationBetween(g, c, rep);
    const shifted = cells.map((x) => moved(g, x, t));
    if (shifted.some((x) => x < 0)) throw new Error("window too small for this size");
    const k = keyOf(shifted);
    if (best === undefined || k < bestKey) [best, bestKey] = [shifted, k];
  }
  return best!;
}

export function* enumerate(g: Grid, nMax: number): Generator<Level> {
  let layer = new Map<string, number[]>();
  for (const rep of g.reps) layer.set(keyOf([rep]), [rep]);
  for (let n = 1; ; n++) {
    const free = new Map<string, number[][]>();
    for (const cells of layer.values()) {
      const k = congruenceKey(
        g.ring,
        cells.map((c) => g.cells[c]!),
      );
      free.set(k, [...(free.get(k) ?? []), cells]);
    }
    const orientations = [...free.values()];
    yield {
      n,
      fixed: layer.size,
      free: free.size,
      forms: orientations.map((o) => o[0]!),
      orientations,
    };
    if (n === nMax) return;
    const next = new Map<string, number[]>();
    for (const cells of layer.values()) {
      const have = new Set(cells);
      const tried = new Set<number>();
      for (const c of cells)
        for (const w of g.adj[c]!) {
          if (have.has(w) || tried.has(w)) continue;
          tried.add(w);
          if (g.depth[w]! < 1) throw new Error(`window too small at n=${n + 1}`);
          const grown = canonical(g, [...cells, w]);
          const k = keyOf(grown);
          if (!next.has(k)) next.set(k, grown);
        }
    }
    layer = next;
  }
}
