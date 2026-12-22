"""Which polyforms tile off their grid? Conway's criterion, on the real outline.

heesch.py places copies only as unions of grid cells, so its "nontiler" is a
statement about the grid. This finds shapes that tile the plane all the same.
Conway's criterion: a shape tiles, by translations and half turns, if its
outline can be cut into six arcs A B C A' D E where A' is a translate of A and
each of B, C, D, E is unchanged by a half turn about its own middle (some arcs
may be empty). The cuts may fall anywhere, also inside a side.

The criterion only proposes. A shape counts as a tiler once `check` has built
the tiling: the shape and its half turn, on a lattice whose cell has the area
of two copies, no two copies overlapping (freeplace.py's test). Copies that do
not overlap and have density 1 tile the plane.

"Not found" proves nothing: the other ways to tile with one tile in every
position alike (by quarter turns, sixth turns, glides), and the ways with
several, are not looked for.

    research/.venv/bin/python research/heesch/conway.py [--jobs 4] [--only tiling,...]

goes through every form without a hole in ../polyforms/results/forms-*.json,
runs heesch.py's `classify` on each shape that tiles this way, and writes
results/offgrid-tilers.json: the grid non-tilers that tile the plane.
"""

from __future__ import annotations

import argparse
import cmath
import json
import math
import time
from bisect import bisect_right
from multiprocessing import Pool
from pathlib import Path

from freeplace import FORMS, FreeShape, cross, outline
from heesch import classify

EPS = 1e-7
OUT = Path(__file__).resolve().parent / "results" / "offgrid-tilers.json"


class Boundary:
    """An outline by arc length: a position is a number in [0, total)."""

    def __init__(self, poly: list[complex]):
        n = self.n = len(poly)
        self.poly = poly
        self.sides = [poly[(i + 1) % n] - poly[i] for i in range(n)]
        self.length = [abs(d) for d in self.sides]
        self.turn = [cmath.phase(self.sides[i] / self.sides[i - 1]) for i in range(n)]
        self.at = [0.0]
        for x in self.length:
            self.at.append(self.at[-1] + x)
        self.total = self.at.pop()
        # a half turn that keeps an arc with a corner inside it is about the
        # middle of a side: how far round from there the outline is unchanged
        self.middles = [(self.at[i] + self.length[i] / 2, self._reach(i)) for i in range(n)]
        # those that keep more than their own side
        self.long = [(m, r) for (m, r), x in zip(self.middles, self.length) if r > x / 2 + EPS]

    def _reach(self, i: int) -> float:
        r = self.length[i] / 2
        for step in range(1, self.n):
            after, before = (i + step) % self.n, (i - step) % self.n
            if abs(self.turn[after] + self.turn[(before + 1) % self.n]) > EPS:
                break
            a, b = self.length[after], self.length[before]
            r += min(a, b)
            if abs(a - b) > EPS or r >= self.total / 2:
                break
        return min(r, self.total / 2)

    def wrap(self, s: float) -> float:
        s %= self.total
        return 0.0 if self.total - s < EPS else s

    def side(self, s: float) -> int:
        """The side a position lies on, a corner counted with the side after it."""
        return bisect_right(self.at, self.wrap(s) + EPS) - 1

    def point(self, s: float) -> complex:
        i = self.side(s)
        return self.poly[i] + self.sides[i] * ((self.wrap(s) - self.at[i]) / self.length[i])

    def kept(self, s: float, length: float) -> bool:
        """Whether a half turn keeps the arc of this length from s."""
        if length < EPS or self.wrap(s) + length <= self.at[self.side(s)] + self.length[self.side(s)] + EPS:
            return True
        mid = self.wrap(s + length / 2)
        for m, reach in self.long:
            d = abs(mid - m)
            if min(d, self.total - d) < EPS and length / 2 <= reach + EPS:
                return True
        return False

    def two(self, s: float, length: float) -> list[float] | None:
        """The arc from s as at most two arcs that half turns keep: the
        middles of those that are not empty."""
        i = self.side(s)
        first = [0.0, length, self.at[i] + self.length[i] - self.wrap(s)]
        for m, reach in self.long:
            on, back = (m - s) % self.total, (s + length - m) % self.total
            if on <= reach + EPS:
                first.append(2 * on)
            if back <= reach + EPS:
                first.append(length - 2 * back)
        for a in first:
            if -EPS <= a <= length + EPS and self.kept(s, a) and self.kept(s + a, length - a):
                return [s + x + y / 2 for x, y in ((0, a), (a, length - a)) if y > EPS]
        return None

    def runs(self) -> list[tuple[float, float, float]]:
        """The longest arcs with a translate elsewhere on the outline, as
        (start, end of the translate, length): one runs on as the other runs back."""
        out = set()
        for i in range(self.n):
            for j in range(self.n):
                if abs(self.sides[i] / self.length[i] + self.sides[j] / self.length[j]) > EPS:
                    continue
                for s, u in ((self.at[i], self.at[j] + self.length[j]), (self.at[i] + self.length[i], self.at[j])):
                    s, u, length = self._stretch(i, j, s, u)
                    out.add((round(self.wrap(s), 11), round(self.wrap(u), 11), round(length, 11)))
        return sorted(out)

    def _stretch(self, i: int, j: int, s: float, u: float) -> tuple[float, float, float]:
        """Sides i and j laid together with position s on position u, run on and back."""
        n, at, length, turn = self.n, self.at, self.length, self.turn
        begin = max(at[i], s - (at[j] + length[j] - u))
        end = min(at[i] + length[i], s + (u - at[j]))
        shift = s + u
        a, b, x, y = i, j, end, shift - end
        go = abs(x - at[a] - length[a]) < EPS and abs(y - at[b]) < EPS
        while go and x - begin < self.total / 2:
            a, b = (a + 1) % n, (b - 1) % n
            if abs(turn[a] + turn[(b + 1) % n]) > EPS:
                break
            x += min(length[a], length[b])
            go = abs(length[a] - length[b]) < EPS
        end = x
        a, b, x, y = i, j, begin, shift - begin
        go = abs(x - at[a]) < EPS and abs(y - at[b] - length[b]) < EPS
        while go and end - x < self.total / 2:
            a, b = (a - 1) % n, (b + 1) % n
            if abs(turn[(a + 1) % n] + turn[b]) > EPS:
                break
            x -= min(length[a], length[b])
            go = abs(length[a] - length[b]) < EPS
        return x, shift - x, end - x


