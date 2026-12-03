import { describe, expect, it } from "vitest";
import { part } from "./shard";
import colouringsData from "../../src/colourings.json";
import {
  COLOURS_CAP,
  RULES_CAP,
  chooseColourings,
  regularColourings,
} from "../../src/colouringChoice";
import { latticeOf, traySignature } from "../../src/colourings";
import { cyclotomic, strictlyBetween, type Cyc } from "../../src/geometry/cyclotomic";
import { Frontier } from "../../src/geometry/frontier";
import {
  BLANK,
  END,
  LINE,
  NONE,
  SAME,
  arrow,
  arrowMark,
  colourMark,
  colours,
  partner,
  posedMarks,
  shared,
  sharedMark,
} from "../../src/geometry/marks";
import {
  centroid,
  piece,
  posed,
  realCorners,
  regular,
  selfTurns,
  spotKey,
  starLike,
  walk,
  type Piece,
  type Shape,
} from "../../src/geometry/shape";
import {
  COLOURED as COLOURED_LATTICES,
  ISOGONAL,
  LAVES,
  LEVELS,
  PENTAGONAL,
  RECTANGLES,
  STARS,
  TWO_ISOHEDRAL_KEYED,
  makeFirstBoard,
  paintBase,
  periodicContext,
  TWO_UNIFORM,
  UNIFORM,
  levelByKey,
  PATCH_MARKED,
  plainKinds,
  type Level,
} from "../../src/levels";
import aperiodicColourings from "../../src/aperiodicColourings.json";
import { Puzzle } from "../../src/puzzle";
import { decorParts, meet, pairClass } from "../../src/view/decor";
import { loopsOf } from "../../src/view/curve";

const Z4 = cyclotomic(4);
const APERIODIC_COLOURINGS = aperiodicColourings as Record<string, { tiles: number }>;
// the lined and coloured levels — not the jigsaws drawn from them, which
// tests/unit/jigsaw.test.ts holds to their colourings
const COLOURED = LEVELS.filter((l) => l.decor && !l.decor.jigsaw && !l.decor.vertex);
/** The tilings whose full colouring choice is too slow for a unit test. */
const SLOW_CHOICE = [
  "studdedtri2",
  "tritrunctrihex",
  "snubelongated2",
  "snubelongated",
  "dissectedtrunchex2",
  "dissectedtrunchex",
  "hexrings",
  "dodecarhombitrihex",
  "studdedtri2dual",
  "tritrunctrihexdual",
  "snubelongated2dual",
  "snubelongateddual",
  "dissectedtrunchex2dual",
  "dissectedtrunchexdual",
  "hexringsdual",
  "dodecarhombitrihexdual",
  "pentagon15",
  "star34838",
  "star33312",
];

/** A unit square at (x, y) with `marks` on its edges: bottom, right, top,
 * left. */
const square = (x: number, y: number, marks: number[]): Piece[] =>
  posed(regular(Z4, 4), { rot: 0, flip: false, t: [x, y] }).map((p) =>
    piece(p.verts, undefined, marks),
  );

/** Each cell's edges, by their two ends, with the mark on that side. */
function sides(level: Level): Map<string, number> {
  const { ring } = level;
  const out = new Map<string, number>();
  for (const cell of level.cells)
    for (const { verts, marks } of cell)
      verts.forEach((a, i) =>
        out.set(`${ring.key(a)}>${ring.key(verts[(i + 1) % verts.length]!)}`, marks![i]!),
      );
  return out;
}

describe("edge marks", () => {
  it("pairs a colour pair with the pair the other way round, a line with a line", () => {
    expect(partner(colourMark(0, 1))).toBe(colourMark(1, 0));
    expect(partner(colourMark(2, 2))).toBe(colourMark(2, 2));
    expect(partner(LINE)).toBe(LINE);
    // a line cut back to a half disc meets only a half disc
    expect(partner(END)).toBe(END);
    expect(END).not.toBe(LINE);
    expect(partner(BLANK)).toBe(BLANK);
    expect(partner(NONE)).toBe(NONE);
    expect(colours(colourMark(3, 1))).toEqual({ own: 3, other: 1 });
    expect(colours(LINE)).toBeNull();
    // a shared edge colour is the same from both sides, in either order
    expect(sharedMark(2, 0)).toBe(sharedMark(0, 2));
    expect(partner(sharedMark(0, 2))).toBe(sharedMark(0, 2));
    expect(shared(sharedMark(2, 0))).toEqual({ lo: 0, hi: 2 });
    expect(sharedMark(1, 1)).toBe(SAME);
    // an arrow's partner points the other way round the other tile, and a
    // mirror turns it round too
    expect(partner(arrowMark(2, true))).toBe(arrowMark(2, false));
    expect(arrow(arrowMark(1, false))).toEqual({ kind: 1, forward: false });
    // (listed backwards: edge j of the mirror image is edge m − 2 − j)
    expect(posedMarks([arrowMark(1, true), LINE, arrowMark(2, false)], true)).toEqual([
      LINE,
      arrowMark(1, false),
      arrowMark(2, true),
    ]);
  });

  it("lays a tile along a marked edge only with the mark it asks for; the rim takes any", () => {
    const region = walk(Z4, [
      [0, 2],
      [1, 1],
      [2, 2],
      [3, 1],
    ]);
    // a square striped across: lines left and right, blank top and bottom
    const striped = [BLANK, LINE, BLANK, LINE];
    const upright = [LINE, BLANK, LINE, BLANK];
    let f = Frontier.ofRegion(Z4, [region]);
    // the rim takes either way round
    expect(f.fits(square(0, 0, striped))).toBe(true);
    expect(f.fits(square(0, 0, upright))).toBe(true);
    f = f.cover(square(0, 0, striped));
    // its right edge carries a line: the next square must bring one there
    expect(f.fits(square(1, 0, upright))).toBe(false);
    expect(f.fits(square(1, 0, striped))).toBe(true);
    expect(f.cover(square(1, 0, striped)).empty).toBe(true);
  });

  it("counts a tile's marks in its turns and its spot", () => {
    const striped: Shape = { ring: Z4, pieces: square(0, 0, [BLANK, LINE, BLANK, LINE]) };
    expect(selfTurns(regular(Z4, 4))).toEqual([0, 1, 2, 3]);
    expect(selfTurns(striped)).toEqual([0, 2]);
    const turned = posed(striped, { rot: 1, flip: false, t: [1, 0] });
    expect(spotKey(Z4, turned)).not.toBe(spotKey(Z4, striped.pieces));
  });
});

