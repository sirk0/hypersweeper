"""Choose each board's mine count by measuring, not by assuming a density.

The old convention was a flat ~14/16/19 per cent everywhere. It cannot be
right: adjacency here is shared-vertex, so a cell has anywhere from 4 to 21
neighbours, and a number spread over 21 cells says far less than the same
number over 6. Boundary matters the same way -- a corner constrains less than
an interior cell, so a seamless donut is easier than the flat board it wraps.

So instead: play each board with the reference solver, and pick the mine count
whose win rate matches the classic board's at the same difficulty, measured
with that same solver under the same rules. The classic numbers are not
assumed either -- they are measured first, in ``targets()``.

The search exploits the fact that win rate falls monotonically and smoothly as
mines are added: bracket the crossing, bisect to a couple of candidates, then
spend the games on telling those apart. Every row is seeded from its own name,
so a re-run reproduces it, and finished rows are appended to a JSONL as they
land so a multi-hour sweep survives being interrupted.

Run: ``PYTHONPATH=. python -m scripts.difficulty.calibrate [--jobs N]``
"""

from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import time
import zlib
from pathlib import Path

from minesweeper.boards import presets as P
from scripts.difficulty.metrics import indistinguishable_cells, mean_degree
from scripts.difficulty.solver import (
    DEFAULT_BUDGET,
    to_neighbor_lists,
    win_rate,
)
from scripts.difficulty.solver import (
    opening_win_rate as solver_opening,
)

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
DIFFICULTIES = ("easy", "medium", "hard")

SEARCH_GAMES = 80  # while bracketing and bisecting
FINAL_GAMES = 350  # to tell the last two or three candidates apart
TARGET_GAMES = 2000  # for the classic reference itself

# Wall-clock caps per evaluation. A handful of high-degree boards play a game a
# thousand times slower than the rest, and without these a few rows hold every
# worker for hours while 400 quick ones queue behind them. Hitting a cap costs
# precision on the board that hit it and nothing anywhere else; the games
# actually played are recorded per row so the report can show which are thin.
SEARCH_SECONDS = 4.0
FINAL_SECONDS = 10.0

# And a ceiling on the whole row, so termination never depends on the search
# converging. A row that runs out stops with the best mine count it has found
# and says so, which is a far better outcome than one board holding the sweep.
ROW_SECONDS = 60.0

# Every sample size and every wall-clock cap is multiplied by ``--effort``.
# The sweep as a whole has to fit in half an hour, and at that budget a row
# near the crossing is decided by 350 games -- a standard error of about two
# and a half points, which is most of the four-point tolerance. That is why a
# handful of rows land a few mines out: measured again at 1200 games, `chair`
# hard wants 49 mines (49.7%) where 350 games chose 52 (46.6%). A second pass
# over just the rows that missed can afford several times the samples, because
# there are thirty of them and not four hundred. See ``--redo`` in ``main``.
EFFORT = 1.0

# The solver's node budget, per evaluation. A game the DP cannot finish inside
# it is *abandoned*, and the games it cannot finish are the tangled ones -- so
# on a board where abandonment is common the surviving sample is biased toward
# the easy layouts and the search settles on too few mines. The default is
# ample for the surface boards, whose frontiers are a handful of cells wide;
# `cube3d`, whose cells have 26 neighbours, abandons nearly every game at
# medium and hard and needs one orders of magnitude bigger to measure at all.
# It is a knob rather than a new default because raising the default would
# silently re-grade every row already in the checkpoint.
BUDGET = DEFAULT_BUDGET


def _scaled(value: float) -> float:
    return value * EFFORT


def _games(count: int) -> int:
    return max(1, round(count * EFFORT))

# How close to the target a win rate must land to count as calibrated.
#
# This is set by what the sampling can actually resolve, not by ambition: a
# win rate measured over FINAL_GAMES games carries a standard error of about
# two and a half points near 50%, and on a 480-cell board one more mine moves
# the true rate by only one or two. Chasing a tighter figure would be fitting
# noise -- and four points of win probability is still far below what a player
# could tell apart, which is the thing the number is for.
TOLERANCE = 0.04

# Below this many finished games a measurement cannot tell one mine count from
# the next -- the standard error of a rate near a half is already 11 points at
# twenty games -- so a row that missed tolerance with a sample this thin has not
# shown that no count fits, only that the solver could not see the board.
THIN_SAMPLE = 20

