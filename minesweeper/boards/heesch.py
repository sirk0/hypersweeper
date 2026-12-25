"""The Heesch boards: a tile that cannot tile the plane, and the rings of its
copies that go round it before they get stuck.

The *Heesch number* of a shape that does not tile is how many full rings
(coronas) of copies can surround it with no gap and no overlap. A Heesch board
is such a shape with its rings, one cell a copy, and its difficulty is how many
rings it draws: every ring shipped is complete.

The tile here is a pair of regular hexagons sharing an edge, five of whose ten
outer edges bend out to a bump, four in to the notch a bump fits, and one
neither. Hexagon on hexagon it cannot tile the plane, by counting alone: every
bump would fill a notch, and the tile has one bump more than it has notches.
Off the hexagons it cannot either, which takes a search
(research/heesch/freeplace.py; ``test_freeplace.py`` runs it on this tile). Yet four full rings close
round it, 1 + 7 + 16 + 24 + 30 = 78 copies. The marks and the patch came out of
one SAT search over every way to mark the edges, the patch held inside a circle
to keep it round.

Everything is exact in the Eisenstein integers, a point a + b*w (w a 60-degree
turn) held as the pair (a, b). A hexagon's side is three units, which puts the
bump's tip -- the centre of the equilateral triangle on the edge -- on the
lattice too. A bump and the notch it fills are the same point, so the tiles
that meet along an edge share its vertex ids and the patch is an edge-to-edge mesh.
"""

from __future__ import annotations

from dataclasses import replace

from .core import ROOT3, Board, Cell, _finalize_flat

EPoint = tuple[int, int]

# The tile's outer edges, counterclockwise: which hexagon (at (0, 0) or (1, 0)
# on the hexagon lattice), which of its six sides, and what the side carries --
# 1 a bump, -1 a notch, 0 neither. Side d faces 60*d degrees on the board.
_TILE_EDGES = (
    (0, 1, 1), (0, 2, 1), (0, 3, 1), (0, 4, -1), (0, 5, -1),
    (1, 4, -1), (1, 5, -1), (1, 0, 0), (1, 1, 1), (1, 2, 1),
)

# The patch, ring by ring from the middle tile out: each copy as (mirrored,
# sixth-turns, x, y), its first hexagon landing at (x, y) on the hexagon
# lattice, each ring in order round the middle.
_RINGS = (
    ((0, 0, 0, 0),),
    (
        (1, 3, 0, -1), (1, 3, 1, -1), (1, 4, 2, -1), (0, 3, 3, 0), (1, 1, 1, 1),
        (1, 2, 0, 1), (1, 3, -1, 0),
    ),
    (
        (0, 1, -1, -3), (0, 1, 0, -4), (0, 1, 1, -4), (1, 4, 2, -3), (1, 4, 2, -2),
        (0, 2, 5, -4), (1, 5, 4, -2), (1, 5, 3, -1), (1, 0, 4, 0), (1, 0, 3, 1),
        (1, 0, 2, 1), (1, 1, 1, 2), (0, 5, -2, 4), (1, 2, -1, 2), (0, 0, -3, 1),
        (1, 3, -2, 0),
    ),
    (
        (0, 1, -2, -3), (1, 4, -1, -4), (1, 4, 1, -5), (1, 4, 2, -5), (1, 4, 2, -4),
        (0, 2, 5, -6), (0, 2, 5, -5), (1, 5, 6, -5), (1, 5, 6, -4), (1, 5, 5, -3),
        (0, 3, 7, -2), (0, 3, 6, -1), (1, 0, 5, 0), (0, 4, 4, 3), (0, 4, 3, 4),
        (0, 4, 2, 4), (1, 1, 1, 3), (0, 5, -2, 5), (1, 2, -3, 5), (1, 2, -2, 3),
        (1, 2, -3, 4), (0, 0, -4, 2), (1, 3, -4, 1), (1, 3, -3, 0),
    ),
    (
        (0, 1, -5, -1), (0, 1, -4, -2), (0, 1, -3, -3), (1, 4, -2, -4), (0, 2, 1, -7),
        (0, 2, 2, -7), (0, 2, 4, -8), (0, 2, 5, -8), (0, 2, 5, -7), (1, 5, 6, -7),
        (1, 5, 6, -6), (0, 3, 9, -6), (0, 3, 9, -5), (0, 3, 9, -4), (0, 3, 8, -3),
        (1, 0, 8, -2), (1, 0, 7, -1), (1, 0, 6, 0), (0, 4, 5, 3), (1, 1, 4, 4),
        (1, 1, 2, 5), (1, 1, 1, 4), (1, 1, 1, 5), (0, 5, -2, 6), (1, 2, -3, 6),
        (0, 0, -6, 6), (0, 0, -6, 5), (0, 0, -6, 4), (0, 0, -5, 3), (1, 3, -5, 2),
    ),
)


