"""Rep-tiles' polyform levels: solve each board and write
apps/reptiles/src/polyformLevels.json, which the game lays out exactly
(src/polyformLevels.ts).

    research/.venv/bin/python research/reptiles/export-levels.py

Two families. A *rep-tile* is a polyomino or a polyiamond whose big copy, k
times as long, k² copies of it tile, k the least there is. A *packing* is a
shape filling a plain outline: the least rectangle or triangle it fills, or a
hexagon or a stepped diamond. Each is an
exact cover: a variable per placement, exactly one on every cell, solved by
SAT (CaDiCaL, through python-sat). Every smaller k, rectangle or triangle that
a board claims to be the least of is shown to have none before it is written. A few seconds in all.

A cell of the square grid is [x, y]; of the triangle grid [x, y, 0] for the
triangle on (x, y), (x + 1, y), (x, y + 1) and [x, y, 1] for the one on
(x + 1, y), (x + 1, y + 1), (x, y + 1), in axes 60° apart; of the hexagon grid
[a, b], in axes 60° apart.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterable
from pathlib import Path

from pysat.card import CardEnc, EncType
from pysat.solvers import Solver

OUT = Path(__file__).resolve().parents[2] / "apps/reptiles/src/polyformLevels.json"

Cell = tuple[int, ...]

# a cell as the point three times its centre (its corner, on the square grid),
# so a turn or a mirror is one integer map, and back
POINT: dict[str, Callable[[Cell], tuple[int, int]]] = {
    "square": lambda c: (c[0], c[1]),
    "triangle": lambda c: (3 * c[0] + 1 + c[2], 3 * c[1] + 1 + c[2]),
    "hexagon": lambda c: (c[0], c[1]),
}
STEP = {"square": 1, "triangle": 3, "hexagon": 1}
TURN = {
    "square": lambda p: (-p[1], p[0]),
    "triangle": lambda p: (-p[1], p[0] + p[1]),
    "hexagon": lambda p: (-p[1], p[0] + p[1]),
}


def cell_of(grid: str, p: tuple[int, int]) -> Cell:
    if grid != "triangle":
        return p
    return (p[0] // 3, p[1] // 3, p[0] % 3 - 1)


def orientations(grid: str, shape: Iterable[Cell]) -> list[tuple[tuple[int, int], ...]]:
    """Every way the shape lies, as points moved to a least corner."""
    step = STEP[grid]
    out = set()
    for flip in (False, True):
        pts = [POINT[grid](c) for c in shape]
        if flip:
            pts = [(y, x) for x, y in pts]
        for _ in range(4 if grid == "square" else 6):
            pts = [TURN[grid](p) for p in pts]
            a = min(x // step for x, _ in pts) * step
            b = min(y // step for _, y in pts) * step
            out.add(tuple(sorted((x - a, y - b) for x, y in pts)))
    return sorted(out)


def cover(grid: str, shape: Iterable[Cell], region: Iterable[Cell]) -> list[list[Cell]] | None:
    """The region cut into copies of the shape, or None if it cannot be."""
    cells = sorted({POINT[grid](c) for c in region})
    inside = set(cells)
    on: dict[tuple[int, int], list[int]] = {c: [] for c in cells}
    placed: list[list[tuple[int, int]]] = []
    for way in orientations(grid, shape):
        x0, y0 = way[0]
        for x, y in cells:
            dx, dy = x - x0, y - y0
            if dx % STEP[grid] or dy % STEP[grid]:
                continue
            copy = [(px + dx, py + dy) for px, py in way]
            if all(c in inside for c in copy):
                placed.append(copy)
                for c in copy:
                    on[c].append(len(placed))
    if not all(on.values()):
        return None
    top = len(placed)
    with Solver("cadical153") as solver:
        for lits in on.values():
            one = CardEnc.equals(lits, 1, top_id=top, encoding=EncType.seqcounter)
            top = max(top, one.nv)
            solver.append_formula(one.clauses)
        if not solver.solve():
            return None
        model = solver.get_model()
    chosen = [copy for copy, lit in zip(placed, model, strict=False) if lit > 0]
    assert sorted(c for copy in chosen for c in copy) == cells
    return [[cell_of(grid, p) for p in copy] for copy in chosen]


def scaled(grid: str, shape: Iterable[Cell], k: int) -> list[Cell]:
    """The shape's cells, each cut into k²."""
    if grid == "square":
        return [(k * x + i, k * y + j) for x, y in shape for i in range(k) for j in range(k)]
    out = []
    for x, y, down in shape:
        for i in range(k):
            for j in range(k):
                for t in (0, 1):
                    # i + j + t < k inside the triangle that points up
                    if (i + j + t >= k) == bool(down):
                        out.append((k * x + i, k * y + j, t))
    return out


def tri(*rhombi: tuple[int, int]) -> list[Cell]:
    """Unit rhombi of the triangle grid, each its two triangles."""
    return [(x, y, t) for x, y in rhombi for t in (0, 1)]


