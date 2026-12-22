// The levels. A level is a region (exact loops in its ring), the tile kinds
// the tray offers, and whether a tile may be turned over. Levels follow
// Hypersweeper's flat boards — the same tilings and outlines, at a size a hand
// can fill tile by tile, each as near a square as its tiling allows (the
// Board-shape convention in docs/agents/difficulty.md): 4×4 squares, 4 rows
// of 6 triangles, 5 rows of 4 hexagons. Each is built here from the same cells, on the same
// lattice, as the Hypersweeper builder it mirrors, and its region is their
// outline; the unit tests check the cells against that builder.

import catalog from "@tiling/data/catalog.json";
import boardsData from "./boards.json";
import {
  ARCH_TILINGS,
  ammannBeenkerFrames,
  archTemplate,
  kiteDartLegs,
  penroseLegs,
} from "@tiling/geometry";
import {
  KNOBS,
  KNOB_SIZES,
  LINE,
  MAX_COLOURS,
  SEAM_FLAT,
  SEAM_S,
  SEAM_Z,
  arrowMark,
  colourMark,
  colours as colourPair,
  knobMark,
  labelMark,
  seamMark,
} from "./geometry/marks";
import { jigsawPoints } from "./view/curve";
import { cyclotomic, type Cyc, type Ring } from "./geometry/cyclotomic";
import { templateWindow, type XY } from "./geometry/fromTemplate";
import { CONVEX_TILINGS, convexWindow } from "./geometry/convex";
import { lavesWindow } from "./geometry/laves";
import { piecePatch, piecePatchFrames } from "./geometry/pieces";
import { repTilePatch } from "./geometry/repTile";
import { WEDGE_SPIRAL, spiralPatch } from "./geometry/spiral";
import { aperiodicPatch } from "./geometry/aperiodic";
import { SOCOLAR_TAYLOR_PATCH, socolarTaylorPatch, stCell } from "./geometry/socolarTaylor";
import { hatFrames, hatPatch, type HatTile } from "./geometry/hat";
import { starSteps, starTiling, starWindow } from "./geometry/stars";
import { girihPeriodicWindow, girihSteps, girihTiling, girihWindow, Z10 } from "./geometry/girih";
import { GROWN, grownPatch, grownTiling, grownWindow } from "./geometry/grown";
import {
  adjacency,
  deriveRules,
  locate,
  refine,
  windowCells,
  type ChosenColouring,
  type FramedPatch,
  type RefinedPatch,
  type WindowCell,
} from "./patchMarks";
import aperiodicColouringsData from "./aperiodicColourings.json";
import { ccw, outline } from "./geometry/outline";
import { cutAlike } from "./geometry/cutAlike";
import colouringsData from "./colourings.json";
import { HEESCH, heeschPatch } from "./heesch";
import { POLYFORM_LEVELS, polyformBoard } from "./polyformLevels";
import levelIndexData from "./levelIndex.json";
import markedBoardsData from "./markedBoards.json";
import {
  latticeOf,
  paintingOf,
  sameEdges,
  split,
  traySignature,
  type Lattice,
  type Painting,
  type PaintingParams,
} from "./colourings";
import {
  curveOnto,
  piece,
  posed,
  realCorners,
  restFlat,
  selfTurns,
  sides,
  starLike,
  signedArea,
  turnsOnto,
  turnsOntoPieces,
  OUT,
  type Bulge,
  type Piece,
  type Shape,
} from "./geometry/shape";

export interface Level {
  key: string;
  /** The key of the tiling's first board — the level's own key there, and
   * what the catalog lists it by — and which of its `boards` this is, from 1.
   * A tiling's boards are windows cut from it in different places
   * (`boards.json`), each its own level with its own stars. */
  base: string;
  board: number;
  boards: number;
  label: string;
  ring: Ring;
  /** Outer loop counter-clockwise, any holes clockwise. */
  region: Cyc[][];
  /** On a level of round tiles, each region loop's curve, edge by edge (see
   * `Shape.curve`): the curve of the tile of `cells` that lies along it. */
  regionCurves?: Bulge[][];
  /** On a jigsaw level (`jigsawOf`), each region loop's marks, edge by edge:
   * the mark of the tile of `cells` that lies along it, which the tile laid
   * there must have — so the rim is cut as the tiles along it are. Every
   * other level's rim takes any mark. */
  regionMarks?: number[][];
  /** The tray: one shape per tile kind, fewest sides first, each always in
   * supply — regular, but for the Laves and 2-isohedral levels; one polygon,
   * but for a tile of several pieces (the fish) — and, for a round tile (the
   * Spectre), its `curve`. */
  tiles: Shape[];
  /** Per kind, its tiles' CSS classes: `sides-<n>`, coloured by side count —
   * or `pieces`, for a tile of several — and `twin` too on a kind coloured as
   * one before it (the two quadrilaterals of a 2-isohedral level), so the two
   * look apart — and `third` on any after that (the third of three rhombi). */
  colours: string[];
  /** Tiles may be mirrored as well as turned. */
  mirror: boolean;
  /** Per kind, the step between the ways the board turns it, as a power of ζ
   * — 60° for a triangle among triangles, 30° for the squares of 3.4.6.4 — or
   * 0 where every tile of that kind sits the same way. */
  turns: number[];
  /** What one press of the rotate control turns *every* tray tile by: the
   * largest step that reaches every way any kind is turned (30° on 3.4.6.4, so
   * its triangles and hexagons pass through turns they never fit at), or 0
   * where nothing ever needs turning and the control is left out. A tile lands
   * only as it is held. */
  turn: number;
  /** Per kind, how many tiles of it the board it was cut from takes — the
   * number on its pile. Using more is allowed; using exactly these, kind by
   * kind — every pile down to 0 — is worth a star. */
  need: number[];
  /** The board the level was cut from, tile by tile: one way to finish it,
   * not the only one — any exact cover wins (six triangles where a hexagon
   * was are fine), so a player can wander off it, and may have to take tiles
   * back off to finish. Each cell is its pieces, counter-clockwise, with
   * their round edges' curves on a level of round tiles. */
  cells: Piece[][];
  /** The tiling's vertex configurations — the polygons round a vertex, in
   * order: [[4, 4, 4, 4]] for squares, [[3, 4, 6, 4]] for the
   * rhombitrihexagonal; a 2-uniform tiling has two. A dual's are the
   * primal's — what its tiles' corners follow. None for a rep-tile, whose
   * tiles meet part-way along each other's sides. Not enforced. */
  configs: number[][];
  /** What the game calls the level: its configuration (`notation`), 3.4.6.4,
   * or for a 2-uniform tiling both, as Hypersweeper's catalog writes them,
   * [3⁶; 3⁴.6]₁ — the subscript telling apart two tilings with the same pair.
   * A name that says what meets at a point, not how the board is made. */
  name: string;
  /** Which family of tilings the level is in — the list's sections. */
  group: GroupKey;
  /** A vertex configuration every vertex *must* keep, for a level whose
   * puzzle is that rule — a tile then lands only where every point it touches
   * can still become it (`vertexRuleLevel`, the `.vertex` levels of the
   * uniform tilings). */
  rule?: number[];
  /** For a level on a Hypersweeper tiling window, which: the tiling and the
   * window `archimedeanBoard(tiling, nx, ny)` takes — unless the tiling had to
   * be `turned` (radians) to lay its edges on the ring, when the window is cut
   * in the turned frame instead. */
  window?: {
    tiling: string;
    nx: number;
    ny: number;
    turned: number;
    /** For a board after the first, where its square is centred, in the
     * template's own coordinates — the `centre` that `archimedeanBoard` cuts
     * the same window at. */
    centre?: XY;
  };
  /** For a Laves level, the uniform tiling it is the dual of; for a
   * 2-isohedral one, the 2-uniform tiling. */
  dualOf?: string;
  /** For a rep-tile level, how many times Hypersweeper's tile (`SUBSTITUTIONS`
   * in @tiling/geometry, keyed as the level is) was inflated — the board its
   * builder makes with that many `levels`. */
  inflations?: number;
  /** For a rep-tile of several pieces — one Hypersweeper has no board for
   * (a minesweeper cell is one polygon), defined here in `PIECE_TILES` and
   * keyed as the level is — how many times it was grown. */
  pieceTile?: { inflations: number };
  /** For a polyform level — a polyomino, polyiamond or polyhex filling a big
   * copy of itself, or a plain outline (src/polyformLevels.ts) — the grid it
   * is a polyform of. */
  polyform?: { grid: "square" | "triangle" | "hexagon" };
  /** For a convex tiling Hypersweeper has no board for, defined here in
   * `geometry/convex.ts` and keyed as the level is. */
  convex?: true;
  /** For a spiral level, the arguments Hypersweeper's builder for it
   * (`phyllotaxisBoard`, `klaassenBoard`, `pentaSpiral5Board`…, keyed as the
   * level is) makes it with: how far the spiral is grown, and how many of its
   * centremost tiles are kept. */
  spiral?: { rings: number; keep: number };
  /** For an aperiodic level, Hypersweeper's board it is cut from (`mode`:
   * `penroseBoard`, `kiteDartBoard`, `ammannBeenkerBoard`, `spectreBoard` —
   * keyed as the level is, but for Tile(1,1), which is the Spectre's board
   * with straight edges) and the arguments its builder makes it with: how
   * many substitutions grow the patch, and how many tiles its centred window
   * keeps. */
  aperiodic?: { mode: string; depth: number; keep: number; variant: number };
  /** For the Socolar–Taylor tile — an aperiodic monotile Hypersweeper has no
   * board for (a minesweeper cell is one polygon; this tile is nineteen),
   * defined here in `geometry/socolarTaylor.ts` — how many rings of its patch
   * round the middle hexagon the board keeps. */
  socolarTaylor?: { rings: number };
  /** For a Heesch level — a polyform that tiles nothing, ringed by as many
   * coronas of itself as it can be (src/heesch.ts, found by research/heesch)
   * — its Heesch number: how many coronas the board is. There is no tiling
   * past its rim to show. */
  heesch?: { number: number };
  /** For a level of the hat's family — the hat, the turtle or the hat's four
   * metatiles, cut in `geometry/hat.ts` from the patch Hypersweeper's boards
   * of them are cut from (`hatMetatiles` in @tiling/geometry) — which tile, how many substitutions grow the H
   * metatile its patch is, and how many tiles its centred window keeps. */
  hat?: { tile: HatTile; depth: number; keep: number; centre?: number };
  /** For a star tiling's level — one Hypersweeper has no board for, defined
   * here in `geometry/stars.ts` and keyed as the level is — the edge of its
   * window's square, and for a board after the first where that square is
   * centred. */
  star?: { box: number; centre?: XY };
  /** For a periodic girih tiling's level — Hypersweeper has no board for
   * it either: defined here in `geometry/girih.ts`, keyed as the level is —
   * the edge of its window's square, and for a board after the first where
   * that square is centred. Its tiles carry girih strapwork, drawn only. */
  girihTiling?: { box: number; centre?: XY };
  /** For the self-similar girih level, from `geometry/girih.ts`: how many
   * times the decagon its patch grows from is cut, how many tiles its
   * centred window keeps, and for a board after the first the tile it is
   * centred on. Its tiles carry girih strapwork, drawn only. */
  girih?: { depth: number; keep: number; centre?: number };
  /** For an aperiodic level Rep-tiles grows itself (`GROWN` in
   * `geometry/grown.ts`, keyed as the level is): how many times its patch is
   * grown, how many tiles its centred window keeps, and for a board after the
   * first the tile it is centred on. */
  grown?: { depth: number; keep: number; centre?: number };
  /** For a level whose tiles carry marks (geometry/marks.ts): the plain
   * level whose board it is, in how many colours (1 for `rules`: a matching
   * rule in one colour — lines across the tiles, made from a colouring by
   * drawing a line across every edge between two tiles that would be one
   * colour (src/colourings.ts), or the Penrose rhombi's arrows), and what it
   * is called after the plain level's name — "2 colours, striped". A
   * jigsaw level (`jigsawOf`) names the colouring it is drawn from
   * (`jigsaw`), and the size its knobs are drawn at (`size`, an index into
   * `KNOB_SIZES`). */
  decor?: Decor;
}

/** What a marked level marks its tiles with (`Level.decor`). */
export interface Decor {
  of: string;
  colours: number;
  rules: boolean;
  label: string;
  jigsaw?: string;
  size?: number;
  /** On a vertex-rule level, the configuration every point must keep
   * (`Level.rule`): its tiles are the plain ones, so it is on every board. */
  vertex?: number[];
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}

/** Cells of one piece each, as most builders make them. */
const whole = (cells: Cyc[][]): Cyc[][][] => cells.map((c) => [c]);

/**
 * A level from the exact cells of its board, each its pieces (one, but for a
 * tile of several). The tray, the turns, the piles
 * and the region are all read off the cells, so nothing about a level is
 * stated twice: each distinct side count is a tile kind, held in the tray
 * resting on a flat side (the regular polygon as `regular` builds it, turn 0);
 * how a cell of that kind is turned from there is measured exactly; and the
 * rotate step is the largest that still reaches every way the board turns
 * that kind from flat — so pointy-top hexagons need turning, though they all
 * sit alike.
 *
 * `round`, for a tile with round edges (the Spectre), is how the first edge of
 * each kind's tray tile bulges — the first half of the side it rests on —
 * the rest alternating, out and in, round the tile; every cell takes its
 * kind's curve, and the region's rim the curve of the cell along it. Or it
 * is each cell's curves, piece by piece, as the cells run: a marked Spectre's
 * kinds rest on whichever sides their marks ask, so its curves are its plain
 * board's, edge for edge, and each kind's tray tile takes its first cell's.
 *
 * `marks`, for a coloured or lined level (src/colourings.ts), are each cell's
 * edge marks, piece by piece, edge by edge as its vertices run (see
 * geometry/marks.ts): cells alike but for their marks are different kinds,
 * and a kind's turns count its marks. `paints`, each cell's colour on a
 * coloured level, paint each kind (`paint-<c>`) instead of its side count —
 * the first colour among its cells, where cells of several colours read
 * alike and are one kind (a striped board's).
 */
