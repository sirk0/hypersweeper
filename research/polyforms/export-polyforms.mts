// npx vite-node ../../research/polyforms/export-polyforms.mts <tiling> <n> [<n>…]
// Writes results/forms-<tiling>.json: the grid as (orbit, i, j) cells and, for
// each n asked, every free polyform — its orientations (one cell list per
// fixed placement, in a normal form: see below) and whether
// it has a hole.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildGrid } from "../../apps/reptiles/src/polyforms/grid";
import { enumerate } from "../../apps/reptiles/src/polyforms/enumerate";
import { abstractGrid, coordsOf, eulerCharacteristic, type Cell } from "../../apps/reptiles/src/polyforms/lattice";

const RESULTS = fileURLToPath(new URL("results/", import.meta.url));
const [key = "square", ...ns] = process.argv.slice(2);
const sizes = ns.map(Number);
const nMax = Math.max(...sizes);
const g = buildGrid(key, ["square", "triangle", "hexagon"].includes(key) ? nMax + 4 : 2.5 * nMax + 8);
const at = coordsOf(g);
const out: Record<string, unknown> = { grid: abstractGrid(g), forms: {} };
// Every orientation in one normal form (cells sorted, the least at i = j = 0),
// orientations sorted, forms sorted by their first: so a form's index, like
// its cells, depends on the tiling alone, not on the window or the sizes asked.
const cmp = (a: Cell, b: Cell) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0];
const normal = (cs: Cell[]): Cell[] => {
  const sorted = [...cs].sort(cmp);
  const [, i0, j0] = sorted[0]!;
  return sorted.map(([o, i, j]): Cell => [o, i - i0, j - j0]);
};
const byText = <T>(a: T, b: T) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
for (const level of enumerate(g, nMax)) {
  if (!sizes.includes(level.n)) continue;
  (out.forms as Record<number, unknown>)[level.n] = level.orientations
    .map((placements) => ({
      hole: eulerCharacteristic(g, placements[0]!) !== 1,
      orientations: placements.map((cells) => normal(cells.map(at))).sort(byText),
    }))
    .sort((a, b) => byText(a.orientations[0], b.orientations[0]));
  console.log(`n=${level.n}: ${level.free} free, ${level.fixed} fixed`);
}
mkdirSync(RESULTS, { recursive: true });
writeFileSync(`${RESULTS}forms-${key}.json`, JSON.stringify(out));
