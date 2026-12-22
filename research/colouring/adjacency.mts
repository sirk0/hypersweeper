// Which tiles of an aperiodic patch share an edge, for smallest.py.
//   npx vite-node ../../research/colouring/adjacency.mts hat
// → results/adjacency-<key>.json (gitignored)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { patchFrames } from "../../apps/reptiles/src/levels";
import { meetings, refine } from "../../apps/reptiles/src/patchMarks";

const RESULTS = fileURLToPath(new URL("results/", import.meta.url));
for (const key of process.argv.slice(2)) {
  const refined = refine(patchFrames(key));
  const edges = new Map<string, [number, number]>();
  for (const { a, b } of meetings(refined)) {
    if (a.cell === b.cell) continue;
    const e: [number, number] = a.cell < b.cell ? [a.cell, b.cell] : [b.cell, a.cell];
    edges.set(e.join(), e);
  }
  writeFileSync(`${RESULTS}adjacency-${key}.json`, JSON.stringify({ key, tiles: refined.cells.length, edges: [...edges.values()] }));
  console.log(`${key}: ${refined.cells.length} tiles, ${edges.size} adjacencies`);
}