function makeLevel(
  key: string,
  label: string,
  ring: Ring,
  cells: Cyc[][][],
  group: GroupKey,
  configs: number[][],
  name = notation(configs[0]!),
  round?: Bulge | Bulge[][][],
  marks?: number[][][],
  paints?: number[],
): Level {
  // The tile kinds: cells alike up to a turn, or up to a turn and a mirror —
  // a mirrored copy is the same kind, flipped (the kisrhombille's triangles).
  // Each kind's tray tile is its first cell resting flat on its longest side.
  type Kind = { shape: Shape; mirrored: Shape; ks: number[]; flipped: boolean; paint: number };
  const kinds: Kind[] = [];
  // how each cell sits: its kind, turned by ζ^rot, mirrored if `flip`
  const sits: { cell: Cyc[][]; kind: Kind; rot: number; flip: boolean; i: number }[] = [];
  for (const [i, raw] of cells.entries()) {
    const cell = raw.map((p) => ccw(ring, p));
    const own = marks?.[i];
    if (own && cell.some((p, q) => p !== raw[q]))
      throw new Error(`${key}: a marked cell must be listed counter-clockwise`);
    let found = false;
    for (const kind of kinds) {
      const direct = turnsOnto(kind.shape, cell, own);
      const flipped = direct.length ? [] : turnsOnto(kind.mirrored, cell, own);
      if (direct.length || flipped.length) {
        const rot = (direct[0] ?? flipped[0])!;
        kind.ks.push(rot);
        if (!direct.length) kind.flipped = true;
        sits.push({ cell, kind, rot, flip: !direct.length, i });
        kind.paint = Math.min(kind.paint, paints?.[i] ?? 0);
        found = true;
        break;
      }
    }
    if (!found) {
      const shape = restFlat(ring, cell, own);
      const mirrored = { ring, pieces: posed(shape, { rot: 0, flip: true, t: ring.zero }) };
      const kind = {
        shape,
        mirrored,
        ks: [turnsOnto(shape, cell, own)[0]!],
        flipped: false,
        paint: paints?.[i] ?? 0,
      };
      kinds.push(kind);
      sits.push({ cell, kind, rot: kind.ks[0]!, flip: false, i });
    }
  }
  // A marked tile rests, where it can, on a side that leaves it fitting none
  // of the board's cells as the tray holds it: its marks are the puzzle, and
  // the tray should not hand over the turn — squares striped across are held
  // striped up and down. (An unmarked tile rests on its first longest side,
  // as ever, and a marked one that fits every cell whichever way it rests —
  // a checkerboard's — does too.)
  if (marks) {
    const fitsAsHeld = (shape: Shape, rots: number[]): boolean => {
      const period = selfTurns(shape).find((k) => k > 0) ?? ring.n;
      return rots.some((r) => r % period === 0);
    };
    // `kind`'s first cell rested from its corner q on: its first longest
    // side from there that the whole tile lies above
    const restAt = (kind: Kind, q: number): Shape => {
      const first = sits.find((s) => s.kind === kind)!;
      const verts = first.cell[0]!;
      const own = marks[first.i]![0]!;
      return restFlat(
        ring,
        [[...verts.slice(q), ...verts.slice(0, q)]],
        [[...own.slice(q), ...own.slice(0, q)]],
      );
    };
    // how each of `kind`'s cells sits for its tray tile `shape`, each flipped
    // or not as it was: null if one does not
    const rotsFor = (kind: Kind, shape: Shape, mirrored: Shape): number[] | null => {
      const rots = sits
        .filter((s) => s.kind === kind)
        .map((s) => turnsOnto(s.flip ? mirrored : shape, s.cell, marks[s.i])[0]);
      return rots.some((r) => r === undefined) ? null : (rots as number[]);
    };
    const settle = (kind: Kind, shape: Shape, mirrored: Shape, rots: number[]): void => {
      kind.shape = shape;
      kind.mirrored = mirrored;
      kind.ks = rots;
      sits.filter((s) => s.kind === kind).forEach((s, n) => (s.rot = rots[n]!));
    };
    const mirrorOf = (shape: Shape): Shape => ({
      ring,
      pieces: posed(shape, { rot: 0, flip: true, t: ring.zero }),
    });
    for (const kind of kinds) {
      const first = sits.find((s) => s.kind === kind)!;
      if (first.cell.length !== 1) continue;
      if (!fitsAsHeld(kind.shape, kind.ks)) continue;
      for (let q = 1; q < first.cell[0]!.length; q++) {
        const shape = restAt(kind, q);
        const mirrored = mirrorOf(shape);
        const rots = rotsFor(kind, shape, mirrored);
        if (!rots || fitsAsHeld(shape, rots)) continue;
        settle(kind, shape, mirrored, rots);
        break;
      }
    }
    // …but tiles of one outline, marked differently, all rest the same way
    // round — the one that leaves fewest of them fitting as held, then the
    // one most of them rest at already: a tray of one shape at two angles
    // reads as two shapes (Klaassen's heptagons, the rhombille's rhombi). A
    // tile and its mirror image are one outline, and rest as mirror images
    // side by side do (the kisrhombille's triangles). An outline is a tile's
    // real corners, moved to their centre: N·v − Σ
    const outlineAt = (shape: Shape, k = 0, flip = false): string => {
      const pts = shape.pieces.flatMap(({ verts }) => {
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
    // how a tray tile is held, the same for a tile and its mirror image in
    // the upright (x ↦ −x: conjugate, then turn half round) — but for an
    // outline that is its own mirror image, whose mirror image is only
    // itself turned: that must be held as the rest are
    const heldAt = (shape: Shape): string => {
      const own = outlineAt(shape);
      const symmetric = [...Array(ring.n).keys()].some((k) => outlineAt(shape, k, true) === own);
      if (symmetric) return own;
      const mirror = outlineAt(shape, ring.n / 2, true);
      return own < mirror ? own : mirror;
    };
    const outlines = new Map<string, Kind[]>();
    for (const kind of kinds) {
      if (kind.shape.pieces.length !== 1) continue;
      let canon = "";
      for (const flip of [false, true])
        for (let k = 0; k < ring.n; k++) {
          const key = outlineAt(kind.shape, k, flip);
          if (!canon || key < canon) canon = key;
        }
      outlines.set(canon, [...(outlines.get(canon) ?? []), kind]);
    }
    for (const group of outlines.values()) {
      const held = group.map((kind) => heldAt(kind.shape));
      if (new Set(held).size < 2) continue;
      // every way each kind can rest, by the outline it rests at
      const ways = group.map((kind) => {
        const byOutline = new Map<string, Shape>();
        const m = sits.find((s) => s.kind === kind)!.cell[0]!.length;
        for (let q = 0; q < m; q++) {
          const shape = restAt(kind, q);
          const at = heldAt(shape);
          if (!byOutline.has(at)) byOutline.set(at, shape);
        }
        return byOutline;
      });
      let best: { fit: number; already: number; plan: [Shape, Shape, number[]][] } | null = null;
      for (const at of ways[0]!.keys()) {
        if (!ways.every((w) => w.has(at))) continue;
        const plan: [Shape, Shape, number[]][] = [];
        for (const [n, kind] of group.entries()) {
          const shape = ways[n]!.get(at)!;
          const mirrored = mirrorOf(shape);
          const rots = rotsFor(kind, shape, mirrored);
          if (!rots) break;
          plan.push([shape, mirrored, rots]);
        }
        if (plan.length < group.length) continue;
        const fit = plan.filter(([shape, , rots]) => fitsAsHeld(shape, rots)).length;
        const already = held.filter((h) => h === at).length;
        if (!best || fit < best.fit || (fit === best.fit && already > best.already))
          best = { fit, already, plan };
      }
      if (best) group.forEach((kind, n) => settle(kind, ...best.plan[n]!));
    }
  }
  const area = (s: Shape): number =>
    s.pieces.reduce((sum, p) => sum + signedArea(p.verts.map((v) => ring.toXY(v))), 0);
  kinds.sort(
    (a, b) => sides(a.shape) - sides(b.shape) || area(a.shape) - area(b.shape) || a.paint - b.paint,
  );
  const tiles = kinds.map((k) => k.shape);
  const colour = (s: Shape): string =>
    group === "heesch"
      ? "heesch"
      : s.pieces.length > 1
        ? "pieces"
        : starLike(s)
          ? "star"
          : `sides-${sides(s)}`;
  const colours = tiles.map((t, i) => {
    if (paints) return `${colour(t)} paint paint-${kinds[i]!.paint}`;
    const before = tiles.slice(0, i).filter((u) => colour(u) === colour(t)).length;
    // a second kind of star is a colour of its own, not the rose twin
    if (before && colour(t) === "star") return "star star-2";
    return `${colour(t)}${before ? " twin" : ""}${before > 1 ? " third" : ""}`;
  });
  const region = outline(ring, cells.flat());
  let regionCurves: Bulge[][] | undefined;
  if (Array.isArray(round)) {
    // each kind's tray tile, curved as its first cell is (the cell it was
    // read off, so held as it is: never flipped)
    for (const kind of kinds) {
      const first = sits.find((s) => s.kind === kind)!;
      const own = {
        ring,
        pieces: first.cell.map((verts, q) => piece(verts, round[first.i]![q])),
      };
      const held = posed(kind.shape, { rot: first.rot, flip: false, t: ring.zero });
      const curved = curveOnto(
        own,
        held.map((p) => p.verts),
      );
      kind.shape.pieces.forEach((p, q) => {
        p.curve = curved[q]!.curve!;
      });
    }
  } else if (round) {
    for (const { shape } of kinds) {
      for (const p of shape.pieces) {
        if (p.verts.length % 2) throw new Error(`${key}: round edges alternate, in pairs`);
        p.curve = p.verts.map((_, i) => (i % 2 ? -round : round) as Bulge);
      }
    }
  }
  // each cell's pieces, with their curves: the kind's, turned onto them
  const laid: Piece[][] = sits.map(({ cell, kind, rot, flip, i }) =>
    round
      ? curveOnto({ ring, pieces: posed(kind.shape, { rot, flip, t: ring.zero }) }, cell)
      : cell.map((verts, q) => piece(verts, undefined, marks?.[i]?.[q])),
  );
  if (round) regionCurves = rimOf(key, ring, region, laid, (p, i) => p.curve![i]!);
  // A kind's rotate step: the largest that reaches, from resting flat, every
  // way the board turns it (`period` turns it back to itself).
  const turns = kinds.map(({ shape, ks }) => {
    const period = selfTurns(shape).find((k) => k > 0) ?? ring.n;
    const step = ks.reduce((g, k) => gcd(g, k % period), period);
    return step === period ? 0 : step;
  });
  const need = kinds.map((k) => k.ks.length);
  const mirror = kinds.some((k) => k.flipped);
  const turn = turns.reduce((g, k) => gcd(g, k), 0);
  return {
    key,
    base: key,
    board: 1,
    boards: 1,
    label,
    ring,
    region,
    ...(regionCurves ? { regionCurves } : {}),
    tiles,
    colours,
    mirror,
    turns,
    turn,
    need,
    cells: laid,
    configs,
    name,
    group,
  };
}

/** Along each edge of `region`'s loops, what `get` reads off the edge of
 * `cells` that runs along it, the same way round (a cell's curve or mark
 * there); throws where a rim edge is no cell's whole edge. */
function rimOf<T>(
  key: string,
  ring: Ring,
  region: readonly Cyc[][],
  cells: readonly (readonly Piece[])[],
  get: (p: Piece, edge: number) => T,
): T[][] {
  const along = new Map<string, T>();
  for (const cell of cells)
    for (const p of cell)
      p.verts.forEach((a, i) => {
        const b = p.verts[(i + 1) % p.verts.length]!;
        along.set(`${ring.key(a)}>${ring.key(b)}`, get(p, i));
      });
  return region.map((loop) =>
    loop.map((a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      const k = `${ring.key(a)}>${ring.key(b)}`;
      if (!along.has(k)) throw new Error(`${key}: a rim edge is no cell's whole edge`);
      return along.get(k)!;
    }),
  );
}

/** A board of the first-run tutorial (src/tutorial.ts): a level made from
 * its exact cells like any other, one piece each, but never listed, dealt or
 * measured. */
export function tutorialLevel(key: string, label: string, ring: Ring, cells: Cyc[][]): Level {
  return makeLevel(key, label, ring, whole(cells), "regular", [], label);
}

/** A level on a `box`-edge square window of one of Hypersweeper's periodic
 * tilings (see `templateWindow`), keyed and labelled as the tiling is. A
 * uniform tiling is named by its one vertex configuration; a 2-uniform one by
 * the pair in Hypersweeper's catalog, which the tests also hold its inner
 * vertices to. */
function windowLevel(tiling: string, box: number, at?: Variant): Level {
  const spec = ARCH_TILINGS.find((t) => t.key === tiling);
  if (!spec) throw new Error(`unknown tiling ${tiling}`);
  const t = archTemplate(tiling);
  const { ring, cells, turned, centre } = windowCut(tiling, box, at);
  const size = boxOf(box, at);
  const window = {
    tiling,
    nx: size / t.width,
    ny: size / t.height,
    turned,
    ...(at === undefined ? {} : { centre }),
  };
  if (spec.family === "uniform") {
    return {
      ...makeLevel(tiling, spec.label, ring, whole(cells), "uniform", [spec.config]),
      window,
    };
  }
  if (spec.family === "rectangle" || spec.family === "pentagonal" || spec.family === "isogonal") {
    // A bond has no vertex configuration to be named by (a brick corner can
    // land part-way along a neighbour's side), nor has a pentagonal tiling
    // one (its corners are of two or three kinds, three or four tiles round
    // each), so each goes by Hypersweeper's name for it, and its config is the
    // tile, as Hypersweeper's is. An isogonal tiling's vertices are all alike,
    // but its config counts the tiles round one — the one whose side runs
    // through it among them — not corners in order, and two of the family
    // share each count (4.4.4, 3⁴), so it goes by Hypersweeper's name too.
    const level = makeLevel(
      tiling,
      spec.label,
      ring,
      whole(cells),
      spec.family,
      [spec.config],
      spec.label,
    );
    return { ...level, window };
  }
  const written = NOTATIONS[tiling];
  if (!written) throw new Error(`no notation for ${tiling} in data/catalog.json`);
  return {
    ...makeLevel(
      tiling,
      spec.label,
      ring,
      whole(cells),
      "2-uniform",
      parseNotation(written),
      written,
    ),
    window,
  };
}

/** The `box`-edge square window of `tiling` (see `templateWindow`), moved
 * `at` steps of 1/GRID of the tiling's domain each way off its centre and
 * grown by its third, in quarter edges. */
function windowCut(tiling: string, box: number, at?: Variant) {
  const spec = ARCH_TILINGS.find((t) => t.key === tiling);
  // (an isogonal window can leave a lone tile at a corner, touching nothing
  // else kept: the rotated hexagonal does at every box up to 85 tiles)
  return templateWindow(tiling, boxOf(box, at), {
    dropStrays: spec?.family === "isogonal",
    offset: gridOffset(tiling, at),
  });
}

/** The edge of a window's square `box`, grown as `at` says. */
function boxOf(box: number, at?: Variant): number {
  return typeof at === "object" ? box + (at[2] ?? 0) * BOX_STEP : box;
}

/** `at`, a step on the grid a window's square is moved on, as a vector in
 * the template's coordinates. */
function gridOffset(tiling: string, at?: Variant): XY {
  if (at === undefined) return [0, 0];
  if (typeof at === "number") throw new Error(`${tiling}: a window moves by a step, not ${at}`);
  const t = archTemplate(tiling);
  return [(at[0] / GRID) * t.width, (at[1] / GRID) * t.height];
}

const Z4 = cyclotomic(4);
const Z12 = cyclotomic(12);

/** a·u + b·v, for small integers a and b. */
function combo(a: number, u: Cyc, b: number, v: Cyc): Cyc {
  return u.map((x, i) => a * x + b * v[i]!);
}

/** Hypersweeper's `squareBoard(rows, cols)`: unit squares, `cols` wide. */
export function squareCells(rows: number, cols: number): Cyc[][] {
  const cells: Cyc[][] = [];
  const at = (x: number, y: number): Cyc => combo(x, Z4.one, y, Z4.zeta(1));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++)
      cells.push([at(c, r), at(c + 1, r), at(c + 1, r + 1), at(c, r + 1)]);
  }
  return cells;
}

/**
 * Hypersweeper's `triangleGridBoard(rows, rowWidth)`: `rows` rows of
 * `rowWidth` unit triangles, alternately up and down, every row starting at
 * the left edge — so the sides zigzag. The builder's lattice point (kx, ky) is
 * (kx/2, ky·√3/2) with y down, and every vertex has kx + ky odd; here that
 * point is m + ky·ζ⁻² (ζ⁻² is half a side right and a row down) with
 * m = (kx − 1 − ky)/2 — the same lattice, shifted to start at 0.
 */
export function triangleGridCells(rows: number, rowWidth: number): Cyc[][] {
  const at = (kx: number, ky: number): Cyc => {
    if ((kx + ky) % 2 !== 1) throw new Error("triangle lattice: kx + ky must be odd");
    return combo((kx - 1 - ky) / 2, Z12.one, ky, Z12.zeta(-2));
  };
  const cells: Cyc[][] = [];
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < rowWidth; i++) {
      // the builder's triangleVertices(i, r, up)
      const up = (r + i) % 2 === 0;
      cells.push(
        up
          ? [at(i, r + 1), at(i + 2, r + 1), at(i + 1, r)]
          : [at(i, r), at(i + 2, r), at(i + 1, r + 1)],
      );
    }
  }
  return cells;
}

/** A pointy-top unit hexagon about the origin, counter-clockwise from its
 * bottom corner. */
const HEXAGON: Cyc[] = [9, 11, 1, 3, 5, 7].map((k) => Z12.zeta(k));

/**
 * Hypersweeper's `hexBoard(rows, cols)`: pointy-top hexagons of circumradius
 * 1 in odd-r offset rows — each odd row half a hexagon to the right. A step
 * along a row is √3 across, ζ + ζ⁻¹; a row down is ζ⁻¹ − ζ³ (down-right) or
 * that less a step (down-left), taken alternately.
 */
export function hexCells(rows: number, cols: number): Cyc[][] {
  const along = Z12.add(Z12.zeta(1), Z12.zeta(-1));
  const downRight = Z12.sub(Z12.zeta(-1), Z12.zeta(3));
  const downLeft = Z12.sub(downRight, along);
  const cells: Cyc[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowStart = combo(Math.ceil(r / 2), downRight, Math.floor(r / 2), downLeft);
    for (let c = 0; c < cols; c++) {
      const centre = combo(1, rowStart, c, along);
      cells.push(HEXAGON.map((v) => Z12.add(centre, v)));
    }
  }
  return cells;
}

/** Hypersweeper's names for its tiling families (`menu.familyLabels` in the
 * shared data), by its keys — its Laves family is keyed `dual`. */
const FAMILY_LABELS = catalog.menu.familyLabels as Record<string, string>;

const familyLabel = (key: string): string => {
  const label = FAMILY_LABELS[key];
  if (!label) throw new Error(`no family label for ${key} in data/catalog.json`);
  return label;
};

/** The families the levels come in, in the order the catalog shows them,
 * named as Hypersweeper names them, with its plain-words hints. */
