// npx vite-node research/export-polyforms.mts <tiling> <n> [<n>…]
// Writes results/forms-<tiling>.json: the grid as (orbit, i, j) cells and, for
// each n asked, every free polyform — its orientations (one cell list per
// fixed placement, translated so its first cell is at i = j = 0) and whether
// it has a hole.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildGrid } from "./lib/grid";
import { enumerate } from "./lib/polyforms";
import { abstractGrid, coordsOf, eulerCharacteristic, type Cell } from "./lib/abstract";

const RESULTS = fileURLToPath(new URL("results/", import.meta.url));
const [key = "square", ...ns] = process.argv.slice(2);
const sizes = ns.map(Number);
const nMax = Math.max(...sizes);
const g = buildGrid(key, ["square", "triangle", "hexagon"].includes(key) ? nMax + 4 : 2.5 * nMax + 8);
const at = coordsOf(g);
const out: Record<string, unknown> = { grid: abstractGrid(g), forms: {} };
for (const level of enumerate(g, nMax)) {
  if (!sizes.includes(level.n)) continue;
  (out.forms as Record<number, unknown>)[level.n] = level.orientations.map((placements) => ({
    hole: eulerCharacteristic(g, placements[0]!) !== 1,
    orientations: placements.map((cells) => {
      const cs = cells.map(at);
      const [, i0, j0] = cs[0]!;
      return cs.map(([o, i, j]): Cell => [o, i - i0, j - j0]);
    }),
  }));
  console.log(`n=${level.n}: ${level.free} free, ${level.fixed} fixed`);
}
mkdirSync(RESULTS, { recursive: true });
writeFileSync(`${RESULTS}forms-${key}.json`, JSON.stringify(out));
