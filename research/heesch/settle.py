"""Does each polyform tile the plane, wherever its copies lie? Everything here
put together, for every form of the given sizes in ../polyforms/results:

- "tiler": it tiles on its grid (heesch.py);
- "offgrid": it tiles, but not on its grid (conway.py);
- "nothing": it tiles nothing, wherever its copies lie (freeplace.py);
- "open": it does not tile on its grid, and neither of the others settles it.

    research/.venv/bin/python research/heesch/settle.py 3 4 5 [--jobs 4]

Needs results/offgrid-tilers.json (conway.py). Writes the counts for each size
and the open forms to results/settled.json.
"""

from __future__ import annotations

import argparse
import json
import time
from collections import Counter
from multiprocessing import Pool
from pathlib import Path

from conway import OUT as OFFGRID
from freeplace import FORMS, outline, tiles_nothing
from heesch import classify

OUT = Path(__file__).resolve().parent / "results" / "settled.json"
BUDGETS = (30, 300)  # freeplace.py's, short of its longest


def settle(job: tuple[str, int, list[int]]) -> list[tuple[str, int, int, str]]:
    tiling, n, indices = job
    data = json.loads((FORMS / f"forms-{tiling}.json").read_text())
    offgrid = {tuple(x[:3]) for x in json.loads(OFFGRID.read_text())["offGrid"]}
    out = []
    for i in indices:
        form = data["forms"][str(n)][i]
        if form["hole"]:
            kind = "hole"
        elif (tiling, n, i) in offgrid:
            kind = "offgrid"
        elif (on_grid := classify(data["grid"], form)["class"]) != "nontiler":
            kind = on_grid
        else:
            kind = "nothing" if tiles_nothing(outline(data["grid"], form["orientations"][0]), budgets=BUDGETS) else "open"
        out.append((tiling, n, i, kind))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("n", type=int, nargs="+")
    ap.add_argument("--jobs", type=int, default=4)
    args = ap.parse_args()
    t0 = time.time()
    jobs = []
    for path in sorted(FORMS.glob("forms-*.json")):
        forms = json.loads(path.read_text())["forms"]
        for n in args.n:
            count = len(forms[str(n)])
            jobs += [(path.stem[len("forms-") :], n, list(range(a, min(a + 10, count)))) for a in range(0, count, 10)]
    with Pool(args.jobs) as pool:
        done = [x for part in pool.imap_unordered(settle, jobs) for x in part]
    counts = {str(n): dict(sorted(Counter(x[3] for x in done if x[1] == n).items())) for n in args.n}
    still = sorted([t, n, i] for t, n, i, kind in done if kind == "open")
    OUT.write_text(json.dumps({"counts": counts, "open": still}).replace("], [", "],\n[") + "\n")
    print(f"{counts} in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
