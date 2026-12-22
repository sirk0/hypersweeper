"""The rep-tile solver against the settled cases of Shimizu et al. ("Solving
Rep-tile by Computers", arXiv 2110.05184), and every committed solution
checked from its file alone. About ten seconds:

    research/.venv/bin/python -m pytest research
"""

import re
from pathlib import Path

import pytest
from reptile import (
    SHAPES,
    blocks,
    diagonals,
    normal,
    orientations,
    scaled,
    solve,
    unbalanced,
)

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


def test_f_by_counting():
    """The F is not rep-k² for any k = 2 (mod 4), the open cases 18 and 22
    among them, and the count says nothing about any other k or shape."""
    f = SHAPES["F"]
    for k in range(1, 41):
        assert unbalanced(f, k) is (k % 4 == 2)
        a, b, c, d = diagonals(scaled(f, k))
        assert (a - c, b - d) == ((0, 4) if k % 4 == 2 else (0, 0))
    assert not any(unbalanced(SHAPES[s], k) for s in ("stair", "J") for k in range(2, 26))
    # the F is three pairs of cells two apart in a row or column: why it balances
    pairs = [((0, 0), (0, 2)), ((1, 0), (1, 2)), ((1, 1), (1, 3))]
    assert sorted(x for p in pairs for x in p) == sorted(f)


@pytest.mark.parametrize("k", [2, 6, 10])
def test_f_counting_agrees_with_search(k):
    ok, _, _, _ = solve(SHAPES["F"], k, "cadical153", None)
    assert ok is False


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
