import type { GameStats } from "./analyticsEvent";
import { playSound, soundEnabled, type CellSound } from "./audio/sound";
import { surfaceOf } from "./modes/catalog";
import type { CustomSetup } from "./modes/custom";
import { buildBoard, presetMineCount } from "./modes/presets";
import {
  invertCycle,
  isBoard3D,
  type AnyBoard,
  type Board,
  type BoardSymmetry,
  type CellId,
  type SymmetryId,
} from "@tiling/geometry";
import { Game } from "./game";
import { haptic } from "./haptics";
import { mulberry32, type Rng } from "./rng";
import type { BoardMesh, CellVisual } from "./render/boardMesh";
import { cellStyle, DEFAULT_FINISH, finishStyle, type Finish } from "./render/cellStyle";
import { PolygonBoard } from "./render/polygonBoard";
import { cellSides } from "./render/shapePalette";
import { SolidBoard } from "./render/solidBoard";

// GameSession mediates between the pure Game (rules), the board mesh (flat
// PolygonBoard or 3D SolidBoard), and the HUD. Each move syncs only the
// changed cells into the mesh and reports HUD state.

/** What a game's moments set off beyond the board mesh itself (the renderer's
 * particle bursts and the 3D victory turn). Geometric cell ids throughout. */
export interface SessionFx {
  flag(cell: CellId, on: boolean): void;
  blast(cell: CellId): void;
  win(origin: CellId): void;
}

export interface HudSnapshot {
  minesRemaining: number;
  elapsedSeconds: number;
  status: "playing" | "won" | "lost";
}

/** One symmetry as a permutation of the board's cells. */
type CellCycle = Map<CellId, CellId>;

/** Whether this board's ring step has to be taken the other way round for the
 * ›› button to move the board the way a player expects it to.
 *
 * Only the Klein bottle. Its ring runs *up the body, over the top, down and
 * through the neck* (`kleinPoint` in boards/surfaces.ts), and the board opens
 * turned three-quarters round so the self-intersection is visible — so the
 * forward lattice step, which is forward in every sense the geometry has, sends
 * the contents backwards across the screen. Nothing else in the catalogue has
 * that problem: a donut's ring and a cylinder's both come round the near side
 * the way the arrow points.
 *
 * Done here, where the ring's forward and backward permutations are paired up,
 * rather than by inverting the candidate in each of the four Klein builders:
 * this is a fact about which way the *button* should read, it belongs with the
 * thing that reads the button, and one place covers the chevrons, the `[` / `]`
 * keys, the wheel and the test seam together. The scroll sound still follows
 * the button, which is what it is for — the two directions are meant to sound
 * like each other reversed, not to name a lattice vector. */
function reversedRing(mode: string): boolean {
  return surfaceOf(mode)?.key === "klein";
}

/** What each of a board's controls does, both ways round: the permutation the
 * forward button applies and the one the back button does.
 *
 * Its own function so the one board that does not take its ring the way the
 * lattice offers it can be checked without building a mesh — see
 * `reversedRing` for which that is and why. */
export function symmetryMoves(
  symmetries: readonly BoardSymmetry[],
  mode: string,
): Map<SymmetryId, [CellCycle, CellCycle]> {
  const flip = reversedRing(mode);
  const moves = new Map<SymmetryId, [CellCycle, CellCycle]>();
  for (const symmetry of symmetries) {
    const forward = symmetry.cycle;
    const back = invertCycle(forward);
    moves.set(symmetry.id, flip && symmetry.id === "ring" ? [back, forward] : [forward, back]);
  }
  return moves;
}

/** The inverse of a face -> game cell map: every face showing each cell. */
function facesShowing(remap: Map<CellId, CellId>): Map<CellId, CellId[]> {
  const out = new Map<CellId, CellId[]>();
  for (const [face, cell] of remap) {
    const faces = out.get(cell);
    if (faces) faces.push(face);
    else out.set(cell, [face]);
  }
  return out;
}

export class GameSession {
  readonly board: AnyBoard;
  readonly mesh: BoardMesh;
  readonly game: Game;
  readonly mode: string;
  readonly difficulty: string;
  /** The cell style this board's mesh was cut with (see render/cellStyle.ts). */
  readonly cellStyle: string;
  /** The seed this board's mines were dealt from, when it was dealt from one.
   * `null` for a board built from an explicit mine layout (the test seam),
   * which no seed reproduces. It is what makes a board shareable — see
   * `share.ts` — so it is carried here rather than only in the address bar. */
  readonly seed: number | null;

