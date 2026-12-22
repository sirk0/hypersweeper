"""smallest.py, and the committed 11-hat patch checked from its file alone."""

import json
from itertools import product
from pathlib import Path

from smallest import ball, graph, smallest

RESULTS = Path(__file__).resolve().parent / "results"


def three_colourable(g, tiles) -> bool:
    tiles = sorted(tiles)
    return any(
        all(c[i] != c[j] for i, v in enumerate(tiles) for j, w in enumerate(tiles) if i < j and w in g.get(v, ()))
        for c in product(range(3), repeat=len(tiles))
    )


def test_committed_patch():
    data = json.loads((RESULTS / "critical-hat.json").read_text())
    g = graph(data["edges"])
    assert len(data["cells"]) == len(g) == 11 and len(data["edges"]) == 20
    assert not three_colourable(g, g)
    assert all(three_colourable(g, set(g) - {v}) for v in g)
    # no odd wheel: every tile's neighbours are 2-colourable, so no tile alone is the reason
    for v in g:
        near = sorted(g[v])
        assert any(all(c[near.index(a)] != c[near.index(b)] for a in near for b in g[a] & g[v]) for c in product(range(2), repeat=len(near)))


def test_smallest():
    """A wheel of five spokes with a longer way round hung on it: the wheel."""
    wheel = [(0, i) for i in range(1, 6)] + [(i, i % 5 + 1) for i in range(1, 6)]
    g = graph([*wheel, (1, 6), (6, 7), (7, 3)])
    assert smallest(g, set(g)) == [0, 1, 2, 3, 4, 5]
    assert smallest(g, set(g), below=6) is None
    assert smallest(g, set(g) - {0}) is None
    assert ball(g, 6, 1) == {1, 6, 7}