export const GROUPS = [
  {
    key: "regular",
    name: familyLabel("regular"),
    hint: "One regular shape throughout: triangles, squares or hexagons",
  },
  {
    key: "uniform",
    name: familyLabel("uniform"),
    hint: "Two or three shapes, same at every corner",
  },
  {
    key: "2-uniform",
    name: familyLabel("2-uniform"),
    hint: "Regular shapes, two kinds of corner",
  },
  {
    key: "star-angle",
    // (Hypersweeper has no such family, so no label of its for it)
    name: "Adjustable angle",
    hint: "The four whose stars' points may take any angle in a range — each here at three",
  },
  {
    key: "star",
    name: "Fixed angle",
    hint: "Eighteen that tile with their stars at one angle only",
  },
  {
    key: "laves",
    name: familyLabel("dual"),
    hint: "The uniform tilings' duals — one shape throughout",
  },
  {
    key: "2-isohedral",
    name: familyLabel("2-isohedral"),
    hint: "The 2-uniform tilings' duals — two shapes, neither regular",
  },
  {
    key: "pentagonal",
    name: familyLabel("pentagonal"),
    hint: "One convex pentagon throughout, found 1918 to 2015 — or regular ones, with rhombi",
  },
  {
    key: "hexagonal",
    // (Hypersweeper has no such family, so no label of its for it)
    name: "Convex hexagons",
    hint: "The three types of convex hexagon that tile — there are no others",
  },
  {
    key: "girih",
    // (Hypersweeper has no such family, so no label of its for it)
    name: "Girih",
    hint: "Islamic strapwork's five tiles — decagon, pentagon, hexagon, bowtie, rhombus",
  },
  {
    key: "isogonal",
    name: familyLabel("isogonal"),
    hint: "Regular shapes, every corner alike — but a corner can meet mid-side",
  },
  {
    key: "rectangle",
    name: familyLabel("rectangle"),
    hint: "One brick throughout, laid in a bond — corners can meet mid-side",
  },
  {
    key: "reptile",
    name: familyLabel("reptile"),
    hint: "One tile, filled with smaller copies of itself",
  },
  {
    key: "packing",
    // (Hypersweeper has no such family, so no label of its for it)
    name: "Packings",
    hint: "One shape, filling a plain outline exactly: a rectangle, a triangle, a hexagon",
  },
  {
    key: "spiral",
    name: familyLabel("spiral"),
    hint: "One tile, wound round a centre in spiral arms",
  },
  {
    key: "aperiodic",
    name: familyLabel("aperiodic"),
    hint: "A window onto a tiling that repeats nowhere",
  },
  {
    key: "heesch",
    // (Hypersweeper has no such family, so no label of its for it)
    name: "Heesch",
    hint: "A shape that tiles nothing, in every ring of itself it can have",
  },
] as const;

/** A level's family: one of `GROUPS`, or for a level of marked tiles (its
 * `decor`) what it marks them with — listed with the tiling it marks, not as
 * a family of its own (`markedOf`). */
export type GroupKey =
  (typeof GROUPS)[number]["key"] | "rules" | "colourings" | "jigsaw" | "vertex";

const NOTATIONS = catalog.tilingNotations as Record<string, string>;

/** The vertex configurations in a written name, "[3⁶; 3⁴.6]₁" or "3.4.6.4". */
export function parseNotation(written: string): number[][] {
  const digits = (s: string): number =>
    Number([...s].map((c) => (SUPERSCRIPT.includes(c) ? SUPERSCRIPT.indexOf(c) : c)).join(""));
  return written
    .replace(/^\[|\][₀-₉]*$/g, "")
    .split(";")
    .map((part) =>
      part
        .trim()
        .split(".")
        .flatMap((term) => {
          const m = /^(\d+)([⁰¹²³⁴⁵⁶⁷⁸⁹]*)$/.exec(term);
          if (!m) throw new Error(`parseNotation: cannot read ${term} in ${written}`);
          return new Array<number>(m[2] ? digits(m[2]) : 1).fill(Number(m[1]));
        }),
    );
}

/** The 2-uniform tilings and each one's window (`box`, in edges): the
 * squarest near two or three dozen tiles that keeps one outline and has both
 * kinds of vertex inside it, found by scanning sizes. studdedtri2 is turned
 * like the snub hexagonal, and its squarest such window is 47 tiles. */
export const TWO_UNIFORM: [string, number][] = [
  ["studdedtri", 5.2],
  ["studdedtri2", 5.2],
  ["elongated2", 4],
  ["elongated3", 4.5],
  ["trirhombitrihex", 4.8],
  ["tritrunctrihex", 7.2],
  ["fannedhex", 5.2],
  ["hexbands", 7],
  ["snubelongated2", 4.8],
  ["snubelongated", 4.4],
  ["dissectedtrunchex2", 5.8],
  ["squarerows2", 4],
  ["squarerows3", 5],
  ["dissectedtrunchex", 4.8],
  ["hexrows", 5.2],
  ["dodecasquare", 11.2],
  ["hexrings", 7.2],
  ["squaretrihex", 5.5],
  ["squaretrihex2", 5.5],
  ["dodecarhombitrihex", 8.5],
];

/** A Laves level: the dual of a uniform tiling, cut `box` uniform edges square
 * (see `lavesWindow`), named V and the configuration — V3.4.6.4 is the tiling
 * whose every tile has corners where 3, 4, 6 and 4 tiles meet. Keyed and
 * labelled as Hypersweeper's dual tiling is. */
function lavesLevel(dual: string, box: number, at?: Variant): Level {
  const spec = ARCH_TILINGS.find((t) => t.key === dual && t.family === "dual");
  const of = lavesPrimal(dual);
  if (!spec) throw new Error(`no uniform tiling is dual to ${dual}`);
  const { ring, cells } = lavesWindow(of, boxOf(box, at), gridOffset(of, at));
  const level = makeLevel(
    dual,
    spec.label,
    ring,
    whole(cells),
    "laves",
    [spec.config],
    `V${notation(spec.config)}`,
  );
  return { ...level, dualOf: of };
}

/** The uniform tiling the Laves tiling `dual` is the dual of. */
function lavesPrimal(dual: string): string {
  const spec = ARCH_TILINGS.find((t) => t.key === dual && t.family === "dual");
  const of = ARCH_TILINGS.find(
    (t) => t.family === "uniform" && spec && t.config.join() === spec.config.join(),
  );
  if (!spec || !of) throw new Error(`no uniform tiling is dual to ${dual}`);
  return of.key;
}

/** A 2-isohedral level: the dual of 2-uniform tiling `primal`, cut `box` of
 * its edges square, built as a Laves board is (`lavesWindow`) — the primal's
 * two kinds of vertex are its two kinds of tile. Keyed and labelled as
 * Hypersweeper's tiling is (`<primal>dual`), and named as its catalog writes
 * it, V[3⁶; 3⁴.6]₁: the configurations its tiles' corners follow, the
 * primal's. */
function twoIsohedralLevel(primal: string, box: number, at?: Variant): Level {
  const key = `${primal}dual`;
  const spec = ARCH_TILINGS.find((t) => t.key === key && t.family === "2-isohedral");
  const written = NOTATIONS[key];
  const configs = NOTATIONS[primal];
  if (!spec || !written || !configs) throw new Error(`no 2-isohedral tiling ${key}`);
  const { ring, cells } = lavesWindow(primal, boxOf(box, at), gridOffset(primal, at));
  const level = makeLevel(
    key,
    spec.label,
    ring,
    whole(cells),
    "2-isohedral",
    parseNotation(configs),
    written,
  );
  return { ...level, dualOf: primal };
}

/** The Laves tilings and each one's window (`box`, in the uniform tiling's
 * edges): the squarest near two or three dozen tiles with one outline. The
 * three with hexagonal symmetry — rhombille, triakis, kisrhombille — come no
 * nearer square than 0.87 at that size; the rhombille's next is 50 tiles. */
export const LAVES: [string, number][] = [
  ["tetrakis", 7.3],
  ["rhombille", 7],
  ["triakis", 8.7],
  ["cairo", 5.8],
  ["prismaticpent", 6],
  ["floret", 6.4],
  ["deltoidal", 7.1],
  ["kisrhombille", 8.2],
];

/** The 2-isohedral tilings, by their 2-uniform primals, and each one's window
 * (`box`, in the primal's edges): the squarest near two or three dozen tiles
 * with one outline, found by scanning sizes and taken mid-range. The
 * dodecagons' duals have a corner twelve tiles meet at, so their windows are
 * coarse: V[3.4.3.12; 3.12²] is 20 tiles, its next square one 60. */
export const TWO_ISOHEDRAL: [string, number][] = [
  ["studdedtri", 6.7],
  ["studdedtri2", 6.65],
  ["elongated2", 5.9],
  ["elongated3", 6.5],
  ["trirhombitrihex", 6.17],
  ["tritrunctrihex", 9],
  ["fannedhex", 6.65],
  ["hexbands", 7.5],
  ["snubelongated2", 6],
  ["snubelongated", 6],
  ["dissectedtrunchex2", 7],
  ["squarerows2", 6.5],
  ["squarerows3", 6.5],
  ["dissectedtrunchex", 7],
  ["hexrows", 6.45],
  ["dodecasquare", 9.35],
  ["hexrings", 6.9],
  ["squaretrihex", 6.85],
  ["squaretrihex2", 6.85],
  ["dodecarhombitrihex", 7.65],
];

/** The 2-isohedral tilings by their own keys (`<primal>dual`), each with
 * its window: what their colourings are listed and looked up by. */
export const TWO_ISOHEDRAL_KEYED: [string, number][] = TWO_ISOHEDRAL.map(([primal, box]) => [
  `${primal}dual`,
  box,
]);

/** The pentagonal tilings, in Hypersweeper's order — one convex pentagon each,
 * its edges short reals of the ring (√2/2, 2cos 15°) — and each one's window
 * (`box`, in the tile's unit side): the squarest near two or three dozen tiles
 * with one outline, found by scanning sizes and taken mid-range. Type 10's
 * 24-tile window is 0.88 square, so it takes the next, 38 tiles and square;
 * types 13 and 15 are 22 tiles each, 1.00 and 1.04. */
export const PENTAGONAL: [string, number][] = [
  ["pentagon10", 6.7],
  ["pentagon13", 8.8],
  ["pentagon15", 9.55],
];

/** The isogonal tilings, in Hypersweeper's order — regular polygons, every
 * vertex alike, but not edge to edge: at each, one tile's side runs straight
 * through (90 + 90 + 180, 60 + 120 + 180, …), its edges a half of the unit —
 * and each one's window (`box`, in the unit side): the squarest near two or
 * three dozen tiles with one outline, found by scanning sizes. The rotated
 * hexagonal leaves a lone tile at a corner of every window under 85 tiles,
 * dropped (`windowLevel`); the three-scale triangular's windows either side
 * of 30 tiles are two or three pieces. */
export const ISOGONAL: [string, number][] = [
  ["offsetsquare", 5],
  ["staggeredtri", 4.8],
  ["pythagorean", 4],
  ["rotatedhex", 6.1],
  ["rotatedtri", 4.5],
  ["threescaletri", 4.5],
];

/** The congruent-rectangle bonds — one brick, 1 by ½ (by ⅓ in the 3×3 basket
 * weave), not edge to edge but the stacked bond — and each one's window
 * (`box`, in brick lengths): the squarest near two or three dozen tiles with
 * one outline, found by scanning sizes. A bond's window is centred on a
 * brick, so the stacked bond comes in odd counts of columns and rows: 3 by 7
 * bricks, 0.86 square, its next 5 by 9 at 45. The basket weaves are whole
 * squares of blocks, 4 by 4: the 3×3's smaller windows are a lopsided
 * pinwheel of 20 bricks, so it takes 48. */
export const RECTANGLES: [string, number][] = [
  ["stackedbond", 3.5],
  ["runningbond", 4.5],
  ["basketweave", 4],
  ["basketweave3", 4],
  ["herringbone", 4.5],
];

/** The rep-tiles, in Hypersweeper's order (`menu.reptile` in the shared data),
 * and how many times each is inflated: the count nearest two dozen tiles —
 * twice for the rep-4 tiles (16), five times for the rep-2 isosceles right
 * triangle (32), three for the rep-3 30-60-90 triangle (27), once for the
 * rep-16 T-tetromino. Hypersweeper's last, the five-triangle, is left out: it
 * is the pinwheel, whose children turn by atan(½) — no power of ζ — so its
 * tiles cannot be held in a tray that turns by steps. */
const REPTILES: [string, number][] = [
  ["sphinx", 2],
  ["chair", 2],
  ["ltetromino", 2],
  ["ppentomino", 2],
  ["trapezoid", 2],
  ["righttrapezoid", 2],
  ["halftrapezoid", 2],
  ["stretchedchair", 2],
  ["rhombicl", 2],
  ["rightisosceles", 5],
  ["drafter", 3],
  ["ttetromino", 1],
];

const MODE_INFO = catalog.modeInfo as Record<string, { label: string }>;

/** A rep-tile level: Hypersweeper's rep-tile board `mode`, inflated
 * `inflations` times (see `repTilePatch`) — a big copy of the tile to fill with
 * small ones. A rep-tile has no vertex configuration (its tiles meet part-way
 * along each other's sides), so it goes by Hypersweeper's name for it. */
function repTileLevel(mode: string, inflations: number): Level {
  const label = MODE_INFO[mode]?.label;
  if (!label) throw new Error(`no label for ${mode} in data/catalog.json`);
  const { ring, cells } = repTilePatch(mode, inflations);
  return { ...makeLevel(mode, label, ring, whole(cells), "reptile", [], label), inflations };
}

/** The rep-tiles of several pieces (`PIECE_TILES`), which Hypersweeper has
 * no board for, each with its name and how many times it is grown: once for
 * the fish (8 and 9 tiles; the next, 64 and 81, are too many — and the
 * right-angled fish turns as it grows) and the chain (16), twice for the
 * rep-4 kissing squares and triangles (16). As in the picture they come from,
 * but for those two, whose single growth is four tiles. */
const PIECE_REPTILES: [key: string, name: string, inflations: number][] = [
  ["fish", "Right-angled fish", 1],
  ["fish60", "60° fish", 1],
  ["kissingsquares", "Kissing squares", 2],
  ["kissingtriangles", "Kissing triangles", 2],
  ["kissingchain", "Kissing square chain", 1],
];

/** A rep-tile of several pieces: `key`'s tile grown `inflations` times (see
 * `piecePatch`), a big copy to fill with small ones, under its own name. */
function pieceTileLevel(key: string, name: string, inflations: number): Level {
  const { ring, cells } = piecePatch(key, inflations);
  return {
    ...makeLevel(key, name, ring, cells, "reptile", [], name),
    pieceTile: { inflations },
  };
}

/** A convex tiling's level (`geometry/convex.ts`), named by its type: like the
 * other pentagonal ones it has no vertex configuration to go by. */
function convexLevel(key: string): Level {
  const { name, family } = CONVEX_TILINGS.find((t) => t.key === key)!;
  const { ring, cells } = convexWindow(key);
  return { ...makeLevel(key, name, ring, whole(cells), family, [], name), convex: true };
}

/** A polyform level (src/polyformLevels.ts): a rep-tile Hypersweeper has no
 * board for, or a shape packing a plain outline. */
function polyformLevel(key: string): Level {
  const { name, group, grid } = POLYFORM_LEVELS.find((s) => s.key === key)!;
  const { ring, copies } = polyformBoard(key);
  return { ...makeLevel(key, name, ring, whole(copies), group, [], name), polyform: { grid } };
}

/** The spirals, in Hypersweeper's order (`menu.spiral` in the shared data),
 * each with how far its builder grows it (`rings`: its easy board's, turns
 * for Klaassen's) and how many centremost tiles it keeps: the squarest near
 * two or three dozen with one outline, found by scanning sizes, and where one
 * is as square a whole number of the spiral's arms — 30 for the five-fold
 * hexagons and pentagons, 24 for the six-fold, 28 for the seven-fold — so the
 * centre keeps its symmetry. Klaassen's has one arm; 28 is its squarest. The
 * brick rings are left out: their board is a square of bricks, laid as easily
 * in stacked rows. */
const SPIRALS: [string, number, number][] = [
  ["phyllotaxis", 5, 30],
  ["klaassen", 4, 28],
  ["pentaspiral5", 4, 30],
  ["pentaspiral6", 4, 24],
  ["pentaspiral7", 3, 28],
];

/** A spiral level: Hypersweeper's spiral board `mode` with `rings` and `keep`
 * (see `spiralPatch`). A spiral is not vertex-transitive (its centre is a
 * point unlike every other), so it goes by Hypersweeper's name for it. */