  /** The player's own size and mine count, on a custom board
   * (modes/custom.ts); `null` on a preset. Its wins are filed nowhere. */
  readonly custom: CustomSetup | null;

  private exploded: CellId | null = null;
  private startedAt: number | null = null;
  private stoppedAt: number | null = null;
  /** When the board went up. The clock (`startedAt`) does not start until the
   * first move, so the gap between the two is how long the player looked at the
   * board before touching it. */
  private readonly openedAt = performance.now();
  private reveals = 0;
  private chords = 0;
  private flagMoves = 0;
  private viewMoved = false;
  /** How many flags the *player* has planted this game.
   *
   * Not "how many flags are on the board": winning auto-flags every mine still
   * hidden (`Game.reveal`), so at the moment the achievements are counted the
   * board is always fully flagged however the game was played. This is the only
   * record of what the player actually did. */
  private flagsPlanted = 0;

  // View-layer motion along the board's own symmetries (see boards/core.ts
  // BoardSymmetry): each is a graph automorphism, and applying one walks a
  // permutation between geometric faces and the game cells painted on them, so
  // cells hidden behind the Klein bottle's neck or down the inside of a donut
  // come into view without the geometry moving and without the game noticing.
  // `remap` sends each geometric face -> the game cell shown on it (identity
  // until the board is moved); `remapInv` is its inverse, every face showing a
  // cell. That is one face apiece on every board but the projective plane,
  // which is drawn as the sphere covering it twice (`Board3D.faces`): there a
  // cell is painted on two antipodal faces, and both mirror its state.
  private readonly moves: Map<SymmetryId, [CellCycle, CellCycle]>;
  private remap = new Map<CellId, CellId>();
  private remapInv = new Map<CellId, CellId[]>();
  /** The face the player last acted on, which picks which copy of a cell an
   * effect plays on when it has two (see `geomFor`). */
  private touched: CellId | null = null;

  /** Where a cell is across the stereo field, supplied by the renderer (which
   * is the only thing that knows where the board currently *looks* like it is
   * — see `BoardRenderer.panFor`). Without one, sound falls back to the cell's
   * position in the mesh, which is the same answer for an unrotated flat
   * board. */
  private readonly panOf: ((geomCell: CellId) => number | null) | null;
  /** The effects drawn *over* the board rather than in it — particles, the
   * victory turn — which live in the renderer's scene, not in the mesh. */
  private readonly fx: SessionFx | null;
  /** Side count per cell, for the shape a sound is pitched by. Built on the
   * first sound this board plays and never at all when sound is off — it is a
   * pass over every cell's polygon, and a silenced game must not pay for it. */
  private sides: Map<CellId, number> | null = null;

