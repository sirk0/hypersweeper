// One level in play: the tiles placed so far and the frontier they leave.
// Pure state — no DOM — so the unit tests drive it directly.

import type { Cyc } from "./geometry/cyclotomic";
import { Frontier } from "./geometry/frontier";
import {
  curveOnto,
  realCorners,
  posed,
  selfTurns,
  signedArea,
  spotKey,
  turnsOntoPieces,
  type Bulge,
  type Piece,
  type Shape,
  type XY,
} from "./geometry/shape";
import { RuleState } from "./geometry/vertexRule";
import type { Level } from "./levels";

export interface Placed {
  id: number;
  /** Which of the level's tile kinds. */
  kind: number;
  /** How it was laid: the kind's shape, mirrored if `flip`, turned by ζ^rot. */
  rot: number;
  flip: boolean;
  /** Where its pieces lie — one, but for a tile of several (the fish) — each
   * with its round edges, if it has them (see `Piece.curve`). */
  pieces: Piece[];
}

/** A tile as laid, without the id the puzzle gives it: what a board's layout
 * is a list of, to keep a board in play (saved.ts). */
export type LaidTile = Omit<Placed, "id">;

/** A way a tile fits: which kind, held how, and where it lands. */
export interface Fit {
  kind: number;
  rot: number;
  flip: boolean;
  spot: Piece[];
}

export class Puzzle {
  private placed = new Map<number, Placed>();
  private frontier: Frontier;
  /** The corners round each vertex, for the vertex rule — null on a level
   * without one. */
  private rules: RuleState | null;
  private nextId = 1;
  /** Per kind, the turns that leave its shape looking the same. */
  private same: number[][];
  /** The layout at the last finished move (`commit`). */
  private committed: LaidTile[] = [];

  constructor(readonly level: Level) {
    this.frontier = this.untouched();
    this.rules = level.rule ? RuleState.empty(level.ring, level.rule) : null;
    this.same = level.tiles.map(selfTurns);
  }

  get tiles(): Placed[] {
    return [...this.placed.values()];
  }

  get won(): boolean {
    return this.frontier.empty;
  }

  /** The open edges, for drawing where the next tile can go — each with its
   * bulge, on a level of round tiles. */
  get openEdges(): readonly { axy: XY; bxy: XY; bulge: Bulge; mark: number }[] {
    return this.frontier.edges;
  }

  /** The open ground as closed loops, its edges chained end to start by
   * their exact corners, with each edge's mark and bulge — what the colour
   * guides' washes are laid along and clipped to (view/decor.ts). */
  get openLoops(): { xy: XY[]; marks: number[]; bulges: Bulge[] }[] {
    const from = new Map<string, (typeof this.frontier.edges)[number][]>();
    for (const e of this.frontier.edges) from.set(e.ak, [...(from.get(e.ak) ?? []), e]);
    const used = new Set<object>();
    const loops: { xy: XY[]; marks: number[]; bulges: Bulge[] }[] = [];
    for (const start of this.frontier.edges) {
      if (used.has(start)) continue;
      const loop: { xy: XY[]; marks: number[]; bulges: Bulge[] } = {
        xy: [],
        marks: [],
        bulges: [],
      };
      let e: (typeof this.frontier.edges)[number] | undefined = start;
      while (e && !used.has(e)) {
        used.add(e);
        loop.xy.push(e.axy);
        loop.marks.push(e.mark);
        loop.bulges.push(e.bulge);
        e = from.get(e.bk)?.find((n) => !used.has(n));
      }
      if (loop.xy.length > 2) loops.push(loop);
    }
    return loops;
  }

  /** The frontier's corners — the only points a tile sticks to. */
  get openCorners(): ReadonlyMap<string, Cyc> {
    return this.frontier.corners;
  }

  /** Which corners of a placement meet what is already down, or the rim:
   * its real corners only, not a point part-way along a side (a marked
   * tile's cut). */
  touching(pieces: readonly Piece[]): Cyc[] {
    const { ring } = this.level;
    return this.frontier.touching(
      pieces.flatMap(({ verts }) => {
        const real = realCorners(ring, verts);
        return verts.filter((_, i) => real[i]);
      }),
    );
  }

