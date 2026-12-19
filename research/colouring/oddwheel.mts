// Phase 0: why do the hat/Spectre windows need four colours?
// For each tile, if the graph of its neighbours is not bipartite, the tile and
// an odd cycle among its neighbours already need four colours.
import { patchFrames } from "../../apps/reptiles/src/levels";
import { refine, meetings } from "../../apps/reptiles/src/patchMarks";

const keys = process.argv.slice(2);
for (const key of keys) {
  const refined = refine(patchFrames(key));
  const n = refined.cells.length;
  const adj = Array.from({ length: n }, () => new Set<number>());
  for (const { a, b } of meetings(refined)) if (a.cell !== b.cell) { adj[a.cell]!.add(b.cell); adj[b.cell]!.add(a.cell); }
  let wheels = 0;
  const degs = new Map<number, number>();
  let example = "";
  for (let v = 0; v < n; v++) {
    const N = [...adj[v]!];
    degs.set(N.length, (degs.get(N.length) ?? 0) + 1);
    // bipartite test on N(v)
    const side = new Map<number, number>();
    let odd = false;
    for (const s of N) {
      if (side.has(s)) continue;
      side.set(s, 0);
      const q = [s];
      while (q.length && !odd) {
        const u = q.pop()!;
        for (const w of adj[u]!) {
          if (!adj[v]!.has(w)) continue;
          if (!side.has(w)) { side.set(w, 1 - side.get(u)!); q.push(w); }
          else if (side.get(w) === side.get(u)) odd = true;
        }
      }
    }
    if (odd) { wheels++; if (!example) example = `cell ${v} kind ${refined.cells[v]!.kind} with ${N.length} neighbours`; }
  }
  console.log(`${key}: ${n} tiles, ${wheels} with non-bipartite neighbourhood (odd wheel)${example ? "; e.g. " + example : ""}; degrees ${[...degs].sort((a,b)=>a[0]-b[0]).map(([d,c])=>`${d}:${c}`).join(" ")}`);
}
