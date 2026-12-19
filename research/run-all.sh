#!/bin/sh
# Heesch numbers on every exported new grid for sizes $@, three at a time.
cd "$(dirname "$0")" || exit 1
for key in $(python3 -c 'import json;print(" ".join(json.load(open("results/polyform-counts.json"))))'); do
  for n in "$@"; do echo "$key $n"; done
done | xargs -P "${JOBS:-3}" -L 1 sh -c '.venv/bin/python heesch.py "$0" "$1" > "logs/$0-$1.log" 2>&1; tail -n 1 "logs/$0-$1.log"'
