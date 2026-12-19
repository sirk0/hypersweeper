#!/bin/sh
# Export polyforms of sizes $@ on every Laves and 2-isohedral tiling.
cd "$(dirname "$0")/../apps/reptiles" || exit 1
for key in $(python3 -c 'import json;print(" ".join(json.load(open("../../research/results/polyform-counts.json"))))'); do
  npx vite-node ../../research/export-polyforms.mts "$key" "$@" > /dev/null 2>&1 && echo "$key ok" || echo "$key FAILED"
done