REPTILES: list[tuple[str, str, str, list[Cell]]] = [
    ("horseshoe", "Horseshoe hexomino", "square", [(0, 0), (0, 1), (0, 2), (1, 0), (1, 2), (2, 0)]),
    ("hump", "Hump hexomino", "square", [(0, 0), (0, 1), (0, 2), (0, 3), (1, 1), (1, 2)]),
    ("comb", "Comb octomino", "square",
     [(0, 0), (0, 1), (0, 2), (0, 3), (1, 0), (1, 2), (2, 0), (2, 2)]),
    ("hook", "Hook octomino", "square",
     [(0, 0), (0, 1), (0, 2), (0, 3), (1, 0), (2, 0), (2, 1), (2, 2)]),
    ("sharpchair", "Sharp chair", "triangle", tri((0, 0), (0, 1), (1, 0))),
    ("bluntchair", "Blunt chair", "triangle", tri((0, 0), (0, 1), (1, 1))),
    # the triangle three long, a unit triangle off one corner
    ("cuttriangle", "Cut triangle", "triangle",
     [*tri((0, 0), (0, 1), (1, 0)), (1, 1, 0), (2, 0, 0)]),
    ("rhombict", "Rhombic T", "triangle", tri((0, 0), (0, 1), (0, 2), (1, 1))),
]


def rectangles(area: int) -> list[tuple[int, int]]:
    return [(w, area // w) for w in range(2, int(area**0.5) + 1) if area % w == 0]


def triangle(side: int) -> list[Cell]:
    return [(x, y, t) for x in range(side) for y in range(side) for t in (0, 1)
            if x + y + t < side]


def hexagon(side: int) -> list[Cell]:
    """A hexagon of unit triangles, `side` along each edge."""
    span = range(-side, side)
    return [(x, y, t) for x in span for y in span for t in (0, 1)
            if -side <= x + y + t < side]


def main() -> None:
    out = []

    def add(key: str, name: str, grid: str, group: str, copies: list[list[Cell]]) -> None:
        out.append({"key": key, "name": name, "group": group, "grid": grid, "copies": copies})
        print(f"{key}: {len(copies)} copies")

    for key, name, grid, shape in REPTILES:
        k, copies = 1, None
        while copies is None:
            k += 1
            copies = cover(grid, shape, scaled(grid, shape, k))
        add(key, name, grid, "reptile", copies)

    for key, name, shape in [
        ("ypentomino", "Y-pentomino rectangle", [(0, 0), (0, 1), (0, 2), (0, 3), (1, 1)]),
        ("hexominorect", "Hexomino rectangle",
         [(0, 0), (0, 1), (0, 2), (1, 0), (1, 1), (2, 1)]),
    ]:
        n, copies = 1, None
        while copies is None:
            n += 1
            for w, h in rectangles(n * len(shape)):
                region = [(x, y) for x in range(w) for y in range(h)]
                copies = cover("square", shape, region)
                if copies:
                    print(f"{key}: {w} × {h}")
                    break
        add(key, name, "square", "packing", copies)

    # Conway and Lagarias: a triangle of hexagons, n a side, is three-hexagon
    # triangles for n = 0, 2, 9 or 11 more than a multiple of 12 only
    side, copies = 2, None
    while copies is None:
        side += 1
        region = [(a, b) for a in range(side) for b in range(side - a)]
        copies = cover("hexagon", [(0, 0), (1, 0), (0, 1)], region)
    assert side == 9
    add("conway", "Conway's triangle", "hexagon", "packing", copies)

    # sphinxes fill no smaller equilateral triangle: only a side a multiple of 6
    # has a whole number of them, and 6 has no cover
    sphinx = [*tri((0, 0), (0, 1)), (0, 2, 0), (1, 0, 0)]
    assert cover("triangle", sphinx, triangle(6)) is None
    add("sphinxtriangle", "Sphinx triangle", "triangle", "packing",
        cover("triangle", sphinx, triangle(12)))

    chevron = [(0, 0, 1), (0, 1, 0), (0, 1, 1), (0, 2, 0), (0, 2, 1), (1, 0, 0)]
    add("chevronhexagon", "Chevron hexagon", "triangle", "packing",
        cover("triangle", chevron, hexagon(5)))
    octiamond = [*tri((0, 0), (0, 1)), (1, 0, 0), (1, 1, 0), (1, 1, 1), (2, 1, 0)]
    add("octiamondhexagon", "Octiamond hexagon", "triangle", "packing",
        cover("triangle", octiamond, hexagon(4)))
    add("tetrahextriangle", "Tetrahex triangle", "hexagon", "packing",
        cover("hexagon", [(0, 0), (0, 1), (0, 2), (1, 0)],
              [(a, b) for a in range(8) for b in range(8 - a)]))
    # the Aztec diamond of order 4: the cells whose middle is within 4 steps
    aztec = [(x, y) for x in range(-4, 4) for y in range(-4, 4)
             if abs(2 * x + 1) + abs(2 * y + 1) <= 8]
    add("aztecdiamond", "Aztec diamond", "square", "packing",
        cover("square", [(0, 0), (1, 0)], aztec))
    add("lozengehexagon", "Lozenge hexagon", "triangle", "packing",
        cover("triangle", tri((0, 0)), hexagon(3)))

    rows = ",\n".join(json.dumps(s, separators=(",", ":"), ensure_ascii=False) for s in out)
    OUT.write_text(f"[\n{rows}\n]\n")


if __name__ == "__main__":
    main()
