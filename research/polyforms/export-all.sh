#!/bin/sh
# Export polyforms of sizes $@ on every Laves and 2-isohedral tiling, for
# ../heesch: polyforms/results/forms-<tiling>.json.
cd "$(dirname "$0")/../../apps/reptiles" || exit 1
for key in $(python3 -c 'import json;print(" ".join(json.load(open("../../research/polyforms/results/polyform-counts.json"))))'); do
  npx vite-node ../../research/polyforms/export-polyforms.mts "$key" "$@" > /dev/null 2>&1 && echo "$key ok" || echo "$key FAILED"
done