  constructor(
    mode: string,
    difficulty: string,
    opts: {
      seed?: number;
      minePositions?: CellId[];
      /** A custom board, already checked by `customSetup`. */
      custom?: CustomSetup;
      cellStyle?: string;
      finish?: Finish;
      panOf?: (geomCell: CellId) => number | null;
      fx?: SessionFx;
    } = {},
  ) {
    this.mode = mode;
    this.difficulty = difficulty;
    this.custom = opts.custom ?? null;
    // The seed picks the *window* as well as the mines: on the aperiodic
    // substitution boards a re-deal is played somewhere else in the tiling —
    // one of the windows measured to play like the calibrated board
    // (modes/presets.ts `windowFor`) — and a share link, which carries the
    // seed, reopens the one it names. Every other mode ignores it.
    this.board = buildBoard(mode, difficulty, opts.seed ?? 0, this.custom?.size);
    // The cell style is baked into the mesh: a profile's loop count fixes the
    // vertex count per cell, so it is chosen here, once, and a change takes
    // effect on the next board (it can only be changed from the menu, where no
    // game is in progress). The player's finish settings are spread over the
    // theme's style here for the same reason — they change the material and the
    // gradient, both of which are written into the buffer as it is cut.
    const style = finishStyle(cellStyle(opts.cellStyle), opts.finish ?? DEFAULT_FINISH);
    // The *style's* key, not the finish: what this records is which of the
    // table's entries the board was cut from (main.ts reads `monochrome` back
    // off it), and the finish adds no new entry.
    this.cellStyle = style.key;
    this.mesh = isBoard3D(this.board)
      ? new SolidBoard(this.board, style)
      : new PolygonBoard(this.board, style);
    // An explicit mine layout is not reproducible from a seed, so a board
    // built from one claims none even if a seed was passed alongside it.
    this.seed = opts.minePositions ? null : (opts.seed ?? null);
    const rng: Rng | undefined = opts.seed !== undefined ? mulberry32(opts.seed >>> 0) : undefined;
    this.game = new Game(this.board.adjacency, {
      mineCount: this.custom?.mines ?? presetMineCount(mode, difficulty),
      ...(opts.minePositions ? { minePositions: opts.minePositions } : {}),
      ...(rng ? { rng } : {}),
    });
    this.panOf = opts.panOf ?? null;
    this.fx = opts.fx ?? null;
    this.moves = symmetryMoves(this.board.symmetries, mode);
    const faces = this.board.faces;
    for (const face of this.board.polygons.keys()) {
      this.remap.set(face, faces?.get(face) ?? face);
    }
    this.remapInv = facesShowing(this.remap);
    const cover = !isBoard3D(this.board) ? this.board.disc?.cover : undefined;
    if (cover && this.mesh instanceof PolygonBoard) {
      this.mesh.onCoverStep = (taken) => {
        for (const k of taken) this.stepCover(cover.steps[k]!.cells);
      };
    }
  }

  /** Follow a closed surface's view one step across its cover
   * (`render/disc.ts` `discRecentre`): every face now shows what the face the
   * step carried it onto showed. `cells` is the surface's symmetry that goes
   * with the step, on the board's own labels (`Board.faces`); what a label
   * shows now is read off the face it is named after, which is a copy of that
   * cell -- so the moves already made along the board's symmetries carry
   * through. The picture does not change, so nothing is played or counted. */
  private stepCover(cells: Map<CellId, CellId>): void {
    const faces = (this.board as Board).faces!;
    const next = new Map<CellId, CellId>();
    for (const geom of this.remap.keys()) {
      const label = cells.get(faces.get(geom)!)!;
      next.set(geom, this.remap.get(label)!);
    }
    this.remap = next;
    this.remapInv = facesShowing(next);
    const visuals = [...this.board.polygons.keys()].map(
      (geom) => [geom, this.visualFor(this.gameFor(geom))] as const,
    );
    if (this.mesh.setVisuals) this.mesh.setVisuals(visuals);
    else for (const [geom, visual] of visuals) this.mesh.setVisual(geom, visual);
  }

  get status() {
    return this.game.state;
  }

  get is3d(): boolean {
    return isBoard3D(this.board);
  }

  /** The symmetries this board can be moved along, in `SYMMETRY_IDS` order.
   * Drives which board-bar controls are shown, and the wheel/gesture input. */
  get symmetries(): readonly BoardSymmetry[] {
    return this.board.symmetries;
  }

  /** Whether the board carries this symmetry at all. */
  has(id: SymmetryId): boolean {
    return this.moves.has(id);
  }

  /** The geometric face a game cell's contents are currently painted on
   * (identity until the board is scrolled). Where a cell is painted on two —
   * the projective plane's antipodal twins — the one on the player's side of
   * the board: the copy nearest the face they last touched, which is where a
   * flag drop, a blast or a reveal ripple belongs. */
  geomFor(gameCell: CellId): CellId {
    const faces = this.remapInv.get(gameCell);
    if (!faces || faces.length === 0) return gameCell;
    if (faces.length === 1 || this.touched === null) return faces[0]!;
    const near = this.mesh.cellAnchor(this.touched)?.center;
    if (!near) return faces[0]!;
    let best = faces[0]!;
    let bestDistance = Infinity;
    for (const face of faces) {
      const at = this.mesh.cellAnchor(face)?.center;
      if (!at) continue;
      const d = at.reduce((sum, c, i) => sum + (c - near[i]!) ** 2, 0);
      if (d < bestDistance) [best, bestDistance] = [face, d];
    }
    return best;
  }

