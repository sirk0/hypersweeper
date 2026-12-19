import { describe, expect, it } from "vitest";
import { sameFigure } from "../../src/geometry/congruent";
import { outline } from "../../src/geometry/outline";
import { polygon } from "../../src/geometry/shape";
import { HEESCH, heeschPatch } from "../../src/heesch";
import { cellKey } from "../../src/polyforms/grid";

// The Heesch levels' oracle, as the levels with no Hypersweeper board have
// theirs: each patch checked from its cells alone. That the shape tiles
// nothing, and has no corona past these, is the SAT solver's to say
// (research/heesch, its tests in CI's research job); here, that what the level
// lays is a true set of coronas.
describe.each(HEESCH.map((s) => [s.key, s] as const))("%s", (key, spec) => {
  const patch = heeschPatch(key);
  const { ring } = patch;
  const vertexKeys = (cells: (typeof patch.cells)[number]) =>
    new Set(cells.flatMap((c) => c.map((v) => ring.key(v))));

  it("has as many rings as its Heesch number, and the shape at the middle", () => {
    expect(spec.rings.length).toBe(spec.heesch + 1);
    expect(spec.rings[0]!.length).toBe(1);
    expect(patch.copies.length).toBe(spec.rings.flat().length);
    expect(spec.rings.flat().every((copy) => copy.length === spec.n)).toBe(true);
  });

  it("lays every copy as the shape, turned or mirrored", () => {
    const shape = polygon(ring, patch.copies[0]!);
    for (const copy of patch.copies) expect(sameFigure(shape, polygon(ring, copy))).toBe(true);
  });

  it("overlaps nowhere", () => {
    const seen = new Set<string>();
    for (const copy of patch.cells)
      for (const cell of copy) {
        const k = cellKey(ring, cell);
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
  });

  it("rings each corona whole round the last, with no hole", () => {
    // rings 0..k are one outline, and it shares no point with rings 0..k-1's:
    // corona k surrounds what is inside it completely
    let inner: string[] = [];
    for (let k = 0; k < spec.rings.length; k++) {
      const upTo = patch.cells.filter((_, c) => patch.level[c]! <= k).flat();
      const loops = outline(ring, upTo);
      expect(loops.length).toBe(1);
      const rim = new Set(loops[0]!.map((v) => ring.key(v)));
      expect(inner.filter((v) => rim.has(v))).toEqual([]);
      inner = [...rim];
    }
  });

  it("touches each copy to the corona inside its own, and none further in", () => {
    const touch = (a: number, b: number) => {
      const va = vertexKeys(patch.cells[a]!);
      return [...vertexKeys(patch.cells[b]!)].some((v) => va.has(v));
    };
    patch.copies.forEach((_, c) => {
      const k = patch.level[c]!;
      if (k === 0) return;
      const near = (j: number) => patch.copies.some((_, d) => patch.level[d] === j && touch(c, d));
      expect(near(k - 1)).toBe(true);
      for (let j = 0; j < k - 1; j++) expect(near(j)).toBe(false);
    });
  });
});