def cuts(poly: list[complex]):
    """Every way found to meet the criterion: the middles of the arcs half
    turns keep, and the translation from A to A' (None where A is empty)."""
    b = Boundary(poly)
    # where a cut may fall: the corners, and where half turns take them
    marks = {round(b.wrap(2 * m - s), 11) for m, reach in b.middles for s in b.at if abs((s - m + b.total / 2) % b.total - b.total / 2) <= reach + EPS}
    marks |= {round(s, 11) for s in b.at}
    # A empty: four arcs, from a corner on
    for s in b.at:
        for t in marks:
            length = (t - s) % b.total
            one = b.two(s, length)
            if one is not None:
                other = b.two(s + length, b.total - length)
                if other is not None:
                    yield [b.point(x) for x in one + other], None
    arcs = set()
    # A along a run of the outline, or part of one
    for start, stop, longest in b.runs():
        inside = {0.0, longest}
        for s in marks:
            for x in ((s - start) % b.total, (stop - s) % b.total):
                if x < longest:
                    inside.add(x)
        arcs |= {(start + x, stop - x, y - x) for x in inside for y in inside if y - x > EPS}
    # A inside one side and A' inside another, slid along it
    on = [[s for s in marks if b.at[i] - EPS <= s <= b.at[i] + b.length[i] + EPS] + [b.at[i] + b.length[i]] for i in range(b.n)]
    for i in range(b.n):
        for j in range(b.n):
            if abs(b.sides[i] / b.length[i] + b.sides[j] / b.length[j]) > EPS:
                continue
            for s in on[i]:
                for e in on[i]:
                    if e - s > EPS:
                        arcs |= {(s, x, e - s) for x in on[j] if x - (e - s) >= b.at[j] - EPS}
                        arcs |= {(s, x + e - s, e - s) for x in on[j] if x + e - s <= b.at[j] + b.length[j] + EPS}
    for start, stop, length in sorted({(round(b.wrap(s), 11), round(b.wrap(u), 11), round(x, 11)) for s, u, x in arcs}):
        gap = (stop - length - start - length) % b.total  # from the end of A to the start of A'
        gap = 0.0 if b.total - gap < EPS else gap
        rest = b.total - 2 * length - gap
        if rest < -EPS:
            continue
        one = b.two(start + length, gap)
        if one is None:
            continue
        other = b.two(stop, max(rest, 0.0))
        if other is not None:
            yield [b.point(x) for x in one + other], b.point(stop) - b.point(start)


