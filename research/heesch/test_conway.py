"""conway.py: shapes that tile off their grid, by a tiling that is built and
checked. A second or two:

    research/.venv/bin/python -m pytest research
"""

import cmath
import json
import math
from pathlib import Path

import pytest
from conway import check, cuts, tiles
from freeplace import outline

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def shape(name: str, index: int) -> list[complex]:
    data = json.loads((FIXTURES / f"{name}.json").read_text())
    return outline(data["grid"], data["forms"][str(index)]["orientations"][0])


def unit(*points: complex) -> list[complex]:
    area = sum((a.conjugate() * b).imag for a, b in zip(points, [*points[1:], points[0]])) / 2
    return [p / area**0.5 for p in points]


def test_quadrilaterals():
    """Two non-tilers of the kisrhombille are quadrilaterals. So is any dart."""
    assert tiles(shape("kisrhombille-5", 11))
    assert tiles(unit(0j, 3 + 0j, 1 + 1j, 0.3 + 4j))


def test_cut_inside_a_side():
    """An L with arms of any width: its arcs have to be cut inside a side."""
    assert tiles(unit(0j, 5 + 0j, 5 + 1.3j, 1.7 + 1.3j, 1.7 + 4.1j, 4.1j))


def test_translated_arc_slides_along_a_side():
    """hexrowsdual n = 5 #22: A is part of one side and A' part of another,
    cut where neither has a corner at both ends."""
    p, heading, at = [], 0.0, 0j
    for length, angle in zip([3, 2, 1, 2, 2, 2, 3, 2, 1, 2], [60, 240, 120, 120, 120, 240, 60, 120, 240, 120]):
        heading += math.radians(180 - angle)
        p.append(at)
        at += cmath.rect(length, heading)
    assert abs(at) < 1e-9
    assert tiles(unit(*p))


@pytest.mark.parametrize(
    ("name", "index"),
    [("square-9", 46), ("deltoidal-7", 55), ("kisrhombille-7", 50), ("fannedhexdual-6", 4)],
)
def test_never_a_shape_that_tiles_nothing(name, index):
    """Shapes freeplace.py proves to tile nothing."""
    assert not tiles(shape(name, index))


def test_check_builds_the_tiling():
    """A wrong set of half turns is refused: `check` does not trust `cuts`."""
    square = unit(0j, 1 + 0j, 1 + 1j, 1j)
    assert any(check(square, *cut) for cut in cuts(square))
    assert not check(square, [0.5 + 0j, 0.5 + 0.5j, 0.5j], None)
    assert not check(square, [], None)
