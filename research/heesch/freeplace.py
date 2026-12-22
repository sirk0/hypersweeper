"""Does a polyform tile when its copies may lie anywhere, not only on its grid?

heesch.py proves that a form does not tile *by unions of grid cells*. That is
Kaplan's convention, but it is not the whole claim: two of the
kisrhombille's non-tilers are plain quadrilaterals, and every quadrilateral
tiles the plane. This proves the whole claim, for a shape with a dent:

- Where some copies leave a gap of less than 180° at a point, the copy that
  lies along the gap's first side has a corner there and an edge along that
  side: with a straight edge through the point it would need 180°. So it is
  one of finitely many placements, on the grid or off it.
- Filling gap after gap, every way there is, either dies out every time (no
  tiling holds the copies it started from) or outruns its budget (no answer).
- A pair of copies that dies out is in no tiling, so it is banned everywhere,
  as if the two overlapped. The pairs round one copy are tried in turn until
  nothing more is banned. The shape tiles nothing once one copy alone dies.

"Not proved" is never "tiles": a shape with no dent has no gap to start from.

A polyhex needs no search. Its corners are all 120° or 240° and its sides all
one long, so a copy that fills a dent lies on the grid. That copy leaves a gap
of 120° at the next corner of the first one's outline, or none, and so on all
the way round: every neighbour, and so every tiling, is on the grid. So
heesch.py's answer is the whole answer there (`GRIDBOUND`).

The arithmetic is floating point with a guard. A length or an angle must be
either within FINE of a coincidence or further than COARSE from one. Anything
between raises `TooClose`, instead of being decided by rounding.

    research/.venv/bin/python research/heesch/freeplace.py <tiling> <n> <index>...
"""

from __future__ import annotations

import argparse
import cmath
import json
import math
import time
from pathlib import Path

FORMS = Path(__file__).resolve().parent.parent / "polyforms" / "results"
FINE, COARSE = 1e-8, 1e-5
MOST = 150  # copies: a patch this large is not about to die
TAU = 2 * math.pi
# grids whose polyforms (of two cells or more) tile only on the grid
GRIDBOUND = {"hexagon"}

# a copy: mirrored or not, its turn (a unit complex number), and its shift
Copy = tuple[bool, complex, complex]
HOME: Copy = (False, 1 + 0j, 0j)


class TooClose(ArithmeticError):
    """Two lengths or angles neither the same nor clearly apart."""


class OutOfBudget(Exception):
    """The search ran past its budget: nothing is proved."""


def zero(x: float) -> bool:
    if abs(x) < FINE:
        return True
    if abs(x) < COARSE:
        raise TooClose(x)
    return False


def cross(a: complex, b: complex) -> float:
    return a.real * b.imag - a.imag * b.real


def dot(a: complex, b: complex) -> float:
    return a.real * b.real + a.imag * b.imag


def turn(a: float) -> float:
    """An angle in [0, 2π), one within FINE of a whole turn as 0."""
    a %= TAU
    return 0.0 if zero(a) or zero(a - TAU) else a


def outline(grid: dict, cells) -> list[complex]:
    """A polyform's outline, anticlockwise, its straight corners dropped, at
    area 1 and about its middle."""
    u, v = complex(*grid["u"]), complex(*grid["v"])
    at: dict[tuple, complex] = {}
    edges = set()
    for o, i, j in cells:
        poly = [complex(x, y) + i * u + j * v for x, y in grid["polygons"][o]]
        if sum(cross(a, b) for a, b in zip(poly, poly[1:] + poly[:1])) < 0:
            poly.reverse()
        keys = [(round(p.real, 6) + 0.0, round(p.imag, 6) + 0.0) for p in poly]
        at.update(zip(keys, poly))
        edges.update(zip(keys, keys[1:] + keys[:1]))
    rim = {a: b for a, b in edges if (b, a) not in edges}
    if len(rim) != sum((b, a) not in edges for a, b in edges):
        raise ValueError("the outline meets itself at a point")
    start = min(rim)
    loop, k = [start], rim[start]
    while k != start:
        loop.append(k)
        k = rim[k]
    if len(loop) != len(rim):
        raise ValueError("the outline is more than one loop")
    pts = [at[k] for k in loop]
    n = len(pts)
    pts = [p for i, p in enumerate(pts) if not zero(cross(p - pts[i - 1], pts[(i + 1) % n] - p))]
    area = sum(cross(a, b) for a, b in zip(pts, pts[1:] + pts[:1])) / 2
    mid = sum(pts) / len(pts)
    return [(p - mid) / math.sqrt(area) for p in pts]


def on_edge(q: complex, a: complex, b: complex) -> bool:
    d = b - a
    length = abs(d)
    t = dot(d, q - a) / length
    if t < -COARSE or t > length + COARSE:
        return False
    return zero(cross(d, q - a) / length)


def side(q: complex, poly: list[complex]) -> int:
    """1 inside, 0 on the outline, -1 outside."""
    inside = False
    for i, b in enumerate(poly):
        a = poly[i - 1]
        if on_edge(q, a, b):
            return 0
        if (a.imag > q.imag) != (b.imag > q.imag):
            if a.real + (q.imag - a.imag) / (b.imag - a.imag) * (b.real - a.real) > q.real:
                inside = not inside
    return 1 if inside else -1