def lattice(vectors: list[complex]) -> tuple[complex, complex] | None:
    """A reduced basis of the lattice the vectors span, None if they span none."""
    basis: list[complex] = []
    todo = [v for v in vectors if abs(v) > EPS]
    for _ in range(1000):
        if not todo:
            break
        todo.sort(key=abs)
        v = todo.pop(0)
        for w in basis:
            v -= round((v * w.conjugate()).real / abs(w) ** 2) * w
        if abs(v) < 1e-6:
            continue
        if len(basis) < 2 and (not basis or abs(cross(basis[0], v)) > 1e-6):
            basis.append(v)
        else:
            todo += [*basis, v]
            basis = []
    return (basis[0], basis[1]) if len(basis) == 2 and not todo else None


def check(poly: list[complex], centres: list[complex], shift: complex | None) -> bool:
    """Whether the shape (of area 1) and its half turns about these centres,
    moved by all they generate, tile the plane."""
    if not centres:
        return False
    base = lattice([2 * (c - centres[0]) for c in centres[1:]] + ([shift] if shift else []))
    if base is None or abs(abs(cross(*base)) - 2) > 1e-6:
        return False
    u, v = base
    shape = FreeShape(poly)
    home = (False, 1 + 0j, 0j)
    far = 2 * shape.radius
    # |i u + j v| >= |i| * 2 / |v|, and the same with u and v exchanged
    middle = 2 * centres[0]
    most_i = math.ceil((far + abs(middle)) * abs(v) / 2) + 1
    most_j = math.ceil((far + abs(middle)) * abs(u) / 2) + 1
    for i in range(-most_i, most_i + 1):
        for j in range(-most_j, most_j + 1):
            t = i * u + j * v
            if (i or j) and shape.clashes(home, (False, 1 + 0j, t)):
                return False
            if shape.clashes(home, (False, -1 + 0j, middle + t)):
                return False
    return True


def tiles(poly: list[complex]) -> bool:
    """Whether the shape is shown to tile the plane by translations and half turns."""
    return any(check(poly, centres, shift) for centres, shift in cuts(poly))


def sweep(job: tuple[str, int, int]) -> tuple[int, int, list]:
    """One part of a tiling's forms: how many, how many tile this way, and
    those of them that do not tile on the grid."""
    tiling, part, parts = job
    data = json.loads((FORMS / f"forms-{tiling}.json").read_text())
    seen, found, out = 0, 0, []
    todo = [(int(n), i, f) for n, forms in data["forms"].items() for i, f in enumerate(forms) if not f["hole"]]
    for n, i, form in todo[part::parts]:
        seen += 1
        poly = outline(data["grid"], form["orientations"][0])
        if not tiles(poly):
            continue
        found += 1
        rec = classify(data["grid"], form)
        if rec["class"] != "tiler":
            out.append([tiling, n, i, rec["class"], rec["Hc"], rec["Hh"], len(poly)])
    return seen, found, out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--only", default="", help="comma-separated tilings")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    t0 = time.time()
    names = args.only.split(",") if args.only else sorted(p.stem[len("forms-") :] for p in FORMS.glob("forms-*.json"))
    parts = 4 * args.jobs
    with Pool(args.jobs) as pool:
        done = pool.map(sweep, [(t, k, parts) for t in names for k in range(parts)], chunksize=1)
    seen, found = sum(d[0] for d in done), sum(d[1] for d in done)
    out = sorted(x for d in done for x in d[2])
    keys = ["tiling", "n", "index", "class", "Hc", "Hh", "sides"]
    Path(args.out).write_text(json.dumps({"forms": seen, "conway": found, "keys": keys, "offGrid": out}).replace("], [", "],\n[") + "\n")
    print(f"{seen} forms, {found} meet Conway's criterion, {len(out)} of them do not tile on the grid ({time.time() - t0:.0f}s)")


if __name__ == "__main__":
    main()
