// Independent check of a critical patch: adjacency recomputed from the raw
// tile outlines (shared boundary of positive length), an exhaustive 3-colouring
// search with no heuristics, and an SVG drawing with a 4-colouring.
import { fileURLToPath as toPath } from "node:url";
const RESULTS = toPath(new URL("results/", import.meta.url));
import { readFileSync, writeFileSync } from "node:fs";
import { patchFrames } from "../../apps/reptiles/src/levels";

const key = process.argv[2] ?? "hat";
const { cells } = JSON.parse(readFileSync(`${RESULTS}critical-${key}.json`, "utf8")) as { cells: number[] };
const patch = patchFrames(key);
const ring = patch.ring;
const polys = cells.map((c) => patch.cells[c]!.pieces[0]!.map((v) => ring.toXY(v)));
type P = [number, number];
const eps = 1e-7;
// length of overlap between segment a-b and c-d when collinear
function overlap(a: P, b: P, c: P, d: P): number {
  const cross = (o: P, p: P, q: P) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  if (Math.abs(cross(a, b, c)) > eps || Math.abs(cross(a, b, d)) > eps) return 0;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = (p: P) => ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / L;
  const [s0, s1] = [t(c), t(d)].sort((x, y) => x - y);
  return Math.max(0, Math.min(L, s1!) - Math.max(0, s0!));
}
const n = polys.length;
const adj: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false));
let edges = 0;
for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
  let len = 0;
  const A = polys[i]!, B = polys[j]!;
  for (let p = 0; p < A.length; p++) for (let q = 0; q < B.length; q++)
    len += overlap(A[p]!, A[(p + 1) % A.length]!, B[q]!, B[(q + 1) % B.length]!);
  if (len > 1e-6) { adj[i]![j] = adj[j]![i] = true; edges++; }
}
// plain exhaustive search, vertex 0 fixed to colour 0
function colour(k: number): number[] | null {
  const col = Array(n).fill(-1);
  const go = (v: number): boolean => {
    if (v === n) return true;
    for (let c = 0; c < (v === 0 ? 1 : k); c++) {
      if (col.some((x, u) => x === c && adj[v]![u])) continue;
      col[v] = c; if (go(v + 1)) return true; col[v] = -1;
    }
    return false;
  };
  return go(0) ? col : null;
}
const three = colour(3), four = colour(4);
// minimality: each tile removed leaves a 3-colourable set
let minimal = true;
for (let r = 0; r < n; r++) {
  const keep = [...Array(n).keys()].filter((i) => i !== r);
  const col = new Map<number, number>();
  const go = (i: number): boolean => {
    if (i === keep.length) return true;
    const v = keep[i]!;
    for (let c = 0; c < 3; c++) { if (keep.some((u) => col.get(u) === c && adj[v]![u])) continue; col.set(v, c); if (go(i + 1)) return true; col.delete(v); }
    return false;
  };
  if (!go(0)) minimal = false;
}
// mirrored hats: orientation of the outline as listed in its frame
const area = (P: P[]) => P.reduce((s, p, i) => s + p[0] * P[(i + 1) % P.length]![1] - P[(i + 1) % P.length]![0] * p[1], 0) / 2;
const mirrored = polys.map((P) => area(P) < 0);
console.log(`${key}: ${n} tiles, ${edges} adjacencies (geometric); 3-colourable: ${three !== null}; 4-colouring: ${four}; minimal: ${minimal}; mirrored tiles: ${mirrored.filter(Boolean).length}; corners per tile ${polys.map((p) => p.length).join(",")}`);
// SVG
const all = polys.flat();
const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
const s = 600 / Math.max(x1 - x0, y1 - y0), pad = 20;
const fill = ["#d1603d", "#3d7dd1", "#e0b13a", "#4fa36b"];
const pt = (p: P) => `${(pad + (p[0] - x0) * s).toFixed(1)},${(pad + (y1 - p[1]) * s).toFixed(1)}`;
const cx = (P: P[]) => [P.reduce((a, p) => a + p[0], 0) / P.length, P.reduce((a, p) => a + p[1], 0) / P.length] as P;
const svg = [`<svg xmlns="http://www.w3.org/2000/svg" width="${640}" height="${(y1 - y0) * s + 2 * pad}" font-family="sans-serif" font-size="13">`,
  ...polys.map((P, i) => `<polygon points="${P.map(pt).join(" ")}" fill="${fill[four![i]!]}" stroke="${mirrored[i] ? "#000" : "#333"}" stroke-width="${mirrored[i] ? 4 : 1.5}"/>`),
  ...polys.map((P, i) => { const [x, y] = pt(cx(P)).split(","); return `<text x="${x}" y="${y}" text-anchor="middle">${i}</text>`; }),
  `</svg>`].join("\n");
writeFileSync(`${RESULTS}critical-${key}.svg`, svg);