def enters(p: list[complex], q: list[complex]) -> bool:
    """Whether an edge of `p` runs through the inside of `q`: cut where it
    meets `q`'s outline, each piece is wholly in, on or out."""
    for i, b in enumerate(p):
        a = p[i - 1]
        d = b - a
        length = abs(d)
        cuts = [0.0, length]
        for j, e in enumerate(q):
            c = q[j - 1]
            if on_edge(c, a, b):
                cuts.append(dot(d, c - a) / length)
            f = e - c
            den = cross(d, f)
            if abs(den) > 1e-9:
                t, s = cross(c - a, f) / den, cross(c - a, d) / den
                if 0 < t < 1 and -FINE < s < 1 + FINE:
                    cuts.append(t * length)
        cuts.sort()
        for s, t in zip(cuts, cuts[1:]):
            if t - s > COARSE and side(a + d / length * ((s + t) / 2), q) == 1:
                return True
    return False


class FreeShape:
    """A shape as its outline, and what two copies of it can do."""

    def __init__(self, poly: list[complex]):
        n = len(poly)
        self.poly = poly
        self.radius = max(abs(p) for p in poly)
        self.outlines = {False: poly, True: [p.conjugate() for p in reversed(poly)]}
        # each corner, either way up: where it is, its first side's direction, its angle
        self.corners = []
        for flip, pts in self.outlines.items():
            for i, p in enumerate(pts):
                out, back = pts[(i + 1) % n] - p, pts[i - 1] - p
                s = cmath.phase(out)
                self.corners.append((flip, p, s, turn(cmath.phase(back) - s)))
        self.dented = any(a > math.pi for *_, a in self.corners)
        self.inner = self._inner()
        self.clash: dict[tuple, bool] = {}
        self.points: dict[Copy, list[complex]] = {}
        # whether some turn or mirroring lays the shape on itself, so that one
        # copy can be reached two ways
        at_home = self._spots(HOME)
        _, p0, s0, _ = self.corners[0]
        turns = [(flip, cmath.rect(1, s0 - s), p) for flip, p, s, _ in self.corners[1:]]
        self.symmetric = any(self._spots((flip, r, p0 - r * p)) == at_home for flip, r, p in turns)

    def _spots(self, c: Copy) -> tuple:
        """A copy's corners as a key: the same for two copies that coincide."""
        return tuple(sorted((round(z.real, 5) + 0.0, round(z.imag, 5) + 0.0) for z in self.place(c)))

    def _inner(self) -> complex:
        for i, b in enumerate(self.poly):
            a = self.poly[i - 1]
            q = (a + b) / 2 + 1j * (b - a) / abs(b - a) * 1e-3
            if side(q, self.poly) == 1:
                return q
        raise ValueError("no point inside")

    def place(self, c: Copy) -> list[complex]:
        got = self.points.get(c)
        if got is None:
            flip, r, t = c
            got = self.points[c] = [t + r * p for p in self.outlines[flip]]
        return got

    @staticmethod
    def relative(a: Copy, b: Copy) -> Copy:
        """`b` as `a` sees it."""
        r, t = b[1] / a[1], (b[2] - a[2]) / a[1]
        return (a[0] != b[0], r.conjugate(), t.conjugate()) if a[0] else (b[0], r, t)

    def key(self, a: Copy, b: Copy) -> tuple:
        flip, r, t = self.relative(a, b)
        return (flip, round(r.real, 6) + 0.0, round(r.imag, 6) + 0.0, round(t.real, 6) + 0.0, round(t.imag, 6) + 0.0)

    def clashes(self, a: Copy, b: Copy) -> bool:
        """Whether two copies overlap, or are a banned pair."""
        if abs(a[2] - b[2]) > 2 * self.radius + COARSE:
            return False
        k = self.key(a, b)
        got = self.clash.get(k)
        if got is None:
            rel = self.relative(a, b)
            other = self.place(rel)
            inner = rel[2] + rel[1] * (self.inner.conjugate() if rel[0] else self.inner)
            got = enters(self.poly, other) or enters(other, self.poly) or side(inner, self.poly) == 1
            self.clash[k] = got
        return got

    def ban(self, a: Copy, b: Copy) -> None:
        self.clash[self.key(a, b)] = self.clash[self.key(b, a)] = True

    def gaps(self, q: complex, copies: list[Copy]) -> list[tuple[float, float]]:
        """The gaps under 180° the copies leave at `q`: where each starts,
        anticlockwise, and its angle."""
        taken = []
        for c in copies:
            if abs(c[2] - q) > self.radius + COARSE:
                continue
            pts = self.place(c)
            corner = next((i for i, p in enumerate(pts) if zero(abs(p - q))), None)
            if corner is not None:
                s = turn(cmath.phase(pts[(corner + 1) % len(pts)] - q))
                taken.append((s, turn(cmath.phase(pts[corner - 1] - q) - s)))
                continue
            for i, nxt in enumerate(pts):
                if on_edge(q, pts[i - 1], nxt):
                    taken.append((turn(cmath.phase(nxt - pts[i - 1])), math.pi))
                    break
        taken.sort()
        out = []
        for i, (s, a) in enumerate(taken):
            after = taken[i + 1][0] if i + 1 < len(taken) else taken[0][0] + TAU
            gap = after - s - a
            if not zero(gap) and gap > 0 and not zero(gap - math.pi) and gap < math.pi:
                out.append((turn(s + a), gap))
        return out

    def fills(self, q: complex, start: float, gap: float, copies: list[Copy]) -> list[Copy]:
        """Every copy that can lie in a gap, along its first side."""
        copies = [d for d in copies if abs(d[2] - q) <= 3 * self.radius + COARSE]
        out: dict[tuple, Copy] = {}
        for flip, p, s, a in self.corners:
            if a > gap and not zero(a - gap):
                continue
            r = cmath.rect(1, start - s)
            c = (flip, r, q - r * p)
            if any(self.clashes(d, c) for d in copies):
                continue
            out.setdefault(self._spots(c) if self.symmetric else c, c)
        return list(out.values())

    # -- the search ------------------------------------------------------------

    def dies(self, copies: list[Copy], budget: int) -> bool:
        """Whether no tiling holds these copies. False is no answer."""
        self.left = budget
        gaps = []
        for q in self._corners(copies):
            for start, gap in self.gaps(q, copies):
                gaps.append((q, self.fills(q, start, gap, copies)))
        try:
            self._search(list(copies), gaps)
        except OutOfBudget:
            return False
        return True

    def _corners(self, copies: list[Copy]) -> list[complex]:
        seen = {(round(p.real, 6) + 0.0, round(p.imag, 6) + 0.0): p for c in copies for p in self.place(c)}
        return list(seen.values())

    def _search(self, copies: list[Copy], gaps: list) -> None:
        """Returns when every way to go on has died."""
        if any(not fills for _, fills in gaps):
            return
        self.left -= 1
        if self.left < 0 or not gaps or len(copies) > MOST:
            raise OutOfBudget
        # the gap nearest the middle, or a forced copy a little further out:
        # forced copies taken first wherever they are run off in a strip
        _, fills = min(gaps, key=lambda g: abs(g[0]) + (0 if len(g[1]) == 1 else 2))
        for c in fills:
            after = self._after(copies, gaps, c)
            if after is not None:
                self._search([*copies, c], after)

    def _after(self, copies: list[Copy], gaps: list, c: Copy) -> list | None:
        """The gaps left with `c` laid, or None where one cannot be filled."""
        pts = self.place(c)
        touched = {(round(p.real, 6) + 0.0, round(p.imag, 6) + 0.0): p for p in pts}
        out = []
        for q, fills in gaps:
            if abs(q - c[2]) <= self.radius + COARSE and side(q, pts) == 0:
                continue  # worked out again below
            rest = [d for d in fills if not self.clashes(c, d)]
            if not rest:
                return None
            out.append((q, rest))
        near = [d for d in copies if abs(d[2] - c[2]) <= 2 * self.radius + COARSE]
        for d in near:
            for p in self.place(d):
                if abs(p - c[2]) <= self.radius + COARSE and side(p, pts) == 0:
                    touched.setdefault((round(p.real, 6) + 0.0, round(p.imag, 6) + 0.0), p)
        now = [*copies, c]
        for q in touched.values():
            for start, gap in self.gaps(q, now):
                fills = self.fills(q, start, gap, now)
                if not fills:
                    return None
                out.append((q, fills))
        return out


