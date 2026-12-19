// npx vite-node ../../research/polyforms/sweep.mts <nMax> [family…]
// Free and fixed polyform counts on every tiling of the given families,
// written to research/polyforms/results/polyform-counts.json (merged with what is there).
import { fileURLToPath as toPath } from "node:url";
const RESULTS = toPath(new URL("results/", import.meta.url));
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { ARCH_TILINGS } from "@tiling/geometry";
import { buildGrid } from "../../apps/reptiles/src/polyforms/grid";
import { enumerate } from "../../apps/reptiles/src/polyforms/enumerate";

const [nArg = "6", ...families] = process.argv.slice(2);
const nMax = Number(nArg);
const fams = families.length ? families : ["dual", "2-isohedral"];
const out = `${RESULTS}polyform-counts.json`;
mkdirSync(RESULTS, { recursive: true });
const all: Record<string, unknown> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
for (const t of ARCH_TILINGS.filter((t) => fams.includes(t.family))) {
  const t0 = performance.now();
  try {
    const g = buildGrid(t.key, 2.5 * nMax + 8);
    const free: number[] = [], fixed: number[] = [];
    for (const l of enumerate(g, nMax)) { free.push(l.free); fixed.push(l.fixed); }
    all[t.key] = { label: t.label, family: t.family, orbits: g.reps.length, free, fixed };
    console.log(`${t.key.padEnd(24)} ${t.family.padEnd(12)} orbits ${g.reps.length}  free ${free.join(",")}  (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    console.log(`${t.key.padEnd(24)} FAILED: ${(e as Error).message}`);
  }
  writeFileSync(out, JSON.stringify(all, null, 1));
}
