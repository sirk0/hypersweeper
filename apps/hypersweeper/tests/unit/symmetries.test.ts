import { describe, expect, it } from "vitest";
import { HYPERBOLIC_MODES, SOLID_MODES, surfaceOf } from "../../src/modes/catalog";
import {
  isAutomorphism,
  isBoard3D,
  pansHyperbolically,
  symmetryOf,
  SYMMETRY_IDS,
  type BoardSymmetry,
  type CellId,
  type SymmetryId,
} from "@tiling/geometry/core";
import { buildBoard, MODES } from "../../src/modes/presets";
import { squareBoard } from "@tiling/geometry/tilings";
import { screens } from "../../src/config/screens";
import { symmetryMoves } from "../../src/session";
import { boardConditions, ICONS, slotKept, slotVisible } from "../../src/ui/hud";

// The board symmetries, over the whole catalogue rather than one board at a
// time (tests/unit/surfaces.test.ts does that). Two things are being pinned:
// that every symmetry a board ships really is an automorphism of its own
// adjacency — the numbers still count the mines around them however far the
// contents have been moved — and that which surfaces have which is the answer
// the gluing gives, not one anybody chose.

/** The surface family a mode wraps onto, or null for a flat board or a solid. */
function surfaceKey(mode: string): string | null {
  return surfaceOf(mode)?.key ?? null;
}

const WRAPPED = MODES.filter((mode) => {
  const key = surfaceKey(mode);
  return key !== null && key !== "flat";
});

/** The closed solids: the spheres, the Platonic and Catalan solids, the frames
 * and the polycubes — every board the menu's solid groups deal. */
const SOLIDS = SOLID_MODES.filter((mode) => MODES.includes(mode));

/** Applying a permutation twice. */
function squared(cycle: Map<CellId, CellId>): Map<CellId, CellId> {
  return new Map([...cycle].map(([cell, image]) => [cell, cycle.get(image)!]));
}

function measuredInvolution(cycle: Map<CellId, CellId>): boolean {
  return [...squared(cycle)].every(([cell, image]) => cell === image);
}

/** How many steps take a cell back to where it started. */
function cycleOrder(cycle: Map<CellId, CellId>): number {
  const start = cycle.keys().next().value as CellId;
  let at = cycle.get(start)!;
  let order = 1;
  while (at !== start) {
    at = cycle.get(at)!;
    order++;
  }
  return order;
}

/** How many distinct arrangements the controls can put the board into: the
 * order of the group they generate. */
function groupOrder(symmetries: readonly BoardSymmetry[]): number {
  return closure(symmetries).size;
}

/** Whether the group `symmetries` generate contains `target`. */
function reaches(symmetries: readonly BoardSymmetry[], target: Map<CellId, CellId>): boolean {
  return closure(symmetries).has(signature(target));
}

function signature(cycle: Map<CellId, CellId>): string {
  return [...cycle.keys()]
    .sort()
    .map((cell) => cycle.get(cell)!)
    .join(",");
}

