// npx vite-node ../../research/polyforms/enumerate.mts <tiling> <nMax> [windowSize]
// Counts fixed and free polyforms on a tiling, checking against OEIS where known.
import { buildGrid } from "../../apps/reptiles/src/polyforms/grid";
import { enumerate } from "../../apps/reptiles/src/polyforms/enumerate";

const KNOWN: Record<string, { free: number[]; fixed?: number[]; name: string }> = {
  square: { name: "polyominoes A000105/A001168", free: [1, 1, 2, 5, 12, 35, 108, 369, 1285, 4655], fixed: [1, 2, 6, 19, 63, 216, 760, 2725, 9910, 36446] },
  triangle: { name: "polyiamonds A000577/A001420", free: [1, 1, 1, 3, 4, 12, 24, 66, 160, 448], fixed: [2, 3, 6, 14, 36, 94, 250, 675, 1838, 5053] },
  hexagon: { name: "polyhexes A000228/A001207", free: [1, 1, 3, 7, 22, 82, 333, 1448], fixed: [1, 3, 11, 44, 186, 814, 3652, 16689] },
  deltoidal: { name: "polykites A057786", free: [1, 2, 4, 10, 27, 85, 262, 873, 2917] },
};
const [key = "square", nArg = "8", sizeArg] = process.argv.slice(2);
const nMax = Number(nArg);
const t0 = performance.now();
const g = buildGrid(key, Number(sizeArg ?? (["square", "triangle", "hexagon"].includes(key) ? nMax + 3 : 2.5 * nMax + 8)));
console.log(`${key}: window ${g.cells.length} cells, ${g.reps.length} translation orbits, max depth ${Math.max(...g.depth)}`);
const known = KNOWN[key];
for (const level of enumerate(g, nMax)) {
  const f = known?.free[level.n - 1], x = known?.fixed?.[level.n - 1];
  const check = f === undefined ? "" : level.free === f && (x === undefined || level.fixed === x) ? " ✓" : ` ✗ expected free ${f}${x !== undefined ? ` fixed ${x}` : ""}`;
  console.log(`  n=${level.n}: fixed ${level.fixed}, free ${level.free}${check}  (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
}
if (known) console.log(`  reference: ${known.name}`);
