// Phase 0: shrink a hat patch to a minimal non-3-colourable set of tiles.
import { fileURLToPath as toPath } from "node:url";
const RESULTS = toPath(new URL("results/", import.meta.url));
import { writeFileSync } from "node:fs";
import { patchFrames } from "../../apps/reptiles/src/levels";
import { refine, meetings } from "../../apps/reptiles/src/patchMarks";

const key = process.argv[2] ?? "hat";
const t0 = performance.now();
const refined = refine(patchFrames(key));
console.log(`patch built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
const n = refined.cells.length;
const adj = Array.from({ length: n }, () => new Set<number>());
for (const { a, b } of meetings(refined)) if (a.cell !== b.cell) { adj[a.cell]!.add(b.cell); adj[b.cell]!.add(a.cell); }

let nodesVisited = 0;
function colourable(vs: Set<number>, k = 3): boolean {
  nodesVisited = 0;
  const col = new Map<number, number>();
  const list = [...vs];
  const go = (left: number): boolean => {
    if (++nodesVisited > 5e7) throw new Error("budget");
    if (!left) return true;
    let pick = -1, best = -1;
    for (const v of list) {
      if (col.has(v)) continue;
      let sat = 0; const seen = new Set<number>(); let deg = 0;
      for (const u of adj[v]!) if (vs.has(u)) { deg++; const c = col.get(u); if (c !== undefined && !seen.has(c)) { seen.add(c); sat++; } }
      if (sat === k) return false;
      const s = sat * 1000 + deg;
      if (s > best) [best, pick] = [s, v];
    }
    const used = new Set<number>(); for (const u of adj[pick]!) if (vs.has(u) && col.has(u)) used.add(col.get(u)!);
    for (let c = 0; c < k; c++) { if (used.has(c)) continue; if (col.size === 0 && c > 0) break; col.set(pick, c); if (go(left - 1)) return true; }
    col.delete(pick); return false;
  };
  return go(list.length);
}

// grow a ball from the most central cell until not 3-colourable
const centre = (() => { // a cell of maximum eccentricity-minimising: BFS from 0 to approx
  const dist = (s: number) => { const d = new Map([[s, 0]]); const q = [s]; for (let i = 0; i < q.length; i++) for (const w of adj[q[i]!]!) if (!d.has(w)) { d.set(w, d.get(q[i]!)! + 1); q.push(w); } return d; };
  const d0 = dist(0); let far = 0; for (const [v, x] of d0) if (x > d0.get(far)!) far = v;
  const d1 = dist(far); let far2 = far; for (const [v, x] of d1) if (x > d1.get(far2)!) far2 = v;
  const d2 = dist(far2); let best = 0, bs = Infinity; for (let v = 0; v < n; v++) { const s = Math.abs(d1.get(v)! - d2.get(v)!) + d1.get(v)! + d2.get(v)!; if (s < bs) [bs, best] = [s, v]; }
  return best;
})();
console.log(`${key}: ${n} tiles`);
let ball = new Set([centre]);
for (let r = 1; r < 40; r++) {
  for (const v of [...ball]) for (const w of adj[v]!) ball.add(w);
  const ok = colourable(ball);
  console.log(`  radius ${r}: ${ball.size} tiles, 3-colourable ${ok}`);
  if (!ok) break;
}
if (colourable(ball)) process.exit(0);
// delete tiles one at a time while it stays non-3-colourable: a 4-critical subgraph
console.log("shrinking");
let set = new Set(ball);
for (const v of [...set]) { set.delete(v); const t = performance.now(); const ok = colourable(set); if (ok) set.add(v); }
// confirm minimality
for (const v of [...set]) { set.delete(v); if (!colourable(set)) throw new Error("not minimal"); set.add(v); }
const edges = [...set].flatMap((v) => [...adj[v]!].filter((u) => u > v && set.has(u)).map((u) => [v, u]));
console.log(`4-critical: ${set.size} tiles, ${edges.length} adjacencies; degrees ${[...set].map((v) => [...adj[v]!].filter((u) => set.has(u)).length).sort().join(",")}`);
console.log(`kinds/mirrored: ${[...set].map((v) => refined.cells[v]!.kind).join(",")}`);
writeFileSync(`${RESULTS}critical-${key}.json`, JSON.stringify({ key, cells: [...set], edges }));