  /** Every face a game cell is painted on: one, or a projective plane's two
   * antipodal twins. Whatever changes a cell's look changes all of them. */
  facesFor(gameCell: CellId): CellId[] {
    return this.remapInv.get(gameCell) ?? [gameCell];
  }

  /** `facesFor` over several cells. */
  private allFaces(gameCells: readonly CellId[]): CellId[] {
    return gameCells.flatMap((c) => this.facesFor(c));
  }

  /** The game cell whose contents are currently painted on a geometric face —
   * the inverse of `geomFor`, and what every move below acts on. Public
   * because the face id is what picking hands back: anything that asks the
   * *game* about a face (its state, its number) has to come through here. */
  gameFor(geomCell: CellId): CellId {
    return this.remap.get(geomCell) ?? geomCell;
  }

  /** The primary action on a tapped face: chord an already-open cell, reveal a
   * closed one. The choice belongs here rather than in the caller because it
   * has to be made on the *game* cell the face shows: on a scrolled Klein
   * board the face's own id is some other cell, and deciding from that one
   * chose the wrong move for the cell under the finger — a chord on a closed
   * cell, or a reveal on an open one, both of which the rules ignore, so the
   * tap silently did nothing while a flag on the same cell worked. */
  tap(geomCell: CellId): void {
    if (this.game.cellState(this.gameFor(geomCell)) === "revealed") {
      this.chord(geomCell);
    } else {
      this.reveal(geomCell);
    }
  }

  /** Move the cell contents one step along one of the board's symmetries:
   * `direction` > 0 forward, < 0 backward (the inverse permutation — the same
   * step for a reflection, which is its own inverse). Which permutation
   * "forward" *is* was settled when the pair was stored — see `reversedRing`.
   * No-op when the board does not have that symmetry. Returns whether it
   * moved. */
  move(id: SymmetryId, direction: number): boolean {
    const pair = this.moves.get(id);
    if (!pair) return false;
    const cyc = direction > 0 ? pair[0] : pair[1];
    const next = new Map<CellId, CellId>();
    for (const [geom, game] of this.remap) next.set(geom, cyc.get(game) ?? game);
    this.remap = next;
    this.remapInv = facesShowing(next);
    for (const geom of this.board.polygons.keys()) {
      this.mesh.setVisual(geom, this.visualFor(this.gameFor(geom)));
    }
    // The two directions sound like each other reversed (audio/sound.ts), so
    // the arrows are told apart by ear as well as by which one was pressed.
    if (soundEnabled()) playSound({ kind: "scroll", direction });
    return true;
  }

  hud(): HudSnapshot {
    return {
      minesRemaining: this.game.flagsRemaining,
      elapsedSeconds: this.elapsed(),
      status: this.game.state,
    };
  }

  private elapsed(): number {
    return Math.floor(this.elapsedMs() / 1000);
  }

  /** Time on the clock in milliseconds — the timer stops with the game, so
   * after a win this is the finishing time. The HUD shows whole seconds; the
   * leaderboard ranks on this, so two wins the counter both read as 41 still
   * order by which was actually faster. */
  elapsedMs(): number {
    if (this.startedAt == null) return 0;
    const end = this.stoppedAt ?? performance.now();
    return Math.max(0, end - this.startedAt);
  }

  reveal(cell: CellId): void {
    if (this.status !== "playing") return;
    this.startTimer();
    this.reveals++;
    this.touched = cell;
    const gameCell = this.gameFor(cell);
    const changed = this.game.reveal(gameCell);
    if (this.game.state === "lost") this.exploded = gameCell;
    this.apply(changed);
    const opened = this.openedFrom(changed);
    this.reactToReveal(opened, gameCell, false);
    this.checkStop(gameCell, changed);
  }

