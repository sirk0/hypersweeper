// Drag and drop, and the remove mode. Press a tray tile to take a fresh one,
// or a placed tile to lift it; it follows the pointer, and wherever it would
// snap a ✓ says it fits and a dot marks each of its corners that would meet
// the edge. Releasing there places the tile. Releasing it back over the tray
// takes it off the board (a lifted tile shows red on the way); releasing
// anywhere else drops a fresh tile and puts a lifted one back where it was —
// a stray drop on the board never loses a tile.
//
// Removing is a mode: with ✕ on (the control beside the tray, or X), pressing a placed
// tile takes it off the board, as many as you like, until ✕ is turned off or a
// tray tile is picked up. Any exact cover wins, so a board can be finished more
// than one way — and laid into a corner it cannot be finished from, which is
// what taking tiles back off is for.
//
// Once the board is finished it is locked: no tile is picked up, laid or
// taken off, and the tray does not turn or flip, until a restart (main.ts)
// leaves it unfinished; pinch, pan and wheel zoom still work.
//
// Each finished move — a tile laid, moved or taken off — is committed to the
// puzzle (`Puzzle.commit`), which is what a board kept is (saved.ts); a tile
// lifted and put back is no move.
//
// A tile lands only as it is held. The rotate controls — one each way (R and
// Shift+R) — turn every tray tile at once, and the tile in hand, before or
// while dragging: a second finger can tap one mid-drag; on a level with
// several kinds, turning one into place can turn another out of it.
//
// Zoom: two fingers anywhere but on a control pinch the board in or out (a
// second finger landing mid-drag puts that tile back and starts the pinch), one
// finger on bare board or page pans it once zoomed, and a wheel or a trackpad
// pinch zooms about the pointer. Safari's own page pinch is cancelled so only
// the board zooms. The tray's shelf of tiles is drawn at the board's scale, so
// it can run longer than the screen: its scroll bar, a drag on the strip's bare
// background, or the wheel over it scrolls it along.

import type { Cyc } from "../geometry/cyclotomic";
import { centroidOf, sides, signedArea, type Piece, type XY } from "../geometry/shape";
import { haptic } from "../haptics";
import { playSound } from "../sound";
import type { Placed, Puzzle } from "../puzzle";
import { loopsOf, shiftLoops, type Loop } from "../view/curve";
import { colourMarkStyle } from "../view/decor";
import type { SvgBoard } from "../view/svgBoard";

/** How far from the pointer a placement may snap, in tile sizes. */
const REACH = 0.7;

/** How much a wheel notch (or a trackpad pinch's ctrl+wheel) zooms. */
const WHEEL = 0.0015;
const PINCH_WHEEL = 0.01;

interface Drag {
  pointer: number;
  kind: number;
  /** How it is held: the kind's shape, mirrored if `flip`, turned by ζ^rot. */
  rot: number;
  flip: boolean;
  /** As drawn, a loop per piece, about its centroid. */
  outline: Loop[];
  /** From the pointer to the tile's centroid, so it does not jump to centre. */
  offset: XY;
  at: XY;
  ghost: Piece[] | null;
  /** The placed tile this drag lifted, to put back if it lands nowhere. */
  origin: Placed | null;
  /** The pointer's latest client position. */
  client: XY;
}

export interface DragControl {
  /** Turn every tray tile, and the one in hand, one step counter-clockwise
   * (1) or clockwise (-1). */
  turn(dir: 1 | -1): void;
  /** Mirror every tray tile, and the one in hand. */
  flip(): void;
  /** Switch the remove mode on or off. */
  setRemoving(on: boolean): void;
  /** Where the last tile laid landed across the screen, -1..1: what the win
   * flourish leans toward. */
  lastPan(): number;
  /** Where the last tile laid landed on the screen (client pixels), or null
   * before one is: where the win's confetti bursts from. */
  lastAt(): XY | null;
  /** Put a tile in hand back where it came from, ending the drag. */
  cancel(): void;
  /** Rotate and flip presses that turned the tray since the board opened
   * (src/analytics.ts reports them). */
  presses(): { turns: number; flips: number };
}