  /** How much of the region is covered, 0 to 1. Not a tile count: the
   * region can be finished more than one way, with more or fewer tiles. */
  get coverage(): number {
    const { ring } = this.level;
    const area = (verts: Cyc[]): number => signedArea(verts.map((v) => ring.toXY(v)));
    const region = this.level.region.reduce((sum, loop) => sum + area(loop), 0);
    const covered = this.tiles.reduce(
      (sum, t) => sum + t.pieces.reduce((s, p) => s + area(p.verts), 0),
      0,
    );
    return this.won ? 1 : Math.min(covered / region, 0.999);
  }

  private shapes = new Map<string, Shape>();

  /** A kind's shape, mirrored if `flip`, turned by ζ^rot — the same object
   * each time, so what the frontier works out about it is kept. */
  shapeAt(kind: number, rot: number, flip = false): Shape {
    const n = this.level.ring.n;
    const key = `${kind}|${((rot % n) + n) % n}|${flip}`;
    let out = this.shapes.get(key);
    if (!out) {
      const shape = this.level.tiles[kind]!;
      out = { ring: shape.ring, pieces: posed(shape, { rot, flip, t: shape.ring.zero }) };
      this.shapes.set(key, out);
    }
    return out;
  }

  /** Whether the level has a rotate control at all — not where every tile of
   * every kind sits one way (squares among squares, hexagons among hexagons). */
  canTurn(): boolean {
    return this.level.turn > 0;
  }

  /** Every way the board turns a kind — the turns worth trying for it. */
  orientations(kind: number): number[] {
    const step = this.level.turns[kind]!;
    if (step === 0) return [0];
    const period = this.same[kind]!.find((k) => k > 0) ?? this.level.ring.n;
    const out: number[] = [];
    for (let k = 0; k < period; k += step) out.push(k);
    return out;
  }

  /** How many tiles of a kind are down. */
  used(kind: number): number {
    return this.tiles.filter((t) => t.kind === kind).length;
  }

  /** Whether every pile in the tray is down to 0: of each kind, exactly as
   * many tiles down as the board was cut from — not merely as many in all. */
  get pilesEmpty(): boolean {
    return this.level.need.every((n, kind) => this.used(kind) === n);
  }

  /** The stars a finished board earns, each on its own: one for finishing at
   * all, one more for doing it with no hint (`hinted`: one was shown), and
   * one more for every pile in the tray down to 0 (`pilesEmpty`). */
  stars(hinted: boolean): 0 | 1 | 2 | 3 {
    if (!this.won) return 0;
    return (1 + (hinted ? 0 : 1) + (this.pilesEmpty ? 1 : 0)) as 1 | 2 | 3;
  }

  /**
   * Whether the level's vertex rule lets a tile land on `pieces` (which
   * already fit): it meets its neighbours edge to edge — no corner part-way
   * along a side, either way — and every vertex it touches, with the new
   * corner added, can still be completed to the rule. Always true on a level
   * without one.
   */
  allows(pieces: readonly Piece[]): boolean {
    return !this.rules || this.rules.allows(this.frontier, pieces);
  }

  /** The vertex rule as the tiles down leave it — what goes with `uncovered`,
   * for a caller trying tiles on a frontier of its own (`fitsAt`'s `rules`);
   * null on a level without one. */
  get ruleState(): RuleState | null {
    return this.rules;
  }

  /**
   * Where a tile held as given and dragged to `centre` would fit but for the
   * vertex rule: the point it would break it at — a vertex round which its
   * corner leaves something the rule never has, or where it would meet a
   * side part-way — so the board can show why it will not land. Null where
   * it lands (`snap`), fits nowhere near, or the level has no rule.
   */
  ruleBreak(kind: number, centre: XY, reach: number, rot: number, flip = false): Cyc | null {
    const rules = this.rules;
    if (!rules || this.snap(kind, centre, reach, rot, flip)) return null;
    const spot = this.frontier.nearest(
      this.shapeAt(kind, rot, flip),
      centre,
      reach,
      false,
      this.same[kind],
    );
    return spot ? rules.breaks(this.frontier, spot) : null;
  }

