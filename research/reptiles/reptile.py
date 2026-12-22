"""Is a polyomino rep-k²? Can k² copies of it tile the polyomino scaled by k?

An exact cover, solved by SAT (CaDiCaL, through python-sat): one variable per
placement of the polyomino (any of its eight orientations, any translation)
inside the scaled region, and exactly one placement on every cell.

    research/.venv/bin/python research/reptiles/reptile.py <shape> <k> [<k>…]
        [--solver cadical153] [--timeout SECONDS]

<shape> is a name below (Gardner's three hexominoes, as Shimizu et al. draw
them in "Solving Rep-tile by Computers", arXiv 2110.05184) or cells written
"r,c;r,c;…" (row, column). A solution is written to
results/reptile-<shape>-<k>.txt as a grid of piece numbers, and checked
before it is written. Before any search, `unbalanced` tries a counting
argument that settles the F for every k = 2, 6, 10, … at once.
"""

from __future__ import annotations

import argparse
import sys
import threading
import time
from pathlib import Path

from pysat.card import CardEnc, EncType
from pysat.solvers import Solver

HERE = Path(__file__).resolve().parent

SHAPES = {
    # ┏┓ / ┃┗┓ / ┃ ┗┓ / ┗━━┛ : a staircase of 1, 2, 3
    "stair": [(0, 0), (1, 0), (1, 1), (2, 0), (2, 1), (2, 2)],
    # ┏┓ / ┃┃┏┓ / ┃┗┛┃ / ┗━━┛
    "J": [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2)],
    # ┏┓┏┓ / ┃┗┛┗┓ / ┗━━━┛
    "F": [(0, 0), (0, 2), (1, 0), (1, 1), (1, 2), (1, 3)],
}

Cell = tuple[int, int]


def normal(cells) -> tuple[Cell, ...]:
    r0 = min(r for r, _ in cells)
    c0 = min(c for _, c in cells)
    return tuple(sorted((r - r0, c - c0) for r, c in cells))


def orientations(cells: list[Cell]) -> list[tuple[Cell, ...]]:
    out = set()
    for flip in (False, True):
        cur = [(r, -c) if flip else (r, c) for r, c in cells]
        for _ in range(4):
            cur = [(c, -r) for r, c in cur]
            out.add(normal(cur))
    return sorted(out)


def scaled(cells: list[Cell], k: int) -> set[Cell]:
    return {(k * r + a, k * c + b) for r, c in cells for a in range(k) for b in range(k)}


def diagonals(cells) -> tuple[int, int, int, int]:
    """How many cells lie on diagonals r + c = 0, 1, 2 and 3 (mod 4)."""
    n = [0, 0, 0, 0]
    for r, c in cells:
        n[(r + c) % 4] += 1
    return (n[0], n[1], n[2], n[3])


def unbalanced(shape: list[Cell], k: int) -> bool:
    """A proof that the shape is not rep-k², by counting; False is no answer.

    Colour the diagonals 0, 1, 2, 3 in turn. If every orientation of the shape
    covers as many cells of colour 0 as of 2, and as many of 1 as of 3, then so
    does anything its copies tile, wherever they lie (a move only turns the
    colours round). HANDOFF.md has the argument for the F, by hand."""

    def even(cells) -> bool:
        a, b, c, d = diagonals(cells)
        return a == c and b == d

    return all(even(o) for o in orientations(shape)) and not even(scaled(shape, k))


def placements(shape: list[Cell], region: set[Cell]) -> list[tuple[Cell, ...]]:
    rows = [r for r, _ in region]
    cols = [c for _, c in region]
    out = []
    for o in orientations(shape):
        h = max(r for r, _ in o)
        w = max(c for _, c in o)
        for dr in range(min(rows), max(rows) - h + 1):
            for dc in range(min(cols), max(cols) - w + 1):
                p = tuple((r + dr, c + dc) for r, c in o)
                if all(x in region for x in p):
                    out.append(p)
    return out


def blocks(shape: list[Cell], most: int) -> list[tuple[list[Cell], list[tuple[Cell, ...]]]]:
    """Rectangles of area up to `most` copies that copies of the shape tile,
    each with one tiling of it: offered to the solver as single pieces."""
    n = len(shape)
    out = []
    for m in range(2, most + 1):
        for h in range(1, m * n + 1):
            if (m * n) % h:
                continue
            w = m * n // h
            if w < h:
                continue
            rect = {(r, c) for r in range(h) for c in range(w)}
            ok, tiling, _, _ = solve(shape, 0, "cadical153", None, region=rect)
            if ok:
                out.append(([(r, c) for r, c in sorted(rect)], tiling))
    return out


