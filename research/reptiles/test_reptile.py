"""The rep-tile solver against the settled cases of Shimizu et al. ("Solving
Rep-tile by Computers", arXiv 2110.05184), and every committed solution
checked from its file alone. About ten seconds:

    research/.venv/bin/python -m pytest research
"""

import re
from pathlib import Path

import pytest
from reptile import SHAPES, blocks, normal, orientations, scaled, solve

RESULTS = Path(__file__).resolve().parent / "results"


@pytest.mark.parametrize(
    ("shape", "k", "rep"),
    [
        ("stair", 2, False),
        ("stair", 5, False),
        ("stair", 9, False),
        ("F", 4, False),
        ("F", 7, False),
        ("F", 8, True),
        ("J", 6, True),
    ],
)
def test_settled(shape, k, rep):
    ok, chosen, _, _ = solve(SHAPES[shape], k, "cadical153", None)
    assert ok is rep
    if rep:
        assert len(chosen) == k * k  # solve checks the cover itself too


def test_blocks():
    """Gardner's staircase pairs into a 3 × 4 rectangle, and a cover found
    through blocks is still a cover by single copies."""
    stair = SHAPES["stair"]
    found = blocks(stair, 2)
    assert [(max(r for r, _ in c) + 1, max(cc for _, cc in c) + 1) for c, _ in found] == [(3, 4)]
    ok, chosen, _, _ = solve(stair, 11, "cadical153", None, extra=found)
    assert ok and len(chosen) == 121


@pytest.mark.parametrize("path", sorted(RESULTS.glob("reptile-*.txt")), ids=lambda p: p.stem)
def test_committed_solution(path):
    """Read back as written: k² pieces, each a copy of the shape, together the
    shape scaled by k."""
    name, k = re.fullmatch(r"reptile-(\w+)-(\d+)", path.stem).groups()
    k = int(k)
    shape = SHAPES[name]
    pieces: dict[int, list] = {}
    for r, line in enumerate(path.read_text().splitlines()):
        for c, tok in enumerate(line.split()):
            if not tok.startswith("."):
                pieces.setdefault(int(tok), []).append((r, c))
    assert len(pieces) == k * k
    allowed = set(orientations(shape))
    assert all(normal(p) in allowed for p in pieces.values())
    assert {x for p in pieces.values() for x in p} == scaled(shape, k)
