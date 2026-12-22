"""Write Rep-tiles' Heesch levels, apps/reptiles/src/heesch.json: for each
level its shape and every copy of it in its hole-free coronas, ring by ring,
each copy as its grid cells (orbit, i, j) in the canonical frame of
apps/reptiles/src/polyforms (research/README.md, "Coordinates are
canonical").

Each shape is first proved to tile nothing wherever its copies lie, not only on
its grid (freeplace.py): some non-tilers of a grid do tile off it, though no
polyhex does.

The coronas are re-solved here, not read from a past run, so the file always
matches heesch.py as it is. Needs ../polyforms/results/forms-<tiling>.json:

    sh research/polyforms/export-all.sh …   # or export-polyforms.mts per tiling
    research/.venv/bin/python research/heesch/export-levels.py
"""

from __future__ import annotations

import json
from pathlib import Path

from freeplace import GRIDBOUND, outline, tiles_nothing
from heesch import FORMS, Shape, corona_sets, has_corona, heesch

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "apps" / "reptiles" / "src" / "heesch.json"

# (level key, tiling, n, form index, Heesch number, the shape's name) — by
# Heesch number, each number's easiest first as measured. Indices are the
# canonical ones.
LEVELS = [
    ("heesch2omino", "square", 9, 46, 2, "nonomino"),
    ("heesch2kite", "deltoidal", 7, 55, 2, "heptakite"),
    ("heesch2fan", "fannedhexdual", 5, 2, 2, "fanned pentaform"),
    ("heesch2drafter", "kisrhombille", 7, 50, 2, "heptadrafter"),
    ("heesch2rhomb", "rhombille", 7, 46, 2, "heptarhomb"),
    ("heesch2hex", "hexagon", 6, 28, 2, "hexahex"),
    ("heesch2penta", "trirhombitrihexdual", 5, 50, 2, "pentaform"),
    ("heesch2nona", "fannedhexdual", 9, 97, 2, "nonaform"),
    ("heesch2hept", "hexagon", 7, 203, 2, "heptahex"),
    ("heesch3fan", "fannedhexdual", 8, 31, 3, "fanned octiform"),
    ("heesch3nona", "fannedhexdual", 9, 1684, 3, "nonaform"),
    ("heesch3hex", "hexagon", 7, 255, 3, "heptahex"),
    ("heesch4fan", "fannedhexdual", 6, 4, 4, "fanned hexiform"),
]


def main() -> None:
    out = []
    for key, tiling, n, index, h, name in LEVELS:
        data = json.loads((FORMS / f"forms-{tiling}.json").read_text())
        form = data["forms"][str(n)][index]
        shape = Shape(data["grid"], form["orientations"])
        proved = tiling in GRIDBOUND or tiles_nothing(outline(data["grid"], form["orientations"][0]))
        assert proved, f"{key}: not proved to tile nothing off its grid"
        hh, _ = heesch(shape, h + 1, hole_free=False)
        assert hh == h, f"{key}: H_h is {hh}, not {h}"
        coronas = has_corona(shape, h, True, corona_sets(shape, h))
        assert coronas is not None, f"{key}: no hole-free {h}-corona"
        rings = [[sorted(list(c) for c in shape.cells(tuple(p))) for p in sorted(ring)] for ring in coronas]
        out.append({"key": key, "name": name, "tiling": tiling, "n": n, "index": index, "heesch": h, "rings": rings})
        print(f"{key}: {tiling} n={n} #{index}, H={h}, rings {[len(r) for r in rings]}")
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"→ {OUT.relative_to(HERE.parent.parent)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