def solve(shape: list[Cell], k: int, solver: str, timeout: float | None, region=None, extra=()):
    """Exact cover of `region` (default: the shape scaled by k) by copies of
    the shape, and by the `extra` blocks (each a set of cells with a tiling
    of it by copies of the shape), in every orientation."""
    region = region if region is not None else scaled(shape, k)
    pl = placements(shape, region)
    for cells, tiling in extra:
        for o in orientations(cells):
            # a chosen block is tiled again where it lands (a small solve), so
            # no transform of its tiling needs carrying
            for p in placements(list(o), region):
                pl.append(p)
    covering: dict[Cell, list[int]] = {x: [] for x in region}
    for n, p in enumerate(pl):
        for x in p:
            covering[x].append(n + 1)
    top = len(pl)
    clauses = []
    for x in sorted(region):
        lits = covering[x]
        if not lits:
            return False, None, len(pl), len(clauses)
        enc = CardEnc.equals(lits=lits, bound=1, top_id=top, encoding=EncType.seqcounter)
        top = max(top, enc.nv)
        clauses.extend(enc.clauses)
    with Solver(name=solver, bootstrap_with=clauses) as s:
        if timeout:
            timer = threading.Timer(timeout, s.interrupt)
            timer.start()
            result = s.solve_limited(expect_interrupt=True)
            timer.cancel()
        else:
            result = s.solve()
        if result is None:
            return None, None, len(pl), len(clauses)
        if not result:
            return False, None, len(pl), len(clauses)
        model = set(v for v in s.get_model() if v > 0)
    chosen = []
    for n, p in enumerate(pl):
        if n + 1 not in model:
            continue
        if len(p) == len(shape):
            chosen.append(p)
        else:  # a block: tile it by copies of the shape
            ok, sub, _, _ = solve(shape, 0, "cadical153", None, region=set(p))
            assert ok
            chosen.extend(sub)
    if k == 0:
        return True, chosen, len(pl), len(clauses)
    # check: k² pieces, every region cell exactly once, each a copy of the shape
    seen = {}
    for n, p in enumerate(chosen):
        assert normal(p) in orientations(shape)
        for x in p:
            assert x not in seen, "overlap"
            seen[x] = n
    assert set(seen) == region and len(chosen) == k * k
    return True, chosen, len(pl), len(clauses)


def draw(chosen, region) -> str:
    owner = {x: n for n, p in enumerate(chosen) for x in p}
    rows = range(min(r for r, _ in region), max(r for r, _ in region) + 1)
    cols = range(min(c for _, c in region), max(c for _, c in region) + 1)
    w = len(str(len(chosen)))
    return "\n".join(" ".join(str(owner[(r, c)]).rjust(w) if (r, c) in owner else "." * w for c in cols) for r in rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("shape")
    ap.add_argument("k", type=int, nargs="+")
    ap.add_argument("--solver", default="cadical153")
    ap.add_argument("--timeout", type=float, default=0)
    ap.add_argument("--blocks", type=int, default=0, help="also offer rectangles of up to this many copies as pieces")
    args = ap.parse_args()
    shape = SHAPES.get(args.shape) or [tuple(map(int, rc.split(","))) for rc in args.shape.split(";")]
    name = args.shape if args.shape in SHAPES else "custom"
    for k in args.k:
        if unbalanced(shape, k):
            print(f"{name} k={k} (rep-{k * k}): no, by counting diagonals {diagonals(scaled(shape, k))}", flush=True)
            continue
        t = time.time()
        extra = blocks(shape, args.blocks) if args.blocks else ()
        if extra and k == args.k[0]:
            print(f"blocks: {[f'{max(r for r, _ in c) + 1}x{max(cc for _, cc in c) + 1}' for c, _ in extra]}", flush=True)
        ok, chosen, nvars, nclauses = solve(shape, k, args.solver, args.timeout or None, extra=extra)
        verdict = {True: "YES, rep-tile", False: "no", None: "timeout"}[ok]
        print(f"{name} k={k} (rep-{k * k}): {verdict}  [{nvars} placements, {nclauses} clauses, {time.time() - t:.1f}s]", flush=True)
        if ok:
            out = HERE / "results" / f"reptile-{name}-{k}.txt"
            # chosen pieces are all single copies now; checked above
            out.write_text(draw(chosen, scaled(shape, k)) + "\n")


if __name__ == "__main__":
    sys.setrecursionlimit(10000)
    main()
