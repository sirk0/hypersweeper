"""Draw a polyform's coronas, as heesch.py found them, to SVG.

    research/.venv/bin/python research/draw.py <tiling> <n> <index> [out.svg]

Each copy is drawn as the outline of its cells, filled by its corona: the
shape itself darkest, each corona lighter. Cells are drawn faint underneath,
so the grid shows.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FORMS = HERE.parent / "polyforms" / "results"
FILLS = ["#2f3e46", "#d1603d", "#e0b13a", "#4fa36b", "#3d7dd1", "#9b5de5", "#f15bb5", "#00bbf9"]


def main() -> None:
    tiling, n, index = sys.argv[1], sys.argv[2], int(sys.argv[3])
    out = Path(sys.argv[4]) if len(sys.argv) > 4 else HERE / "results" / f"corona-{tiling}-{n}-{index}.svg"
    grid = json.loads((FORMS / f"forms-{tiling}.json").read_text())["grid"]
    run = json.loads((HERE / "results" / f"heesch-{tiling}-{n}.json").read_text())
    rec = next(r for r in run["forms"] if r["index"] == index)
    forms = json.loads((FORMS / f"forms-{tiling}.json").read_text())["forms"][n]
    orients = forms[index]["orientations"]
    u, v = grid["u"], grid["v"]

    def poly(cell):
        o, i, j = cell
        return [(x + i * u[0] + j * v[0], y + i * u[1] + j * v[1]) for x, y in grid["polygons"][o]]

    copies = []  # (level, [polygons])
    for level, ps in enumerate(rec.get("coronas") or [[[0, 0, 0]]]):
        for k, di, dj in ps:
            copies.append((level, [poly((o, i + di, j + dj)) for o, i, j in orients[k]]))
    pts = [p for _, polys in copies for pg in polys for p in pg]
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    s = 640 / max(x1 - x0, y1 - y0)
    pad = 12
    w, h = (x1 - x0) * s + 2 * pad, (y1 - y0) * s + 2 * pad

    def pt(p):
        return f"{pad + (p[0] - x0) * s:.1f},{pad + (y1 - p[1]) * s:.1f}"

    def outline(polys):
        # the copy's boundary: its cells' edges that no other cell of it shares
        edges = {}
        for pg in polys:
            for a, b in zip(pg, pg[1:] + pg[:1]):
                ka = (round(a[0], 6), round(a[1], 6))
                kb = (round(b[0], 6), round(b[1], 6))
                key = tuple(sorted([ka, kb]))
                edges[key] = edges.get(key, 0) + 1
        return [k for k, c in edges.items() if c == 1]

    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.0f}" height="{h:.0f}">', '<rect width="100%" height="100%" fill="#fbf8f1"/>']
    for level, polys in copies:
        fill = FILLS[level % len(FILLS)]
        for pg in polys:
            parts.append(f'<polygon points="{" ".join(pt(p) for p in pg)}" fill="{fill}" fill-opacity="0.85" stroke="{fill}" stroke-width="0.6"/>')
    for _, polys in copies:
        for a, b in outline(polys):
            parts.append(f'<line x1="{pt(a).split(",")[0]}" y1="{pt(a).split(",")[1]}" x2="{pt(b).split(",")[0]}" y2="{pt(b).split(",")[1]}" stroke="#1b1b1b" stroke-width="2" stroke-linecap="round"/>')
    parts.append("</svg>")
    out.write_text("\n".join(parts))
    print(out)


if __name__ == "__main__":
    main()
