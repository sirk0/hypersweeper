import { describe, expect, it } from "vitest";
import { LEVELS } from "../../src/levels";
import type { XY } from "../../src/geometry/shape";
import { loopsOf, type Loop } from "../../src/view/curve";
import { decorParts, halfDiscsOf, markUnit, type HalfDisc } from "../../src/view/decor";
import { part } from "./shard";

// Every half disc a tile draws — a colour, a line cut back, a lone label, an
// arrow where no arcs can be drawn — lies inside its tile and clear of the
// tile's other half discs. A disc is a share of its edge, so on a thin star
// point (15° on 3.4.8.3.8*15°) it once poked out across the point's other
// edge, and round any sharp corner (the 20° and 30° stars, the kisrhombille's
// triangle, Klaassen's heptagon) the discs on its two edges overlapped, the
// one drawn last hiding the colour of the other. Each is cut where the next
// edge is the nearer (`zoneCuts` in decor.ts). A tray tile is every board's
// tile of its kind turned, so the first boards' trays are every tile drawn.
// Round tiles (the Spectre's) are left out: their discs sit on arcs.

const sub = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const dot = (a: XY, b: XY): number => a[0] * b[0] + a[1] * b[1];

/** How far `p` is inside `disc` (negative: outside it). */
function depth(disc: HalfDisc, p: XY): number {
  const d = sub(p, disc.at);
  const n: XY = [-disc.dir[1], disc.dir[0]];
  let inside = Math.min(disc.r - Math.hypot(...d), dot(n, d));
  for (const { h, q } of disc.cuts)
    inside = Math.min(inside, -dot(h, sub(p, q)) / Math.hypot(...h));
  return inside;
}

/** Points through `disc`: a polar grid over the half disc, those it keeps. */
function samples(disc: HalfDisc): XY[] {
  const n: XY = [-disc.dir[1], disc.dir[0]];
  const out: XY[] = [];
  for (let a = 0; a <= 32; a++)
    for (let k = 1; k <= 8; k++) {
      const th = (Math.PI * a) / 32;
      const rr = (disc.r * k) / 8;
      const p: XY = [
        disc.at[0] + rr * (Math.cos(th) * disc.dir[0] + Math.sin(th) * n[0]),
        disc.at[1] + rr * (Math.cos(th) * disc.dir[1] + Math.sin(th) * n[1]),
      ];
      if (depth(disc, p) >= 0) out.push(p);
    }
  return out;
}

const segDist = (p: XY, a: XY, b: XY): number => {
  const d = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), d) / dot(d, d)));
  return Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1]);
};
const edges = (xy: readonly XY[]): [XY, XY][] => xy.map((a, i) => [a, xy[(i + 1) % xy.length]!]);
function inPolygon(xy: readonly XY[], p: XY): boolean {
  let inside = false;
  for (const [a, b] of edges(xy))
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      inside = !inside;
  return inside;
}

/** What is wrong with the half discs drawn on `loops`, if anything. */
function faults(loops: readonly Loop[], unit: ReturnType<typeof markUnit>): string[] {
  const discs = halfDiscsOf(loops, unit);
  const found: string[] = [];
  const tol = (d: HalfDisc): number => 0.01 * d.r;
  discs.forEach((disc, i) => {
    const loop = loops.find((l) => edges(l.xy).some(([a, b]) => segDist(disc.at, a, b) < 1e-9))!;
    for (const p of samples(disc))
      if (
        !inPolygon(loop.xy, p) &&
        Math.min(...edges(loop.xy).map(([a, b]) => segDist(p, a, b))) > tol(disc)
      ) {
        found.push(`disc ${i} leaves its tile`);
        break;
      }
    discs.forEach((other, j) => {
      if (j <= i) return;
      const lap = Math.min(disc.r, other.r) * 0.02;
      if (samples(disc).some((p) => depth(other, p) > lap))
        found.push(`discs ${i} and ${j} overlap`);
    });
  });
  // the path drawn: every point it goes through is in one of the discs
  for (const part of decorParts(loops, (p) => p, unit)) {
    if (!/\b(band|dot|label)\b/.test(part.class) || /label-line/.test(part.class)) continue;
    const num = String.raw`(-?\d+(?:\.\d+)?)`;
    const point = new RegExp(`[ML]${num} ${num}|A(?:${num} ){3}[01] [01] ${num} ${num}`, "g");
    const points = [...part.d.matchAll(point)].map((m): XY =>
      m[1] === undefined ? [+m[4]!, +m[5]!] : [+m[1], +m[2]!],
    );
    for (const p of points)
      if (!discs.some((d) => depth(d, p) > -1e-3 * d.r - 1e-4)) {
        found.push(`${part.class} draws (${p[0]}, ${p[1]}) outside every disc`);
        break;
      }
  }
  return found;
}

const MARKED = LEVELS.filter((level) => level.tiles.some((t) => t.pieces.some((p) => p.marks)));

describe("a tile's half discs", () => {
  it.each(part(MARKED.map((l) => [l.key, l] as const)))(
    "%s: lie inside the tile and clear of each other",
    (_, level) => {
      const unit = markUnit(level);
      const wrong: string[] = [];
      level.tiles.forEach((shape, kind) => {
        const loops = loopsOf(level.ring, shape.pieces);
        if (loops.some((l) => l.curve)) return;
        for (const fault of faults(loops, unit)) wrong.push(`kind ${kind}: ${fault}`);
      });
      expect(wrong).toEqual([]);
    },
  );

  it("are cut at a thin star point, not shrunk", () => {
    const level = LEVELS.find((l) => l.key === "star34838.2oneinthreebyshape")!;
    const discs = level.tiles.flatMap((shape) =>
      halfDiscsOf(loopsOf(level.ring, shape.pieces), markUnit(level)),
    );
    expect(discs.some((d) => d.cuts.length > 0)).toBe(true);
    // every disc still as big as its edge's share: the cut keeps its size
    expect(new Set(discs.map((d) => d.r.toFixed(6))).size).toBe(1);
  });
});