/** Every permutation the controls can compose, keyed by signature. */
function closure(symmetries: readonly BoardSymmetry[]): Set<string> {
  const first = symmetries[0];
  if (first === undefined) return new Set();
  const cells = [...first.cycle.keys()].sort();
  const identity = new Map(cells.map((cell) => [cell, cell]));
  const seen = new Set([signature(identity)]);
  const queue = [identity];
  for (let head = 0; head < queue.length; head++) {
    for (const symmetry of symmetries) {
      const next = new Map(
        [...queue[head]!].map(([cell, image]) => [cell, symmetry.cycle.get(image)!]),
      );
      const key = signature(next);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return seen;
}

/** Every power of the ring translation, the identity first — the subgroup a
 * board's contents can be turned into by pressing one arrow. */
function ringPowers(ring: Map<CellId, CellId>): Map<CellId, CellId>[] {
  const identity = new Map([...ring.keys()].map((cell) => [cell, cell]));
  const powers = [identity];
  for (
    let power = new Map(ring);
    ;
    power = new Map([...power].map(([c, i]) => [c, ring.get(i)!]))
  ) {
    if ([...power].every(([cell, image]) => cell === image)) return powers;
    powers.push(power);
  }
}

describe("board symmetries", () => {
  it("the catalogue has wrapped boards to check", () => {
    // a guard on the filter above: a typo there would empty every sweep below
    expect(WRAPPED.length).toBeGreaterThan(100);
  });

  it("every symmetry every wrapped board ships is a graph automorphism", () => {
    for (const mode of WRAPPED) {
      const board = buildBoard(mode, "easy");
      expect(isBoard3D(board)).toBe(true);
      if (!isBoard3D(board)) continue;
      for (const symmetry of board.symmetries) {
        expect(
          isAutomorphism(board.adjacency, symmetry.cycle),
          `${mode}: ${symmetry.id} is not an automorphism`,
        ).toBe(true);
        expect(symmetry.involution, `${mode}: ${symmetry.id} involution flag`).toBe(
          measuredInvolution(symmetry.cycle),
        );
        // a symmetry that moves nothing is a button that does nothing
        expect([...symmetry.cycle].some(([c, image]) => c !== image)).toBe(true);
      }
      // listed in the order the controls are drawn, at most one of each
      const ids = board.symmetries.map((s) => s.id);
      expect(ids).toEqual([...SYMMETRY_IDS].filter((id) => ids.includes(id)));
    }
  });

  it("every seam-glued board turns about its own axis", () => {
    // the ring translation is the one motion every surface glued from a
    // rectangle keeps: it is what the Klein bottle shipped with, and the
    // cylinder, the Möbius strip and the donut glue their ring seam the same
    // way. The double torus is not one of those (see below)
    for (const mode of WRAPPED) {
      if (surfaceKey(mode) === "doubletorus") continue;
      const board = buildBoard(mode, "easy");
      const ids = isBoard3D(board) ? board.symmetries.map((s) => s.id) : [];
      expect(ids, `${mode} has no ring step`).toContain("ring");
    }
  });

  it("the double torus has the figure of eight's point group and no step", () => {
    // It is a connected sum rather than a glued rectangle: the hole each donut
    // gives up at the join pins the lattice, so neither translation survives
    // and there is nothing to scroll. What is left is the shape's own
    // symmetry -- the half turn about z that swaps the two donuts, and the two
    // mirrors that fix each of them.
    const board = buildBoard("doubletorus", "easy");
    expect(isBoard3D(board)).toBe(true);
    if (!isBoard3D(board)) return;
    const ids = board.symmetries.map((s) => s.id);
    expect(ids).toEqual(["turn", "mirror-ring", "mirror-tube"]);
    for (const symmetry of board.symmetries) {
      expect(symmetry.involution, `${symmetry.id} is not an involution`).toBe(true);
      expect(
        isAutomorphism(board.adjacency, symmetry.cycle),
        `${symmetry.id} is not an automorphism`,
      ).toBe(true);
    }
  });

  it("only the closed surfaces translate round the tube", () => {
    // a cylinder and a Möbius band are open across, so there is nothing to
    // translate into; a torus and a Klein bottle wrap both ways
    for (const mode of WRAPPED) {
      const board = buildBoard(mode, "easy");
      const ids = isBoard3D(board) ? board.symmetries.map((s) => s.id) : [];
      const open = ["cylinder", "mobius"].includes(surfaceKey(mode)!);
      if (open) expect(ids, `${mode} translates across an open band`).not.toContain("tube");
    }
  });

  it("a Klein bottle's tube step is never more than half way round", () => {
    // The ring seam reverses the tube, so conjugating a whole-tube step by it
    // gives that step back inverted and it does not descend to the bottle. What
    // does is the *half* step, which is its own inverse — or, where an odd
    // number of rows would land the tiling off its own lattice, that step with
    // a glide along the ring. Either way, twice is no further round the tube:
    // the square is a ring translation (the identity, for the plain half turn).
    let checked = 0;
    for (const mode of WRAPPED) {
      if (surfaceKey(mode) !== "klein") continue;
      const board = buildBoard(mode, "easy");
      if (!isBoard3D(board)) continue;
      const tube = board.symmetries.find((s) => s.id === "tube");
      if (!tube) continue;
      const ring = board.symmetries.find((s) => s.id === "ring")!.cycle;
      expect(ringPowers(ring), `${mode}: tube twice is a further tube move`).toContainEqual(
        squared(tube.cycle),
      );
      checked++;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it("every solid has a point group of its own, and it is measured", () => {
    // Thirteen Catalan solids, five Platonic ones, the frames, the pyramids and
    // the brick cubes: every one gets whatever its own shape has, found by
    // measuring rather than out of a table (boards/symmetry.ts solidSymmetries).
    for (const mode of SOLIDS) {
      const board = buildBoard(mode, "easy");
      expect(isBoard3D(board), mode).toBe(true);
      if (!isBoard3D(board)) continue;
      expect(board.symmetries.length, `${mode} has no symmetry at all`).toBeGreaterThan(0);
      const ids = board.symmetries.map((s) => s.id);
      // a solid has no translation: every control it carries is a rotation or a
      // reflection, and `ring`/`tube` name axes rather than steps along a seam
      expect(ids).toEqual([...SYMMETRY_IDS].filter((id) => ids.includes(id)));
      for (const symmetry of board.symmetries) {
        expect(
          isAutomorphism(board.adjacency, symmetry.cycle),
          `${mode}: ${symmetry.id} is not an automorphism`,
        ).toBe(true);
        expect(symmetry.involution, `${mode}: ${symmetry.id}`).toBe(
          measuredInvolution(symmetry.cycle),
        );
      }
    }
  });

  it("no board offers the same move under two names", () => {
    // A patch with a single mirror line answers to both mirror ids, and a solid
    // with a single axis to all three rotation ids; two buttons that do the same
    // thing are one button and a puzzle.
    for (const mode of MODES) {
      const board = buildBoard(mode, "easy");
      const cycles = board.symmetries.map((s) => s.cycle);
      for (let i = 0; i < cycles.length; i++) {
        for (let j = i + 1; j < cycles.length; j++) {
          const same = [...cycles[i]!].every(([cell, image]) => cycles[j]!.get(cell) === image);
          expect(same, `${mode}: ${board.symmetries[i]!.id} = ${board.symmetries[j]!.id}`).toBe(
            false,
          );
        }
      }
    }
  });

  it("the cube reaches all forty-eight of its symmetries from three controls", () => {
    // A cube quarters about three axes and mirrors in nine planes, and every
    // one of those is a combination of two quarter turns and one mirror — so
    // three controls is what it is offered, and they reach the whole group.
    const board = buildBoard("cube", "easy");
    expect(isBoard3D(board)).toBe(true);
    if (!isBoard3D(board)) return;
    expect(board.symmetries.map((s) => s.id)).toEqual(["ring", "tube", "mirror-ring"]);
    for (const id of ["ring", "tube"] as const) {
      expect(cycleOrder(symmetryOf(board, id)!.cycle), `${id} is not a quarter turn`).toBe(4);
    }
    expect(symmetryOf(board, "mirror-ring")!.involution).toBe(true);
    expect(groupOrder(board.symmetries)).toBe(48);
  });

  it("the controls of a board reach its whole symmetry group", () => {
    // The orders are the textbook ones, and they are what the *reduced* set of
    // buttons still generates: dropping a control only ever drops one the rest
    // could already make.
    const orders: [string, string, number][] = [
      ["cube", "easy", 48], // Oh
      ["octahedron", "easy", 48], // the cube's own group, on its dual
      ["tetrahedron", "easy", 24], // Td
      ["icosahedron", "easy", 120], // Ih, from a fifth-turn and one mirror
      ["dodecahedron", "easy", 120],
      ["sphere", "easy", 60], // I: the snub dual is chiral, so rotations only
      ["gp21", "easy", 60], // I: GP(2,1) is chiral, GP(1,2) its mirror image
      ["cubocta", "easy", 48], // Oh, the subdivision keeps all of it
      ["truncocta", "easy", 24], // Th: three rhombi a hexagon lose the edge mirrors
      ["snubcube", "easy", 24], // O: chiral, rotations only
      ["rhombicosidodecasplit", "easy", 120], // Ih: the triangle fans keep every mirror
      ["truncicosidodecasplit", "easy", 120],
      ["snubdodecsplit", "easy", 60], // I: chiral
      ["square", "easy", 8], // D4 — the classic 9x9 grid
      ["square", "hard", 8], // 22x22: flat boards are square, hard as well
      ["hexhex", "easy", 12], // D6
      ["squarediamond", "easy", 8], // D4 — the turned grid on a square window
      ["gosper", "easy", 6], // C6: the flowsnake is chiral
      // the hyperbolic discs keep their central polygon's whole dihedral group
      ["hyperbolic73", "easy", 14], // D7
      ["hyperbolic54", "medium", 10], // D5
      ["hyperbolic45", "hard", 8], // D4
      ["hyperbolic83", "medium", 16], // D8
      ["hyperbolic64", "easy", 12], // D6
      ["hyperbolic55", "hard", 10], // D5
      ["hyperbolic46", "medium", 8], // D4
      ["hyperbolic93", "hard", 18], // D9
      ["hyperbolic74", "medium", 14], // D7
      // a triangle tiling is centred on a vertex, so keeps its q-fold turn
      ["hyperbolic37", "hard", 14], // D7
      ["hyperbolic38", "easy", 16], // D8
      ["hyperbolic667", "hard", 14], // D7: the central heptagon's
      ["hyperbolic3737", "easy", 14],
      ["hyperbolic3474", "medium", 14],
      ["hyperbolic4614", "hard", 14],
      // the other families' uniform tilings keep their central face's Dp
      ["hyperbolic31414", "medium", 14], // D7
      ["hyperbolic668", "easy", 16], // D8
      ["hyperbolic31616", "hard", 16], // D8
      ["hyperbolic3838", "medium", 16], // D8
      ["hyperbolic3484", "hard", 16], // D8
      ["hyperbolic4616", "easy", 16], // D8
      ["hyperbolic588", "medium", 10], // D5
      ["hyperbolic41010", "hard", 10], // D5
      ["hyperbolic4545", "easy", 10], // D5
      ["hyperbolic4445", "medium", 10], // D5
      ["hyperbolic4810", "hard", 10], // D5
      ["hyperbolic688", "easy", 12], // D6
      ["hyperbolic41212", "medium", 12], // D6
      ["hyperbolic4646", "hard", 12], // D6
      ["hyperbolic4446", "easy", 12], // D6
      ["hyperbolic4812", "medium", 12], // D6
      ["hyperbolic51010", "hard", 10], // D5
      ["hyperbolic669", "medium", 18], // D9
      // the binary tiling's window has the one mirror, down its middle
      ["hyperbolicbinary", "easy", 2],
      ["hyperbolicbinary", "hard", 2],
      // a closed surface's patch: the central p-gon's turns and mirrors,
      // carried down to the surface -- every surface here is reflexible, so
      // the mirrors survive as well as the turns
      ["bolza", "easy", 16], // D8
      ["bolza", "hard", 16],
      ["dyck", "easy", 16], // D8
      ["dyck", "medium", 16],
      ["bring", "easy", 10], // D5
      ["bring", "hard", 10],
      ["quartic", "easy", 14],
      ["quartic", "medium", 14], // the subdivision GC(3,0) keeps the mirrors
      ["quartic", "hard", 14],
      ["macbeath", "hard", 14],
      ["triplet", "easy", 14],
      ["genus2hex", "easy", 12], // D6
      ["genus2hex", "hard", 12],
      ["schwarz", "easy", 12], // D6
      ["genus5", "easy", 16], // D8
      // the one-sided ones keep them too: the antipodal map commutes with both
      ["doubleklein", "easy", 12], // D6
      ["doubleklein", "medium", 12],
      ["crosscap9", "easy", 16], // D8
    ];
    for (const [mode, difficulty, order] of orders) {
      const board = buildBoard(mode, difficulty);
      expect(groupOrder(board.symmetries), `${mode}/${difficulty}`).toBe(order);
    }
  });

  it("no control is a combination of the others", () => {
    // The rule the whole reduction exists for. The one exception is a wrapped
    // board's two translations, which are kept whatever the algebra says (see
    // `irredundant`): a step is how a hidden cell is reached at all.
    for (const mode of MODES) {
      const board = buildBoard(mode, "easy");
      const wrapped = WRAPPED.includes(mode);
      const symmetries = board.symmetries;
      if (symmetries.length < 2) continue;
      for (let i = 0; i < symmetries.length; i++) {
        const id = symmetries[i]!.id;
        if (wrapped && (id === "ring" || id === "tube")) continue;
        const others = symmetries.filter((_, j) => j !== i);
        expect(
          reaches(others, symmetries[i]!.cycle),
          `${mode}: ${id} is a combination of the others`,
        ).toBe(false);
      }
    }
  });

  it("each solid gets its own group, not the cube's", () => {
    // The orders the shapes themselves have: a tetrahedron thirds where a cube
    // quarters, an icosahedron fifths, and a *chiral* solid — the pentagonal
    // hexecontahedron is the snub operation's dual — has no mirror anywhere.
    const spin = (mode: string) => cycleOrder(symmetryOf(buildBoard(mode, "easy"), "ring")!.cycle);
    expect(spin("tetrahedron")).toBe(3);
    expect(spin("octahedron")).toBe(4);
    expect(spin("icosahedron")).toBe(5);
    expect(spin("dodecahedron")).toBe(5);
    // a square pyramid has one axis and no second kind of mirror at all
    const pyramid = buildBoard("steppedpyramid", "easy");
    expect(pyramid.symmetries.map((s) => s.id)).toEqual(["ring", "mirror-ring"]);
    expect(spin("steppedpyramid")).toBe(4);
    for (const chiral of ["sphere", "pentagonalicositetra", "snubcube", "snubdodecsplit", "gp21"]) {
      const ids = buildBoard(chiral, "easy").symmetries.map((s) => s.id);
      expect(ids, `${chiral} should have no mirror`).not.toContain("mirror-ring");
      expect(ids, `${chiral} should have no mirror`).not.toContain("mirror-tube");
      expect(ids).toContain("ring");
    }
  });

  it("a cube frame finds the axes through the holes in its faces", () => {
    // Its four-fold axes pass through the middle of each face, where the frame
    // has no cell, no corner and no edge — nothing pointing at them. They are
    // found as the line two of its mirror planes meet in.
    expect(cycleOrder(symmetryOf(buildBoard("cubeframe", "easy"), "ring")!.cycle)).toBe(4);
  });

  it("a flat board has its own rotations and mirrors, and no translation", () => {
    // A finite patch cannot be slid onto itself, so `ring` and `tube` never
    // appear (on a solid they name rotation axes instead); what a flat board
    // has is its point group, measured off the drawing.
    for (const mode of MODES) {
      const board = buildBoard(mode, "easy");
      if (isBoard3D(board)) continue;
      const ids = board.symmetries.map((s) => s.id);
      expect(ids, mode).not.toContain("ring");
      expect(ids, mode).not.toContain("tube");
      for (const symmetry of board.symmetries) {
        expect(
          isAutomorphism(board.adjacency, symmetry.cycle),
          `${mode}: ${symmetry.id} is not an automorphism`,
        ).toBe(true);
        expect(symmetry.involution, `${mode}: ${symmetry.id}`).toBe(
          measuredInvolution(symmetry.cycle),
        );
      }
    }
  });

  it("a square board turns a quarter and a wide one only a half", () => {
    // The board the player knows: 9x9 and 16x16 are square, so a quarter turn
    // lands on the board itself; the classic expert 30x16 is not, and only the
    // half turn does. No shipped board is that shape any more (hard is 22x22),
    // so the rectangle is built directly.
    const quarter = buildBoard("square", "easy").symmetries.find((s) => s.id === "turn")!;
    expect(quarter).toBeDefined();
    expect(quarter.involution).toBe(false);
    expect(cycleOrder(quarter.cycle)).toBe(4);
    // the corner opposite, a quarter of the way round
    expect(quarter.cycle.get("0,0")).toBeDefined();
    expect(quarter.cycle.get(quarter.cycle.get("0,0")!)).not.toBe("0,0");

    const wide = squareBoard(16, 30);
    const half = wide.symmetries.find((s) => s.id === "turn")!;
    expect(half).toBeDefined();
    expect(half.involution).toBe(true);
    // a rectangle has both mirrors, but the second is the first after the half
    // turn, so only one is offered
    expect(wide.symmetries.map((s) => s.id)).toEqual(["turn", "mirror-ring"]);
  });

  it("a chiral flat board has rotations and no mirror", () => {
    // The Gosper island: its inflation is a spiral similarity, so the patch
    // keeps the hexagon's six-fold turn and never a mirror past level 1 (see
    // boards/fractal.ts). Measured here, not declared there.
    const ids = buildBoard("gosper", "easy").symmetries.map((s) => s.id);
    expect(ids).toEqual(["turn"]);
  });
});

describe("the board bar's symmetry controls", () => {
  const slots = screens.hud.boardBar;

  it("offers a control for every symmetry there is, and a back one per translation", () => {
    for (const id of SYMMETRY_IDS) {
      expect(
        slots.some((s) => s.action === `symmetry:${id}:1`),
        id,
      ).toBe(true);
      // a mirror is its own undo and gets no second button
      expect(
        slots.some((s) => s.action === `symmetry:${id}:-1`),
        id,
      ).toBe(!id.startsWith("mirror-"));
    }
  });

  it("no board ships a mirror that is not its own undo", () => {
    // what a p4g template offers across the tube is a *glide* reflection, and
    // one button cannot honestly be both that and a mirror — see keepSymmetries
    for (const mode of WRAPPED) {
      const board = buildBoard(mode, "easy");
      if (!isBoard3D(board)) continue;
      for (const symmetry of board.symmetries) {
        if (!symmetry.id.startsWith("mirror-")) continue;
        expect(symmetry.involution, `${mode}: ${symmetry.id}`).toBe(true);
      }
    }
  });

  it("every slot draws an icon this build has and names a real symmetry", () => {
    for (const slot of slots.filter((s) => s.action!.startsWith("symmetry:"))) {
      expect(slot.icon && ICONS[slot.icon], slot.slot).toBeTruthy();
      expect(slot.label, slot.slot).toBeTruthy();
      const [kind, id, direction] = slot.action!.split(":");
      expect(kind).toBe("symmetry");
      expect(SYMMETRY_IDS).toContain(id as SymmetryId);
      expect(["1", "-1"]).toContain(direction);
      // the back half of a pair is the one that hides on an involution
      const want = direction === "-1" ? "symmetry-pair" : "symmetry";
      expect(slot.visibleWhen).toBe(`${want}:${id}`);
    }
  });

  it("gives a disc board four pan arrows, one each way, and no other board any", () => {
    const pans = slots.filter((s) => s.action!.startsWith("pan:"));
    expect(pans.map((s) => s.action).sort()).toEqual([
      "pan:-1:0",
      "pan:0:-1",
      "pan:0:1",
      "pan:1:0",
    ]);
    for (const slot of pans) {
      expect(slot.icon && ICONS[slot.icon], slot.slot).toBeTruthy();
      expect(slot.label, slot.slot).toBeTruthy();
      expect(slot.visibleWhen).toBe("disc");
    }
    // Every other slot is a symmetry control.
    expect(
      slots
        .filter((s) => !s.action!.startsWith("pan:"))
        .every((s) => s.action!.startsWith("symmetry:")),
    ).toBe(true);
    const shown = (conditions: Set<string>) =>
      slots.filter((s) => slotVisible(s.visibleWhen, conditions)).map((s) => s.slot);
    expect(shown(boardConditions([], "hyperbolic73", true))).toEqual([
      "pan-left",
      "pan-right",
      "pan-up",
      "pan-down",
    ]);
    expect(shown(boardConditions([], "square"))).toEqual([]);
  });

  it("a reflection gets one button and a translation two", () => {
    const symmetry = (id: SymmetryId, involution: boolean): BoardSymmetry => ({
      id,
      involution,
      cycle: new Map(),
    });
    const shown = (conditions: Set<string>) =>
      slots.filter((s) => slotVisible(s.visibleWhen, conditions)).map((s) => s.slot);

    expect(shown(boardConditions([symmetry("ring", false)]))).toEqual([
      "symmetry-ring-back",
      "symmetry-ring-fwd",
    ]);
    expect(shown(boardConditions([symmetry("mirror-tube", true)]))).toEqual([
      "symmetry-mirror-tube-fwd",
    ]);
    expect(shown(boardConditions([]))).toEqual([]);
  });

  it("keeps only the Klein bottle's and Boy's controls and the disc's pan arrows when the extras are off", () => {
    // The setting is a whitelist: a slot with no `keepWhen` goes, whatever the
    // board has. The Klein bottle and Boy's surface name one, because they are
    // the boards whose own surface hides cells from every angle — every other
    // symmetry control is a second look at a puzzle already fully on screen —
    // and so do the hyperbolic boards' pan arrows, the one thing on screen that
    // says the board can be dragged, which is how their rim cells are reached.
    const kept = (mode: string) => {
      const board = buildBoard(mode, "easy");
      const conditions = boardConditions(
        board.symmetries,
        mode,
        !isBoard3D(board) && pansHyperbolically(board),
      );
      return slots
        .filter((s) => slotVisible(s.visibleWhen, conditions) && slotKept(s.keepWhen, conditions))
        .map((s) => s.slot);
    };
    for (const mode of MODES.filter((m) => surfaceKey(m) === "klein")) {
      expect(kept(mode), mode).toEqual(["symmetry-ring-back", "symmetry-ring-fwd"]);
    }
    // Boy's lobes hide cells whichever way the board is turned, and no single
    // motion of the projective plane brings them all out, so both pairs stay.
    expect(kept("boy")).toEqual([
      "symmetry-ring-back",
      "symmetry-ring-fwd",
      "symmetry-tube-back",
      "symmetry-tube-fwd",
    ]);
    for (const mode of HYPERBOLIC_MODES) {
      expect(kept(mode), mode).toEqual(["pan-left", "pan-right", "pan-up", "pan-down"]);
    }
    // ...and nothing else in the catalogue keeps a control, wrapped or not.
    for (const mode of [...WRAPPED, "square", "cube", "penrose"]) {
      if (surfaceKey(mode) === "klein" || surfaceKey(mode) === "boy") continue;
      expect(kept(mode), mode).toEqual([]);
    }
  });

  it("takes the Klein bottle's ring step the other way round", () => {
    // Its ring runs up the body, over the top and down through the neck, and
    // the board opens turned three-quarters round — so the lattice's forward
    // step sends the contents backwards across the screen and the chevrons read
    // inverted. `symmetryMoves` is where that is put right; every other surface
    // takes its ring exactly as the builder offers it.
    for (const mode of WRAPPED) {
      const board = buildBoard(mode, "easy");
      if (!isBoard3D(board)) continue;
      const ring = board.symmetries.find((s) => s.id === "ring");
      if (!ring) continue;
      const [forward] = symmetryMoves(board.symmetries, mode).get("ring")!;
      const flipped = surfaceKey(mode) === "klein";
      const same = [...ring.cycle].every(([from, to]) => forward.get(from) === to);
      expect(same, `${mode} ring forward`).toBe(!flipped);
      // Flipped or not, pressing both buttons is still a no-op...
      const [fwd, back] = symmetryMoves(board.symmetries, mode).get("ring")!;
      for (const [from, to] of fwd) expect(back.get(to)).toBe(from);
    }
  });

  it("the Klein bottle shows its ring pair and one tube button", () => {
    const board = buildBoard("klein", "easy");
    expect(isBoard3D(board)).toBe(true);
    if (!isBoard3D(board)) return;
    const conditions = boardConditions(board.symmetries);
    const shown = slots.filter((s) => slotVisible(s.visibleWhen, conditions));
    expect(shown.map((s) => s.slot)).toEqual([
      "symmetry-ring-back",
      "symmetry-ring-fwd",
      // the tube step is a half turn, so it is its own undo — as is `turn`
      // itself on every wrapped surface; both mirrors are combinations of those
      // and are not offered
      "symmetry-tube-fwd",
      "symmetry-turn-fwd",
    ]);
  });
});