function spiralLevel(mode: string, rings: number, keep: number): Level {
  const label = MODE_INFO[mode]?.label;
  if (!label) throw new Error(`no label for ${mode} in data/catalog.json`);
  const { ring, cells } = spiralPatch(mode, rings, keep);
  return {
    ...makeLevel(mode, label, ring, whole(cells), "spiral", [], label),
    spiral: { rings, keep },
  };
}

/** The wedge spiral's level (`geometry/wedge.ts`): the whole of its patch. */
function wedgeLevel(): Level {
  const { key, name, rings } = WEDGE_SPIRAL;
  const { ring, cells } = spiralPatch(key, rings, null);
  return {
    ...makeLevel(key, name, ring, whole(cells), "spiral", [], name),
    spiral: { rings, keep: cells.length },
  };
}

/** The aperiodic tilings, in Hypersweeper's order (`menu.aperiodic` in the
 * shared data), each with how many substitutions its builder grows the patch
 * by (its easy board's) and how many tiles the centred window keeps — the
 * patch's sun or star in the middle: the squarest near two or three dozen with
 * one outline, found by scanning sizes. Hypersweeper's Spectre board is two
 * levels here: Tile(1,1), the Spectre with straight edges, and the Spectre
 * itself, the same tile with its fourteen unit edges bulging out and in by
 * turns — every edge two tiles share, out on one side and in on the other.
 * Neither is ever turned over (no flip control).
 *
 * Each entry: the level's key, Hypersweeper's board, the depth and the window,
 * and for a round tile how its tray tile's first edge bulges (`makeLevel`). */
const APERIODIC: [key: string, mode: string, depth: number, keep: number, round?: Bulge][] = [
  ["penrose", "penrose", 5, 29],
  ["kitedart", "kitedart", 4, 33],
  ["ammannbeenker", "ammannbeenker", 3, 24],
  ["tile11", "spectre", 3, 33],
  ["spectre", "spectre", 3, 33, OUT],
];

/** What a level on an aperiodic board is called where Hypersweeper's catalog
 * has no name for it. */
const APERIODIC_LABELS: Record<string, string> = { tile11: "Tile(1,1)" };

/** An aperiodic level: the centred window of Hypersweeper's board `mode`,
 * grown `depth` substitutions, `keep` tiles (see `aperiodicPatch`), round if
 * `round` says how. An aperiodic tiling has no one vertex configuration (that
 * is the point), so it goes by Hypersweeper's name for it. */
function aperiodicLevel(
  key: string,
  mode: string,
  depth: number,
  keep: number,
  round?: Bulge,
  variant = 0,
): Level {
  const label = APERIODIC_LABELS[key] ?? MODE_INFO[key]?.label;
  if (!label) throw new Error(`no label for ${key} in data/catalog.json`);
  // a round tile keeps its flat corner: an edge either side, each its own curve
  const { ring, cells } = aperiodicPatch(mode, depth, keep, round !== undefined, variant);
  return {
    ...makeLevel(key, label, ring, whole(cells), "aperiodic", [], label, round),
    aperiodic: { mode, depth, keep, variant },
  };
}

/** The hat's family (`geometry/hat.ts`, from the patch Hypersweeper's three
 * boards of it are cut from, but windowed here, Rep-tiles' own way):
 * the hat, Tile(1,√3), the first aperiodic monotile, used both ways up —
 * about one tile in seven mirrored, no two of those touching; the turtle,
 * Tile(√3,1), the same outline with its two edge lengths swapped, laid as the
 * hats are; and the hat's four metatiles, H, T, P and F — a hexagon, a
 * triangle, a parallelogram and a pentagon — that every hat tiling is built
 * from, none of them ever mirrored. Each is the centred window of the H
 * metatile three substitutions on (1156 hats, 442 metatiles): the squarest
 * near three dozen hats or two dozen metatiles, with one outline, found by
 * scanning sizes. Each entry: the level's key, its tile, the depth and the
 * window. */
const HAT_FAMILY: [key: string, tile: HatTile, depth: number, keep: number][] = [
  ["hat", "hat", 3, 36],
  ["turtle", "turtle", 3, 34],
  ["hatmetatiles", "metatiles", 3, 26],
];

const HAT_LABELS: Record<HatTile, string> = {
  hat: "The hat",
  turtle: "The turtle",
  metatiles: "Hat metatiles",
};

/** A level of the hat's family: the centred window of `keep` tiles of its
 * patch (see `hatPatch`), named for its tile, as the other aperiodic levels
 * are. */
function hatLevel(key: string, tile: HatTile, depth: number, keep: number, centre?: number): Level {
  const label = HAT_LABELS[tile];
  const { ring, cells } = hatPatch(tile, depth, keep, centre);
  return {
    ...makeLevel(key, label, ring, whole(cells), "aperiodic", [], label),
    hat: { tile, depth, keep, ...(centre === undefined ? {} : { centre }) },
  };
}

/** A Heesch level (src/heesch.ts): a polyform of a grid that tiles nothing —
 * no tiling of the plane by copies of it exists — and around it every
 * corona of copies it has, without a hole: the board is the shape and its
 * Heesch number of rings, cut from the solver's own patch. Any cover wins, as
 * ever, but the shape tiles so little that the board's own is nearly the
 * only one. */
function heeschLevel(key: string): Level {
  const spec = HEESCH.find((s) => s.key === key)!;
  const { ring, copies } = heeschPatch(key);
  // the card and the header name the shape; the family's heading and the
  // tooltip say what it is
  const rings = spec.heesch === 1 ? "one ring" : `${spec.heesch} rings`;
  // (two shapes of one name, the heptahexes, are told apart by their rings)
  const shared = HEESCH.some((s) => s !== spec && s.name === spec.name);
  const name = spec.name[0]!.toUpperCase() + spec.name.slice(1) + (shared ? ` · ${rings}` : "");
  const label = `Heesch number ${spec.heesch}: a ${spec.name} with ${rings} of itself round it`;
  return {
    ...makeLevel(key, label, ring, whole(copies), "heesch", [], name),
    heesch: { number: spec.heesch },
  };
}

/** The Socolar–Taylor tile: a notched hexagon, six small rectangles and six
 * pairs of larger ones, moved as one — a single tile that tiles the plane, both
 * ways up, but never periodically. Hypersweeper has no board for it, so it
 * comes from `socolarTaylorPatch`: the middle two rings of a patch four rings
 * out, 19 tiles, a hexagon of them. Its outer tiles' far pieces lie off the
 * hexagon, and their missing neighbours leave gaps in it — the region is
 * those too. */
function socolarTaylorLevel(rings: number): Level {
  const name = "Socolar–Taylor tile";
  const { ring, cells } = socolarTaylorPatch(rings);
  return {
    ...makeLevel("socolartaylor", name, ring, cells, "aperiodic", [], name),
    socolarTaylor: { rings },
  };
}

/** Every aperiodic or spiral level's whole patch — the one its window is
 * cut from — each tile in its prototile's own order, for the matching rules
 * and colourings read off it (src/patchMarks.ts): Ammann–Beenker's from each
 * tile's own first corner (`ammannBeenkerFrames`), the Spectre's fourteen
 * corners, its flat one kept, as its builder lays its outline, the hat's
 * family's as `hatFrames` lists them, the Socolar–Taylor tile's pieces as
 * `SOCOLAR_TAYLOR` lists them, and a spiral's as `spiralFrames` finds them.
 * Penrose's rhombi and his kites and darts are cut nowhere part-way, so only
 * their kinds matter: told apart by their diagonals. A rep-tile has no patch
 * past its board — the board is the whole big copy — so its patch is the
 * board itself, each tile in the tile's own order as its substitution lays it
 * (`repTilePatch`, `piecePatchFrames`). */
export function patchFrames(key: string): FramedPatch {
  const rep = REPTILES.find(([mode]) => mode === key);
  if (rep) {
    const { ring, cells } = repTilePatch(rep[0], rep[1]);
    return { ring, cells: cells.map((c) => ({ kind: 0, pieces: [c] })) };
  }
  const pieced = PIECE_REPTILES.find(([k]) => k === key);
  if (pieced) {
    const { ring, cells } = piecePatchFrames(key, pieced[2]);
    return { ring, cells: cells.map((pieces) => ({ kind: 0, pieces })) };
  }
  const spiral = SPIRALS.find(([mode]) => mode === key);
  if (spiral) return spiralFrames(spiral[0], spiral[1]);
  const aperiodic = APERIODIC.find(([k]) => k === key);
  if (aperiodic) {
    const [, mode, depth] = aperiodic;
    const spectre = mode === "spectre";
    const { ring, cells } = aperiodicPatch(mode, depth, null, spectre);
    if (mode === "ammannbeenker") {
      const frames = ammannBeenkerFrames(depth, null);
      return {
        ring,
        cells: cells.map((c, i) => {
          const { kind, start } = frames[i]!;
          return { kind, pieces: [[...c.slice(start), ...c.slice(0, start)]] };
        }),
      };
    }
    if (spectre) return { ring, cells: cells.map((c) => ({ kind: 0, pieces: [c] })) };
    const diagonals = (c: Cyc[]): string => {
      const d = (a: Cyc, b: Cyc): string => {
        const v = ring.sub(b, a);
        return ring.key(ring.mul(v, ring.conj(v)));
      };
      return [d(c[0]!, c[2]!), d(c[1]!, c[3]!)].sort().join("|");
    };
    const kinds = new Map<string, number>();
    return {
      ring,
      cells: cells.map((c) => {
        const k = diagonals(c);
        if (!kinds.has(k)) kinds.set(k, kinds.size);
        return { kind: kinds.get(k)!, pieces: [c] };
      }),
    };
  }
  const hat = HAT_FAMILY.find(([k]) => k === key);
  if (hat) {
    const { kinds, cells } = hatFrames(hat[1], hat[2]);
    return { ring: Z12, cells: cells.map((c, i) => ({ kind: kinds[i]!, pieces: [c] })) };
  }
  if (GROWN.some((g) => g.key === key)) {
    const { ring, cells, kinds } = grownPatch(key, grownTiling(key).depth);
    return { ring, cells: cells.map((c, i) => ({ kind: kinds[i]!, pieces: [c] })) };
  }
  if (key === "socolartaylor")
    return {
      ring: Z12,
      // `posed` lists a mirrored tile's pieces backwards: listed again
      cells: SOCOLAR_TAYLOR_PATCH.map((tile) => ({
        kind: 0,
        pieces: stCell(tile).map((p) => (tile[3] ? [...p].reverse() : p)),
      })),
    };
  throw new Error(`no aperiodic patch for ${key}`);
}

/** A spiral's whole patch — its builder grown `rings` out, untrimmed — each
 * tile listed from the corner that carries it onto the patch's first tile by
 * a turn: the builder lays every tile of a spiral as one tile turned and
 * moved (the pentagonal spirals' two halves of a hexagon a half turn apart),
 * and none mirrored. Each tile's edges are matched to the first tile's
 * exactly, the builder's own first corner taken where it serves (the
 * phyllotactic hexagon's 72° corner, Klaassen's heptagon's tip), so a tile
 * with a turn of its own is still framed as its builder framed it. */
function spiralFrames(mode: string, rings: number): FramedPatch {
  const { ring, cells } = spiralPatch(mode, rings, null);
  const edges = (c: readonly Cyc[]): Cyc[] => c.map((v, i) => ring.sub(c[(i + 1) % c.length]!, v));
  const first = edges(cells[0]!);
  const m = first.length;
  return {
    ring,
    cells: cells.map((c) => {
      const own = edges(c);
      for (let s = 0; s < m; s++)
        for (let k = 0; k < ring.n; k++) {
          const z = ring.zeta(k);
          if (first.every((e, i) => ring.eq(ring.mul(z, e), own[(i + s) % m]!)))
            return { kind: 0, pieces: [[...c.slice(s), ...c.slice(0, s)]] };
        }
      throw new Error(`${mode}: a tile is not the first one turned`);
    }),
  };
}

// -- a tiling's boards ---------------------------------------------------------
// A level's first board is the window this game shipped with. A tiling cut
// from in more than one place has more: the same square moved about a
// periodic tiling, an aperiodic builder's other `variant`s, a hat window
// centred on another tile. `npm run boards` (scripts/find-boards.mts) finds
// the ones worth playing — about as many tiles as the first and as square,
// one outline, the same tray, and no two congruent — and writes where each is
// cut to `boards.json`; each is a level of its own (`<key>-<n>`), built only
// when it is opened.

/** Where a board after a tiling's first is cut: a periodic window's square
 * moved [i, j] steps of 1/GRID of the tiling's domain (a Laves or
 * 2-isohedral one's, of its primal's) and grown by a third, in BOX_STEPs
 * (the first board's square is the tightest that holds its tiles, so a moved
 * one loses some unless it grows); an aperiodic builder's `variant`; or the
 * tile of a hat patch its window is centred on. */
export type Variant = number | [number, number] | [number, number, number];

/** How finely a periodic window's square is moved across one domain. */
export const GRID: number = boardsData.grid;

/** How much a periodic window's square grows a step, in edges. */
export const BOX_STEP = 0.25;

const BOARD_VARIANTS = boardsData.boards as unknown as Record<string, Variant[]>;

/** How a tiling's boards are cut: `kind` says how its variants read
 * (`Variant`); `cut` is a board's cells, `make` its level. */
export interface BoardSource {
  kind: "window" | "variant" | "centre";
  cut(at?: Variant): { ring: Ring; cells: Cyc[][] };
  make(at?: Variant): Level;
  /** For a `centre` source, the whole patch its windows are cut from: a
   * board past the first is centred on one of its tiles (`at`, an index
   * into these cells). */
  whole?(): { ring: Ring; cells: Cyc[][] };
}

/** Every level that can have more than one board, by its first board's key. */
export const BOARD_SOURCES = new Map<string, BoardSource>();

/** How each tiling's first board is made, by its key: nothing is built
 * until a level is asked for (see `LEVELS`). */
const MAKERS = new Map<string, () => Level>();

/** Register how the first board `key` is made; its key. */
function maker(key: string, make: () => Level): string {
  MAKERS.set(key, make);
  return key;
}

/** A level's first board, its source registered for the rest: its key. */
function firstBoard(key: string, source: BoardSource): string {
  BOARD_SOURCES.set(key, source);
  return maker(key, () => source.make());
}

const asNumber = (at: Variant | undefined): number | undefined => {
  if (at !== undefined && typeof at !== "number") throw new Error(`a variant, not ${at}`);
  return at;
};

const windowBoards = (tiling: string, box: number): string =>
  firstBoard(tiling, {
    kind: "window",
    cut: (at) => windowCut(tiling, box, at),
    make: (at) => windowLevel(tiling, box, at),
  });

/** A star tiling's window (`starWindow`), moved `at` steps of 1/GRID of its
 * lattice cell each way off its centre and grown by its third, in quarter
 * edges. */
function starCut(key: string, box: number, at?: Variant) {
  let offset: XY = [0, 0];
  if (at !== undefined) {
    if (typeof at === "number") throw new Error(`${key}: a window moves by a step, not ${at}`);
    const [a, b] = starSteps(key);
    const [i, j] = [at[0] / GRID, at[1] / GRID];
    offset = [i * a[0] + j * b[0], i * a[1] + j * b[1]];
  }
  return starWindow(key, boxOf(box, at), offset);
}

/** A level on a `box`-edge square window of a star tiling, named by its
 * vertex configuration as Wikipedia writes it. Its `configs` are none: a
 * configuration here is a list of polygons, and a star's point and dent are
 * two corners of one tile. */
function starLevel(key: string, box: number, at?: Variant): Level {
  const spec = starTiling(key);
  const { ring, cells, centre } = starCut(key, box, at);
  return {
    ...makeLevel(
      key,
      spec.label,
      ring,
      whole(cells),
      ANY_ANGLE.has(key) ? "star-angle" : "star",
      [],
      spec.name,
    ),
    star: { box: boxOf(box, at), ...(at === undefined ? {} : { centre }) },
  };
}

const starBoards = (key: string, box: number): string =>
  firstBoard(key, {
    kind: "window",
    cut: (at) => starCut(key, box, at),
    make: (at) => starLevel(key, box, at),
  });

const lavesBoards = (dual: string, box: number): string =>
  firstBoard(dual, {
    kind: "window",
    cut: (at) => lavesWindow(lavesPrimal(dual), boxOf(box, at), gridOffset(lavesPrimal(dual), at)),
    make: (at) => lavesLevel(dual, box, at),
  });

const twoIsohedralBoards = (primal: string, box: number): string =>
  firstBoard(`${primal}dual`, {
    kind: "window",
    cut: (at) => lavesWindow(primal, boxOf(box, at), gridOffset(primal, at)),
    make: (at) => twoIsohedralLevel(primal, box, at),
  });

