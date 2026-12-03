import { describe, expect, it } from "vitest";
import { NONE, colourMark } from "../../src/geometry/marks";
import { centroidOf, type XY } from "../../src/geometry/shape";
import { levelByKey, type Level } from "../../src/levels";
import { Puzzle } from "../../src/puzzle";
import { wantParts } from "../../src/view/decor";

// The colour guides (Settings › Board): why a held tile will not land
// (`Puzzle.markClash`), and the half disc each open edge asks for
// (`wantParts`).

function level(key: string): Level {
  const out = levelByKey(key);
  if (!out) throw new Error(`no level ${key}`);
  return out;
}

/** Every way a tray tile could be held over every cell's middle: the kind,
 * the turn, and where. */
function tries(p: Puzzle): { kind: number; rot: number; at: XY }[] {
  const { ring } = p.level;
  const middles = p.level.cells.map((pieces) =>
    centroidOf(pieces.map((q) => q.verts.map((v) => ring.toXY(v)))),
  );
  return p.level.tiles.flatMap((_, kind) =>
    p.orientations(kind).flatMap((rot) => middles.map((at) => ({ kind, rot, at }))),
  );
}

describe("a clash", () => {
  it("is shown only where a tile would fit but for its marks", () => {
    const p = new Puzzle(level("squares.2apart"));
    p.layOwn(1);
    let clashes = 0;
    for (const { kind, rot, at } of tries(p)) {
      const clash = p.markClash(kind, at, 0.5, rot);
      if (p.snap(kind, at, 0.5, rot)) expect(clash).toBeNull();
      if (!clash) continue;
      clashes++;
      // each clashing edge is a whole unit edge of the board
      for (const [a, b] of clash) expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(1);
    }
    // a checkerboard square of the wrong colour beside the first one clashes
    expect(clashes).toBeGreaterThan(0);
  });

  it("is never shown on a plain board, whose tiles carry no marks", () => {
    const p = new Puzzle(level("squares"));
    p.layOwn(1);
    for (const { kind, rot, at } of tries(p)) expect(p.markClash(kind, at, 0.5, rot)).toBeNull();
  });
});

describe("an open edge's wash", () => {
  // the unit square, counter-clockwise: open ground on each edge's left
  const square: XY[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const red = colourMark(1, 0); // a blue tile must be laid along it

  it("is the half disc the tile laid along the edge must carry, and none on the rim", () => {
    // outside, the colour across (the red tile down); inside, the blue the
    // new tile must be
    expect(wantParts(square, [red, NONE, NONE, NONE], 0).map((p) => p.paint)).toEqual([0, 1]);
    expect(wantParts(square, [red, NONE, NONE, NONE], 1)).toHaveLength(0);
    // an edge whose tile across must be its own colour carries none
    expect(wantParts(square, [colourMark(0, 0), NONE, NONE, NONE], 0)).toHaveLength(0);
  });

  it("is cut at a sharp corner only where the next edge round it is washed too", () => {
    // a 45° rhombus: its edge 0 runs from the sharp corner, edge 3 into it
    const h = Math.SQRT1_2;
    const rhombus: XY[] = [
      [0, 0],
      [1, 0],
      [1 + h, h],
      [h, h],
    ];
    const alone = wantParts(rhombus, [red, NONE, NONE, NONE], 0)[0]!.d;
    // beside another wash round the sharp corner it is cut; beside the rim,
    // or with a wash only on an edge it does not meet, it is whole
    expect(wantParts(rhombus, [red, NONE, NONE, red], 0)[0]!.d).not.toBe(alone);
    expect(wantParts(rhombus, [red, NONE, red, NONE], 0)[0]!.d).toBe(alone);
  });
});