  /** Toggle the flag on a cell. `heldMs` is the length of the press that placed
   * it, and saying so at all is what marks this as a *held* flag — the one input
   * that hides what it is doing behind a fingertip, and so the only one that
   * gets the flag drop. A mouse (right-click) and a tap in flag mode both leave
   * the cell in plain sight; animating those would be decoration, not feedback.
   * The number is the drop's own length too, so the landing takes exactly as
   * long as the press did (see `input/hold.ts`).
   *
   * Returns whether a flag was **planted** — the toggle's other half clears one,
   * and the header's flash (main.ts) is a confirmation that one went down, so it
   * has to tell the two apart. */
  flag(cell: CellId, heldMs?: number): boolean {
    this.startTimer();
    this.touched = cell;
    const gameCell = this.gameFor(cell);
    const wasFlagged = this.game.cellState(gameCell) === "flagged";
    this.apply(this.game.toggleFlag(gameCell));
    const isFlagged = this.game.cellState(gameCell) === "flagged";
    // Only a flag that lands drops one in; clearing one still buzzes, because
    // the finger that held the cell is covering the change either way. It
    // drops onto the face that was held and no other: the mesh has room for
    // one drop at a time, so handing it a projective plane's antipodal twin as
    // well sent the pin to the far side of the sphere whenever the twin came
    // second. The twin takes the flag the ordinary way, through `apply`.
    if (heldMs !== undefined && isFlagged && !wasFlagged) {
      this.mesh.dropFlag(cell, heldMs);
    }
    if (isFlagged && !wasFlagged) this.flagsPlanted++;
    if (isFlagged !== wasFlagged) this.flagMoves++;
    if (isFlagged !== wasFlagged) {
      // The tile takes the flag going in (or coming out) with a push — except
      // under a held finger, which covers the tile; the drop is that flag's
      // landing instead.
      if (heldMs === undefined) {
        for (const face of this.facesFor(gameCell)) this.mesh.bounce(face);
      }
      this.fx?.flag(this.geomFor(gameCell), isFlagged);
      haptic("flag");
      if (soundEnabled()) {
        playSound({
          kind: "flag",
          on: isFlagged,
          sides: this.sidesOf(gameCell),
          pan: this.panFor(gameCell),
        });
      }
    }
    return isFlagged && !wasFlagged;
  }

  chord(cell: CellId): void {
    if (this.status !== "playing") return;
    this.startTimer();
    this.chords++;
    this.touched = cell;
    const chorded = this.gameFor(cell);
    // What the chord reaches, read before it moves: the closed, unflagged
    // neighbours it would open. They dip as it opens them, or the chorded cell
    // and they shake when it cannot (the flags around it do not add up).
    const reach = this.game.neighbors(chorded).filter((n) => this.game.cellState(n) === "hidden");
    const changed = this.game.chord(chorded);
    if (reach.length > 0) {
      this.mesh.chordFeedback(this.geomFor(chorded), this.allFaces(reach), changed.length > 0);
    }
    if (this.game.state === "lost") {
      // the mine that ended the chord is whichever revealed mine exists
      for (const c of changed) if (this.game.isMine(c)) this.exploded = c;
    }
    this.apply(changed);
    const opened = this.openedFrom(changed);
    this.reactToReveal(opened, chorded, true);
    this.checkStop(chorded, changed);
  }

  /** The cells a move actually opened — what both the reveal ripple and the
   * cascade of sound are built from. */
  private openedFrom(changed: CellId[]): CellId[] {
    return changed.filter((c) => this.game.cellState(c) === "revealed" && !this.game.isMine(c));
  }

  /** Everything a move's opened cells set off, measured once.
   *
   * Three readings of one event, and they must agree, so they are built from
   * one walk rather than three. The tiles **flash**, rippling out from the
   * click. The Realistic board's pins **glow**, a front of light spreading at
   * the same pace. And each opened cell **sounds**, pitched and timbred by its
   * own shape and panned by where it is on screen (audio/sound.ts).
   *
   * The shared measurements are the flood's rings (how far out from the click
   * each cell was opened) and each cell's side count. Both used to be computed
   * inside the sound path and paid for only when the sound was on; the glow
   * needs them too and plays in silence, so they moved out here — but only when
   * something is actually going to use them, which is what keeps a klein/hard
   * flood as cheap as it was. `panFor` stays behind the sound gate: it projects
   * a cell through the camera, and only the stereo field needs that. */
  private reactToReveal(opened: CellId[], origin: CellId, chord: boolean): void {
    if (opened.length === 0) return;
    this.mesh.pulseReveal(this.allFaces(opened), this.geomFor(origin));
    const glowing = this.mesh.wantsMarkerGlow === true;
    const sounding = soundEnabled();
    if (!glowing && !sounding) return;
    const rings = this.ringsFrom(origin, opened);
    if (glowing) {
      this.mesh.glowMarkers?.(
        opened.map((cell) => ({
          sides: this.sidesOf(cell),
          ring: rings.get(cell) ?? 0,
        })),
        this.geomFor(origin),
      );
    }
    if (sounding) {
      const cells: CellSound[] = opened.map((cell) => ({
        sides: this.sidesOf(cell),
        pan: this.panFor(cell),
        ring: rings.get(cell) ?? 0,
      }));
      playSound({ kind: "open", cells, chord });
    }
  }