def _turn(p: EPoint, k: int) -> EPoint:
    """Rotate by k * 60 degrees about the origin."""
    a, b = p
    for _ in range(k % 6):
        a, b = -b, a + b
    return a, b


def _hexagon(x: int, y: int) -> EPoint:
    """The centre of hexagon (x, y): the lattice on 3 + 3w and its 60-degree turn."""
    return 3 * x - 3 * y, 3 * x + 6 * y


def _outline() -> list[EPoint]:
    """The tile's corners, counterclockwise, bumps and notches included."""
    points = []
    for hexagon, side, mark in _TILE_EDGES:
        ca, cb = _hexagon(hexagon, 0)
        a, b = _turn((3, 0), side)
        points.append((ca + a, cb + b))
        if mark:
            # the edge bends to a point over its middle: the centre of the
            # equilateral triangle on it, outside for a bump, inside for a notch
            a, b = _turn((2, 2) if mark > 0 else (1, 1), side)
            points.append((ca + a, cb + b))
    return points


def _heesch_tiles(rings: int) -> list[tuple[Cell, list[EPoint], EPoint]]:
    """The middle tile and its first ``rings`` rings, as ((ring, n), exact
    corners counterclockwise, twice the tile's centre)."""
    if not 1 <= rings < len(_RINGS):
        raise ValueError(f"the tile has 1 to {len(_RINGS) - 1} rings, not {rings}")
    outline = _outline()
    tiles = []
    for ring, copies in enumerate(_RINGS[:rings + 1]):
        for n, (mirrored, turns, x, y) in enumerate(copies):
            def put(p: EPoint) -> EPoint:
                a, b = p
                if mirrored:  # across the line at 60 degrees
                    a, b = -a, a + b
                return _turn((a, b), turns)

            ca, cb = _hexagon(x, y)
            corners = [(ca + a, cb + b) for a, b in map(put, outline)]
            if mirrored:
                corners.reverse()
            da, db = put(_hexagon(1, 0))
            tiles.append(((ring, n), corners, (2 * ca + da, 2 * cb + db)))
    return tiles


def _e_to_xy(p: EPoint) -> tuple[float, float]:
    """An Eisenstein integer in the plane, turned 30 degrees clockwise so the
    middle tile lies level."""
    a, b = p
    return (a + b) * ROOT3 / 2, (b - a) / 2


def heesch_pair_board(rings: int, mine_count: int, scale: float = 10) -> Board:
    """The notched hexagon pair in its first ``rings`` full rings: 8, 24, 48 or
    78 cells. ``scale`` is pixels per lattice unit, a third of a hexagon's side.
    """
    tiles = _heesch_tiles(rings)
    cells: dict[Cell, list[EPoint]] = {cell: corners for cell, corners, _ in tiles}
    board = _finalize_flat("heeschpair", cells, _e_to_xy, mine_count, scale)
    # The bumps pull a corner mean off the tile's middle, so its number is
    # centred there by hand: on the edge the two hexagons share.
    xy = [_e_to_xy(p) for corners in cells.values() for p in corners]
    min_x, min_y = min(x for x, _ in xy), min(y for _, y in xy)
    anchors = {}
    for cell, _, twice in tiles:
        x, y = _e_to_xy(twice)
        anchors[cell] = ((x / 2 - min_x) * scale, (y / 2 - min_y) * scale)
    return replace(board, glyph_anchors=anchors)
