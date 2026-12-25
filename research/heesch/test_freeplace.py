"""freeplace.py: which shapes tile nothing wherever their copies lie. A few
seconds:

    research/.venv/bin/python -m pytest research
"""

import json
import math
from pathlib import Path

import pytest
from freeplace import HOME, FreeShape, TooClose, outline, tiles_nothing, zero
from heesch import classify

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def load(name: str, index: int) -> tuple[dict, dict]:
    data = json.loads((FIXTURES / f"{name}.json").read_text())
    return data["grid"], data["forms"][str(index)]


def shape(name: str, index: int) -> list[complex]:
    grid, form = load(name, index)
    return outline(grid, form["orientations"][0])


def area(pts: list[complex]) -> float:
    return sum((a.conjugate() * b).imag for a, b in zip(pts, pts[1:] + pts[:1])) / 2


@pytest.mark.parametrize(
    ("name", "index", "sides"),
    [
        ("square-9", 46, 8),
        ("deltoidal-7", 55, 9),
        ("kisrhombille-7", 50, 8),
        ("fannedhexdual-6", 4, 11),  # the Heesch-4 hexiform
    ],
)
def test_levels_tile_nothing(name, index, sides):
    poly = shape(name, index)
    assert len(poly) == sides
    assert math.isclose(area(poly), 1)
    assert tiles_nothing(poly)


@pytest.mark.parametrize(("name", "index"), [("kisrhombille-5", 11), ("kisrhombille-7", 52)])
def test_quadrilaterals_tile_only_off_the_grid(name, index):
    """Non-tilers by heesch.py's count, yet every quadrilateral tiles: never proved."""
    grid, form = load(name, index)
    assert classify(grid, form)["class"] == "nontiler"
    poly = outline(grid, form["orientations"][0])
    assert len(poly) == 4
    assert not tiles_nothing(poly)


def test_a_dented_tiler_is_never_proved():
    # the heptomino slowest to tile, and the L tromino
    assert not tiles_nothing(shape("square-7", 7), budgets=(30, 300))
    tromino = [0j, 2 + 0j, 2 + 1j, 1 + 1j, 1 + 2j, 2j]
    assert not tiles_nothing([(p - 0.8 - 0.8j) / math.sqrt(3) for p in tromino], budgets=(30, 300))


def test_copies_clash_only_where_they_overlap():
    square = FreeShape([-0.5 - 0.5j, 0.5 - 0.5j, 0.5 + 0.5j, -0.5 + 0.5j])
    turned = complex(math.sqrt(0.5), math.sqrt(0.5))
    assert not square.clashes(HOME, (False, 1 + 0j, 1 + 0.3j))  # part-way along a side
    assert not square.clashes(HOME, (False, 1 + 0j, 1 + 1j))  # a corner each
    assert not square.clashes(HOME, (False, turned, 0.5 + math.sqrt(0.5) + 0j))  # a corner on a side
    assert square.clashes(HOME, (False, 1 + 0j, 0.9 + 0j))
    assert square.clashes(HOME, (False, turned, 0j))
    assert square.clashes(HOME, HOME)


def test_the_guard_refuses_a_near_miss():
    assert zero(1e-12) and not zero(1e-3)
    with pytest.raises(TooClose):
        zero(1e-6)


def test_hypersweepers_heesch_tile_tiles_nothing():
    """The notched hexagon pair (minesweeper/boards/heesch.py), built from the
    shipped outline. Its hexagons rule out only the tilings laid on their grid."""
    from minesweeper.boards.heesch import _e_to_xy, _outline

    corners = [complex(*_e_to_xy(p)) for p in _outline()]
    ring = list(zip(corners[-1:] + corners[:-1], corners, corners[1:] + corners[:1]))
    poly = [q for p, q, r in ring if abs(((q - p).conjugate() * (r - q)).imag) > 1e-9]
    assert len(poly) == 15
    size = math.sqrt(abs(area(poly)))
    poly = [q / size for q in poly]
    if area(poly) < 0:
        poly.reverse()
    assert tiles_nothing(poly)