const aperiodicBoards = (
  key: string,
  mode: string,
  depth: number,
  keep: number,
  round?: Bulge,
): string =>
  firstBoard(key, {
    kind: "variant",
    cut: (at) => aperiodicPatch(mode, depth, keep, round !== undefined, asNumber(at)),
    make: (at) => aperiodicLevel(key, mode, depth, keep, round, asNumber(at)),
  });

const hatBoards = (key: string, tile: HatTile, depth: number, keep: number): string =>
  firstBoard(key, {
    kind: "centre",
    cut: (at) => hatPatch(tile, depth, keep, asNumber(at)),
    make: (at) => hatLevel(key, tile, depth, keep, asNumber(at)),
    whole: () => hatPatch(tile, depth, 1e9),
  });

/** The periodic girih tilings (`GIRIH_TILINGS` in `geometry/girih.ts`), each
 * with its window's square: the squarest one outline near two or three
 * dozen tiles, found by scanning sizes. */
export const GIRIH: [tiling: string, box: number][] = [
  ["girihdecagons", 11.15],
  ["girihhexagons", 8.7],
  ["girihbowties", 8.25],
];

/** A periodic girih tiling's window (`girihPeriodicWindow`), moved `at`
 * steps of 1/GRID of its lattice cell each way off its centre and grown by
 * its third, in quarter edges. */
function girihCut(key: string, box: number, at?: Variant) {
  let offset: XY = [0, 0];
  if (at !== undefined) {
    if (typeof at === "number") throw new Error(`${key}: a window moves by a step, not ${at}`);
    const [a, b] = girihSteps(key).map((v) => Z10.toXY(v));
    const [i, j] = [at[0] / GRID, at[1] / GRID];
    offset = [i * a![0] + j * b![0], i * a![1] + j * b![1]];
  }
  return girihPeriodicWindow(key, boxOf(box, at), offset);
}

/** A level on a `box`-edge square window of a periodic girih tiling, named
 * for its tiles. Its `configs` are none: Hypersweeper's notation names
 * regular polygons, and three of the girih tiles are not. */
function girihTilingLevel(key: string, box: number, at?: Variant): Level {
  const spec = girihTiling(key);
  const { ring, cells, centre } = girihCut(key, box, at);
  return {
    ...makeLevel(key, spec.label, ring, whole(cells), "girih", [], spec.name),
    girihTiling: { box: boxOf(box, at), ...(at === undefined ? {} : { centre }) },
  };
}

const girihTilingBoards = (key: string, box: number): string =>
  firstBoard(key, {
    kind: "window",
    cut: (at) => girihCut(key, box, at),
    make: (at) => girihTilingLevel(key, box, at),
  });

/** The self-similar girih pattern (`girihPatch`): a decagon cut `depth`
 * times, the `keep` tiles nearest its middle — the decagon, ringed by
 * hexagons and bowties. */
export const GIRIH_SELF_SIMILAR = { key: "girih", depth: 2, keep: 27 } as const;

/** The self-similar girih level, or with `centre` a board centred on that
 * tile of the patch. An aperiodic pattern, listed with the aperiodic
 * tilings; named, as they are, for what it is. */
function girihLevel(centre?: number): Level {
  const { key, depth, keep } = GIRIH_SELF_SIMILAR;
  const name = "Girih";
  const label =
    "A girih decagon, hexagons and bowties, cut τ² smaller over and over: it never repeats";
  const { ring, cells } = girihWindow(depth, keep, centre);
  return {
    ...makeLevel(key, label, ring, whole(cells), "aperiodic", [], name),
    girih: { depth, keep, ...(centre === undefined ? {} : { centre }) },
  };
}

/** An aperiodic level Rep-tiles grows itself (`GROWN`), or with `centre` a
 * board centred on that tile of its patch; named, as the others are, for what
 * it is. */
function grownLevel(key: string, centre?: number): Level {
  const { name, label, depth, keep } = grownTiling(key);
  const { ring, cells } = grownWindow(key, depth, keep, centre);
  return {
    ...makeLevel(key, label, ring, whole(cells), "aperiodic", [], name),
    grown: { depth, keep, ...(centre === undefined ? {} : { centre }) },
  };
}

const grownBoards = (key: string): string => {
  const { depth, keep } = grownTiling(key);
  return firstBoard(key, {
    kind: "centre",
    cut: (at) => grownWindow(key, depth, keep, asNumber(at)),
    make: (at) => grownLevel(key, asNumber(at)),
    whole: () => grownWindow(key, depth, null),
  });
};

/** The grown tilings each listed after (`after`), by that level's key. */
const withGrown = (key: string): string[] => [
  key,
  ...GROWN.filter((g) => g.after === key).flatMap((g) => withGrown(grownBoards(g.key))),
];

const girihBoards = (): string =>
  firstBoard(GIRIH_SELF_SIMILAR.key, {
    kind: "centre",
    cut: (at) => girihWindow(GIRIH_SELF_SIMILAR.depth, GIRIH_SELF_SIMILAR.keep, asNumber(at)),
    make: (at) => girihLevel(asNumber(at)),
    whole: () => girihWindow(GIRIH_SELF_SIMILAR.depth, null),
  });

/** The lattice each regular board repeats by, for its colourings: the
 * squares' unit steps; the up triangles' side and its 60° turn; the
 * hexagons' centre-to-centre step, √3 along a row, and its 60° turn. */
export const COLOURED: [key: string, lattice: Lattice][] = [
  ["squares", { u: Z4.one, v: Z4.zeta(1) }],
  ["triangles", { u: Z12.one, v: Z12.zeta(2) }],
  [
    "hexagons",
    {
      u: Z12.add(Z12.zeta(1), Z12.zeta(-1)),
      v: Z12.add(Z12.zeta(3), Z12.zeta(1)),
    },
  ],
];

/** What a painting is called after the plain level's name, by how many of a
 * tile's edges have its own colour (or a line) across them. */
function decorLabel(colours: number, lines: boolean, same: number | null, third = false): string {
  if (lines)
    return same === 1
      ? "linked pairs"
      : same === 2
        ? "lines"
        : same === null
          ? "lines, mixed"
          : "branching lines";
  if (third) return `${colours} colours, one in three`;
  const how =
    same === 0
      ? "apart"
      : same === 1
        ? "paired"
        : same === 2
          ? "striped"
          : same === null
            ? "mixed"
            : "in patches";
  return `${colours} colours, ${how}`;
}

/** What a painting of a board of several shapes is called: its tiles differ
 * anyway, so not by their same-coloured edges — lines, or how many colours,
 * "one in three" for a third, and "by shape" where some shape is not in
 * every colour (3.6.3.6's hexagons one colour, its triangles two others);
 * a lined board with every line cut back to half discs is "dots". */
function shapesLabel(painting: Painting, byShape: boolean): string {
  // lines — or, where every line was cut back to half discs, dots
  if (painting.lines)
    return painting.marks.some((cell) => cell.some((edges) => edges.includes(LINE)))
      ? "lines"
      : "dots";
  const parts = [`${painting.colours} colours`];
  if (painting.third) parts.push("one in three");
  if (byShape) parts.push("by shape");
  return parts.join(", ");
}

const ROMAN = ["", " II", " III", " IV", " V", " VI"];

/** A painting that passed `paintedCandidates`: its level (unkeyed: the plain
 * level's key, `decor` saying what it marks) and whether a shape skips a
 * colour. */
export interface PaintedCandidate {
  level: Level;
  painting: Painting;
  byShape: boolean;
}

/** Which of `plain`'s tile kinds each of its cells is. */
export function plainKinds(plain: Level): number[] {
  return plain.cells.map((cell) =>
    plain.tiles.findIndex(
      (t) =>
        turnsOntoPieces(t, cell).length > 0 ||
        turnsOntoPieces(
          { ring: t.ring, pieces: posed(t, { rot: 0, flip: true, t: t.ring.zero }) },
          cell,
        ).length > 0,
    ),
  );
}

/**
 * The paintings of `plain`'s board worth a level (see src/colourings.ts):
 * each that marks all of a colour's tiles of one shape alike — one tray tile
 * per colour and shape (on a regular board, one per colour) — that asks
 * something of where tiles go (no tray of one mark all round), whose tiles do
 * not all read alike but for their colour (a striped board's, which plays as
 * its lined board does: `Painting.alike`), and whose tray no painting before
 * it had; lined ones first, then by colours. A cheap test on each cell's
 * marks read round it (`marksKey`) turns away most before a level is built.
 */