# The floor, and the one place win-rate parity is deliberately given up.
#
# Some tilings force coin flips in the endgame no matter how well you play --
# rhombille finishes with four hidden cells holding two mines, each at exactly
# 0.5, and nothing on the board can separate them. Matching classic easy's
# 96.5% on such a board needs very few mines, and a board that sparse is one
# the opening click clears outright: measured, `torusrhombille` easy was won on
# the first click 61% of the time and `pentaflake` easy 59%.
#
# The floor is therefore *that* -- how often the opening click alone finishes
# the board -- and not a density. A flat percentage cannot express it: a
# 36-cell pentaflake at 8% is cleared outright 8 times in a hundred while a
# 216-cell one at 5% never is, so a 10% floor both leaves the small board
# broken and needlessly overmines the large one, which is what left 65 rows
# recorded as unreachable when they were only over-floored. A board that
# cannot reach its target once its opening is no longer a walkover keeps that
# mine count, is recorded `fair: false` with the rate it actually lands at,
# and the front-end warns about it rather than pretending it is an easy board.
OPENING_CEILING = 0.01  # at most 1 game in 100 won by the first click alone
OPENING_GAMES = 1500  # enough to resolve that; a flood fill, so it is cheap
MAX_DENSITY = 0.45

# A board where most cells have an identical twin cannot be calibrated at all:
# each mine landing alone in a pair forces a coin flip, so the win rate is
# 0.5**mines whatever the density. Those boards are given a plain density and
# recorded as uncalibrated rather than being chased to a target they cannot
# reach. See the triakis note in docs/agents/difficulty.md.

UNCALIBRATABLE_SHARE = 0.5
FALLBACK_DENSITY = {"easy": 0.13, "medium": 0.16, "hard": 0.20}

# The classic boards are the yardstick: Windows Minesweeper's beginner,
# intermediate and expert, as (rows, cols, mines). Built here rather than read
# off the `square` presets, because the shipped hard board is no longer the
# classic one -- flat boards are square, so `square` hard is 22x22 and is
# calibrated against the 30x16 expert board like every other row.
CLASSIC = {"easy": (9, 9, 10), "medium": (16, 16, 40), "hard": (16, 30, 99)}

# ...and the two shipped boards that *are* the classic ones keep its counts.
#
# The Heesch board's easy row is pinned too, for the opposite reason: its two
# rings are 24 cells, few enough that one mine moves the win rate by six to
# fourteen points. Six mines win about 78% of games against a 96.5% target, and
# four are cleared by the first click three times in a hundred; five win about
# 91%, and the first click clears them once in ninety -- a hair over
# OPENING_CEILING, which would otherwise push the row to six. So it is the best
# count there is, and is recorded uncalibrated, with its measured rate.
PINNED_MINES = {"square": {"easy": 10, "medium": 40}, "heeschpair": {"easy": 5}}
PINNED_REASON = {
    "heeschpair": "24 cells: five mines sit between a board the first click "
    "clears and one that is too hard",
}


def _seed(mode: str, difficulty: str) -> int:
    return zlib.crc32(f"{mode}/{difficulty}".encode()) & 0x7FFFFFFF


def _build(builder: str, args: list):
    return P._JSON_BUILDERS[builder](*args)


def targets(jobs: int = 1) -> dict[str, float]:
    """Measure the classic board -- the yardstick everything else matches."""
    out = {}
    for difficulty in DIFFICULTIES:
        board = P._JSON_BUILDERS["square_board"](*CLASSIC[difficulty])
        rate, abandoned, _played = win_rate(
            to_neighbor_lists(board.adjacency),
            board.mine_count,
            TARGET_GAMES,
            _seed("square", difficulty),
        )
        out[difficulty] = rate
        print(
            f"target {difficulty:6s} {len(board.adjacency):3d} cells "
            f"{board.mine_count:3d} mines -> {rate:.3f} ({abandoned} abandoned)",
            flush=True,
        )
    return out