def tiles_nothing(poly: list[complex], budgets: tuple[int, ...] = (30, 300, 3000), log=None) -> bool:
    """Whether the shape is proved to tile nothing, wherever its copies lie."""
    shape = FreeShape(poly)
    if not shape.dented:
        return False
    for budget in budgets:
        while True:
            if shape.dies([HOME], budget):
                return True
            banned = 0
            for q in shape._corners([HOME]):
                for start, gap in shape.gaps(q, [HOME]):
                    for c in shape.fills(q, start, gap, [HOME]):
                        if shape.dies([HOME, c], budget):
                            shape.ban(HOME, c)
                            banned += 1
            if log:
                log(f"  budget {budget}: {banned} pairs banned")
            if not banned:
                break
    return False


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("tiling")
    ap.add_argument("n")
    ap.add_argument("index", type=int, nargs="+")
    args = ap.parse_args()
    data = json.loads((FORMS / f"forms-{args.tiling}.json").read_text())
    for index in args.index:
        t0 = time.time()
        poly = outline(data["grid"], data["forms"][args.n][index]["orientations"][0])
        proved = tiles_nothing(poly, log=print)
        verdict = "tiles nothing, wherever its copies lie" if proved else "not proved"
        print(f"{args.tiling} n={args.n} #{index}: {verdict} ({len(poly)} sides, {time.time() - t0:.1f}s)", flush=True)


if __name__ == "__main__":
    main()