  private bare = new Map<Shape, Shape>();

  /**
   * Where a tile held as given and dragged to `centre` would fit but for its
   * marks: the edges whose marks clash with the open edge they lie along, so
   * the board can show why it will not land (the colour guides). Null
   * where it lands, fits nowhere near even unmarked, or the level is plain.
   */
  markClash(kind: number, centre: XY, reach: number, rot: number, flip = false): [XY, XY][] | null {
    const shape = this.shapeAt(kind, rot, flip);
    if (!shape.pieces.some((p) => p.marks)) return null;
    if (this.snap(kind, centre, reach, rot, flip)) return null;
    let bare = this.bare.get(shape);
    if (!bare) {
      bare = {
        ring: shape.ring,
        pieces: shape.pieces.map((p) =>
          p.curve ? { verts: p.verts, curve: p.curve } : { verts: p.verts },
        ),
      };
      this.bare.set(shape, bare);
    }
    const spot = this.frontier.nearest(bare, centre, reach, false, this.same[kind], (v) =>
      this.allows(v),
    );
    if (!spot) return null;
    // the marks back on: each spot piece is a marked piece moved, its corners
    // maybe listed from another one (a turn that leaves the tile as it is)
    const { ring } = this.level;
    const marked: Piece[] = [];
    for (const sp of spot) {
      const m = sp.verts.length;
      const keys = sp.verts.map((v) => ring.key(v));
      let found: Piece | null = null;
      for (const mp of shape.pieces) {
        if (mp.verts.length !== m || !mp.marks) continue;
        for (let k = 0; k < m && !found; k++) {
          const d = ring.sub(sp.verts[0]!, mp.verts[k]!);
          if (keys.every((key, i) => key === ring.key(ring.add(mp.verts[(i + k) % m]!, d))))
            found = { ...sp, marks: sp.verts.map((_, i) => mp.marks![(i + k) % m]!) };
        }
        if (found) break;
      }
      if (found) marked.push(found);
    }
    const out = this.frontier.clashes(marked);
    return out.length ? out : null;
  }

  /** Whether the edge a to b of a placed tile is still open — no tile across
   * it, nor the rim along it. */
  edgeOpen(a: Cyc, b: Cyc): boolean {
    return this.frontier.holds(b, a);
  }

  /** Whether the level has a flip control: its board uses some kind both ways
   * round (the kisrhombille's triangles). */
  canFlip(): boolean {
    return this.level.mirror;
  }

  /** The turn a tile held at ζ^rot is held at once flipped. A flip mirrors
   * it across one fixed line through its middle whichever way it is turned —
   * the upright one, as the flip control draws it: held turned by ζ^rot,
   * mirrored or not, that is the other side turned by ζ^(n/2 − rot). Where
   * the tray never holds a half turn (a 120° step) the line is the one
   * nearest upright that it does: ζ^(c − rot), c the multiple of the step
   * nearest n/2. With no rotate step the turn stays. */
  flipTurn(rot: number): number {
    const { ring, turn } = this.level;
    const n = ring.n;
    if (turn === 0) return rot;
    const c = turn * Math.round(n / 2 / turn);
    return (((c - rot) % n) + n) % n;
  }

  /** Where a tile of `kind`, held turned by ζ^rot (and mirrored, if `flip`)
   * and dragged to `centre`,
   * would land, if anywhere within `reach` of it: only in that orientation,
   * and only where the vertex rule allows. */
  snap(kind: number, centre: XY, reach: number, rot: number, flip = false): Piece[] | null {
    return this.frontier.nearest(
      this.shapeAt(kind, rot, flip),
      centre,
      reach,
      false,
      this.same[kind],
      (v) => this.allows(v),
    );
  }