export function paintedCandidates(plain: Level, all: Iterable<Painting>): PaintedCandidate[] {
  const seen = new Set<string>();
  const made: PaintedCandidate[] = [];
  const kinds = plainKinds(plain);
  const build = (marks: number[][][], painting: Painting): Level =>
    makeLevel(
      plain.key,
      plain.label,
      plain.ring,
      plain.cells.map((cell) => cell.map((p) => p.verts)),
      painting.lines ? "rules" : "colourings",
      plain.configs,
      plain.name,
      undefined,
      marks,
      painting.lines ? undefined : painting.paints,
    );
  // all of a colour's tiles of one shape one kind, as far as their marks
  // read round them tell (the rest is checked on the level)
  const sorted: Painting[] = [];
  for (const painting of all)
    if (
      !split(
        painting.marks.map((cell) => cell[0]!),
        (i) => `${painting.paints[i]}:${kinds[i]}`,
      )
    )
      sorted.push(painting);
  sorted.sort((a, b) => Number(b.lines) - Number(a.lines) || a.colours - b.colours);
  for (const painting of sorted) {
    // a colouring whose tiles read alike but for their colour plays as a
    // lined board does: it is one (the marks in another dress), so it is
    // left to the lined boards
    if (
      painting.alike &&
      !split(
        painting.alike.map((cell) => cell[0]!),
        (i) => String(kinds[i]),
      ) &&
      build(painting.alike, painting).tiles.length === plain.tiles.length
    )
      continue;
    const level = build(painting.marks, painting);
    const kindOf = (cell: Piece[]): number =>
      level.tiles.findIndex(
        (t) =>
          turnsOntoPieces(t, cell).length > 0 ||
          turnsOntoPieces(
            { ring: t.ring, pieces: posed(t, { rot: 0, flip: true, t: t.ring.zero }) },
            cell,
          ).length > 0,
      );
    const byColour = new Map<string, Set<number>>();
    level.cells.forEach((cell, i) => {
      const c = `${painting.paints[i]!}:${kinds[i]}`;
      byColour.set(c, (byColour.get(c) ?? new Set()).add(kindOf(cell)));
    });
    if ([...byColour.values()].some((ks) => ks.size !== 1)) continue;
    // a colouring of one tile per shape reads as a lined board: each shape
    // its own colour (the three-scale triangular's three sizes), the colours
    // say no more than the shapes do but which piece of side meets which
    if (!painting.lines && level.tiles.length === plain.tiles.length) continue;
    // a tray of one tile per shape, each one mark all round, asks nothing:
    // the shapes decide the marks (one mark on every edge; 3.6.3.6's
    // triangles one colour, its hexagons another)
    if (
      level.tiles.length === plain.tiles.length &&
      level.tiles.every((t) => new Set(t.pieces[0]!.marks!).size === 1)
    )
      continue;
    const signature = `${painting.lines}|${level.mirror}|${traySignature(level.tiles, level.mirror)}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    // a shape not in every colour
    const byShape =
      !painting.lines &&
      plain.tiles.some(
        (_, kind) =>
          new Set(painting.paints.filter((_, i) => kinds[i] === kind)).size < painting.colours,
      );
    const label =
      plain.tiles.length > 1
        ? shapesLabel(painting, byShape)
        : decorLabel(painting.colours, painting.lines, sameEdges(level.tiles), painting.third);
    made.push({
      level: {
        ...level,
        decor: { of: plain.key, colours: painting.colours, rules: painting.lines, label },
      },
      painting,
      byShape,
    });
  }
  return made;
}

/** `made`, keyed and named: `<plain>.<label>` — `squares.lines`,
 * `squares.2striped`, `trihex.3byshape` — a second of one label numbered
 * on. */
function keyed(plain: Level, made: readonly Level[]): Level[] {
  const count = new Map<string, number>();
  return made.map((level) => {
    const label = level.decor!.label;
    const n = count.get(label) ?? 0;
    count.set(label, n + 1);
    const slug = label.replace(/(\d) colours, /, "$1").replace(/[^a-z0-9]/g, "");
    const key = `${plain.key}.${slug}${n ? n + 1 : ""}`;
    const full = `${label}${ROMAN[n] ?? ` ${n + 1}`}`;
    return {
      ...level,
      key,
      base: key,
      label: `${plain.label}, ${full}`,
      name: `${plain.name} · ${full}`,
      decor: { ...level.decor!, label: full },
    };
  });
}

/** The jigsaw seams, as a level's colours that meet their own colour take
 * them: straight for the first, then an S and a Z. */
const SEAMS = [SEAM_FLAT, SEAM_S, SEAM_Z];

/** Whether `tile`'s outline as drawn — its jigsaw edges' knobs and sockets
 * (`jigsawPoints`) — stays clear of itself: no two segments of different
 * edges that do not meet end to end (at the corner two edges share) come
 * within a fiftieth of its middle edge length, so no knob or socket runs
 * into another edge's near a sharp corner. One edge's knob is drawn clear of
 * itself by design. Floats, but only
 * ever asked when the level index is written (`buildFirstBoards`), which
 * keeps the size it chose. */
function knobsClear(tile: Shape): boolean {
  const { ring } = tile;
  // each segment, and which edge of the tile it is on
  const segments: [XY, XY, number][] = [];
  const lengths: number[] = [];
  for (const p of tile.pieces) {
    const xy = p.verts.map((v) => ring.toXY(v));
    xy.forEach((a, i) => {
      const b = xy[(i + 1) % xy.length]!;
      const edge = lengths.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
      const pts = [a, ...(jigsawPoints(a, b, p.marks?.[i], 4) ?? [b])];
      for (let k = 1; k < pts.length; k++) segments.push([pts[k - 1]!, pts[k]!, edge]);
    });
  }
  lengths.sort((a, b) => a - b);
  const margin = lengths[lengths.length >> 1]! / 50;
  const near = (p: XY, q: XY): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9;
  const cross = (o: XY, a: XY, b: XY): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const toSegment = (p: XY, [a, b]: [XY, XY]): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  for (let i = 0; i < segments.length; i++)
    for (let j = i + 1; j < segments.length; j++) {
      const [a, b, e] = segments[i]!;
      const [c, d, f] = segments[j]!;
      if (e === f || near(a, c) || near(a, d) || near(b, c) || near(b, d)) continue;
      const crossing = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
      if (
        crossing ||
        Math.min(
          toSegment(a, [c, d]),
          toSegment(b, [c, d]),
          toSegment(c, [a, b]),
          toSegment(d, [a, b]),
        ) < margin
      )
        return false;
    }
  return true;
}

/**
 * The jigsaw level drawn from the coloured level `coloured`: the same board
 * and tray, every tile in one colour, and each colour mark turned into a
 * jigsaw edge (geometry/marks.ts) that meets exactly what the colour mark
 * met — a pair of colours a knob shape of its own, standing out of the tile
 * of the lower colour and a socket in the other's; an edge between two tiles
 * of one colour a seam, straight for the first such colour, an S and a Z for
 * the next two. So it plays as the colouring does, but that its rim is cut as
 * the tiles along it are (`regionMarks`), where a coloured board's takes any
 * tile: the rim shows where tiles go. The shapes follow from which marks the
 * tray holds, and every board the colouring is laid on holds the same
 * (`sameTray`), so every board of it is cut alike.
 *
 * Null where the colouring cannot be drawn so: more pairs of colours than
 * knob shapes, more colours meeting their own than seams — or two that do
 * on a level that flips, which would turn an S into a Z where a colour stays
 * the same — or, choosing a `size` (none given), knobs too big at every size
 * for some tray tile (`knobsClear`).
 */
export function jigsawOf(coloured: Level, size?: number): Level | null {
  const { ring } = coloured;
  const pairs = new Set<number>();
  const selves = new Set<number>();
  for (const t of coloured.tiles)
    for (const p of t.pieces)
      for (const m of p.marks ?? []) {
        const c = colourPair(m);
        if (!c) throw new Error(`${coloured.key}: a jigsaw is drawn from colour marks only`);
        if (c.own === c.other) selves.add(c.own);
        else pairs.add(Math.min(c.own, c.other) * MAX_COLOURS + Math.max(c.own, c.other));
      }
  if (pairs.size > KNOBS || selves.size > SEAMS.length || (coloured.mirror && selves.size > 1))
    return null;
  const knobOf = new Map([...pairs].sort((a, b) => a - b).map((c, i) => [c, i]));
  const seamOf = new Map([...selves].sort((a, b) => a - b).map((c, i) => [c, SEAMS[i]!]));
  const cut =
    (sz: number) =>
    (pieces: readonly Piece[]): Piece[] =>
      pieces.map((p) => ({
        ...p,
        marks: p.marks!.map((m) => {
          const { own, other } = colourPair(m)!;
          if (own === other) return seamMark(seamOf.get(own)!, sz);
          const lo = Math.min(own, other);
          return knobMark(knobOf.get(lo * MAX_COLOURS + Math.max(own, other))!, own === lo, sz);
        }),
      }));
  const tilesAt = (sz: number): Shape[] =>
    coloured.tiles.map((t) => ({ ring: t.ring, pieces: cut(sz)(t.pieces) }));
  const sz = size ?? KNOB_SIZES.findIndex((_, k) => tilesAt(k).every(knobsClear));
  if (sz < 0) return null;
  const tiles = tilesAt(sz);
  const cells = coloured.cells.map(cut(sz));
  // one colour: each kind coloured by its shape, as on the plain board — a
  // second shape of as many sides as one before it `twin`, a third `third`
  const shapes: { shape: Shape; cls: string }[] = [];
  const colours = tiles.map((t, i) => {
    const cls = coloured.colours[i]!.split(" ")[0]!;
    const bare: Shape = { ring, pieces: t.pieces.map((p) => piece(p.verts, p.curve)) };
    const mirrored: Shape = { ring, pieces: posed(bare, { rot: 0, flip: true, t: ring.zero }) };
    let at = shapes.findIndex(
      ({ shape }) =>
        turnsOntoPieces(shape, bare.pieces).length > 0 ||
        turnsOntoPieces(shape, mirrored.pieces).length > 0,
    );
    if (at < 0) at = shapes.push({ shape: bare, cls }) - 1;
    const before = shapes.slice(0, at).filter((s) => s.cls === cls).length;
    if (!before) return cls;
    // a second kind of star is a colour of its own, as on the plain board
    return cls === "star" ? "star star-2" : `${cls} twin${before > 1 ? " third" : ""}`;
  });
  const decor = coloured.decor!;
  const label = `jigsaw, ${decor.label}`;
  const key = `${coloured.key}.jigsaw`;
  return {
    ...coloured,
    key,
    base: key,
    label: `${coloured.label.slice(0, coloured.label.length - decor.label.length)}${label}`,
    name: `${coloured.name.slice(0, coloured.name.length - decor.label.length)}${label}`,
    group: "jigsaw",
    tiles,
    cells,
    colours,
    regionMarks: rimOf(key, ring, coloured.region, cells, (p, i) => p.marks![i]!),
    decor: { ...decor, label, jigsaw: coloured.key, size: sz },
  };
}

/** The board a painting of `plain` is laid on: `plain` itself, but for a
 * congruent-rectangle bond with T-vertices, whose bricks are cut there into
 * steps of the ring's unit (`Window.steps`: a half brick, a third in the 3×3
 * basket weave), and for a pentagonal or isogonal tiling, whose tiles are
 * each cut at every point any copy of its kind has its side met part-way
 * (`alikeCut`) — every tile of a kind alike, so there are as many tiles as
 * before, and each piece of a side meets one piece across, edge to edge, as
 * a painting needs. The stacked bond, edge to edge already, is not cut. */
const PAINT_BASES = new Map<string, Level>();

export function paintBase(plain: Level, at?: Variant): Level {
  if (plain.group !== "rectangle" && plain.group !== "pentagonal" && plain.group !== "isogonal")
    return plain;
  let base = PAINT_BASES.get(plain.key);
  if (!base) {
    let cells: Cyc[][];
    if (plain.group === "rectangle") {
      const box = RECTANGLES.find(([key]) => key === plain.base)?.[1];
      if (box === undefined) throw new Error(`${plain.key} is not a bond`);
      cells = windowCut(plain.base, box, at).steps();
    } else {
      const cut = alikeCut(plain.base);
      cells = plain.cells.map((cell) => cut(cell[0]!.verts));
    }
    const cut = makeLevel(
      plain.key,
      plain.label,
      plain.ring,
      whole(cells),
      plain.group,
      plain.configs,
      plain.name,
    );
    if (cut.tiles.length !== plain.tiles.length || cut.cells.length !== plain.cells.length)
      throw new Error(`${plain.key}: its cut tiles are not one tile a kind`);
    PAINT_BASES.set(plain.key, cut);
    base = cut;
  }
  return base;
}

/** How to cut a pentagonal or isogonal tiling's tiles so that, every copy of
 * a kind cut alike, the tiling meets piece of side to piece of side
 * (`cutAlike`): at each point where some copy has another's corner part-way
 * along a side, carried onto every copy of its kind, until no corner lies
 * part-way along any piece — two cuts on type 10's pentagon, one on types 13
 * and 15. Read off a patch twice the window's size, so the window's rim tiles
 * are cut as the tiling's are. */
const ALIKE_CUTS = new Map<string, (cell: readonly Cyc[]) => Cyc[]>();

function alikeCut(key: string): (cell: readonly Cyc[]) => Cyc[] {
  let cut = ALIKE_CUTS.get(key);
  if (!cut) {
    const box = [...PENTAGONAL, ...ISOGONAL].find(([k]) => k === key)?.[1];
    if (box === undefined) throw new Error(`${key} is not a pentagonal or isogonal tiling`);
    const wide = templateWindow(key, 2 * box, { dropStrays: true });
    cut = cutAlike(wide.ring, wide.cells).cut;
    ALIKE_CUTS.set(key, cut);
  }
  return cut;
}

/** Where a painted tiling's paintings are laid: the lattice it repeats by,
 * and a wider patch past its window's rim (none for a regular board, whose
 * window shows every neighbour) — worked out once per tiling, when its
 * first marked level is built. */
const SETUPS = new Map<string, { lattice: Lattice; context: Piece[][] }>();

export function paintingSetup(plain: Level): { lattice: Lattice; context: Piece[][] } {
  let setup = SETUPS.get(plain.key);
  if (!setup) {
    const regular = COLOURED.find(([key]) => key === plain.key);
    const box = [
      ...UNIFORM,
      ...TWO_UNIFORM,
      ...LAVES,
      ...TWO_ISOHEDRAL_KEYED,
      ...RECTANGLES,
      ...PENTAGONAL,
      ...ISOGONAL,
      ...STARS,
    ].find(([key]) => key === plain.key)?.[1];
    if (regular) setup = { lattice: regular[1], context: [] };
    else if (box !== undefined) {
      const context = periodicContext(plain, box);
      setup = { lattice: latticeOf(plain.ring, context), context };
    } else throw new Error(`${plain.key} is not painted`);
    SETUPS.set(plain.key, setup);
  }
  return setup;
}

/** A uniform, 2-uniform, star, Laves, 2-isohedral, bond, pentagonal or isogonal tiling's window, `box` edges
 * square, and a patch of the same tiling twice that size round it, moved onto
 * the window's coordinates: what lies past the window's rim, for its
 * colourings (and, for the snub hexagonal, whose window holds one hexagon, the
 * only place its lattice shows). A Laves or 2-isohedral board's wider patch is
 * a wider dual window (`lavesWindow`), in the same ring: the same scale, the
 * same unit. A bond's is cut into steps, and a pentagonal or isogonal
 * tiling's tiles cut alike, as its painted board's are (`paintBase`). */
export function periodicContext(
  plain: Level,
  box: number,
  scale = 2,
  dropStrays = plain.group === "isogonal",
): Piece[][] {
  const { ring } = plain;
  const wide = isStarFamily(plain.group)
    ? starWindow(plain.key, scale * box)
    : plain.group === "girih"
      ? girihPeriodicWindow(plain.key, scale * box)
      : plain.group === "laves"
        ? lavesWindow(lavesPrimal(plain.key), scale * box)
        : plain.group === "2-isohedral"
          ? lavesWindow(plain.dualOf!, scale * box)
          : // (an isogonal patch, as its window, can leave a lone tile at a corner)
            templateWindow(plain.key, scale * box, { dropStrays });
  // a bond's bricks cut into steps, and a pentagonal or isogonal tiling's
  // tiles cut alike, as its painted board's are (`paintBase`)
  const wideCells: Cyc[][] =
    plain.group === "rectangle" && "steps" in wide
      ? (wide.steps as () => Cyc[][])()
      : plain.group === "pentagonal" || plain.group === "isogonal"
        ? wide.cells.map(alikeCut(plain.key))
        : wide.cells;
  if (wide.ring.n !== ring.n || wide.ring.unit !== ring.unit)
    throw new Error(`${plain.key}: the wider patch is in another ring`);
  const cells = wideCells.map((c) => ccw(ring, c));
  const keys = (cs: Cyc[][]): Set<string> =>
    new Set(
      cs.map((c) =>
        c
          .map((v) => ring.key(v))
          .sort()
          .join("|"),
      ),
    );
  const first = plain.cells[0]![0]!.verts;
  for (const cell of cells) {
    if (cell.length !== first.length) continue;
    for (let s = 0; s < cell.length; s++) {
      const t = ring.sub(first[0]!, cell[s]!);
      const moved = cells.map((c) => c.map((v) => ring.add(v, t)));
      const all = keys(moved);
      if ([...keys(plain.cells.map((c) => c[0]!.verts))].every((k) => all.has(k)))
        return moved.map((c) => [{ verts: c }]);
    }
  }
  throw new Error(`${plain.key}: the window is not in the wider patch`);
}

/** Which of a painted board's paintings to make levels of
 * (`npm run colourings`, scripts/find-colourings.mts): every one a regular
 * board's `paintedCandidates` keeps, and the chosen few of a uniform,
 * 2-uniform, star, Laves, 2-isohedral, bond, pentagonal or isogonal board's — searching takes from a second to minutes, so the choice
 * is written down and only those are built. */
const CHOSEN_PAINTINGS = colouringsData as Record<string, PaintingParams[]>;

/** The `i`-th painting `src/colourings.json` lists for `plain`, as a level,
 * unkeyed — `keyed` (or the level index) names it. */
function paintedLevel(of: Level, i: number): Level {
  const plain = paintBase(of);
  const params = CHOSEN_PAINTINGS[plain.key]?.[i];
  if (!params) throw new Error(`${plain.key}: no painting ${i} in src/colourings.json`);
  const { lattice, context } = paintingSetup(plain);
  const painting = paintingOf(plain.ring, plain.cells, lattice, params, context);
  const [kept] = paintedCandidates(plain, [painting]);
  if (!kept) throw new Error(`${plain.key}: a listed painting no longer makes a level`);
  return kept.level;
}

/** Where the tiling's boxes are listed: a painted tiling's first board's
 * window, in edges — every periodic window's, painted or not (src/extension.ts
 * reads a too-small window's period off a wider one cut with it). */
export function paintedBox(key: string): number | undefined {
  return [
    ...UNIFORM,
    ...TWO_UNIFORM,
    ...LAVES,
    ...TWO_ISOHEDRAL_KEYED,
    ...RECTANGLES,
    ...PENTAGONAL,
    ...ISOGONAL,
    ...STARS,
    ...GIRIH,
  ].find(([k]) => k === key)?.[1];
}

/** A patch of a painted tiling three times its first board's window, in
 * that board's coordinates: room for a copy of any of its other boards
 * (moved up to a domain off the middle, grown by up to one and a half
 * edges), as a painting of the first board is carried onto them. */
const WIDE_PATCHES = new Map<string, Piece[][]>();

function widePatch(plain: Level): Piece[][] {
  let wide = WIDE_PATCHES.get(plain.key);
  if (!wide) {
    const box = paintedBox(plain.key);
    if (box === undefined) throw new Error(`${plain.key} has one board`);
    // (a patch, not a board: a tile cut off at a corner is left out)
    wide = periodicContext(plain, box, 3, true);
    WIDE_PATCHES.set(plain.key, wide);
  }
  return wide;
}

/** The translation that carries every one of `cells` onto a cell of
 * `patch` — exactly: a translate of the board, tile for tile, in the patch's
 * coordinates. */
function shiftInto(ring: Ring, cells: readonly Piece[][], patch: readonly Piece[][]): Cyc {
  const keyOf = (verts: readonly Cyc[]): string =>
    verts
      .map((v) => ring.key(v))
      .sort()
      .join("|");
  const keys = new Set(patch.map((c) => keyOf(c[0]!.verts)));
  const first = cells[0]![0]!.verts;
  for (const cell of patch) {
    const verts = cell[0]!.verts;
    if (verts.length !== first.length) continue;
    for (const v of verts) {
      const t = ring.sub(v, first[0]!);
      if (cells.every((c) => keys.has(keyOf(c[0]!.verts.map((u) => ring.add(u, t)))))) return t;
    }
  }
  throw new Error("a board of a painted tiling lies in no patch of it");
}

/**
 * The `i`-th painting of `first`'s tiling (as `src/colourings.json` lists
 * it for its first board) laid on `board`, another board of that tiling, cut
 * at `at`: the board carried onto the first's coordinates (`shiftInto`, a
 * patch three times its size), and painted with the first board's own
 * translation classes and lattice origin (`paintingOf`'s `bases`), so it is
 * the same colouring of the tiling, wherever the board was cut. Unkeyed, as
 * `paintedLevel` is; whether it makes the first board's tray is the caller's
 * to check.
 */
function paintedBoard(first: Level, board: Level, at: Variant, i: number): Level {
  const plain = paintBase(first);
  const params = CHOSEN_PAINTINGS[plain.key]?.[i];
  if (!params) throw new Error(`${plain.key}: no painting ${i} in src/colourings.json`);
  const here = paintBase(board, at);
  const { ring } = plain;
  if (here.ring.n !== ring.n || here.ring.unit !== ring.unit)
    throw new Error(`${board.key}: in another ring than ${first.key}`);
  const { lattice, context } = paintingSetup(plain);
  const t = shiftInto(ring, here.cells, widePatch(plain));
  const moved = here.cells.map((cell) =>
    cell.map((p) => ({ verts: p.verts.map((v) => ring.add(v, t)) })),
  );
  const keyOf = (cell: Piece[]): string =>
    cell[0]!.verts
      .map((v) => ring.key(v))
      .sort()
      .join("|");
  const own = new Set(plain.cells.map(keyOf));
  const bases = [...plain.cells, ...context.filter((c) => !own.has(keyOf(c)))];
  const painting = paintingOf(ring, moved, lattice, params, [], bases);
  return makeLevel(
    here.key,
    here.label,
    ring,
    here.cells.map((cell) => cell.map((p) => p.verts)),
    painting.lines ? "rules" : "colourings",
    here.configs,
    here.name,
    undefined,
    painting.marks,
    painting.lines ? undefined : painting.paints,
  );
}

/** An aperiodic board with arrows on its edges (geometry/marks.ts:
 * `arrowMark`): `plain`'s window again, each edge of builder cell n's edge i
 * (vertex i to i + 1, as the builder lists it) carrying the arrow
 * `arrowsOf(n, i)` gives — its kind, and whether it points at vertex i. */
function arrowLevel(
  plain: Level,
  arrowsOf: (n: number, i: number) => { kind: number; atStart: boolean },
): Level {
  const [, mode, depth, keep] = APERIODIC.find(([key]) => key === plain.base)!;
  const { ring, cells } = aperiodicPatch(mode, depth, keep, false, plain.aperiodic?.variant ?? 0);
  // each edge, by its two ends: its arrow's kind and the end it points to
  const arrows = new Map<string, { kind: number; head: string }>();
  const edgeKey = (p: Cyc, q: Cyc): string => [ring.key(p), ring.key(q)].sort().join("|");
  cells.forEach((cell, n) =>
    cell.forEach((p, i) => {
      const q = cell[(i + 1) % cell.length]!;
      const { kind, atStart } = arrowsOf(n, i);
      arrows.set(edgeKey(p, q), { kind, head: ring.key(atStart ? p : q) });
    }),
  );
  const turned = cells.map((cell) => ccw(ring, cell));
  const marks = turned.map((cell) => [
    cell.map((p, i) => {
      const q = cell[(i + 1) % cell.length]!;
      const { kind, head } = arrows.get(edgeKey(p, q))!;
      return arrowMark(kind, head === ring.key(q));
    }),
  ]);
  const label = "matching rules";
  const level = makeLevel(
    `${plain.key}.rules`,
    `${plain.label}, ${label}`,
    ring,
    whole(turned),
    "rules",
    [],
    `${plain.name} · ${label}`,
    undefined,
    marks,
  );
  return { ...level, decor: { of: plain.key, colours: 1, rules: true, label } };
}

/** The Penrose rhombi's matching rule: each edge a single or a double
 * arrow. The rhombi are merged from Robinson triangles (colour, apex a, base
 * b c), and the deflation names a, b and c alike at every step, so the rule
 * is stated on the triangles' legs (`penroseLegs`): every a–b leg a double
 * arrow — on a thin half pointing in to its apex, on a thick one out of it —
 * and every a–c leg a single arrow pointing out of its apex. Up to renaming
 * the two kinds and turning a kind's arrows round, it is the only rule of
 * that shape every shared edge of the builder's 430-rhombus patch keeps; the
 * tests check every shared edge of the board keeps it. */
function penroseRulesLevel(plain: Level): Level {
  const [, , depth, keep] = APERIODIC.find(([key]) => key === plain.base)!;
  const legs = penroseLegs(depth, keep, plain.aperiodic?.variant ?? 0);
  return arrowLevel(plain, (n, i) => {
    const { color, leg, fromApex } = legs[n]![i]!;
    const toward = leg === 0 && color === 0;
    return { kind: leg === 0 ? 2 : 1, atStart: fromApex === toward };
  });
}

/** Penrose's kites and darts' matching rule: his two-colour vertex rule as
 * arrows, every edge pointing from one colour of corner to the other — on a
 * kite (Robinson half colour 0) towards its side corners, on a dart away
 * from them (`kiteDartLegs`) — so a kite never fills a dart's notch to make
 * a rhombus. Of the rules of that shape every shared edge of the builder's
 * 705-tile patch keeps, it is the one that forbids that; the other only
 * orients each half-tile from apex to axis, which the rhombus keeps. The
 * arrows come in two kinds, the long edges' and the short ones' (a rule the
 * edge lengths keep anyway), so the arcs drawn across them come in two
 * colours. */
function kiteDartRulesLevel(plain: Level): Level {
  const [, , depth, keep] = APERIODIC.find(([key]) => key === plain.base)!;
  const legs = kiteDartLegs(depth, keep, plain.aperiodic?.variant ?? 0);
  return arrowLevel(plain, (n, i) => {
    const { color, leg, fromSide } = legs[n]![i]!;
    return {
      kind: (color === 0) === (leg === 0) ? 3 : 4,
      atStart: fromSide === (color === 0),
    };
  });
}

// -- matching rules and colourings read off an aperiodic patch -----------------

/** The levels marked from their own patch (src/patchMarks.ts): every
 * aperiodic one but the sevenfold and twelvefold rhombi (`plain`), and every
 * spiral but the wedges, which are plain for now — a spiral is no more periodic than they
 * are, its centre a point unlike any other — and every rep-tile, read off its
 * board, the whole of its patch (but the polyform ones, whose boards are a
 * solver's cover, laid by no rule). */
export const PATCH_MARKED: string[] = [
  ...APERIODIC.map(([key]) => key),
  ...HAT_FAMILY.map(([key]) => key),
  ...GROWN.filter((g) => !g.plain).map(({ key }) => key),
  "socolartaylor",
  ...SPIRALS.map(([mode]) => mode),
  ...REPTILES.map(([mode]) => mode),
  ...PIECE_REPTILES.map(([key]) => key),
];

/** The patch-marked levels with no rule read off their patch: Penrose's two
 * keep his own arrows for theirs, and Klaassen's heptagon's patch asks
 * nothing — every edge meets every other, either way along it (one class
 * with no way, `deriveRules`), so its rule would mark every edge alike. A
 * seed and the tile's shape force that spiral; no rule of this shape adds
 * to them. The P-pentomino's board asks nothing either: its ten edge slots
 * all meet, either way along. Nor do Penrose's pentagons (one class, no
 * way: his three kinds of pentagon are one shape, so every side meets every
 * other) or Robinson's triangles (two classes, no way: the long sides and
 * the short ones, which their lengths already tell apart). */
export const NO_PATCH_RULES = new Set([
  "penrose",
  "kitedart",
  "klaassen",
  "ppentomino",
  "penrosep1",
  "robinson",
]);

/** Each one's colouring, as `npm run colourings` chose it. */
const APERIODIC_COLOURINGS = aperiodicColouringsData as Record<string, ChosenColouring>;

/** An aperiodic level's window read off its tiling's whole patch: the patch
 * cut where any edge needs cutting (`refine`), where the level's cells lie in
 * it, and the cells round them. Remembered: a level's rules and colouring
 * read the same one. */
export interface PatchWindow {
  ring: Ring;
  refined: RefinedPatch;
  window: number[];
  cells: WindowCell[];
  around: number[];
  /** Each pair of patch cells that share an edge. */
  edges: [number, number][];
}

const PATCH_WINDOWS = new Map<string, PatchWindow>();

export function patchWindow(plain: Level): PatchWindow {
  const hit = PATCH_WINDOWS.get(plain.key);
  if (hit) return hit;
  const framed = patchFrames(plain.base);
  const refined = refine(framed);
  const { window, shift } = locate(
    framed.ring,
    refined.cells.map((c) => c.pieces.map((p) => p.verts)),
    plain.cells.map((c) => c.map((p) => p.verts)),
  );
  const { cells, around } = windowCells(refined, window, shift);
  const edges = adjacency(refined);
  // an edge with nothing across it — a rep-tile's rim, its board the whole
  // patch — faces a cell of its own past the patch, touching only that tile,
  // whose colour the choice is free to pick (as it picks the cells round an
  // aperiodic window)
  let past = refined.cells.length;
  for (const [c, cell] of cells.entries())
    for (const p of cell.pieces)
      p.across.forEach((a, e) => {
        if (a >= 0) return;
        p.across[e] = past;
        around.push(past);
        edges.push([window[c]!, past++]);
      });
  const made = { ring: framed.ring, refined, window, cells, around, edges };
  PATCH_WINDOWS.set(plain.key, made);
  return made;
}

/** A round level's cells' curves, read off its plain board edge for edge —
 * undefined for a straight one. */
function curvesOf(plain: Level, cells: readonly WindowCell[]): Bulge[][][] | undefined {
  if (!plain.regionCurves) return undefined;
  const { ring } = plain;
  const bulges = new Map<string, Bulge>();
  for (const cell of plain.cells)
    for (const { verts, curve } of cell)
      verts.forEach((a, i) =>
        bulges.set(`${ring.key(a)}>${ring.key(verts[(i + 1) % verts.length]!)}`, curve![i]!),
      );
  return cells.map((cell) =>
    cell.pieces.map(({ verts }) =>
      verts.map((a, i) => {
        const b = verts[(i + 1) % verts.length]!;
        const bulge = bulges.get(`${ring.key(a)}>${ring.key(b)}`);
        if (bulge === undefined) throw new Error(`${plain.key}: a marked edge is no plain one`);
        return bulge;
      }),
    ),
  );
}

/** An aperiodic level marked: `plain`'s board again, cut where its marks
 * need, each edge marked as `markOf` says. */
function patchMarkedLevel(
  plain: Level,
  suffix: string,
  label: string,
  rules: boolean,
  colours: number,
  markOf: (cell: number, piece: WindowCell["pieces"][number], edge: number) => number,
  paints?: number[],
): Level {
  const { ring, cells } = patchWindow(plain);
  const marks = cells.map((cell, c) =>
    cell.pieces.map((p) => p.slots.map((_, e) => markOf(c, p, e))),
  );
  const level = makeLevel(
    `${plain.key}.${suffix}`,
    `${plain.label}, ${label}`,
    ring,
    cells.map((cell) => cell.pieces.map((p) => p.verts)),
    rules ? "rules" : "colourings",
    [],
    `${plain.name} · ${label}`,
    curvesOf(plain, cells),
    marks,
    paints,
  );
  return { ...level, decor: { of: plain.key, colours, rules, label } };
}

/** An aperiodic level's matching rules, read off its tiling's patch
 * (`deriveRules`): each edge a label of its slot's class, pointing to the
 * end of it the class says, or no way. */
function patchRulesLevel(plain: Level): Level {
  const rules = deriveRules(patchWindow(plain).refined);
  return patchMarkedLevel(plain, "rules", "matching rules", true, 1, (_, piece, e) => {
    const { cls, toEnd } = rules.get(piece.slots[e]!)!;
    // forward: the slot runs the way the tile's outline does along the edge
    return labelMark(cls, toEnd === null ? null : toEnd === piece.forward[e]);
  });
}

/** What an aperiodic level's colouring is called: in how many colours, no
 * two tiles of one colour touching. */
const apartLabel = (colours: number): string => `${colours} colours, apart`;

/** The most tray tiles an aperiodic colouring may take and still be a
 * level: past five, a tray of tiles that differ only in which colours ring
 * them is a search, not a puzzle. Only Ammann–Beenker's is under it (five
 * tiles); the rest take 12 to 26. Every choice is still made and written
 * down (`npm run colourings`), and a window that colours with fewer is
 * listed by itself. */
export const MAX_COLOURED_TRAY = 5;

/** Whether `of`'s colouring is few enough tray tiles to play. */
export const playableColouring = (of: string): boolean =>
  (APERIODIC_COLOURINGS[of]?.tiles ?? Infinity) <= MAX_COLOURED_TRAY;

/** An aperiodic level's colouring: `src/aperiodicColourings.json`'s proper
 * colouring of its window and the cells round it, each edge the colour pair
 * of the tile and the one across (`colourMark`). */
function patchColouredLevel(plain: Level): Level {
  const chosen = APERIODIC_COLOURINGS[plain.key];
  if (!chosen) throw new Error(`${plain.key}: no colouring in src/aperiodicColourings.json`);
  const { window, around } = patchWindow(plain);
  const colour = new Map<number, number>();
  window.forEach((c, i) => colour.set(c, chosen.cells[i]!));
  around.forEach((c, i) => colour.set(c, chosen.around[i]!));
  return patchMarkedLevel(
    plain,
    `${chosen.colours}apart`,
    apartLabel(chosen.colours),
    false,
    chosen.colours,
    (c, piece, e) => {
      const across = piece.across[e]!;
      const other = across === window[c] ? chosen.cells[c]! : colour.get(across);
      if (other === undefined) throw new Error(`${plain.key}: an edge with nothing across it`);
      return colourMark(chosen.cells[c]!, other);
    },
    chosen.cells,
  );
}

/** The eight uniform tilings past the regular three, and each one's window:
 * the squarest near two or three dozen tiles that keeps one outline (`box`,
 * in edges, measured by scanning sizes). */
export const UNIFORM: [tiling: string, box: number][] = [
  ["trihex", 5.5],
  ["truncsquare", 8.7],
  ["trunchex", 11.95],
  ["elongated", 5],
  ["snubsquare", 4.6],
  ["snubhex", 5.2],
  ["rhombitrihex", 7],
  ["trunctrihex", 11.95],
];

/** The star tilings (`STAR_TILINGS` in geometry/stars.ts), and each one's
 * window: the squarest near two or three dozen tiles that keeps one outline
 * and a whole vertex inside (`box`, in edges, measured by scanning sizes).
 * First the four whose stars' points may take any angle in a range, each at
 * three angles — the Adjustable angle family (`star-angle`). */
export const STARS_ANY_ANGLE: [tiling: string, box: number][] = [
  ["star36a30", 6.6],
  ["star36a60", 9.7],
  ["star36a90", 10.35],
  ["star44a30", 7],
  ["star44a45", 7.85],
  ["star44a60", 8.95],
  ["star63a20", 7.85],
  ["star63a30", 8.95],
  ["star63a45", 9.55],
  ["star333a20", 5.25],
  ["star333a30", 5.45],
  ["star333a40", 6.1],
];

/** The eighteen star tilings of one angle each, as Wikipedia lists them, in
 * the family after the adjustable ones (`STARS_ANY_ANGLE`). */
export const STARS_ONE_ANGLE: [tiling: string, box: number][] = [
  ["star464", 8.2],
  ["star84", 12.4],
  ["star12124", 17.15],
  ["star338438", 7.3],
  ["star3383438", 6.35],
  ["star34838", 7.5],
  ["star55454", 7.7],
  ["star4666", 10.2],
  ["star46", 8],
  ["star996", 17.8],
  ["star66", 13],
  ["star123", 13.55],
  ["star346312", 6.95],
  ["star33312", 5.6],
  ["star18183", 20.15],
  ["star3666", 10.7],
  ["star8386", 13.55],
  ["star9393", 10.5],
];

/** Every star tiling: the four of an adjustable angle at three angles each,
 * then the eighteen of one angle. */
export const STARS: [tiling: string, box: number][] = [...STARS_ANY_ANGLE, ...STARS_ONE_ANGLE];

/** The star tilings' two families: those whose stars may take any angle in a
 * range (`star-angle`), and those of one angle (`star`). */
const ANY_ANGLE = new Set(STARS_ANY_ANGLE.map(([key]) => key));

/** Whether a family is one of the star tilings'. */
export const isStarFamily = (group: string): boolean => group === "star" || group === "star-angle";

/** Easiest first, roughly: fewer tile kinds, then fewer tiles. */
const byEase = (a: Level, b: Level): number =>
  a.tiles.length - b.tiles.length || a.cells.length - b.cells.length;

/** The tilings painted, in the order their marked levels are listed: the
 * regular three, the other eight uniform ones, the twenty 2-uniform ones, the
 * eight Laves ones, the twenty 2-isohedral ones, the five
 * congruent-rectangle bonds, the three pentagonal tilings, the six
 * isogonal ones and the thirty star tilings. */
export const PAINTED: string[] = [
  ...COLOURED.map(([key]) => key),
  ...UNIFORM.map(([key]) => key),
  ...TWO_UNIFORM.map(([key]) => key),
  ...LAVES.map(([key]) => key),
  ...TWO_ISOHEDRAL_KEYED.map(([key]) => key),
  ...RECTANGLES.map(([key]) => key),
  ...PENTAGONAL.map(([key]) => key),
  ...ISOGONAL.map(([key]) => key),
  ...STARS.map(([key]) => key),
];

/** The uniform tilings with a vertex-rule level: those where the rule
 * changes what fits as the board is laid (held so by a test). Not 4.8²,
 * whose squares and octagons can make nothing else, nor the regular three,
 * with one tile each. */
export const VERTEX_RULED = [
  "trihex",
  "trunchex",
  "elongated",
  "snubsquare",
  "snubhex",
  "rhombitrihex",
  "trunctrihex",
];

/** A uniform tiling's board held to its vertex configuration: the plain
 * tiles, but a tile lands only where every point it touches can still be
 * 3.4.6.4 (or whatever the tiling is) — no six triangles where a hexagon
 * was. */
export function vertexRuleLevel(plain: Level): Level {
  const [config] = plain.configs;
  if (!config || plain.configs.length !== 1)
    throw new Error(`${plain.key}: a vertex rule needs one configuration`);
  const label = "every point";
  return {
    ...plain,
    key: `${plain.key}.vertex`,
    base: `${plain.key}.vertex`,
    label: `${plain.label}, ${label}`,
    name: `${plain.name} · ${label}`,
    group: "vertex",
    rule: config,
    decor: { of: plain.key, colours: 0, rules: false, label, vertex: config },
  };
}

/** The marked levels made otherwise than from src/colourings.json, after
 * the paintings, each by its key: Penrose's tilings with his arrows, then
 * every aperiodic level's and spiral's matching rules and colouring read off
 * its patch. */
const MARKED_BY_HAND: [key: string, of: string, make: (plain: Level) => Level][] = [
  ["penrose.rules", "penrose", penroseRulesLevel],
  ["kitedart.rules", "kitedart", kiteDartRulesLevel],
  ...PATCH_MARKED.flatMap((of): [string, string, (plain: Level) => Level][] => [
    ...(NO_PATCH_RULES.has(of)
      ? []
      : [[`${of}.rules`, of, patchRulesLevel] as [string, string, (plain: Level) => Level]]),
    ...(playableColouring(of)
      ? [
          [`${of}.${APERIODIC_COLOURINGS[of]!.colours}apart`, of, patchColouredLevel] as [
            string,
            string,
            (plain: Level) => Level,
          ],
        ]
      : []),
  ]),
  ...VERTEX_RULED.map((of): [string, string, (plain: Level) => Level] => [
    `${of}.vertex`,
    of,
    vertexRuleLevel,
  ]),
];

const convexBoard = (key: string): string => maker(key, () => convexLevel(key));

/** The first boards, a section at a time in the order the catalog lists
 * them, each a key `MAKERS` builds — and whether a section is put easiest
 * first (`byEase`), which takes the levels built: `buildFirstBoards` does
 * that, and `src/levelIndex.json` keeps the order it found. */
const SECTIONS: { keys: string[]; byEase?: boolean }[] = [
  {
    keys: [
      // The three regular tilings, one tile each.
      maker("squares", () =>
        makeLevel("squares", "Squares", Z4, whole(squareCells(4, 4)), "regular", [[4, 4, 4, 4]]),
      ),
      maker("triangles", () =>
        makeLevel("triangles", "Triangles", Z12, whole(triangleGridCells(4, 6)), "regular", [
          [3, 3, 3, 3, 3, 3],
        ]),
      ),
      maker("hexagons", () =>
        makeLevel("hexagons", "Hexagons", Z12, whole(hexCells(5, 4)), "regular", [[6, 6, 6]]),
      ),
      // The eight other uniform tilings — every vertex alike, regular
      // polygons edge to edge — roughly easiest first: two tile kinds, then
      // three (`UNIFORM`, with their windows). The snub hexagonal is mostly
      // triangles whatever the window — eight to each hexagon — and its
      // squarest is one hexagon in thirty triangles; the next square one
      // is 65.
      ...UNIFORM.map(([tiling, box]) => windowBoards(tiling, box)),
    ],
  },
  // The twenty 2-uniform tilings.
  { keys: TWO_UNIFORM.map(([tiling, box]) => windowBoards(tiling, box)), byEase: true },
  // The twenty-two tilings with star polygons: the four of an adjustable
  // angle, each at three, then the eighteen of one angle each.
  { keys: STARS.map(([key, box]) => starBoards(key, box)) },
  // The eight Laves tilings with more than one kind of vertex (the regular
  // tilings are their own Laves duals, already above).
  { keys: LAVES.map(([dual, box]) => lavesBoards(dual, box)) },
  // The twenty 2-isohedral tilings, the 2-uniform tilings' duals: two kinds
  // of tile, neither regular.
  {
    keys: TWO_ISOHEDRAL.map(([primal, box]) => twoIsohedralBoards(primal, box)),
    byEase: true,
  },
  {
    keys: [
      // The three pentagonal tilings: one convex pentagon, turned and
      // mirrored — after two older types, and before the regular one with
      // rhombi — then the three types of convex hexagon.
      ...["pentagon3", "pentagon7"].map(convexBoard),
      ...PENTAGONAL.map(([tiling, box]) => windowBoards(tiling, box)),
      ...["pentagonrhombi", "hexagon1", "hexagon2", "hexagon3"].map(convexBoard),
      // The periodic girih tilings: Islamic strapwork's five tiles.
      ...GIRIH.map(([tiling, box]) => girihTilingBoards(tiling, box)),
      // The six isogonal tilings: regular polygons, every vertex alike, a
      // corner meeting the middle of a side at each.
      ...ISOGONAL.map(([tiling, box]) => windowBoards(tiling, box)),
      // The five congruent-rectangle bonds: one brick, laid in rows
      // staggered or turned.
      ...RECTANGLES.map(([tiling, box]) => windowBoards(tiling, box)),
      // The rep-tiles: one tile, a big copy of it to fill with small ones.
      ...REPTILES.map(([mode, inflations]) => maker(mode, () => repTileLevel(mode, inflations))),
      // …and those of several pieces: a fish's tail and body, squares or
      // triangles corner to corner, moved as one.
      ...PIECE_REPTILES.map(([key, name, inflations]) =>
        maker(key, () => pieceTileLevel(key, name, inflations)),
      ),
      // …and the polyominoes and polyiamonds that are rep-tiles too, then the
      // packings: a shape filling a rectangle or a triangle.
      ...POLYFORM_LEVELS.map(({ key }) => maker(key, () => polyformLevel(key))),
      // The spirals: one tile, wound round a centre.
      ...SPIRALS.map(([mode, rings, keep]) => maker(mode, () => spiralLevel(mode, rings, keep))),
      maker(WEDGE_SPIRAL.key, wedgeLevel),
      // The aperiodic tilings: a window onto a tiling that repeats nowhere.
      // (Penrose's two and Ammann–Beenker's, then — ten-fold as Penrose's
      // are — the self-similar girih pattern, then the Spectre's two)
      ...APERIODIC.map(([key, mode, depth, keep, round]) =>
        aperiodicBoards(key, mode, depth, keep, round),
      )
        .flatMap((key) => (key === "ammannbeenker" ? [key, girihBoards()] : [key]))
        .flatMap(withGrown),
      // …the hat's family: the hat and the turtle, both ways up, and the
      // hat's four metatiles…
      ...HAT_FAMILY.map(([key, tile, depth, keep]) => hatBoards(key, tile, depth, keep)).flatMap(
        withGrown,
      ),
      // …and one tile that does it alone, in nineteen pieces.
      maker("socolartaylor", () => socolarTaylorLevel(2)),
      // The Heesch shapes: tiling nothing, ringed by copies of themselves as
      // far as they go — Heesch number 2 to 4.
      ...HEESCH.map(({ key }) => maker(key, () => heeschLevel(key))),
    ],
  },
];

/**
 * Every tiling's first board, built — the plain ones section by section
 * (`SECTIONS`), then the marked ones: each painted board's paintings as
 * `src/colourings.json` lists them, Penrose's tilings with their arrows, and
 * every aperiodic level's and spiral's rules and colouring read off its patch.
 * Seconds of work: the game never does it, but reads the order, names and
 * marks it finds from `src/levelIndex.json` (`npm run levels`); the tests
 * build it to hold that file to it.
 */
export function buildFirstBoards(): Level[] {
  const plain = SECTIONS.flatMap(({ keys, byEase: sorted }) => {
    const built = keys.map((key) => MAKERS.get(key)!());
    return sorted ? built.sort(byEase) : built;
  });
  const find = (key: string): Level => plain.find((l) => l.key === key)!;
  const marked = [
    ...PAINTED.flatMap((key) => {
      const of = find(key);
      return keyed(
        of,
        (CHOSEN_PAINTINGS[key] ?? []).map((_, i) => paintedLevel(of, i)),
      );
    }),
    ...MARKED_BY_HAND.map(([key, of, make]) => {
      const level = make(find(of));
      if (level.key !== key) throw new Error(`${key} was made as ${level.key}`);
      return level;
    }),
  ];
  // and each colouring again as a jigsaw, where it can be drawn as one
  const jigsaws = marked.flatMap((level) => {
    if (level.group !== "colourings") return [];
    const made = jigsawOf(level);
    return made ? [made] : [];
  });
  // the vertex rules last, after the jigsaws
  const isRule = (l: Level): boolean => l.group === "vertex";
  return [...plain, ...marked.filter((l) => !isRule(l)), ...jigsaws, ...marked.filter(isRule)];
}

/** What the game knows of a first board before it is built: enough to list
 * it, count it, deal it and name it — and, for a painted one, which of its
 * tiling's paintings (`src/colourings.json`) it is. */
export interface IndexEntry {
  key: string;
  label: string;
  name: string;
  group: GroupKey;
  decor?: Decor;
  painting?: number;
}

/** The index of `levels` (`buildFirstBoards`'), as `src/levelIndex.json`
 * keeps it. */
export function indexOf(levels: readonly Level[]): IndexEntry[] {
  const arrows = new Set(MARKED_BY_HAND.map(([key]) => key));
  const count = new Map<string, number>();
  return levels.map(({ key, label, name, group, decor }) => {
    if (!decor) return { key, label, name, group };
    if (arrows.has(key) || decor.jigsaw) return { key, label, name, group, decor };
    const painting = count.get(decor.of) ?? 0;
    count.set(decor.of, painting + 1);
    return { key, label, name, group, decor, painting };
  });
}

/** The plain first board `key`, built afresh (for the scripts, which run
 * before src/levelIndex.json lists it). */
export function makeFirstBoard(key: string): Level {
  const make = MAKERS.get(key);
  if (!make) throw new Error(`no tiling ${key}`);
  return make();
}

/** A first board, built: its tiling's maker, or its tiling's painting or
 * arrows on its tiling's level. */
function buildEntry(entry: IndexEntry): Level {
  const make = MAKERS.get(entry.key);
  if (make) return make();
  if (entry.decor?.jigsaw) return jigsawLevel(entry.decor, levelByKey(entry.decor.jigsaw));
  const of = entry.decor && levelByKey(entry.decor.of);
  if (!of) throw new Error(`no way to build ${entry.key}`);
  if (entry.painting !== undefined) return paintedLevel(of, entry.painting);
  const byHand = MARKED_BY_HAND.find(([key]) => key === entry.key);
  if (!byHand) throw new Error(`no way to build ${entry.key}`);
  return byHand[2](of);
}

/** The jigsaw level `decor` names, drawn from `coloured` (its colouring, on
 * whichever board) at the size the index chose. */
function jigsawLevel(decor: Decor, coloured: Level | undefined): Level {
  const made = coloured && jigsawOf(coloured, decor.size);
  if (!made) throw new Error(`no jigsaw of ${decor.jigsaw}`);
  return made;
}

/** The fields a level stub answers without building the level. */
const STUB_FIELDS = new Set(["key", "base", "board", "boards", "label", "name", "group", "decor"]);
type Stub = Pick<Level, "key" | "base" | "board" | "boards" | "label" | "name" | "group" | "decor">;

/**
 * A level that is built the first time anything past its stub is read —
 * its tiles, its cells, its region — and is that level from then on. Every
 * screen but a level's own and the lists that draw its tray needs only the
 * stub, so the page starts without building any (building them all takes
 * seconds on a phone). Spreading it or listing its keys builds it too.
 */
function lazyLevel(stub: Stub, make: () => Level): Level {
  let built: Level | undefined;
  const full = (): Level => (built ??= { ...make(), ...stub });
  return new Proxy(stub as Level, {
    get: (target, prop, receiver) =>
      typeof prop === "symbol" || prop === "then" || STUB_FIELDS.has(prop)
        ? Reflect.get(target, prop, receiver)
        : Reflect.get(full(), prop),
    has: (target, prop) =>
      typeof prop === "string" && STUB_FIELDS.has(prop) ? prop in target : prop in full(),
    ownKeys: () => Reflect.ownKeys(full()),
    getOwnPropertyDescriptor: (_, prop) => {
      const d = Reflect.getOwnPropertyDescriptor(full(), prop);
      return d && { ...d, configurable: true };
    },
  });
}

/** A level's boards past the first, as `boards.json` lists them. */
const variantsOf = (key: string): Variant[] =>
  BOARD_SOURCES.has(key) ? (BOARD_VARIANTS[key] ?? []) : [];

/** The boards past the first each marked level is laid on too, by its
 * plain tiling's board numbers (`npm run boards`, scripts/find-boards.mts):
 * every board its marks make the same tray on. */
const MARKED_BOARDS = markedBoardsData.boards as Record<string, number[]>;

/** How many boards the tiling `key` has, or the tiling it marks has. */
const tilingBoards = (key: string, decor?: { of: string }): number =>
  1 + variantsOf(decor?.of ?? key).length;

/** Every tiling's first board, in the order the catalog lists them — the
 * levels themselves, for everything that lists tilings rather than boards —
 * each built only when it is first looked into (`lazyLevel`), from what
 * `src/levelIndex.json` says of it. */
export const LEVELS: Level[] = (levelIndexData as IndexEntry[]).map((entry) => {
  const { painting: _, decor, ...named } = entry;
  const stub: Stub = {
    ...named,
    ...(decor ? { decor } : {}),
    base: entry.key,
    board: 1,
    boards: tilingBoards(entry.key, decor),
  };
  return lazyLevel(stub, () => buildEntry(entry));
});

/** The levels that mark the tiles of the tiling `key` is the first board
 * of — its matching rules and colourings — easiest first. */
export function markedOf(key: string): Level[] {
  return LEVELS.filter((l) => l.decor?.of === key);
}

/** One board of a tiling, by key: `<base>` for the first, `<base>-<n>` for
 * the n-th — built only when it is opened. */
export interface BoardRef {
  key: string;
  base: string;
  board: number;
}

/** The numbers of the boards `level` is laid on: every board of its tiling
 * for a plain level, those `markedBoards.json` lists for a marked one. */
function boardNumbers(level: Pick<Level, "key" | "boards" | "decor">): number[] {
  // a vertex rule's tray is the plain one: it is on every board, as plain is
  if (!level.decor || level.decor.vertex)
    return Array.from({ length: level.boards }, (_, i) => i + 1);
  // a jigsaw is on every board its colouring is
  return [1, ...(MARKED_BOARDS[level.decor.jigsaw ?? level.key] ?? [])];
}

/** Every board of every tiling: each tiling's in turn, first board first —
 * a marked level's numbered as the plain board it marks (`squares.lines-3`
 * is `squares-3` lined). */
export const BOARDS: BoardRef[] = LEVELS.flatMap((level) =>
  boardNumbers(level).map((n) => ({
    key: n === 1 ? level.key : `${level.key}-${n}`,
    base: level.key,
    board: n,
  })),
);

const BOARD_BY_KEY = new Map(BOARDS.map((b) => [b.key, b]));
const FIRST_BY_KEY = new Map(LEVELS.map((l) => [l.key, l]));
const ENTRY_BY_KEY = new Map((levelIndexData as IndexEntry[]).map((e) => [e.key, e]));
const BUILT = new Map<string, Level>();

/** The keys of every board of the level `base` is the first board of. */
export function boardKeys(base: string): string[] {
  const first = FIRST_BY_KEY.get(base);
  if (!first) return [];
  return boardNumbers(first).map((n) => (n === 1 ? base : `${base}-${n}`));
}

/** Whether two levels' trays hold the same tiles, marks and all: each tile of
 * one the other's turned, or turned over where `a` may be — whichever side
 * each was laid to rest on. */
export function sameTray(a: Level, b: Level): boolean {
  if (a.tiles.length !== b.tiles.length || a.mirror !== b.mirror) return false;
  const left = new Set(b.tiles.keys());
  return a.tiles.every((t) => {
    const flipped: Shape = { ...t, pieces: posed(t, { rot: 0, flip: true, t: t.ring.zero }) };
    for (const i of left) {
      const other = b.tiles[i]!.pieces;
      if (
        turnsOntoPieces(t, other).length > 0 ||
        (a.mirror && turnsOntoPieces(flipped, other).length > 0)
      ) {
        left.delete(i);
        return true;
      }
    }
    return false;
  });
}

/**
 * The marked level `key` (a first board's: `squares.lines`) laid on board
 * `n` of the tiling it marks — its painting carried onto that board
 * (`paintedBoard`), or its rule or colouring read off that board's patch —
 * keyed `<key>-<n>` and named as the first is. Built whether or not
 * `markedBoards.json` lists it: the board search asks of every board.
 */
export function markedOn(key: string, n: number): Level {
  const entry = ENTRY_BY_KEY.get(key);
  const first = FIRST_BY_KEY.get(key);
  if (!entry?.decor || !first) throw new Error(`${key} is not a marked level`);
  if (n === 1) return first;
  const { of } = entry.decor;
  const plain = levelByKey(of)!;
  const board = levelByKey(`${of}-${n}`);
  const at = variantsOf(of)[n - 2];
  if (!board || at === undefined) throw new Error(`${of} has no board ${n}`);
  let made: Level;
  if (entry.decor.jigsaw) made = jigsawLevel(entry.decor, markedOn(entry.decor.jigsaw, n));
  else if (entry.painting !== undefined) made = paintedBoard(plain, board, at, entry.painting);
  else {
    const byHand = MARKED_BY_HAND.find(([k]) => k === key);
    if (!byHand) throw new Error(`no way to build ${key}`);
    made = byHand[2](board);
  }
  return {
    ...made,
    key: `${key}-${n}`,
    base: key,
    board: n,
    boards: first.boards,
    label: first.label,
    name: first.name,
    group: first.group,
    decor: entry.decor,
  };
}

/** A vertex configuration as tilings are named: the polygons round a vertex,
 * dot-separated, a run of one polygon written as a power — 4⁴, 3⁶, 6³,
 * 3.4.6.4, 3³.4². What the game calls a level, rather than a word that gives
 * away how it is made. */
export function notation(config: readonly number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < config.length;) {
    let j = i;
    while (j < config.length && config[j] === config[i]) j++;
    const run = j - i;
    const power = run > 1 ? [...String(run)].map((d) => SUPERSCRIPT[Number(d)]).join("") : "";
    parts.push(`${config[i]}${power}`);
    i = j;
  }
  return parts.join(".");
}

/** A board's level, by key — a first board's at once, any other's built the
 * first time it is asked for. */
export function levelByKey(key: string): Level | undefined {
  const first = FIRST_BY_KEY.get(key);
  if (first) return first;
  const ref = BOARD_BY_KEY.get(key);
  if (!ref) return undefined;
  let level = BUILT.get(key);
  if (!level) {
    const base = FIRST_BY_KEY.get(ref.base)!;
    if (base.decor) level = markedOn(ref.base, ref.board);
    else {
      const at = variantsOf(ref.base)[ref.board - 2]!;
      const made = BOARD_SOURCES.get(ref.base)!.make(at);
      level = { ...made, key, base: ref.base, board: ref.board, boards: base.boards };
    }
    BUILT.set(key, level);
  }
  return level;
}