export function attachDrag(board: SvgBoard, puzzle: Puzzle, changed: () => void): DragControl {
  const { svg } = board;
  const { ring } = puzzle.level;
  const mod = (k: number): number => ((k % ring.n) + ring.n) % ring.n;
  let drag: Drag | null = null;
  let frame = 0;
  /** Where the last tile landed across the screen (`SvgBoard.panAt`). */
  let lastPan = 0;
  /** …and where on the screen (`SvgBoard.clientAt`). */
  let lastAt: XY | null = null;
  /** Every pointer down on the board that is not on a control, where it is now. */
  const touches = new Map<number, XY>();
  /** Rotate and flip presses that did something, for `presses`. */
  let turns = 0;
  let flips = 0;
  /** A pan (one pointer) or a pinch (two) in progress: the pointers, and their
   * distance and midpoint at the last move. */
  let gesture: {
    ids: number[];
    dist: number;
    mid: XY;
    /** Scrolling the shelf by its background, or by its scroll bar. */
    shelf?: boolean;
    bar?: boolean;
  } | null = null;

  const spread = (ids: number[]): { dist: number; mid: XY } => {
    const [a, b] = ids.map((id) => touches.get(id)!);
    if (!b) return { dist: 0, mid: a! };
    return {
      dist: Math.hypot(a![0] - b[0], a![1] - b[1]),
      mid: [(a![0] + b[0]) / 2, (a![1] + b[1]) / 2],
    };
  };

  const startGesture = (ids: number[]): void => {
    gesture = { ids, ...spread(ids) };
  };

  const reachFor = (kind: number): number => {
    const area = puzzle.level.tiles[kind]!.pieces.reduce(
      (sum, p) => sum + signedArea(p.verts.map((v) => ring.toXY(v))),
      0,
    );
    return REACH * Math.sqrt(Math.abs(area));
  };

  const settle = (): void => {
    board.draw();
    changed();
  };

  /** The end of a move: the puzzle's layout, if the tiles down changed. */
  const done = (): void => {
    puzzle.commit();
    settle();
  };

  const setRemoving = (on: boolean): void => {
    // a finished board is locked: nothing to take off
    board.removing = on && !puzzle.won;
  };

  const update = (): void => {
    frame = 0;
    if (!drag) return;
    // Back over the tray, a lifted tile is on its way off the board.
    const discard = drag.origin !== null && board.overTray(drag.client[0], drag.client[1]);
    drag.ghost = discard
      ? null
      : puzzle.snap(drag.kind, drag.at, reachFor(drag.kind), drag.rot, drag.flip);
    const ghost = drag.ghost && loopsOf(ring, drag.ghost).map((l) => l.xy);
    const stick = drag.ghost ? puzzle.touching(drag.ghost).map((v) => ring.toXY(v)) : [];
    // on a vertex-rule level, where it would fit but the rule says no: why
    const breaks =
      discard || drag.ghost
        ? null
        : puzzle.ruleBreak(drag.kind, drag.at, reachFor(drag.kind), drag.rot, drag.flip);
    // clearer marks: where it would fit but for its marks, which edges clash
    const clashes =
      discard || drag.ghost || breaks || colourMarkStyle() !== "clearer"
        ? null
        : puzzle.markClash(drag.kind, drag.at, reachFor(drag.kind), drag.rot, drag.flip);
    board.drawDrag(
      drag.kind,
      drag.outline,
      drag.at,
      ghost && centroidOf(ghost),
      stick,
      discard,
      breaks && ring.toXY(breaks),
      clashes,
    );
  };

  // One turn for everything: every tray tile, and the one in hand.
  const turn = (dir: 1 | -1): void => {
    if (!puzzle.canTurn() || puzzle.won) return;
    turns++;
    playSound({ kind: "turn", dir });
    const step = dir * puzzle.level.turn;
    board.turn = mod(board.turn + step);
    board.draw();
    board.animateTurn(dir);
    if (drag) {
      drag.rot = mod(drag.rot + step);
      drag.outline = board.outline(drag.kind, drag.rot, drag.flip);
      update();
    }
  };

  const flip = (): void => {
    if (!puzzle.canFlip() || puzzle.won) return;
    flips++;
    board.flip = !board.flip;
    board.turn = puzzle.flipTurn(board.turn);
    board.draw();
    if (drag) {
      drag.flip = !drag.flip;
      drag.rot = puzzle.flipTurn(drag.rot);
      drag.outline = board.outline(drag.kind, drag.rot, drag.flip);
      update();
    }
  };

  svg.addEventListener("pointerdown", (ev) => {
    const target = ev.target as Element;
    const knob = target.closest("[data-turn]");
    if (knob) {
      // Before the drag check: a second finger may turn the tiles mid-drag.
      ev.preventDefault();
      turn(Number(knob.getAttribute("data-turn")) as 1 | -1);
      return;
    }
    if (target.closest("[data-flip]")) {
      ev.preventDefault();
      flip();
      return;
    }
    if (target.closest("[data-remove]")) {
      ev.preventDefault();
      setRemoving(!board.removing);
      return;
    }
    if (target.closest("[data-scrollbar]") && !drag && touches.size === 0) {
      // The shelf's scroll bar: a press on the track brings the thumb there,
      // and a drag moves it.
      ev.preventDefault();
      touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
      capture(ev.pointerId);
      if (!target.classList.contains("tray-scroll-thumb"))
        board.scrollBarTo(ev.clientX, ev.clientY);
      startGesture([ev.pointerId]);
      if (gesture) gesture.bar = true;
      return;
    }
    if (ev.button > 0) return;
    touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    capture(ev.pointerId);
    if (touches.size >= 2) {
      // A second finger: a pinch, whatever the first was doing. A tile in hand
      // goes back where it came from.
      ev.preventDefault();
      if (drag) cancel();
      startGesture([...touches.keys()].slice(0, 2));
      return;
    }
    const p = board.toBoard(ev.clientX, ev.clientY);
    let kind: number;
    let rot: number;
    let flipped = false;
    let outline: Loop[];
    let c: XY;
    let origin: Placed | null = null;
    // A finished board is locked until a restart: a press on a
    // tile, placed or in the tray, only pans, as one on bare board does.
    const tray = puzzle.won ? null : target.closest("[data-tray]");
    const placed = puzzle.won ? null : target.closest("[data-tile]");
    if (placed && board.removing) {
      ev.preventDefault();
      puzzle.lift(Number(placed.getAttribute("data-tile")));
      done();
      return;
    }
    if (tray) {
      // Picking up a new tile is the end of removing.
      setRemoving(false);
      kind = Number(tray.getAttribute("data-tray"));
      rot = board.turn;
      flipped = board.flip;
      outline = board.outline(kind, rot, flipped);
      c = board.trayCentre(kind);
    } else if (placed) {
      origin = puzzle.lift(Number(placed.getAttribute("data-tile"))) ?? null;
      if (!origin) return;
      kind = origin.kind;
      rot = origin.rot;
      flipped = origin.flip;
      const loops = loopsOf(ring, origin.pieces);
      const [cx, cy] = centroidOf(loops.map((l) => l.xy));
      c = [cx, cy];
      outline = shiftLoops(loops, ([x, y]) => [x - cx, y - cy]);
    } else {
      // The tray strip's bare background scrolls the shelf; bare board or
      // page pans, once zoomed in.
      ev.preventDefault();
      startGesture([ev.pointerId]);
      if (target.classList.contains("tray-zone") && gesture) gesture.shelf = true;
      return;
    }
    ev.preventDefault();
    drag = {
      pointer: ev.pointerId,
      kind,
      rot,
      flip: flipped,
      outline,
      offset: [c[0] - p[0], c[1] - p[1]],
      at: c,
      ghost: null,
      origin,
      client: [ev.clientX, ev.clientY],
    };
    settle();
    update();
  });

  svg.addEventListener("pointermove", (ev) => {
    if (!touches.has(ev.pointerId)) return;
    touches.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (gesture && gesture.ids.includes(ev.pointerId)) {
      const { dist, mid } = spread(gesture.ids);
      if (gesture.bar) board.scrollBarBy(mid[0] - gesture.mid[0], mid[1] - gesture.mid[1]);
      else if (gesture.shelf) board.scrollTray(mid[0] - gesture.mid[0], mid[1] - gesture.mid[1]);
      else {
        if (gesture.ids.length === 2 && gesture.dist > 0 && dist > 0)
          board.zoomAt(dist / gesture.dist, mid[0], mid[1]);
        board.panBy(mid[0] - gesture.mid[0], mid[1] - gesture.mid[1]);
      }
      gesture.dist = dist;
      gesture.mid = mid;
      return;
    }
    if (!drag || ev.pointerId !== drag.pointer) return;
    drag.client = [ev.clientX, ev.clientY];
    const p = board.toBoard(ev.clientX, ev.clientY);
    drag.at = [p[0] + drag.offset[0], p[1] + drag.offset[1]];
    if (!frame) frame = requestAnimationFrame(update);
  });

  /** Throws for a pointer the browser no longer tracks (or a synthetic one);
   * everything works without capture, it just loses moves outside the svg. */
  function capture(id: number): void {
    try {
      svg.setPointerCapture(id);
    } catch {
      // carry on uncaptured
    }
  }

  /** Abandon the drag: a lifted tile goes back where it was. */
  function cancel(): void {
    if (!drag) return;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const d = drag;
    drag = null;
    board.clearDrag();
    if (d.origin) puzzle.place(d.origin.kind, d.origin.pieces, d.origin.rot, d.origin.flip);
    done();
  }

  const finish = (ev: PointerEvent, drop: boolean): void => {
    touches.delete(ev.pointerId);
    if (gesture?.ids.includes(ev.pointerId)) {
      // The pinch is over; a finger left down does nothing until it lifts.
      gesture = null;
      return;
    }
    if (!drag || ev.pointerId !== drag.pointer) return;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const d = drag;
    drag = null;
    board.clearDrag();
    let ghost: Piece[] | null = null;
    let breaks: Cyc | null = null;
    let clashes: [XY, XY][] | null = null;
    // Judged at the release point itself, not the last frame's.
    const p = board.toBoard(ev.clientX, ev.clientY);
    const discard = drop && board.overTray(ev.clientX, ev.clientY);
    if (drop && !discard) {
      const at: XY = [p[0] + d.offset[0], p[1] + d.offset[1]];
      ghost = puzzle.snap(d.kind, at, reachFor(d.kind), d.rot, d.flip);
      if (!ghost) breaks = puzzle.ruleBreak(d.kind, at, reachFor(d.kind), d.rot, d.flip);
      if (!ghost && !breaks && colourMarkStyle() === "clearer")
        clashes = puzzle.markClash(d.kind, at, reachFor(d.kind), d.rot, d.flip);
    }
    if (ghost) {
      puzzle.place(d.kind, ghost, d.rot, d.flip);
      // A click from where it landed — the tile's middle across the screen;
      // putting a lifted tile back is silent.
      const mid = centroidOf(loopsOf(ring, ghost).map((l) => l.xy));
      lastPan = board.panAt(mid);
      lastAt = board.clientAt(mid);
      playSound({ kind: "place", sides: sides(puzzle.level.tiles[d.kind]!), pan: lastPan });
      // The last tile is felt as the finish instead (main.ts), not a tap and
      // then the finish on top of it.
      if (!puzzle.won) haptic("place");
    } else if (d.origin && !discard) {
      puzzle.place(d.origin.kind, d.origin.pieces, d.origin.rot, d.origin.flip);
    }
    done();
    // the vertex rule said no: where, a moment longer
    if (breaks) board.flashRuleBreak(ring.toXY(breaks));
    if (clashes) board.flashClash(clashes);
  };
  svg.addEventListener("pointerup", (ev) => finish(ev, true));
  svg.addEventListener("pointercancel", (ev) => finish(ev, false));

  svg.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const lines = ev.deltaMode === 1 ? 16 : 1;
      // Over the tray, the wheel (or a two-finger swipe) scrolls the shelf.
      if (!ev.ctrlKey && board.overTray(ev.clientX, ev.clientY)) {
        const d = (Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY) * lines;
        board.scrollTray(-d, -d);
        return;
      }
      const per = ev.ctrlKey ? PINCH_WHEEL : WHEEL;
      board.zoomAt(Math.exp(-ev.deltaY * lines * per), ev.clientX, ev.clientY);
    },
    { passive: false },
  );
  // Safari's own pinch, which would zoom the page rather than the board.
  for (const type of ["gesturestart", "gesturechange", "gestureend"])
    svg.addEventListener(type, (ev) => ev.preventDefault());
  return {
    turn,
    flip,
    setRemoving,
    lastPan: () => lastPan,
    lastAt: () => lastAt,
    cancel,
    presses: () => ({ turns, flips }),
  };
}