def opening_floor(neighbors, seed: int) -> int:
    """The fewest mines that stop the opening click winning outright.

    The rate falls monotonically in the mine count (more mines, smaller flood),
    so this bisects. It is measured per board rather than assumed, because what
    makes an opening a walkover is the board's size and degree together: the
    same 8% density is a walkover on 36 cells and never one on 216.
    """
    n = len(neighbors)
    hi = min(n - 1, max(1, int(MAX_DENSITY * n)))
    if solver_opening(neighbors, 1, OPENING_GAMES, seed) <= OPENING_CEILING:
        return 1
    lo = 1  # known bad
    while lo + 1 < hi:
        mid = (lo + hi) // 2
        if solver_opening(neighbors, mid, OPENING_GAMES, seed) <= OPENING_CEILING:
            hi = mid
        else:
            lo = mid
    return hi


def calibrate_row(args: tuple) -> dict:
    """Find the mine count whose win rate matches the target."""
    mode, difficulty, builder, board_args, target = args
    started = time.time()
    board = _build(builder, board_args)
    neighbors = to_neighbor_lists(board.adjacency)
    n = len(neighbors)
    seed = _seed(mode, difficulty)
    twins = indistinguishable_cells(board.adjacency)

    row = {
        "mode": mode,
        "difficulty": difficulty,
        "builder": builder,
        "cells": n,
        "meanDegree": round(mean_degree(board.adjacency), 3),
        "indistinguishable": twins,
        "target": round(target, 4),
    }

    if difficulty in PINNED_MINES.get(mode, {}):
        # The classic board defines the target; calibrating it against itself
        # would only let sampling noise walk it off 10/40/99.
        mines = PINNED_MINES[mode][difficulty]
        rate, _, _ = win_rate(neighbors, mines, _games(FINAL_GAMES), seed,
                              budget=BUDGET, seconds=_scaled(FINAL_SECONDS))
        row.update(
            mines=mines,
            density=round(mines / n, 4),
            winRate=round(rate, 4),
            calibrated=mode not in PINNED_REASON,
            fair=True,
            reason=PINNED_REASON.get(
                mode, "the reference board, pinned to the classic mine counts"),
            seconds=round(time.time() - started, 1),
        )
        return row

    if twins > UNCALIBRATABLE_SHARE * n:
        mines = max(1, round(FALLBACK_DENSITY[difficulty] * n))
        rate, _, _ = win_rate(neighbors, mines, _games(SEARCH_GAMES), seed,
                              budget=BUDGET, seconds=_scaled(SEARCH_SECONDS))
        row.update(
            mines=mines,
            density=round(mines / n, 4),
            winRate=round(rate, 4),
            calibrated=False,
            fair=False,
            reason="most cells have an indistinguishable twin, so the win rate "
            "is 0.5**mines at any density",
            seconds=round(time.time() - started, 1),
        )
        return row

    # 1. bracket the crossing, above the opening floor.
    #
    # The floor is a flood fill rather than a solver run, but on a 500-cell
    # board its bisect still costs a few seconds, so the row's own budget only
    # starts once it is known -- charging it to the search would starve exactly
    # the biggest boards.
    lo, hi = opening_floor(neighbors, seed), min(n - 1, int(MAX_DENSITY * n))
    row["openingFloor"] = lo
    row_deadline = time.time() + _scaled(ROW_SECONDS)

    def out_of_time() -> bool:
        return time.time() > row_deadline

    def rate_at(mines: int, games: int) -> float:
        # one seed for every evaluation, so the noise is common across mine
        # counts and the measured curve stays monotone enough to bracket
        cap = _scaled(SEARCH_SECONDS if games <= SEARCH_GAMES else FINAL_SECONDS)
        value, abandoned, played = win_rate(
            neighbors, mines, _games(games), seed, budget=BUDGET, seconds=cap)
        if abandoned:
            row["abandoned"] = row.get("abandoned", 0) + abandoned
        row["leastGames"] = min(row.get("leastGames", _games(games)), played)
        return value

    # The floor is a real answer, not just a search bound: if the board is
    # already *harder* than its target with the fewest mines it may carry, no
    # number of mines will help and taking more away is what produced boards
    # the opening click clears. Stop here and say so.
    floor_rate = rate_at(lo, FINAL_GAMES)
    if floor_rate < target - TOLERANCE:
        row.update(
            mines=lo,
            density=round(lo / n, 4),
            winRate=round(floor_rate, 4),
            calibrated=False,
            fair=False,
            reason="the tiling forces coin flips in the endgame, so even with "
            "the fewest mines that stop the opening click clearing the board "
            f"outright ({lo}, {lo / n:.0%}) it plays harder than this "
            "difficulty's target; fewer mines would only make it a board the "
            "first click can win",
            seconds=round(time.time() - started, 1),
        )
        return row
    guess = max(lo, min(hi, round(0.15 * n)))
    rate = rate_at(guess, SEARCH_GAMES)
    if rate > target:
        lo = guess
        step = max(1, guess // 2)
        while lo < hi and not out_of_time():
            probe = min(hi, lo + step)
            if rate_at(probe, SEARCH_GAMES) <= target:
                hi = probe
                break
            lo = probe
            step *= 2
    else:
        hi = guess
        step = max(1, guess // 2)
        while hi > lo and not out_of_time():
            probe = max(lo, hi - step)
            if rate_at(probe, SEARCH_GAMES) > target:
                lo = probe
                break
            hi = probe
            step *= 2

    # 2. bisect down to a handful of candidates
    while hi - lo > 2 and not out_of_time():
        mid = (lo + hi) // 2
        if rate_at(mid, SEARCH_GAMES) > target:
            lo = mid
        else:
            hi = mid

    # 3. walk to the crossing with the bigger sample.
    #
    # The bracket above is measured on few games, and near the crossing one
    # mine moves the win rate by only a point or two -- less than that sample's
    # own noise -- so bisecting alone lands a few mines out. Re-measure
    # properly and step by however many mines the local slope says the gap is
    # worth, which converges in two or three tries instead of scanning.
    best = None
    seen: dict[int, float] = {}
    mines = max(lo, min(hi, (lo + hi) // 2))
    for _ in range(6):
        if out_of_time() and best is not None:
            break
        if mines not in seen:
            seen[mines] = rate_at(mines, FINAL_GAMES)
        value = seen[mines]
        if best is None or abs(value - target) < abs(best[1] - target):
            best = (mines, value)
        if abs(value - target) <= TOLERANCE:
            break
        if len(seen) >= 2:
            lowest, highest = min(seen), max(seen)
            span = max(1, highest - lowest)
            slope = (seen[lowest] - seen[highest]) / span
        else:
            slope = 0.015  # a fair guess: about a point and a half per mine
        step = round((value - target) / max(slope, 0.003))
        step = max(-8, min(8, int(step)))
        if step == 0:
            step = 1 if value > target else -1
        nxt = max(lo, min(hi, mines + step))
        if nxt in seen and abs(nxt - mines) <= 1:
            break
        mines = nxt

    # 4. if the walk stopped short, look at the immediate neighbours.
    #
    # A slope-guided step can stride straight over the right answer where the
    # curve is steep -- on a 42-cell board one mine is two and a half points of
    # density, so the rate falls off a cliff and the walk lands either side of
    # the count that fits. Only runs when the walk missed, so it costs nothing
    # on the boards that converged.
    if abs(best[1] - target) > TOLERANCE and not out_of_time():
        for mines in range(max(lo, best[0] - 2), min(hi, best[0] + 2) + 1):
            if mines in seen or out_of_time():
                continue
            seen[mines] = value = rate_at(mines, FINAL_GAMES)
            if abs(value - target) < abs(best[1] - target):
                best = (mines, value)
    mines, rate = best
    row.update(
        mines=mines,
        density=round(mines / n, 4),
        winRate=round(rate, 4),
        calibrated=abs(rate - target) <= TOLERANCE,
        fair=True,
        seconds=round(time.time() - started, 1),
    )
    if not row["calibrated"]:
        # Two different failures, and they are not the same news. The search
        # only *established* that no count fits if it could tell one count from
        # the next; where the solver abandoned most of its games the rate at
        # every probe is noise, and the honest verdict is that this board is
        # past the solver's reach at this budget rather than that the crossing
        # falls between two integers.
        thin = row.get("leastGames", FINAL_GAMES) < THIN_SAMPLE
        row["reason"] = (
            "the solver abandoned most of its games, so no probe had the "
            "sample to tell one mine count from the next; this is the closest "
            "measured, and a bigger --budget is what would settle it"
            if thin else
            "no integer mine count lands within tolerance; this is the closest"
        )
    return row


def _configure(effort: float, budget: int) -> None:
    """Set a worker's effort and node budget to the parent's."""
    global BUDGET, EFFORT
    EFFORT, BUDGET = effort, budget


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--jobs", type=int, default=max(1, mp.cpu_count() - 1))
    parser.add_argument("--geometry", default=str(HERE / "geometry.json"))
    parser.add_argument("--out", default=str(HERE / "calibration.jsonl"))
    parser.add_argument("--only", default="", help="comma-separated modes")
    parser.add_argument(
        "--effort", type=float, default=1.0,
        help="multiply every sample size and wall-clock budget; "
             "use with --redo",
    )
    parser.add_argument(
        "--budget", type=int, default=DEFAULT_BUDGET,
        help="solver node budget per game; raise it (with --redo) for a "
             "high-degree board whose games are mostly abandoned",
    )
    parser.add_argument(
        "--redo", action="store_true",
        help="drop the rows that missed tolerance from the checkpoint and "
             "measure them again (the rows that landed are kept as they are)",
    )
    options = parser.parse_args()

    global BUDGET, EFFORT
    EFFORT = options.effort
    BUDGET = options.budget

    geometry = json.loads(Path(options.geometry).read_text())
    reference = targets()
    (HERE / "targets.json").write_text(json.dumps(reference, indent=2) + "\n")

    wanted = set(options.only.split(",")) if options.only else None

    done: set[tuple[str, str]] = set()
    out_path = Path(options.out)
    if out_path.exists():
        kept = []
        for line in out_path.read_text().splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            # A row that could not be brought on target is worth another go at
            # a bigger budget; one that *cannot* reach its target however long
            # it runs (the tiling forces coin flips) is not, and neither is one
            # that already landed.
            # ...and only where this run will actually re-measure it. Dropped
            # outside `--only`, a row is simply *gone*: nothing re-runs it, so
            # the next `apply` finds no calibration for it and the board keeps
            # whatever mine count it happened to have, with the audit trail no
            # longer saying where that number came from.
            redo = options.redo and (wanted is None or row["mode"] in wanted)
            if redo and not row.get("calibrated") and row.get("fair", True):
                continue
            kept.append(line)
            done.add((row["mode"], row["difficulty"]))
        if options.redo:
            out_path.write_text("".join(f"{line}\n" for line in kept))
        print(f"resuming: {len(done)} rows already done")

    jobs = []
    for mode, spec in sorted(geometry.items()):
        if wanted and mode not in wanted:
            continue
        for difficulty in DIFFICULTIES:
            if (mode, difficulty) in done:
                continue
            jobs.append((
                mode,
                difficulty,
                spec["builder"],
                spec["args"][difficulty]["args"],
                reference[difficulty],
            ))
    # the slowest rows first, so the pool does not finish with one long tail
    jobs.sort(key=lambda j: -DIFFICULTIES.index(j[1]))
    print(f"{len(jobs)} rows to calibrate on {options.jobs} workers")

    started = time.time()
    with out_path.open("a") as handle:
        if options.jobs == 1:
            results = map(calibrate_row, jobs)
        else:
            # `--effort` and `--budget` are module globals, and a spawned
            # worker (macOS, Windows) re-imports the module with the
            # defaults rather than inheriting them, so they are handed over
            # explicitly -- or a `--redo --effort 3` pass re-runs every row
            # at effort 1 and lands exactly where the first pass did
            pool = mp.Pool(options.jobs, initializer=_configure,
                           initargs=(EFFORT, BUDGET))
            results = pool.imap_unordered(calibrate_row, jobs)
        for i, row in enumerate(results, 1):
            handle.write(json.dumps(row) + "\n")
            handle.flush()
            flag = "" if row.get("calibrated") else "  UNCALIBRATED"
            print(
                f"[{i}/{len(jobs)}] {row['mode']:24s} {row['difficulty']:6s} "
                f"{row['cells']:4d} cells deg {row['meanDegree']:5.2f} "
                f"-> {row['mines']:3d} mines ({row['density']:.1%}) "
                f"win {row['winRate']:.3f} vs {row['target']:.3f} "
                f"[{row['seconds']}s]{flag}",
                flush=True,
            )
    print(f"\ndone in {(time.time() - started) / 60:.1f} min -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