  /** Lay a tile of `kind`, held turned by ζ^rot (mirrored if `flip`), on
   * `pieces` — a spot `snap` found, or one of the level's own cells — whose
   * curves, on a round tile, are already its own. */
  place(kind: number, pieces: Piece[], rot: number, flip = false): Placed {
    if (!this.frontier.fits(pieces)) throw new Error("place: the tile does not fit there");
    const tile: Placed = { id: this.nextId++, kind, rot, flip, pieces };
    this.placed.set(tile.id, tile);
    this.frontier = this.frontier.cover(pieces);
    if (this.rules) this.rules = this.rules.with(pieces);
    return tile;
  }

  /** Take a placed tile back off the board. */
  lift(id: number): Placed | undefined {
    const tile = this.placed.get(id);
    if (!tile) return undefined;
    this.placed.delete(id);
    let f = this.untouched();
    for (const t of this.placed.values()) f = f.cover(t.pieces);
    this.frontier = f;
    const { ring, rule } = this.level;
    // only a level with a rule reads the corners, and only its regular
    // polygons have the unit sides they are measured off
    if (rule)
      this.rules = RuleState.of(
        ring,
        rule,
        [...this.placed.values()].map((t) => t.pieces),
      );
    return tile;
  }

  /** The frontier as it stands: what is still uncovered. Immutable — a
   * `cover` of it is a new one — so a caller can try a tile on it without
   * touching the puzzle (`traps` in difficulty.ts). */
  get uncovered(): Frontier {
    return this.frontier;
  }

  /** Every placement that lands with a corner on frontier corner `at` — of
   * `on`, the puzzle's own frontier unless given, held to the vertex rule as
   * `rules` has it (what goes with `on`: the puzzle's own unless given). */
  fitsAt(at: XY, on: Frontier = this.frontier, rules: RuleState | null = this.rules): Fit[] {
    const out: Fit[] = [];
    const flips = this.canFlip() ? [false, true] : [false];
    // biggest first: one big tile settles more than several small ones
    for (let kind = this.level.tiles.length - 1; kind >= 0; kind--) {
      for (const flip of flips) {
        for (const rot of this.orientations(kind)) {
          const spots = on.placements(
            this.shapeAt(kind, rot, flip),
            at,
            1e-6,
            false,
            this.same[kind],
            rules ? (v) => rules.allows(on, v) : undefined,
          );
          for (const spot of spots) out.push({ kind, rot, flip, spot });
        }
      }
    }
    return out;
  }

  /** Fill what is left — a test and dev aid. Each step works the open corner
   * with the fewest ways to fill it, so a corner nothing fits is found at once
   * and a forced one is taken without a guess, and backtracks out of dead
   * ends. Of the ways to fill a corner it tries the board's own tile first
   * (`level.cells`): blind, the search gets lost on some 2-isohedral boards,
   * where two quadrilaterals fit a corner many ways that fail only much
   * later. False if the board cannot be finished from here, or not within
   * `budget` placements. */
  solve(budget = 20000): boolean {
    const { ring } = this.level;
    const own = new Set(this.level.cells.map((c) => spotKey(ring, c)));
    return this.search({ budget }, (spot) => own.has(spotKey(ring, spot)));
  }

