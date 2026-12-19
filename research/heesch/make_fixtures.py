"""Cut the test fixtures out of ../polyforms/results/forms-<tiling>.json: the
grid and only the polyforms test_heesch.py classifies, so the tests need no
TypeScript export first. Re-run after a change to the exporter:

    ../.venv/bin/python make_fixtures.py
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
FORMS = HERE.parent / "polyforms" / "results"

# (tiling, n, form indices or None for all of them)
CASES = [
    ("triangle", 7, None),
    ("hexagon", 6, None),
    ("square", 7, [1, 43, 104]),
    ("hexagon", 7, [180, 295]),
    ("fannedhexdual", 6, None),
]

if __name__ == "__main__":
    for tiling, n, only in CASES:
        data = json.loads((FORMS / f"forms-{tiling}.json").read_text())
        forms = data["forms"][str(n)]
        keep = {str(i): f for i, f in enumerate(forms) if only is None or i in only}
        out = HERE / "fixtures" / f"{tiling}-{n}.json"
        out.write_text(json.dumps({"grid": data["grid"], "total": len(forms), "forms": keep}, separators=(",", ":")))
        print(out.name, len(keep), "forms", out.stat().st_size // 1024, "KB")
