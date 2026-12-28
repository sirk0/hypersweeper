"""The sizes a custom board can have, between and beyond the three presets.

    python -m scripts.difficulty.sizes [--jobs N] [--only mode,mode]

Each size is a window ``resize.search`` picked for a cell count of its own, so
it passed the bars a preset did: topology, symmetry, squareness, cell shape
and no look-alike twins. What it is not is *calibrated*. A custom board's mine
count is the player's, and the app opens the slider on a density read off the
presets either side.

Writes ``data/sizes.json``: ``{mode: {presets, steps}}``. ``presets`` is the
cell count of easy, medium and hard, so that the app can lay the slider out
without building three boards. ``steps`` is ``[[cells, args], ...]``, smallest
first, ``args`` being the builder's without its mine count, as the TypeScript
builders take them; it is empty for a board whose size cannot move (a closed
hyperbolic surface) and for Classic, which takes any width and height. Progress goes
to ``sizes.jsonl`` (ignored by git), so an interrupted run resumes: the whole catalogue takes hours, one board a
minute or so.
"""

from __future__ import annotations

import argparse
import json
import math
import multiprocessing as mp
from pathlib import Path

from scripts.difficulty import resize

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "data" / "sizes.json"
LOG = Path(__file__).parent / "sizes.jsonl"

# Cell counts to look for, the presets' own 81 / 256 / 480 left out. About 1.4
# apart, which reads as a step on the slider. 1000 is the ceiling: past it the
# tiles of a whole board are too small to read on a phone.
STEPS = (36, 54, 120, 175, 350, 640, 800, 1000)
MIN_CELLS, MAX_CELLS = 24, 1050
# How far (in logs) from the count asked for a window may land.
REACH = 0.25
# Two sizes closer than this are one size.
APART = 1.08

PRESETS = json.loads((ROOT / "data" / "presets.json").read_text())["presets"]
# `resize.search` looks its target up by difficulty; this is ours.
KEY = "custom"


def _nearest(target: int) -> str:
    return min(("easy", "medium", "hard"),
               key=lambda d: abs(math.log(target / resize.TARGETS[d])))


def one(job: tuple[str, int]) -> dict:
    mode, target = job
    spec = PRESETS[mode]
    args = list(spec["args"][_nearest(target)])
    resize.TARGETS[KEY] = target
    found = resize.search(mode, spec["builder"], args, KEY, density=False)
    return dict(mode=mode, target=target, cells=found["cells"], args=found["args"],
                fixed=bool(found.get("fixed")), twins=found.get("indistinguishable", 0))


def _fits(row: dict) -> bool:
    return (not row["fixed"] and not row["twins"]
            and MIN_CELLS <= row["cells"] <= MAX_CELLS
            and abs(math.log(row["cells"] / row["target"])) <= REACH)


def ladder(mode: str, rows: list[dict]) -> dict:
    """The rows worth a step, each clear of the presets and of one another."""
    spec = PRESETS[mode]
    presets = [len(resize._build(spec["builder"], list(spec["args"][d])).adjacency)
               for d in ("easy", "medium", "hard")]
    if mode == "square":  # Classic takes any width and height instead
        return dict(presets=presets, steps=[])
    taken = list(presets)
    steps = []
    for row in sorted(filter(_fits, rows),
                      key=lambda r: abs(math.log(r["cells"] / r["target"]))):
        cells = row["cells"]
        if all(max(cells, n) / min(cells, n) >= APART for n in taken):
            taken.append(cells)
            args = [a for i, a in enumerate(row["args"]) if i != spec["mineArg"]]
            steps.append([cells, args])
    return dict(presets=presets, steps=sorted(steps, key=lambda step: step[0]))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--jobs", type=int, default=max(1, mp.cpu_count() - 1))
    parser.add_argument("--only", default="", help="comma-separated modes")
    options = parser.parse_args()
    modes = [m for m in options.only.split(",") if m] or sorted(PRESETS)

    rows: dict[tuple[str, int], dict] = {}
    if LOG.exists():
        for line in LOG.read_text().splitlines():
            row = json.loads(line)
            rows[row["mode"], row["target"]] = row
    if options.only:  # asked for by name: measure again
        rows = {key: row for key, row in rows.items() if key[0] not in modes}
    jobs = [(m, t) for m in modes for t in STEPS if (m, t) not in rows]
    print(f"{len(jobs)} sizes on {options.jobs} workers", flush=True)
    with mp.Pool(options.jobs) as pool, LOG.open("a") as log:
        for i, row in enumerate(pool.imap_unordered(one, jobs, chunksize=1), 1):
            rows[row["mode"], row["target"]] = row
            log.write(json.dumps(row) + "\n")
            log.flush()
            if i % 100 == 0:
                print(f"{i}/{len(jobs)}", flush=True)

    out = json.loads(OUT.read_text())["modes"] if OUT.exists() else {}
    for mode in modes:
        out[mode] = ladder(mode, [rows[mode, t] for t in STEPS])
    lines = ",\n".join(f"    {json.dumps(m)}: {json.dumps(out[m])}" for m in sorted(out))
    OUT.write_text(
        '{\n  "_comment": "Generated by scripts/difficulty/sizes.py. The sizes a custom board '
        'can have: {mode: {presets: cells of easy, medium, hard; steps: [[cells, args without the '
        'mine count], ...]}}.",\n'
        f'  "modes": {{\n{lines}\n  }}\n}}\n')
    print(f"wrote {OUT}: {sum(len(row["steps"]) for row in out.values())} sizes on {len(out)} boards")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