  /** Lay every one of the board's own tiles (`level.cells`) that still fits
   * (all of them on an empty board; given a `limit`, at most that many, from
   * the board's bottom-left) as the tray holds it, the cheap part
   * of finishing a board the player has not wandered off; `solve` does the
   * rest. A dev aid, for a board whose blind search is slow (the
   * Socolar–Taylor tile's, its nineteen pieces at every one of hundreds of
   * corners). */
  layOwn(limit = Infinity): void {
    const { ring, tiles } = this.level;
    let cells = this.level.cells;
    if (limit < cells.length) {
      // Part of the board: the tiles nearest its bottom-left corner first, so
      // what is laid reads as a board being covered from one side (the store
      // screenshots, scripts/make-store-screenshots.mts). Floats only order
      // tiles here; nothing is placed or keyed by them.
      const reach = (cell: Piece[]): number => {
        const xy = cell.flatMap((p) => p.verts.map((v) => ring.toXY(v)));
        return xy.reduce((sum, [x, y]) => sum + x + y, 0) / xy.length;
      };
      cells = [...cells].sort((a, b) => reach(a) - reach(b));
    }
    let laid = 0;
    for (const cell of cells) {
      if (laid >= limit) break;
      if (!this.frontier.fits(cell)) continue;
      laid++;
      sit: for (const [kind, shape] of tiles.entries()) {
        for (const flip of [false, true]) {
          const pieces = posed(shape, { rot: 0, flip, t: ring.zero });
          const [rot] = turnsOntoPieces({ ring, pieces }, cell);
          if (rot !== undefined && (!flip || this.level.mirror)) {
            this.place(kind, cell, rot, flip);
            break sit;
          }
        }
      }
    }
  }

  private search(left: { budget: number }, isOwn: (spot: Piece[]) => boolean): boolean {
    if (this.won) return true;
    if (left.budget-- <= 0) return false;
    const { ring } = this.level;
    let best: Fit[] | null = null;
    for (const corner of this.openCorners.values()) {
      const here = this.fitsAt(ring.toXY(corner));
      if (!best || here.length < best.length) best = here;
      if (best.length <= 1) break;
    }
    const order = (best ?? []).sort((a, b) => Number(isOwn(b.spot)) - Number(isOwn(a.spot)));
    for (const { kind, rot, flip, spot } of order) {
      const tile = this.place(kind, spot, rot, flip);
      if (this.search(left, isOwn)) return true;
      this.lift(tile.id);
    }
    return false;
  }

  /** The tiles down as the last finished move left them — not a tile in hand
   * mid-drag, lifted off but not yet laid anywhere. */
  get layout(): readonly LaidTile[] {
    return this.committed;
  }

  /** Mark the end of a move: a tile laid, moved or taken off. Where the tiles
   * down differ from the last move's, they are the layout now (what is kept,
   * saved.ts); a tile lifted and put back where it was is no move. True if it
   * was one. */
  commit(): boolean {
    const now = this.tiles.map(({ id: _, ...t }) => t);
    if (this.layoutKey(now) === this.layoutKey(this.committed)) return false;
    this.committed = now;
    return true;
  }

  /** Start from `layout` — a board kept from before (saved.ts) — as the
   * first move's. Each tile must be one of the level's kinds
   * held as given, at a spot it fits; throws, leaving the board empty, if
   * any is not. */
  resume(layout: readonly { kind: number; rot: number; flip: boolean; verts: Cyc[][] }[]): void {
    this.reset();
    try {
      for (const { kind, rot, flip, verts } of layout) {
        if (!this.level.tiles[kind]) throw new Error("resume: no such tile");
        if (flip && !this.level.mirror) throw new Error("resume: this board never flips");
        const pieces = curveOnto(this.shapeAt(kind, rot, flip), verts);
        if (!this.allows(pieces)) throw new Error("resume: the vertex rule forbids it");
        this.place(kind, pieces, rot, flip);
      }
    } catch (err) {
      this.reset();
      throw err;
    }
    this.committed = this.tiles.map(({ id: _, ...t }) => t);
  }

  /** A layout's tiles, exactly and in no order: two layouts are the same move
   * when their keys are. */
  private layoutKey(layout: readonly LaidTile[]): string {
    const { ring } = this.level;
    return layout
      .map((t) => `${t.kind}|${t.flip}|${spotKey(ring, t.pieces)}`)
      .sort()
      .join("\n");
  }

  reset(): void {
    this.placed.clear();
    this.frontier = this.untouched();
    this.rules = this.level.rule ? RuleState.empty(this.level.ring, this.level.rule) : null;
  }

  /** The frontier with nothing down: the region's rim, round where it is. */
  private untouched(): Frontier {
    const { ring, region, regionCurves, regionMarks } = this.level;
    return Frontier.ofRegion(ring, region, regionCurves, regionMarks);
  }
}
