#!/bin/sh
# Heesch numbers on every exported Laves and 2-isohedral grid for sizes $@,
# $JOBS at a time (default 3). Run ../polyforms/export-all.sh first.
cd "$(dirname "$0")" || exit 1
mkdir -p logs
for key in $(python3 -c 'import json;print(" ".join(json.load(open("../polyforms/results/polyform-counts.json"))))'); do
  for n in "$@"; do echo "$key $n"; done
done | xargs -P "${JOBS:-3}" -L 1 sh -c '../.venv/bin/python heesch.py "$0" "$1" > "logs/$0-$1.log" 2>&1; tail -n 1 "logs/$0-$1.log"'