  /** How many steps out from `origin` each opened cell is, walked over the
   * game's own adjacency and through opened cells only — which is exactly the
   * order the flood fill reached them in, so the cascade spreads the way the
   * opening did. A chord can open cells the walk cannot reach (its neighbours
   * are not all adjacent to each other); those sit one ring past the farthest
   * it did reach, so they arrive at the end of the wave rather than on top of
   * the click. */
  private ringsFrom(origin: CellId, opened: CellId[]): Map<CellId, number> {
    const inSet = new Set(opened);
    const rings = new Map<CellId, number>();
    const queue: CellId[] = [];
    if (inSet.has(origin)) {
      rings.set(origin, 0);
      queue.push(origin);
    } else {
      // A chord starts from an already-open cell, so the walk starts at the
      // neighbours it opened.
      for (const n of this.game.neighbors(origin)) {
        if (inSet.has(n) && !rings.has(n)) {
          rings.set(n, 1);
          queue.push(n);
        }
      }
    }
    let far = 0;
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i]!;
      const ring = rings.get(cell)!;
      if (ring > far) far = ring;
      for (const n of this.game.neighbors(cell)) {
        if (inSet.has(n) && !rings.has(n)) {
          rings.set(n, ring + 1);
          queue.push(n);
        }
      }
    }
    for (const cell of opened) if (!rings.has(cell)) rings.set(cell, far + 1);
    return rings;
  }

  /** The side count of a cell's tile, the shape its voice is built from.
   * Measured the way the shape *colours* are (`cellSides`: collinear
   * T-vertices and a hyperbolic edge's arc points dropped), so a tile that
   * looks like a pentagon sounds like one. */
  private sidesOf(cell: CellId): number {
    return this.sidesMap().get(cell) ?? 4;
  }

  /** The whole board measured, built once. */
  private sidesMap(): Map<CellId, number> {
    this.sides ??= cellSides(this.board.polygons, this.board.cornerMask);
    return this.sides;
  }

  /** Whether the player has planted no flag at all this game. */
  get flagless(): boolean {
    return this.flagsPlanted === 0;
  }

  /** The view was rotated or zoomed. One bit, reported at the end of the game:
   * on a 3D board it is the only evidence that the controls were found at all.
   * Set by `App`, which owns both gestures (main.ts). */
  markViewMoved(): void {
    this.viewMoved = true;
  }

  /** How far this game got, for the metrics event. Only meaningful once the
   * game has ended — `Game.endFlags` is null until then, and the counts are
   * still moving. See docs/agents/metrics.md. */
  stats(): GameStats {
    const flags = this.game.endFlags;
    return {
      opened: this.game.revealed,
      flagsRight: flags?.right ?? 0,
      flagsWrong: flags?.wrong ?? 0,
      reveals: this.reveals,
      chords: this.chords,
      flagMoves: this.flagMoves,
      firstMoveMs: this.startedAt == null ? 0 : Math.max(0, this.startedAt - this.openedAt),
      viewMoved: this.viewMoved,
    };
  }

  /** Total cells on this board — the denominator for `stats().opened`. */
  get cellCount(): number {
    return this.game.cellCount;
  }

  /** Mines on this board. */
  get mineCount(): number {
    return this.game.mineCount;
  }

  /** The distinct side counts of this board's tiles, ascending.
   *
   * Reuses the map `sidesOf` already builds for the sound engine, so a board
   * whose voices have been measured costs nothing and one played in silence
   * costs a single `shapeMetrics` pass. */
  sideCounts(): number[] {
    return [...new Set(this.sidesMap().values())].sort((a, b) => a - b);
  }

  /** Where a cell is across the stereo field, -1 (left) .. +1 (right). The
   * renderer answers for what is on screen; the fallback is the cell's place
   * in the mesh, which agrees with it on an unrotated, unzoomed flat board. */
  private panFor(gameCell: CellId): number {
    const geom = this.geomFor(gameCell);
    const projected = this.panOf?.(geom);
    if (projected != null) return projected;
    const anchor = this.mesh.cellAnchor(geom);
    if (!anchor) return 0;
    const view = this.mesh.view;
    const half = view.kind === "flat" ? view.width / 2 : view.radius;
    if (!(half > 0)) return 0;
    return Math.max(-1, Math.min(1, anchor.center[0] / half));
  }

  hover(cell: CellId | null): void {
    this.mesh.setHover(cell);
  }

  /** A press is down on `cell` (null: released). Only a cell that can still be
   * opened sinks under it, and only while the game is on. */
  press(cell: CellId | null): void {
    this.mesh.press(this.status === "playing" ? cell : null);
  }

  private startTimer(): void {
    if (this.startedAt == null) this.startedAt = performance.now();
  }

  /** React to a move that ended the game: stop the clock, then celebrate or
   * mourn. `origin` is the cell the move acted on (where a win wave starts) and
   * `changed` the cells it touched — on a win those include the mines the game
   * auto-flagged, which is exactly the set whose flags cascade in. */
  private checkStop(origin: CellId, changed: CellId[]): void {
    if (this.game.state !== "playing" && this.stoppedAt == null) {
      this.stoppedAt = performance.now();
      if (this.game.state === "lost") {
        this.revealEndState();
        this.mesh.shake();
        // The blast, the mines popping in by distance, the board going grey
        // round the one that went off.
        this.mesh.detonate(
          this.geomFor(this.exploded ?? origin),
          this.allFaces(
            this.game.cells.filter(
              (c) => this.game.isMine(c) && this.game.cellState(c) !== "flagged",
            ),
          ),
        );
        this.fx?.blast(this.geomFor(this.exploded ?? origin));
        // At the mine, not at the click, for the same reason the blast is heard
        // there: a chord detonates a neighbour, and the light belongs where it
        // went off.
        this.mesh.blastMarkers?.(this.geomFor(this.exploded ?? origin));
        haptic("lose");
        // At the mine, not at the click: a chord detonates a neighbour, and
        // the blast belongs where it went off.
        if (soundEnabled()) {
          playSound({ kind: "lose", pan: this.panFor(this.exploded ?? origin) });
        }
      } else if (this.game.state === "won") {
        const autoFlagged = changed.filter(
          (c) => this.game.isMine(c) && this.game.cellState(c) === "flagged",
        );
        this.mesh.celebrateWin(this.geomFor(origin), this.allFaces(autoFlagged));
        this.fx?.win(this.geomFor(origin));
        haptic("win");
        if (soundEnabled()) playSound({ kind: "win", pan: this.panFor(origin) });
      }
    }
  }

  private apply(changed: CellId[]): void {
    for (const cell of changed) {
      const visual = this.visualFor(cell);
      for (const face of this.facesFor(cell)) this.mesh.setVisual(face, visual);
    }
  }

  /** On loss, reveal every unflagged mine and cross out every flag that was on
   * a safe cell (a misplaced flag). Correctly flagged mines keep their flag. */
  private revealEndState(): void {
    for (const cell of this.game.cells) {
      const flagged = this.game.cellState(cell) === "flagged";
      const mine = this.game.isMine(cell);
      if ((mine && !flagged) || (!mine && flagged)) {
        const visual = this.visualFor(cell);
        for (const face of this.facesFor(cell)) this.mesh.setVisual(face, visual);
      }
    }
  }

  private visualFor(cell: CellId): CellVisual {
    const state = this.game.cellState(cell);
    if (state === "flagged") {
      if (this.game.state === "lost" && !this.game.isMine(cell)) {
        return { kind: "wrongFlag" };
      }
      return { kind: "flagged" };
    }
    if (state === "revealed") {
      if (this.game.isMine(cell)) {
        return cell === this.exploded ? { kind: "exploded" } : { kind: "mine" };
      }
      return { kind: "revealed", mines: this.game.adjacentMines(cell) };
    }
    if (this.game.state === "lost" && this.game.isMine(cell)) {
      return { kind: "mine" };
    }
    return { kind: "hidden" };
  }
}
