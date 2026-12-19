"""Fold results/heesch-*.json into results/heesch-summary.json: the counts per
tiling and size, and every shape with H_h >= 2 or unresolved, coronas and all
(the full files are large and not committed; heesch.py regenerates them)."""

import glob
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
summary: dict = {}
for p in sorted(glob.glob(str(HERE / "results" / "heesch-*-*.json"))):
    r = json.loads(Path(p).read_text())
    notable = [f for f in r["forms"] if f["class"] == "unresolved" or f.get("Hh", 0) >= 2]
    summary.setdefault(r["tiling"], {})[str(r["n"])] = {"counts": r["summary"], "notable": notable}
for t in summary:
    summary[t] = dict(sorted(summary[t].items(), key=lambda kv: int(kv[0])))
(HERE / "results" / "heesch-summary.json").write_text(json.dumps(summary, indent=1))
print(f"{sum(len(v) for v in summary.values())} runs over {len(summary)} tilings")
