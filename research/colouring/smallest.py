"""The smallest set of tiles of a patch that three colours cannot colour.

critical.mts deletes tiles until none can go: a set that is *minimal*, but not
the fewest. This finds the fewest, by implicit hitting sets: a set of tiles is
3-colourable unless it meets the outside of every 3-colourable set, so take a
smallest set that meets all the outsides known so far, and either it is not
3-colourable (then it is a smallest one) or it grows into a new 3-colourable
set, whose outside joins the list.

It searches the ball of `--radius` steps round every tile, one ball of each
kind. Radius 4 is enough to rule out every set of up to 10 tiles, wherever it
lies in the patch: see HANDOFF.md, "Why radius 4 is enough".

    cd apps/reptiles && npx vite-node ../../research/colouring/adjacency.mts hat
    research/.venv/bin/python research/colouring/smallest.py hat --radius 2           # finds it
    research/.venv/bin/python research/colouring/smallest.py hat --radius 4 --below 11  # nothing smaller
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path

from pysat.examples.hitman import Hitman
from pysat.solvers import Solver

RESULTS = Path(__file__).resolve().parent / "results"
Graph = dict[int, set[int]]


def graph(edges) -> Graph:
    out: Graph = {}
    for a, b in edges:
        out.setdefault(a, set()).add(b)
        out.setdefault(b, set()).add(a)
    return out


def ball(g: Graph, centre: int, radius: int) -> set[int]:
    out = {centre}
    for _ in range(radius):
        out |= {w for v in out for w in g[v]}
    return out


def kind(g: Graph, centre: int, radius: int) -> tuple:
    """The ball as an adjacency list, its tiles numbered by refined colours.
    Two balls with the same list are the same graph. One graph can still get
    two lists (ties fall by tile number), which costs time, never an answer."""
    tiles = ball(g, centre, radius)
    colour = {v: int(v == centre) for v in tiles}
    for _ in range(2 * radius):
        sigs = {v: (colour[v], tuple(sorted(colour[w] for w in g[v] & tiles))) for v in tiles}
        rank = {s: i for i, s in enumerate(sorted(set(sigs.values())))}
        colour = {v: rank[sigs[v]] for v in tiles}
    order = sorted(tiles, key=lambda v: (colour[v], v))
    at = {v: i for i, v in enumerate(order)}
    return tuple(tuple(sorted(at[w] for w in g[v] & tiles)) for v in order)


def smallest(g: Graph, tiles: set[int], below: int | None = None) -> list[int] | None:
    """A smallest subset of `tiles` that three colours cannot colour. None if
    there is none, or none with fewer than `below` tiles."""
    order = sorted(tiles)
    chosen = {v: i + 1 for i, v in enumerate(order)}
    paint = {(v, c): len(order) + 3 * i + c + 1 for i, v in enumerate(order) for c in range(3)}
    with Solver(name="cadical153") as s:
        for v in order:
            s.add_clause([-chosen[v]] + [paint[v, c] for c in range(3)])
            for w in g[v] & tiles:
                if w > v:
                    for c in range(3):
                        s.add_clause([-paint[v, c], -paint[w, c]])
        if s.solve(assumptions=[chosen[v] for v in order]):
            return None
        with Hitman(solver="g4", htype="sorted") as hitting:
            while True:
                pick = hitting.get() or []
                if below is not None and len(pick) >= below:
                    return None
                if not s.solve(assumptions=[chosen[v] for v in pick]):
                    return sorted(pick)
                model = {x for x in s.get_model() if x > 0}
                inside = set(pick) | {v for v in order if any(paint[v, c] in model for c in range(3))}
                for v in order:
                    if v not in inside and s.solve(assumptions=[chosen[w] for w in inside] + [chosen[v]]):
                        inside.add(v)
                hitting.hit([v for v in order if v not in inside])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("key")
    ap.add_argument("--radius", type=int, default=2)
    ap.add_argument("--below", type=int, help="only look for sets with fewer tiles than this")
    args = ap.parse_args()
    data = json.loads((RESULTS / f"adjacency-{args.key}.json").read_text())
    g = graph(data["edges"])
    centres = {kind(g, v, args.radius): v for v in sorted(g, reverse=True)}
    sizes: Counter = Counter()
    best = None
    for v in sorted(centres.values()):
        got = smallest(g, ball(g, v, args.radius), args.below)
        sizes[len(got) if got else 0] += 1
        if got and (best is None or len(got) < len(best)):
            best = got
    nothing = sizes.pop(0, 0)
    print(f"{args.key}: {len(centres)} balls of radius {args.radius}; {nothing} without such a set; smallest set by ball {dict(sizes)}")
    if best:
        edges = [[v, w] for v in best for w in sorted(g[v]) if w > v and w in best]
        (RESULTS / f"critical-{args.key}.json").write_text(json.dumps({"key": args.key, "cells": best, "edges": edges}))
        print(f"smallest: {len(best)} tiles {best}, {len(edges)} adjacencies → results/critical-{args.key}.json")


if __name__ == "__main__":
    main()
