"""The Heesch solver against Kaplan's tables ("Heesch numbers of unmarked
polyforms", 2021) and against what this research found. About ten seconds:

    research/.venv/bin/python -m pytest research
"""

import json
from collections import Counter
from pathlib import Path

import pytest
from heesch import Shape, classify, holes, periodic_tiling

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def load(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.json").read_text())


def tally(name: str) -> tuple[Counter, Counter, Counter]:
    """Classes, then H_c and H_h of the non-tilers, of every form in a fixture."""
    data = load(name)
    assert len(data["forms"]) == data["total"], "a tally needs every form"
    recs = [classify(data["grid"], f) for f in data["forms"].values()]
    nontilers = [r for r in recs if r["class"] == "nontiler"]
    return (
        Counter(r["class"] for r in recs),
        Counter(r["Hc"] for r in nontilers),
        Counter(r["Hh"] for r in nontilers),
    )


@pytest.mark.parametrize(
    ("name", "classes", "hc", "hh"),
    [
        # Kaplan's polyiamonds, n = 7: the one non-tiler, H = 1 both ways
        ("triangle-7", {"tiler": 23, "nontiler": 1}, {1: 1}, {1: 1}),
        # Kaplan's polyhexes, n = 6: four non-tilers, H_c = H_h
        ("hexagon-6", {"tiler": 77, "nontiler": 4, "hole": 1}, {1: 3, 2: 1}, {1: 3, 2: 1}),
        # this research: the fanned hexagonal dual's hexiforms, one with H = 4
        ("fannedhexdual-6", {"nontiler": 96, "hole": 1}, {0: 80, 1: 15, 4: 1}, {0: 80, 1: 15, 4: 1}),
    ],
)
def test_tally(name, classes, hc, hh):
    got = tally(name)
    assert got == (Counter(classes), Counter(hc), Counter(hh))


@pytest.mark.parametrize(
    ("name", "index", "hc", "hh"),
    [
        ("square-7", 104, 0, 1),  # a heptomino whose 1-corona must hold a hole
        ("square-7", 8, 1, 1),
        ("hexagon-7", 331, 0, 0),  # no corona at all
        ("hexagon-7", 124, 0, 1),
    ],
)
def test_heesch_number(name, index, hc, hh):
    data = load(name)
    rec = classify(data["grid"], data["forms"][str(index)])
    assert (rec["class"], rec["Hc"], rec["Hh"]) == ("nontiler", hc, hh)


def test_tiler_found_periodic():
    data = load("square-7")
    # the heptomino slowest to tile: no period of fewer than 4 copies
    rec = classify(data["grid"], data["forms"]["7"])
    assert rec["class"] == "tiler"
    shape = Shape(data["grid"], data["forms"]["7"]["orientations"])
    assert periodic_tiling(shape, 4)


def test_heesch_four_coronas():
    """The fanned hexagonal dual's hexiform #4: four hole-free coronas of 6, 12,
    18 and 24 copies, none of them overlapping and none leaving a hole."""
    data = load("fannedhexdual-6")
    form = data["forms"]["4"]
    rec = classify(data["grid"], form)
    assert (rec["Hc"], rec["Hh"]) == (4, 4)
    assert [len(c) for c in rec["coronas"]] == [1, 6, 12, 18, 24]
    shape = Shape(data["grid"], form["orientations"])
    used: set = set()
    for corona in rec["coronas"]:
        for p in corona:
            cells = shape.cells(tuple(p))
            assert not used & cells, "two copies overlap"
            used |= cells
    assert len(used) == 61 * 6
    assert holes(shape, used) == []