describe("colourings", () => {
  it("paints each regular board lined, then in two and three colours; the other uniform ones, the 2-uniform ones, the Laves ones, the 2-isohedral ones, the congruent-rectangle bonds, the pentagonal tilings, the isogonal ones and the star tilings as src/colourings.json lists; and gives Penrose's tilings their arrows, and the aperiodic levels, the spirals and the rep-tiles rules read off their patch", () => {
    expect(COLOURED.map((l) => l.key)).toEqual([
      "squares.lines",
      "squares.2apart",
      "squares.2oneinthree",
      "squares.2oneinthree2",
      "squares.3striped",
      "squares.3apart",
      "triangles.lines",
      "triangles.linkedpairs",
      "triangles.2apart",
      "triangles.2oneinthree",
      "triangles.3paired",
      "hexagons.lines",
      "hexagons.2oneinthree",
      "hexagons.2oneinthree2",
      "hexagons.3striped",
      "hexagons.3apart",
      "trihex.lines",
      "trihex.dots",
      "trihex.2oneinthreebyshape",
      "trihex.2oneinthree",
      "trihex.3byshape",
      "truncsquare.lines",
      "truncsquare.lines2",
      "truncsquare.2oneinthree",
      "truncsquare.2oneinthree2",
      "truncsquare.3colours",
      "trunchex.lines",
      "trunchex.lines2",
      "trunchex.2oneinthreebyshape",
      "trunchex.2oneinthree",
      "trunchex.3byshape",
      "elongated.lines",
      "elongated.lines2",
      "elongated.2oneinthreebyshape",
      "elongated.2oneinthree",
      "elongated.3byshape",
      "snubsquare.lines",
      "snubsquare.lines2",
      "snubsquare.2oneinthreebyshape",
      "snubsquare.2oneinthree",
      "snubsquare.3byshape",
      "snubhex.lines",
      "snubhex.dots",
      "snubhex.2oneinthreebyshape",
      "snubhex.2oneinthreebyshape2",
      "snubhex.2oneinthreebyshape3",
      "rhombitrihex.lines",
      "rhombitrihex.dots",
      "rhombitrihex.2oneinthreebyshape",
      "rhombitrihex.2oneinthreebyshape2",
      "rhombitrihex.3byshape",
      "trunctrihex.lines",
      "trunctrihex.lines2",
      "trunctrihex.2oneinthreebyshape",
      "trunctrihex.2byshape",
      "trunctrihex.3byshape",
      "studdedtri.lines",
      "studdedtri.dots",
      "studdedtri.2oneinthreebyshape",
      "studdedtri.2oneinthreebyshape2",
      "studdedtri.3byshape",
      "studdedtri2.lines",
      "studdedtri2.dots",
      "elongated2.lines",
      "elongated2.lines2",
      "elongated2.2oneinthreebyshape",
      "elongated2.2oneinthree",
      "elongated2.2oneinthree2",
      "elongated3.lines",
      "elongated3.lines2",
      "elongated3.2oneinthreebyshape",
      "elongated3.2oneinthree",
      "elongated3.2oneinthree2",
      "tritrunctrihex.lines",
      "tritrunctrihex.dots",
      "tritrunctrihex.2oneinthreebyshape",
      "tritrunctrihex.2oneinthreebyshape2",
      "tritrunctrihex.2oneinthreebyshape3",
      "fannedhex.lines",
      "fannedhex.lines2",
      "fannedhex.2oneinthree",
      "fannedhex.2oneinthree2",
      "fannedhex.2oneinthree3",
      "hexbands.lines",
      "hexbands.lines2",
      "hexbands.2oneinthree",
      "hexbands.2oneinthree2",
      "hexbands.3colours",
      "snubelongated2.dots",
      "snubelongated2.dots2",
      "snubelongated2.2oneinthree",
      "snubelongated2.2oneinthree2",
      "snubelongated2.2oneinthree3",
      "snubelongated.lines",
      "snubelongated.lines2",
      "snubelongated.2oneinthreebyshape",
      "snubelongated.2byshape",
      "snubelongated.2oneinthree",
      "dissectedtrunchex2.lines",
      "dissectedtrunchex2.dots",
      "dissectedtrunchex2.2oneinthreebyshape",
      "dissectedtrunchex2.2oneinthreebyshape2",
      "dissectedtrunchex2.2oneinthreebyshape3",
      "squarerows2.lines",
      "squarerows2.lines2",
      "squarerows2.2oneinthreebyshape",
      "squarerows2.2oneinthreebyshape2",
      "squarerows2.2oneinthree",
      "squarerows3.lines",
      "squarerows3.lines2",
      "squarerows3.2oneinthreebyshape",
      "squarerows3.2oneinthreebyshape2",
      "squarerows3.2oneinthree",
      "dissectedtrunchex.dots",
      "dissectedtrunchex.dots2",
      "dissectedtrunchex.2oneinthreebyshape",
      "dissectedtrunchex.2oneinthreebyshape2",
      "dissectedtrunchex.2oneinthreebyshape3",
      "hexrows.lines",
      "hexrows.lines2",
      "hexrows.2oneinthreebyshape",
      "hexrows.2oneinthree",
      "hexrows.3byshape",
      "dodecasquare.lines",
      "dodecasquare.lines2",
      "dodecasquare.2byshape",
      "dodecasquare.2oneinthreebyshape",
      "dodecasquare.2byshape2",
      "hexrings.dots",
      "hexrings.dots2",
      "hexrings.2oneinthreebyshape",
      "squaretrihex.lines",
      "squaretrihex.lines2",
      "squaretrihex.2oneinthreebyshape",
      "squaretrihex.2oneinthreebyshape2",
      "squaretrihex.2oneinthree",
      "squaretrihex2.lines",
      "squaretrihex2.lines2",
      "squaretrihex2.2oneinthreebyshape",
      "squaretrihex2.2oneinthreebyshape2",
      "squaretrihex2.2oneinthree",
      "dodecarhombitrihex.lines",
      "dodecarhombitrihex.lines2",
      "dodecarhombitrihex.2oneinthreebyshape",
      "dodecarhombitrihex.3byshape",
      "dodecarhombitrihex.3byshape2",
      "tetrakis.lines",
      "tetrakis.lines2",
      "tetrakis.2apart",
      "rhombille.lines",
      "rhombille.2oneinthree",
      "rhombille.2oneinthree2",
      "rhombille.2oneinthree3",
      "triakis.lines",
      "triakis.linkedpairs",
      "triakis.2oneinthree",
      "triakis.3mixed",
      "triakis.3paired",
      "cairo.lines",
      "cairo.lines2",
      "prismaticpent.lines",
      "prismaticpent.branchinglines",
      "prismaticpent.2oneinthree",
      "prismaticpent.3paired",
      "floret.lines",
      "floret.lines2",
      "floret.3paired",
      "deltoidal.lines",
      "deltoidal.lines2",
      "deltoidal.2oneinthree",
      "deltoidal.2oneinthree2",
      "deltoidal.3striped",
      "kisrhombille.lines",
      "kisrhombille.lines2",
      "kisrhombille.2apart",
      "kisrhombille.3mixed",
      "studdedtridual.dots",
      "studdedtridual.2byshape",
      "studdedtri2dual.lines",
      "studdedtri2dual.lines2",
      "studdedtri2dual.2colours",
      "studdedtri2dual.2oneinthree",
      "studdedtri2dual.3colours",
      "elongated2dual.lines",
      "elongated2dual.lines2",
      "elongated2dual.2oneinthreebyshape",
      "elongated2dual.2oneinthree",
      "elongated2dual.3byshape",
      "elongated3dual.lines",
      "elongated3dual.lines2",
      "elongated3dual.2oneinthreebyshape",
      "elongated3dual.2oneinthreebyshape2",
      "elongated3dual.2oneinthree",
      "trirhombitrihexdual.lines",
      "trirhombitrihexdual.lines2",
      "trirhombitrihexdual.2oneinthree",
      "trirhombitrihexdual.3colours",
      "trirhombitrihexdual.3colours2",
      "tritrunctrihexdual.lines",
      "tritrunctrihexdual.lines2",
      "fannedhexdual.lines",
      "fannedhexdual.lines2",
      "hexbandsdual.lines",
      "hexbandsdual.lines2",
      "hexbandsdual.2oneinthree",
      "hexbandsdual.3colours",
      "hexbandsdual.3colours2",
      "snubelongated2dual.lines",
      "snubelongated2dual.lines2",
      "snubelongated2dual.2oneinthreebyshape",
      "snubelongated2dual.2oneinthreebyshape2",
      "snubelongated2dual.3byshape",
      "snubelongateddual.lines",
      "snubelongateddual.lines2",
      "dissectedtrunchex2dual.lines",
      "dissectedtrunchex2dual.lines2",
      "dissectedtrunchex2dual.2oneinthree",
      "dissectedtrunchex2dual.2colours",
      "dissectedtrunchex2dual.3byshape",
      "squarerows2dual.lines",
      "squarerows2dual.lines2",
      "squarerows2dual.2oneinthreebyshape",
      "squarerows2dual.2oneinthree",
      "squarerows2dual.3byshape",
      "squarerows3dual.lines",
      "squarerows3dual.lines2",
      "squarerows3dual.2oneinthreebyshape",
      "squarerows3dual.2oneinthreebyshape2",
      "squarerows3dual.2oneinthree",
      "dissectedtrunchexdual.lines",
      "dissectedtrunchexdual.lines2",
      "dissectedtrunchexdual.2colours",
      "dissectedtrunchexdual.2oneinthree",
      "dissectedtrunchexdual.3byshape",
      "hexrowsdual.lines",
      "hexrowsdual.lines2",
      "hexrowsdual.2oneinthreebyshape",
      "hexrowsdual.2oneinthree",
      "hexrowsdual.3byshape",
      "dodecasquaredual.lines",
      "dodecasquaredual.lines2",
      "hexringsdual.lines",
      "hexringsdual.lines2",
      "hexringsdual.2oneinthreebyshape",
      "hexringsdual.2oneinthreebyshape2",
      "hexringsdual.3byshape",
      "squaretrihexdual.lines",
      "squaretrihexdual.lines2",
      "squaretrihexdual.2oneinthree",
      "squaretrihex2dual.lines",
      "squaretrihex2dual.lines2",
      "squaretrihex2dual.2oneinthree",
      "dodecarhombitrihexdual.lines",
      "dodecarhombitrihexdual.lines2",
      "dodecarhombitrihexdual.2oneinthreebyshape",
      "dodecarhombitrihexdual.2oneinthree",
      "dodecarhombitrihexdual.3byshape",
      "stackedbond.lines",
      "stackedbond.lines2",
      "stackedbond.2oneinthree",
      "stackedbond.2oneinthree2",
      "stackedbond.2oneinthree3",
      "runningbond.lines",
      "runningbond.lines2",
      "runningbond.2oneinthree",
      "runningbond.2oneinthree2",
      "runningbond.2oneinthree3",
      "basketweave.lines",
      "basketweave.lines2",
      "basketweave3.2oneinthree",
      "basketweave3.3mixed",
      "herringbone.lines",
      "herringbone.branchinglines",
      "herringbone.2oneinthree",
      "herringbone.2oneinthree2",
      "herringbone.3striped",
      "pentagon10.linkedpairs",
      "pentagon10.3mixed",
      "pentagon13.lines",
      "pentagon13.linkedpairs",
      "pentagon13.2striped",
      "pentagon15.linkedpairs",
      "pentagon15.3mixed",
      "offsetsquare.branchinglines",
      "offsetsquare.lines",
      "offsetsquare.2oneinthree",
      "offsetsquare.2oneinthree2",
      "offsetsquare.2oneinthree3",
      "staggeredtri.branchinglines",
      "staggeredtri.branchinglines2",
      "staggeredtri.2oneinthree",
      "staggeredtri.2apart",
      "staggeredtri.3apart",
      "pythagorean.lines",
      "pythagorean.lines2",
      "pythagorean.2oneinthree",
      "pythagorean.2oneinthree2",
      "pythagorean.3colours",
      "rotatedhex.lines",
      "rotatedhex.lines2",
      "rotatedhex.2oneinthreebyshape",
      "rotatedhex.2oneinthree",
      "rotatedhex.3byshape",
      "rotatedtri.lines",
      "rotatedtri.lines2",
      "rotatedtri.2oneinthreebyshape",
      "rotatedtri.3byshape",
      "threescaletri.lines",
      "threescaletri.lines2",
      "threescaletri.3colours",
      "threescaletri.3colours2",
      "threescaletri.3colours3",
      "star36a30.lines",
      "star36a30.lines2",
      "star36a30.2oneinthreebyshape",
      "star36a30.2oneinthree",
      "star36a30.3byshape",
      "star36a60.lines",
      "star36a60.lines2",
      "star36a60.2oneinthreebyshape",
      "star36a60.2oneinthree",
      "star36a60.3byshape",
      "star36a90.lines",
      "star36a90.lines2",
      "star36a90.2oneinthreebyshape",
      "star36a90.2oneinthree",
      "star36a90.3byshape",
      "star44a30.lines",
      "star44a30.lines2",
      "star44a30.2oneinthree",
      "star44a30.2oneinthree2",
      "star44a30.3colours",
      "star44a45.lines",
      "star44a45.lines2",
      "star44a45.2oneinthree",
      "star44a45.2oneinthree2",
      "star44a45.3colours",
      "star44a60.lines",
      "star44a60.lines2",
      "star44a60.2oneinthree",
      "star44a60.2oneinthree2",
      "star44a60.3colours",
      "star63a20.lines",
      "star63a20.lines2",
      "star63a20.2oneinthreebyshape",
      "star63a20.3byshape",
      "star63a30.lines",
      "star63a30.lines2",
      "star63a30.2oneinthreebyshape",
      "star63a30.3byshape",
      "star63a45.lines",
      "star63a45.lines2",
      "star63a45.2oneinthreebyshape",
      "star63a45.3byshape",
      "star333a20.lines",
      "star333a20.dots",
      "star333a20.2oneinthreebyshape",
      "star333a20.3byshape",
      "star333a20.3colours",
      "star333a30.lines",
      "star333a30.dots",
      "star333a30.2oneinthreebyshape",
      "star333a30.3byshape",
      "star333a30.3colours",
      "star333a40.lines",
      "star333a40.dots",
      "star333a40.2oneinthreebyshape",
      "star333a40.3byshape",
      "star333a40.3colours",
      "star464.lines",
      "star464.lines2",
      "star464.2byshape",
      "star464.2oneinthree",
      "star464.3colours",
      "star84.lines",
      "star84.lines2",
      "star84.2oneinthree",
      "star84.2oneinthree2",
      "star84.3colours",
      "star12124.lines",
      "star12124.lines2",
      "star12124.2oneinthree",
      "star12124.2oneinthree2",
      "star12124.3colours",
      "star338438.lines",
      "star338438.lines2",
      "star338438.2byshape",
      "star338438.2oneinthreebyshape",
      "star338438.3byshape",
      "star3383438.dots",
      "star3383438.2byshape",
      "star3383438.2byshape2",
      "star34838.lines",
      "star34838.dots",
      "star34838.2byshape",
      "star34838.2oneinthreebyshape",
      "star34838.2byshape2",
      "star55454.lines",
      "star55454.lines2",
      "star55454.2oneinthreebyshape",
      "star55454.3byshape",
      "star55454.3byshape2",
      "star4666.lines",
      "star4666.lines2",
      "star4666.2byshape",
      "star4666.2oneinthreebyshape",
      "star4666.2oneinthreebyshape2",
      "star46.lines",
      "star46.lines2",
      "star46.2byshape",
      "star46.2oneinthree",
      "star46.3colours",
      "star996.lines",
      "star996.lines2",
      "star996.2oneinthreebyshape",
      "star996.2oneinthree",
      "star996.3byshape",
      "star66.lines",
      "star66.lines2",
      "star66.2oneinthreebyshape",
      "star66.2oneinthree",
      "star66.3byshape",
      "star123.lines",
      "star123.lines2",
      "star123.2oneinthreebyshape",
      "star123.2oneinthree",
      "star123.3byshape",
      "star346312.2byshape",
      "star346312.2byshape2",
      "star346312.2byshape3",
      "star33312.2oneinthreebyshape",
      "star33312.2oneinthreebyshape2",
      "star33312.2oneinthreebyshape3",
      "star18183.lines",
      "star18183.lines2",
      "star18183.2oneinthreebyshape",
      "star18183.2oneinthree",
      "star18183.3byshape",
      "star3666.lines",
      "star3666.2oneinthreebyshape",
      "star3666.2byshape",
      "star3666.2oneinthreebyshape2",
      "star8386.lines",
      "star8386.lines2",
      "star8386.2oneinthreebyshape",
      "star8386.2oneinthreebyshape2",
      "star8386.3byshape",
      "star9393.lines",
      "star9393.lines2",
      "star9393.2oneinthree",
      "star9393.3colours",
      "star9393.3colours2",
      "penrose.rules",
      "kitedart.rules",
      "ammannbeenker.rules",
      "ammannbeenker.3apart",
      "tile11.rules",
      "spectre.rules",
      "hat.rules",
      "turtle.rules",
      "hatmetatiles.rules",
      "mystic.rules",
      "socolartaylor.rules",
      "phyllotaxis.rules",
      "klaassen.3apart",
      "pentaspiral5.rules",
      "pentaspiral6.rules",
      "pentaspiral7.rules",
      "sphinx.rules",
      "chair.rules",
      "ltetromino.rules",
      "trapezoid.rules",
      "trapezoid.3apart",
      "righttrapezoid.rules",
      "halftrapezoid.rules",
      "stretchedchair.rules",
      "rhombicl.rules",
      "rightisosceles.rules",
      "rightisosceles.3apart",
      "drafter.rules",
      "drafter.3apart",
      "ttetromino.rules",
      "fish.rules",
      "fish.3apart",
      "fish60.rules",
      "kissingsquares.rules",
      "kissingsquares.3apart",
      "kissingtriangles.rules",
      "kissingtriangles.3apart",
      "kissingchain.rules",
    ]);
    for (const level of COLOURED) {
      // matching rules and colourings: two groups
      expect(level.group).toBe(level.decor!.rules ? "rules" : "colourings");
      expect(levelByKey(level.key)).toBe(level);
      const plain = levelByKey(level.decor!.of)!;
      expect(level.name.startsWith(`${plain.name} · `)).toBe(true);
      // the plain board, tile for tile (by its real corners: a marked
      // aperiodic tile is cut where the tile across has a corner)
      const real = (ring: Level["ring"], cell: Piece[]): string =>
        spotKey(
          ring,
          cell.map((p) => ({ verts: p.verts.filter((_, i) => realCorners(ring, p.verts)[i]) })),
        );
      expect(level.cells.map((c) => real(level.ring, c))).toEqual(
        plain.cells.map((c) => real(plain.ring, c)),
      );
    }
  });

  it.each(part(COLOURED.map((l) => l.key)))(
    "%s: no more tiles than the plain board's per colour, every shared edge's two marks partners",
    (key) => {
      const level = levelByKey(key)!;
      const plain = levelByKey(level.decor!.of)!;
      const { colours: count, rules } = level.decor!;
      const marks = level.tiles.flatMap((t) => t.pieces.flatMap((p) => p.marks!));
      // colours alternate (each tile says what lies across it), or the
      // edges carry their own colour, alike both sides
      const alternate = marks.some((m) => colours(m) !== null);
      expect(marks.every((m) => (colours(m) !== null) === alternate)).toBe(true);
      if (rules) expect(level.tiles).toHaveLength(plain.tiles.length);
      else if (PATCH_MARKED.includes(plain.key)) {
        // an aperiodic colouring: proper — no two tiles of a colour share an
        // edge — and as many tray tiles as the choice found
        expect(marks.every((m) => colours(m)!.own !== colours(m)!.other)).toBe(true);
        expect(level.tiles).toHaveLength(APERIODIC_COLOURINGS[plain.key]!.tiles);
      } else {
        if (alternate && plain.tiles.length === 1) expect(level.tiles).toHaveLength(count);
        expect(level.tiles.length).toBeLessThanOrEqual(count * plain.tiles.length);
        // one tray tile per colour and shape: every cell of one colour and
        // plain kind is one kind of the tray
        const kinds = plainKinds(plain);
        const marked = plainKinds(level);
        const byGroup = new Map<string, Set<number>>();
        level.cells.forEach((_, i) => {
          const own = colours(level.cells[i]![0]!.marks![0]!)?.own ?? 0;
          const group = `${own}:${kinds[i]}`;
          byGroup.set(group, (byGroup.get(group) ?? new Set()).add(marked[i]!));
        });
        for (const group of byGroup.values()) expect(group.size).toBe(1);
      }
      const all = sides(level);
      let shared = 0;
      for (const [edge, mark] of all) {
        const [a, b] = edge.split(">");
        const across = all.get(`${b}>${a}`);
        if (across === undefined) continue;
        shared++;
        expect(across).toBe(partner(mark));
      }
      expect(shared).toBeGreaterThan(0);
      if (!rules && alternate) {
        // each kind is its colour all round, painted so
        level.tiles.forEach((t, kind) => {
          const own = new Set(t.pieces.flatMap((p) => p.marks!.map((m) => colours(m)!.own)));
          expect(own.size).toBe(1);
          expect(level.colours[kind]).toContain(`paint-${[...own][0]}`);
        });
        expect(new Set(level.colours.flatMap((c) => c.match(/paint-\d/g) ?? [])).size).toBe(count);
      }
    },
  );

  it("rests a marked tray's tiles of one outline all the same way round, a mirror image as its mirror", () => {
    for (const level of COLOURED) {
      const { ring } = level;
      // a tray tile's real corners, moved to their centre (N·v − Σ), turned
      // by ζ^k and mirrored or not
      const outline = (s: Shape, k: number, flip: boolean): string => {
        const pts = s.pieces.flatMap(({ verts }) => {
          const real = realCorners(ring, verts);
          return verts
            .filter((_, i) => real[i])
            .map((v) => ring.mul(ring.zeta(k), flip ? ring.conj(v) : v));
        });
        const sum = pts.reduce((a, v) => ring.add(a, v), ring.zero);
        return pts
          .map((v) => ring.key(ring.sub(v.map((x) => x * pts.length) as Cyc, sum)))
          .sort()
          .join("|");
      };
      const held = new Map<string, Set<string>>();
      for (const tile of level.tiles) {
        if (tile.pieces.length !== 1) continue;
        let canon = "";
        for (const flip of [false, true])
          for (let k = 0; k < ring.n; k++) {
            const key = outline(tile, k, flip);
            if (!canon || key < canon) canon = key;
          }
        // a tile and its mirror image in the upright are held alike — but
        // for one that is its own mirror image, which is only itself turned
        const own = outline(tile, 0, false);
        const mirror = outline(tile, ring.n / 2, true);
        const symmetric = [...Array(ring.n).keys()].some((k) => outline(tile, k, true) === own);
        const way = symmetric || own < mirror ? own : mirror;
        held.set(canon, (held.get(canon) ?? new Set()).add(way));
      }
      for (const ways of held.values()) expect(ways.size, level.key).toBe(1);
    }
  });

  it("keeps one of every pair of colourings that make the same tray: rows, not columns too, nor a mirror image", () => {
    const signatures = COLOURED.map(
      (l) => `${l.decor!.of}|${l.decor!.rules}|${l.mirror}|${traySignature(l.tiles, l.mirror)}`,
    );
    expect(new Set(signatures).size).toBe(signatures.length);
  });

  it("reads a tray's mirror image as the tray: each tile reflected, marks and all", () => {
    // V[3⁶; 3³.4²]₁'s lined house pentagon has no turn of its own, so a
    // mirror can only be read off where its marks lie — two lined levels
    // once listed were each other's mirror image, one puzzle
    const { tiles, mirror } = levelByKey("elongated2dual.lines")!;
    expect(mirror).toBe(true);
    const flip = (t: Shape): Shape => ({
      ...t,
      pieces: posed(t, { rot: 0, flip: true, t: t.ring.zero }),
    });
    const mirrored = tiles.map(flip);
    // turned and moved: the same tray
    const turned = tiles.map((t) => ({
      ...t,
      pieces: posed(t, { rot: 2, flip: false, t: t.ring.one }),
    }));
    expect(traySignature(turned)).toBe(traySignature(tiles));
    // the whole tray mirrored: the same up to a mirror
    expect(traySignature(mirrored)).toBe(traySignature(tiles));
    // two of the house pentagon, which is not its own mirror image, against
    // it beside its mirror image: one puzzle only where tiles flip
    const house = tiles.findIndex(
      (t, i) => traySignature([t, t]) !== traySignature([t, mirrored[i]!]),
    );
    expect(house).toBeGreaterThanOrEqual(0);
    const pair = [tiles[house]!, tiles[house]!];
    const chiralPair = [tiles[house]!, mirrored[house]!];
    expect(traySignature(chiralPair)).not.toBe(traySignature(pair));
    expect(traySignature(chiralPair, true)).toBe(traySignature(pair, true));
  });

  it("finds each regular board's lattice from its cells, the one its colourings are painted on", () => {
    const Z12 = cyclotomic(12);
    const hand: [string, Cyc, Cyc][] = [
      ["squares", Z4.one, Z4.zeta(1)],
      ["triangles", Z12.one, Z12.zeta(2)],
      ["hexagons", Z12.add(Z12.zeta(1), Z12.zeta(-1)), Z12.add(Z12.zeta(3), Z12.zeta(1))],
    ];
    for (const [key, u, v] of hand) {
      const { ring, cells } = levelByKey(key)!;
      const found = latticeOf(ring, cells);
      // each basis a whole combination of the other: one lattice
      const spans = (p: Cyc, q: Cyc, w: Cyc): boolean => {
        const [px, py] = ring.toXY(p);
        const [qx, qy] = ring.toXY(q);
        const [wx, wy] = ring.toXY(w);
        const det = px * qy - py * qx;
        const i = Math.round((wx * qy - wy * qx) / det);
        const j = Math.round((px * wy - py * wx) / det);
        return ring.eq(
          w,
          p.map((x, n) => i * x + j * q[n]!),
        );
      };
      for (const w of [u, v]) expect(spans(found.u, found.v, w), key).toBe(true);
      for (const w of [found.u, found.v]) expect(spans(u, v, w), key).toBe(true);
    }
  });

  it("keeps at most two lined and three coloured levels on each other uniform tiling, each 2-uniform one, each Laves one, each 2-isohedral one, each bond, each pentagonal and isogonal tiling and each star tiling", () => {
    for (const [key] of [
      ...UNIFORM,
      ...TWO_UNIFORM,
      ...LAVES,
      ...TWO_ISOHEDRAL_KEYED,
      ...RECTANGLES,
      ...PENTAGONAL,
      ...ISOGONAL,
      ...STARS,
    ]) {
      const marked = COLOURED.filter((l) => l.decor!.of === key);
      expect(marked.filter((l) => l.decor!.rules).length, key).toBeLessThanOrEqual(RULES_CAP);
      expect(marked.filter((l) => !l.decor!.rules).length, key).toBeLessThanOrEqual(COLOURS_CAP);
      // every uniform, Laves, pentagonal and isogonal tiling and every bond
      // has some; a 2-uniform or 2-isohedral one may have none as hard as its
      // plain board
      if (![...TWO_UNIFORM, ...TWO_ISOHEDRAL_KEYED].some(([two]) => two === key))
        expect(marked.length, key).toBeGreaterThan(0);
    }
    for (const family of [TWO_UNIFORM, TWO_ISOHEDRAL_KEYED])
      expect(
        family.filter(([key]) => COLOURED.some((l) => l.decor!.of === key)).length,
      ).toBeGreaterThan(family.length / 2);
  });

  // The full choice on the 2-uniform tilings of a dozen or more translation
  // classes takes from half a minute to six (hexrings, nineteen classes), and
  // on the 2-isohedral tilings of most classes from ten seconds to four, and
  // on the pentagonal type 15's twelve two minutes, and on the star tilings
  // 3.4.8.3.8*15° and 3.3.3.12*30°.3.3.12*30° about two minutes each:
  // those are left to `npm run colourings` (`SLOW_CHOICE`), and their listed paintings
  // are checked only by building them (`paintedLevel` throws on one
  // that no longer makes a level) and by the tests above.
  it.each(
    part(
      [
        ...UNIFORM,
        ...TWO_UNIFORM,
        ...LAVES,
        ...TWO_ISOHEDRAL_KEYED,
        ...RECTANGLES,
        ...PENTAGONAL,
        ...ISOGONAL,
        ...STARS,
      ].filter(([key]) => !SLOW_CHOICE.includes(key)),
    ),
  )(
    "%s: src/colourings.json is in step with the choice (npm run colourings)",
    (key, box) => {
      const plain = levelByKey(key)!;
      expect(chooseColourings(plain, box)).toEqual(
        (colouringsData as Record<string, unknown>)[key],
      );
    },
    30_000,
  );

  it.each(part(COLOURED_LATTICES))(
    "%s: src/colourings.json lists every painting worth a level (npm run colourings)",
    (key, lattice) => {
      expect(regularColourings(levelByKey(key)!, lattice)).toEqual(
        (colouringsData as Record<string, unknown>)[key],
      );
    },
    30_000,
  );

  it.each(part([...RECTANGLES, ...PENTAGONAL, ...ISOGONAL]))(
    "%s: painted on tiles cut alike, a kind each, every piece of a side meeting one piece across",
    (key, box) => {
      const plain = makeFirstBoard(key);
      const base = paintBase(plain);
      const { ring } = base;
      // as many tiles as the plain board's, the same real corners, each
      // kind cut alike all round — a brick into steps (the stacked bond, edge
      // to edge, not at all), a pentagon where some copy's side is met
      // part-way (twice on type 10's, once on the others'), an isogonal
      // tiling's polygons where a corner lands on them (the Pythagorean's
      // small square, the rotated hexagonal's triangle, nowhere)
      expect(base.tiles).toHaveLength(plain.tiles.length);
      expect(base.cells).toHaveLength(plain.cells.length);
      const corners = (piece: { verts: readonly unknown[] }): number => piece.verts.length;
      expect(base.tiles.map((t) => corners(t.pieces[0]!)).sort((a, b) => a - b)).toEqual(
        (
          {
            stackedbond: [4],
            runningbond: [6],
            basketweave: [6],
            basketweave3: [8],
            herringbone: [6],
            pentagon10: [7],
            pentagon13: [6],
            pentagon15: [6],
            offsetsquare: [8],
            staggeredtri: [6],
            pythagorean: [4, 8],
            rotatedhex: [3, 12],
            rotatedtri: [6, 6],
            threescaletri: [3, 6, 9],
          } as Record<string, number[]>
        )[key],
      );
      // every cell is its kind's tile, cut as it is
      const kinds = new Set(base.tiles.map((t) => corners(t.pieces[0]!)));
      for (const cell of base.cells) expect(kinds.has(corners(cell[0]!))).toBe(true);
      const real = (cell: Piece[]): string =>
        cell[0]!.verts
          .filter((_, i) => realCorners(ring, cell[0]!.verts)[i])
          .map((v) => ring.key(v))
          .sort()
          .join("|");
      expect(base.cells.map(real).sort()).toEqual(plain.cells.map(real).sort());
      // no corner of the wider patch lies part-way along a window tile's
      // side: edge to edge, every piece of a side meeting one piece across,
      // as a painting needs
      const context = periodicContext(base, box);
      const points = new Map<string, Cyc>();
      for (const cell of context)
        for (const { verts } of cell) for (const v of verts) points.set(ring.key(v), v);
      for (const cell of base.cells)
        for (const { verts } of cell)
          verts.forEach((a, i) => {
            const b = verts[(i + 1) % verts.length]!;
            for (const p of points.values()) expect(strictlyBetween(ring, a, b, p)).toBe(false);
          });
    },
  );

  it("holds a marked tile so that it fits no cell as the tray has it, where it can", () => {
    // squares striped across rest striped up and down: one turn to lay them
    const lined = new Puzzle(levelByKey("squares.lines")!);
    expect(lined.canTurn()).toBe(true);
    expect((lined.level.turn * 360) / lined.level.ring.n).toBe(90);
    const cell = lined.level.cells[4]!; // the second row's first, in the rim's corner
    const c = centroid(cell[0]!.verts.map((v) => lined.level.ring.toXY(v)));
    // with the rim free, a corner tile goes either way; an inner one is
    // pinned only by its neighbours: lay the bottom row, then the next row's
    // first tile has one way to go
    for (const below of lined.level.cells.slice(0, 4)) lined.place(0, below, 1);
    expect(lined.snap(0, c, 0.2, 0)).toBeNull();
    expect(lined.snap(0, c, 0.2, 1)).not.toBeNull();
    // a checkerboard's tile is the same whichever way it rests
    expect(new Puzzle(levelByKey("squares.2apart")!).canTurn()).toBe(false);
  });

  it("refuses a tile of the wrong colour", () => {
    const p = new Puzzle(levelByKey("squares.2apart")!);
    const { ring } = p.level;
    const [first, second] = p.level.cells;
    p.layOwn();
    const tile = p.tiles.find((t) => spotKey(ring, t.pieces) === spotKey(ring, second!))!;
    p.lift(tile.id);
    const c = centroid(second![0]!.verts.map((v) => ring.toXY(v)));
    // the checkerboard's two tiles: the right one lands, the other does not
    expect(p.snap(tile.kind, c, 0.2, 0)).not.toBeNull();
    expect(p.snap(1 - tile.kind, c, 0.2, 0)).toBeNull();
    expect(first).toBeDefined();
  });

  it("leaves a colouring of one tile to the lined boards, and colours every regular board in two tiles", () => {
    // a colouring whose tiles all read alike plays as a lined board does
    for (const level of COLOURED.filter((l) => !l.decor!.rules))
      expect(level.tiles.length).toBeGreaterThan(levelByKey(level.decor!.of)!.tiles.length);
    // the hexagons can't alternate in two colours: a third of them one colour
    for (const plain of ["squares", "triangles", "hexagons"])
      expect(
        COLOURED.some((l) => l.decor!.of === plain && !l.decor!.rules && l.tiles.length === 2),
        plain,
      ).toBe(true);
    const third = levelByKey("hexagons.2oneinthree2")!;
    // the blue hexagons apart, each ringed by red: red across every side
    expect(third.need).toEqual([12, 8]);
    const ringed = third.tiles[1]!.pieces[0]!.marks!.map((m) => colours(m)!);
    expect(ringed.every(({ own, other }) => own !== other)).toBe(true);
  });

  it("draws a colour as a half disc on the edge in its pair's colour, the same from both sides", () => {
    expect(pairClass(0, 1)).toBe("pair-01");
    expect(pairClass(2, 0)).toBe(pairClass(0, 2));
    const apart = levelByKey("squares.2apart")!;
    const apartParts = decorParts(loopsOf(apart.ring, apart.tiles[0]!.pieces));
    expect(apartParts.map((p) => p.class)).toEqual(["decor band pair-01"]);
    // the other colour's tile draws the very same band
    expect(decorParts(loopsOf(apart.ring, apart.tiles[1]!.pieces))[0]!.class).toBe(
      "decor band pair-01",
    );
    // four half discs, each an arc closed along its edge
    expect(apartParts[0]!.d.match(/A/g)).toHaveLength(4);
    // where colours touch, the same: each half disc its pair's colour, and
    // none where the tile across is its own — the hexagons a third of them blue
    const level = levelByKey("hexagons.2oneinthree2")!;
    level.tiles.forEach((t, kind) => {
      const marks = t.pieces[0]!.marks!.map((m) => colours(m)!);
      const own = marks[0]!.own;
      expect(level.colours[kind]).toContain(`paint-${own}`);
      const across = [...new Set(marks.filter((m) => m.other !== own).map((m) => m.other))];
      expect(decorParts(loopsOf(level.ring, t.pieces)).map((p) => p.class)).toEqual(
        across.map((c) => `decor band ${pairClass(own, c)}`),
      );
    });
    for (const coloured of COLOURED.filter((l) => !l.decor!.rules))
      for (const t of coloured.tiles)
        expect(decorParts(loopsOf(coloured.ring, t.pieces)).map((p) => p.class)).not.toContain(
          "decor line",
        );
  });

  const LINED = COLOURED.filter((l) =>
    l.tiles.every((t) => t.pieces[0]!.marks!.every((m) => m === LINE || m === END || m === BLANK)),
  );
  it.each(part(LINED.map((l) => l.key)))(
    "%s: no line ends in a tile — it is cut back to half discs, which meet only half discs",
    (key) => {
      const level = levelByKey(key)!;
      expect(level.decor!.rules).toBe(true);
      // "dots" where every line was cut back to half discs, else lines
      const hasLine = level.tiles.some((t) => t.pieces[0]!.marks!.includes(LINE));
      if (level.tiles.length > 1) expect(level.decor!.label).toMatch(hasLine ? /^lines/ : /^dots/);
      const marks = sides(level);
      for (const t of level.tiles) {
        const lines = t.pieces[0]!.marks!.filter((m) => m === LINE).length;
        expect(lines).not.toBe(1);
      }
      // across every shared edge, a line meets a line and a half disc a half disc
      for (const [edge, mark] of marks) {
        const [a, b] = edge.split(">");
        const across = marks.get(`${b}>${a}`);
        if (across !== undefined && (mark === LINE || mark === END)) expect(across).toBe(mark);
      }
    },
  );

  it("draws a line cut back as a half disc, and no line", () => {
    const tile = { ring: Z4, pieces: square(0, 0, [END, BLANK, BLANK, BLANK]) };
    const parts = decorParts(loopsOf(Z4, tile.pieces));
    expect(parts.map((p) => p.class)).toEqual(["decor dot"]);
    // 3.12²'s: a dodecagon's line runs on through it, and two lines that
    // would end in its triangles are cut back to half discs
    const lined = levelByKey("trunchex.lines2")!;
    const twelve = lined.tiles.find((t) => t.pieces[0]!.verts.length === 12)!;
    expect(decorParts(loopsOf(lined.ring, twelve.pieces)).map((p) => p.class)).toEqual([
      "decor dot",
      "decor line",
    ]);
  });

  it("draws a line between two edges further apart about where their lines meet, square on to each", () => {
    // a dodecagon lined on edges 0 and 3: a quarter turn apart
    const Z12 = cyclotomic(12);
    const twelve = regular(Z12, 12).pieces[0]!.verts;
    const marks = twelve.map((_, i) => (i === 0 || i === 3 ? LINE : BLANK));
    const tile = { ring: Z12, pieces: [piece(twelve, undefined, marks)] };
    const xy = twelve.map((v) => Z12.toXY(v));
    const [line] = decorParts(loopsOf(Z12, tile.pieces));
    expect(line!.class).toBe("decor line");
    expect(line!.d).toMatch(/^M[^A-Z]*A[^A-Z]*$/);
    const centre = meet(xy, 0, 3);
    if (centre === null || centre === "parallel") throw new Error("the lines meet");
    for (const i of [0, 3]) {
      const [a, b] = [xy[i]!, xy[(i + 1) % 12]!];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      // the centre lies on the edge's line, so the circle crosses the edge
      // square on at its middle
      const along = (mid[0]! - centre[0]) * (b[1] - a[1]) - (mid[1]! - centre[1]) * (b[0] - a[0]);
      expect(along).toBeCloseTo(0, 9);
    }
    // the arc's radius reaches both middles
    const r = Number(line!.d.split("A")[1]!.split(" ")[0]);
    const [a, b] = [xy[0]!, xy[1]!];
    expect(r).toBeCloseTo(
      Math.hypot((a[0] + b[0]) / 2 - centre[0], (a[1] + b[1]) / 2 - centre[1]),
      3,
    );
    // opposite edges never meet: straight across
    expect(meet(xy, 0, 6)).toBe("parallel");
  });

  it("draws a line from edge to edge, ending on each edge's middle, or a half disc alone", () => {
    const num = (d: string): number[] => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    // squares: straight across
    const squares = levelByKey("squares.lines")!;
    const [sq] = decorParts(loopsOf(squares.ring, squares.tiles[0]!.pieces));
    expect(sq!.class).toBe("decor line");
    expect(sq!.d).toMatch(/^M[^A-Z]*L[^A-Z]*$/);
    // triangles: round the corner two lined edges share, a circle about it
    // through both their middles — inside the tile, square on to each edge
    const triangles = levelByKey("triangles.lines")!;
    const tile = triangles.tiles[0]!;
    const xy = tile.pieces[0]!.verts.map((v) => triangles.ring.toXY(v));
    const [tri] = decorParts(loopsOf(triangles.ring, tile.pieces));
    expect(tri!.d).toMatch(/^M[^A-Z]*A[^A-Z]*$/);
    const [x0, y0, r, , , , , x1, y1] = num(tri!.d);
    expect(r).toBeCloseTo(0.5, 4);
    const mids = xy.map((a, i) => {
      const b = xy[(i + 1) % xy.length]!;
      return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    });
    const lined = tile.pieces[0]!.marks!.flatMap((m, i) => (m === LINE ? [mids[i]!] : []));
    for (const [x, y] of [
      [x0, y0],
      [x1, y1],
    ])
      expect(lined.some(([mx, my]) => Math.hypot(mx! - x!, my! - y!) < 1e-3)).toBe(true);
    // one lined edge: a half disc there, two tiles making one disc
    const pairs = levelByKey("triangles.linkedpairs")!;
    expect(decorParts(loopsOf(pairs.ring, pairs.tiles[0]!.pieces)).map((p) => p.class)).toEqual([
      "decor dot",
    ]);
  });

  // a path's subpaths, each as its numbers: its start first, its end last
  const subpaths = (d: string): number[][] =>
    d
      .split("M")
      .filter((s) => s)
      .map((s) => (s.match(/-?\d+(\.\d+)?/g) ?? []).map(Number));

  it("draws three lines on a tile as one between two, the third branching off it square on", () => {
    // the staggered triangular's triangle, each side cut at its middle, its
    // bottom side's two halves and the right side's lower half lined
    const s = Math.sqrt(3);
    const xy: [number, number][] = [
      [0, 0],
      [0.5, 0],
      [1, 0],
      [0.75, s / 4],
      [0.5, s / 2],
      [0.25, s / 4],
    ];
    const marks = [LINE, LINE, LINE, BLANK, BLANK, BLANK];
    const [line] = decorParts([{ xy, marks }]);
    expect(line!.class).toBe("decor line");
    const [arch, branch] = subpaths(line!.d) as [number[], number[]];
    expect(subpaths(line!.d)).toHaveLength(2);
    // round the cut between the bottom side's halves, middle to middle
    expect(arch.slice(0, 2)).toEqual([0.25, 0]);
    expect(arch.slice(-2)).toEqual([0.75, 0]);
    // the branch straight on from the right side's middle, along its
    // inward normal, ending on the arch: a quarter side from the cut
    expect(line!.d).toMatch(/M0\.8750 0\.2165L/);
    const [bx, by] = branch.slice(-2) as [number, number];
    expect(Math.hypot(bx - 0.5, by)).toBeCloseTo(0.25, 2);
    const along: [number, number] = [bx - 0.875, by - s / 8];
    const inward: [number, number] = [-s / 2, -0.5];
    expect(along[0] * inward[1] - along[1] * inward[0]).toBeCloseTo(0, 3);
    expect(along[0] * inward[0] + along[1] * inward[1]).toBeGreaterThan(0);
  });

  it.each([
    "staggeredtri.branchinglines",
    "staggeredtri.branchinglines2",
    "offsetsquare.branchinglines",
    "prismaticpent.branchinglines",
    "herringbone.branchinglines",
    "trihex.lines",
    "tritrunctrihex.lines",
    "squarerows3dual.lines",
  ])("%s: lines meeting in a tile branch off one line, with no end left inside", (key) => {
    const level = levelByKey(key)!;
    let branching = 0;
    for (const t of level.tiles) {
      const [loop] = loopsOf(level.ring, t.pieces);
      const { xy, marks } = loop!;
      const m = xy.length;
      const mids = marks!.flatMap((mark, i) => {
        if (mark !== LINE) return [];
        const [a, b] = [xy[i]!, xy[(i + 1) % m]!];
        return [[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]];
      });
      if (mids.length < 3) continue;
      branching++;
      const line = decorParts([loop!]).find((p) => p.class === "decor line")!;
      const paths = subpaths(line.d);
      // one line between two lined edges, and a branch from each other one
      expect(paths).toHaveLength(mids.length - 1);
      const onEdge = ([x, y]: number[]): number =>
        mids.findIndex(([mx, my]) => Math.hypot(mx! - x!, my! - y!) < 1e-3);
      const ends = [...paths.map((p) => onEdge(p.slice(0, 2))), onEdge(paths[0]!.slice(-2))];
      expect(ends.every((e) => e >= 0)).toBe(true);
      expect(new Set(ends).size).toBe(mids.length);
      // each branch ends inside the tile, on the line, never on an edge
      for (const p of paths.slice(1)) expect(onEdge(p.slice(-2))).toBe(-1);
    }
    expect(branching).toBeGreaterThan(0);
  });

  // a star tiling's lined levels with a line on a star: their stars' lines
  // run through the middle, never round a dent, where they would leave the
  // tile — but for two round one point, which go round it
  const starLines = (t: Shape): number[] =>
    starLike(t) ? t.pieces[0]!.marks!.flatMap((mark, i) => (mark === LINE ? [i] : [])) : [];
  const STAR_LINED = LINED.filter(
    (l) =>
      STARS.some(([key]) => key === l.decor!.of) && l.tiles.some((t) => starLines(t).length > 1),
  );
  it.each(part(STAR_LINED.map((l) => l.key)))(
    "%s: a star's lines leave each edge square on and stay inside the star",
    (key) => {
      const level = levelByKey(key)!;
      const num = (d: string): number[] => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      for (const t of level.tiles) {
        const lined = starLines(t);
        if (lined.length < 2) continue;
        const [loop] = loopsOf(level.ring, t.pieces);
        const { xy } = loop!;
        const m = xy.length;
        const line = decorParts([loop!]).find((p) => p.class === "decor line")!;
        const mid = (i: number): number[] => {
          const [a, b] = [xy[i]!, xy[(i + 1) % m]!];
          return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        };
        // two round one point: an arc about it, as on any tile
        const [i, j] = lined as [number, number];
        if (lined.length === 2 && (j === (i + 1) % m || i === (j + 1) % m) && /A/.test(line.d)) {
          // the corner the two edges share is a point: it turns left
          const at = j === (i + 1) % m ? j : i;
          const [p, tip, q] = [xy[(at - 1 + m) % m]!, xy[at]!, xy[(at + 1) % m]!];
          expect(line.d).toMatch(/^M[^A-Z]*A[^A-Z]*$/);
          expect(
            (tip[0] - p[0]) * (q[1] - tip[1]) - (tip[1] - p[1]) * (q[0] - tip[0]),
          ).toBeGreaterThan(0);
          continue;
        }
        // else straight runs and quadratics only: no arc round a corner
        expect(line.d).toMatch(/^[MLQ0-9 .-]*$/);
        const inside = ([x, y]: number[]): boolean => {
          let winding = false;
          for (let e = 0; e < m; e++) {
            const [a, b] = [xy[e]!, xy[(e + 1) % m]!];
            if (
              a[1] > y! !== b[1] > y! &&
              x! < a[0] + ((y! - a[1]) * (b[0] - a[0])) / (b[1] - a[1])
            )
              winding = !winding;
          }
          return winding;
        };
        const starts = new Set<number>();
        for (const d of line.d.split("M").filter((s) => s)) {
          const [, ...steps] = d.split(/(?=[LQ])/);
          const start = num(d).slice(0, 2);
          // from a lined edge's middle (to the drawing's four decimals),
          // square on to it
          const edge = lined.find(
            (e) => Math.hypot(mid(e)[0]! - start[0]!, mid(e)[1]! - start[1]!) < 1e-3,
          );
          expect(edge).toBeDefined();
          starts.add(edge!);
          const [a, b] = [xy[edge!]!, xy[(edge! + 1) % m]!];
          const next = num(steps[0]!);
          const along =
            ((next[0]! - start[0]!) * (b[0] - a[0]) + (next[1]! - start[1]!) * (b[1] - a[1])) /
            Math.hypot(b[0] - a[0], b[1] - a[1]);
          expect(Math.abs(along)).toBeLessThan(2e-4);
          // every point of it inside the star
          let at = start;
          for (const step of steps) {
            const n = num(step);
            const [c, end] = step[0] === "Q" ? [n.slice(0, 2), n.slice(2, 4)] : [null, n];
            for (let k = 1; k < 16; k++) {
              const u = k / 16;
              const p = c
                ? [0, 1].map(
                    (h) => (1 - u) ** 2 * at[h]! + 2 * (1 - u) * u * c[h]! + u * u * end[h]!,
                  )
                : [0, 1].map((h) => at[h]! + (end[h]! - at[h]!) * u);
              expect(inside(p), `${key}: ${p}`).toBe(true);
            }
            at = end;
          }
        }
        // a subpath from every lined edge but the one the first runs out to
        expect(starts.size).toBe(lined.length - 1);
      }
    },
  );

  it("draws a line on an irregular tile as a curve square on to each edge: a kite's, a rhombus's", () => {
    const num = (d: string): number[] => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const s = Math.sqrt(3);
    // a kite (V3.4.6.4's), two neighbouring edges lined, 1 and √3 long;
    // and a 60° rhombus (V3.6.3.6's), two opposite edges lined —
    // parallel, but not facing each other
    const kite: [number, number][] = [
      [0, 0],
      [1, 0],
      [1.5, s / 2],
      [0, s],
    ];
    const rhombus: [number, number][] = [
      [0, 0],
      [1, 0],
      [1.5, s / 2],
      [0.5, s / 2],
    ];
    for (const [xy, i, j] of [
      [kite, 1, 2],
      [rhombus, 0, 2],
    ] as const) {
      const marks = xy.map((_, n) => (n === i || n === j ? LINE : BLANK));
      const [line] = decorParts([{ xy: [...xy], marks }]);
      expect(line!.class).toBe("decor line");
      expect(line!.d).toMatch(/^M[^A-Z]*C[^A-Z]*$/);
      const [x0, y0, c1x, c1y, c2x, c2y, x1, y1] = num(line!.d) as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const mid = (n: number): [number, number] => {
        const [a, b] = [xy[n]!, xy[(n + 1) % xy.length]!];
        return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      };
      // from one lined edge's middle to the other's
      expect(Math.hypot(x0 - mid(i)[0], y0 - mid(i)[1])).toBeLessThan(1e-3);
      expect(Math.hypot(x1 - mid(j)[0], y1 - mid(j)[1])).toBeLessThan(1e-3);
      // leaving each square on: the control point's step along the edge is 0
      const along = (n: number, [px, py]: [number, number], [cx, cy]: [number, number]): number => {
        const [a, b] = [xy[n]!, xy[(n + 1) % xy.length]!];
        return (cx - px) * (b[0] - a[0]) + (cy - py) * (b[1] - a[1]);
      };
      expect(along(i, [x0, y0], [c1x, c1y])).toBeCloseTo(0, 3);
      expect(along(j, [x1, y1], [c2x, c2y])).toBeCloseTo(0, 3);
    }
  });

  it("gives the Penrose rhombi their arrows: a single and a double on each, two kinds of tile", () => {
    const rules = levelByKey("penrose.rules")!;
    expect(rules.tiles).toHaveLength(2);
    expect(rules.mirror).toBe(false);
    for (const t of rules.tiles) {
      const kinds = t.pieces[0]!.marks!.map((m) => arrow(m)!.kind).sort();
      expect(kinds).toEqual([1, 1, 2, 2]);
      // two arcs about opposite corners, one of each kind
      const parts = decorParts(loopsOf(rules.ring, t.pieces));
      expect(parts.map((p) => p.class)).toEqual(["decor arc", "decor arc double"]);
      for (const p of parts) expect(p.d.match(/A/g)).toHaveLength(1);
    }
    // the arrows break the rhombi's half-turn symmetry: they need turning
    for (const t of rules.tiles) expect(selfTurns(t)).toEqual([0]);
    expect(new Puzzle(rules).solve()).toBe(true);
  });

  it("gives Penrose's kites and darts his vertex rule: no kite fills a dart's notch", () => {
    const rules = levelByKey("kitedart.rules")!;
    expect(rules.tiles).toHaveLength(2);
    expect(rules.mirror).toBe(false);
    const angleAt = (xy: [number, number][], v: number): number => {
      const m = xy.length;
      const [p, h, n] = [xy[(v - 1 + m) % m]!, xy[v]!, xy[(v + 1) % m]!];
      const a = Math.atan2(p[1] - h[1], p[0] - h[0]) - Math.atan2(n[1] - h[1], n[0] - h[0]);
      return ((((a * 180) / Math.PI) % 360) + 360) % 360;
    };
    // the arrows on the two edges at a corner: pointing into it, or out
    const into = (marks: number[], v: number): [boolean, boolean] => {
      const m = marks.length;
      return [arrow(marks[(v - 1 + m) % m]!)!.forward, !arrow(marks[v]!)!.forward];
    };
    const corners = rules.tiles.map((t) => {
      const xy = t.pieces[0]!.verts.map((v) => rules.ring.toXY(v));
      return xy.map((_, v) => ({
        angle: Math.round(angleAt(xy, v)),
        arrows: into(t.pieces[0]!.marks!, v),
      }));
    });
    const tail = corners.flat().find((c) => c.angle === 144)!; // the kite's
    const notch = corners.flat().find((c) => c.angle === 216)!; // the dart's
    // round the kite's tail its arrows point out, into the dart's notch in:
    // the two edges a kite would share there cannot both agree
    expect(tail.arrows).toEqual([false, false]);
    expect(notch.arrows).toEqual([true, true]);
    for (const t of rules.tiles) {
      expect(t.pieces[0]!.marks!.map((m) => arrow(m)!.kind).sort()).toEqual([3, 3, 4, 4]);
      expect(decorParts(loopsOf(rules.ring, t.pieces)).map((p) => p.class)).toEqual([
        "decor arc",
        "decor arc double",
      ]);
    }
    expect(new Puzzle(rules).solve()).toBe(true);
  });
});
