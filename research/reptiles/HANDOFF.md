# Open rep-tile cases — handoff

## Question

A polyomino is *rep-k²* if k² copies of it tile the polyomino scaled by k.
Gardner asked about three hexominoes. Shimizu, Kobayashi, Uehara et al.
("Solving Rep-tile by Computers", arXiv 2110.05184, 2021) settled them up to
k = 25, except for the cases below, where every solver they tried timed out
(clingo after 12 hours, NaPS after 2 days):

| Shape | Cells (row, column) | Open k | Known yes | Known no |
|---|---|---|---|---|
| staircase `stair` | (0,0) (1,0) (1,1) (2,0) (2,1) (2,2) | 19, 20, 21, 22 | 11, 12, 13, 23, 24, 25 | 2–10, 14–18 |
| `F` | (0,0) (0,2) (1,0) (1,1) (1,2) (1,3) | 18, 22 | 8, 9, 12, 13, 15–17, 19–21, 23–25 | 2–7, 10, 11, 14 |
| `J` | (0,0) (1,0) (2,0) (2,1) (2,2) (1,2) | none | | |

The paper's 2024 journal version (Springer) may have settled some of these.
It is paywalled and we have not read it. **Check it before running anything
for days.**

## The solver

`reptile.py` sets up an exact cover:
- one variable per placement of the shape (any of its 8 orientations, any
  translation) inside the scaled region;
- exactly one placement on every cell, as a sequential-counter encoding;
- solved with CaDiCaL 1.5.3 through python-sat.

A solution is expanded into single copies and checked (k² pieces, each a copy,
together the region) before it is written to `results/reptile-<shape>-<k>.txt`
as a grid of piece numbers.

`--blocks m` also offers every rectangle that ≤ m copies tile as one piece:
- The staircase pairs into a 3 × 4 rectangle. Known staircase rep-tilings are
  largely made of these.
- A block is real copies, so a solution through blocks is a genuine rep-tiling,
  and it is expanded and checked like any other.
- Blocks make "yes" easier to find but cannot help prove "no".

## Results

Every settled case tried agrees with the paper:

| Case | Time here |
|---|---|
| J, k ≤ 7 | seconds |
| F, k ≤ 9 (8 and 9 yes) | seconds |
| stair, k ≤ 13 (11, 12, 13 yes) | seconds each |
| stair 14 (no) | 5.4 s |
| stair 11 with `--blocks 2` | 1.9 s |
| stair 13 with `--blocks 2` | 7.2 s |

Solutions committed: `results/reptile-{J-6,F-8,F-9,stair-11,stair-12,stair-13}.txt`.
`test_reptile.py` re-checks each one from its file alone.

**The open cases: no answer yet.**
- `stair 19`, `stair 20`, `F 18`, `stair 19 --blocks 2` and `F 18 --blocks 2`
  were started in a cloud session.
- After 10–40 minutes the container restarted and killed them, twice, so
  nothing was learnt beyond "not quick".
- The paper's solvers needed more than 12 hours to 2 days, so plan for days.

## Run

```sh
research/.venv/bin/python research/reptiles/reptile.py stair 11 12 13       # validation, seconds
research/.venv/bin/python research/reptiles/reptile.py stair 13 --blocks 2

# the open cases, one process per case, on a machine that stays up:
cd research/reptiles && mkdir -p logs
for c in "stair 19" "stair 20" "stair 21" "stair 22" "F 18" "F 22"; do
  caffeinate -i ../.venv/bin/python reptile.py $c > "logs/$(echo $c | tr ' ' -).log" 2>&1 &
  caffeinate -i ../.venv/bin/python reptile.py $c --blocks 2 > "logs/$(echo $c | tr ' ' -)-blocks.log" 2>&1 &
done
```

That is 12 processes. On a 10-core laptop, start with the blocks runs
(likelier to find a "yes") and stair 19, F 18. `caffeinate` is macOS; on Linux
use `nohup` under `systemd-inhibit`, or a machine that does not sleep.

## Game levels — `export-levels.py`

It solves eleven Rep-tiles boards and writes
`apps/reptiles/src/polyformLevels.json`, in a few seconds:
- eight rep-tiles (four polyominoes, J at k = 6 among them, and four
  polyiamonds), each at its least k;
- three packings: the Y-pentomino in 5 × 10 and a hexomino in 9 × 12, each
  the least rectangle it fills, and triangles of three hexagons in a triangle
  nine a side (Conway and Lagarias, "Tiling with polyominoes and combinatorial
  group theory", 1990).

Every smaller k, rectangle or triangle is shown to have no cover on the way.

## Next

1. **Read the 2024 version** of the paper, to see what is still open.
2. **Run the open cases for days**, blocks and plain side by side.
3. **Better encodings**, if plain CaDiCaL stalls:
   - Break the region's symmetry. The staircase scaled by k is symmetric under
     the mirror in its anti-diagonal, so a solution and its mirror are both
     searched.
   - Add the paper's own propagation: corners of the region force placements.
   - Try a native exact-cover solver (Knuth's DLX / dancing cells) or a
     different SAT solver (kissat), or split the region into strips and
     search them as cubes (cube-and-conquer).
   - Larger blocks (`--blocks 3`, `4`). With up to two copies the staircase
     tiles only the 3 × 4 rectangle; larger rectangles are untried.
4. **A "yes" is a result.**
   - Write up the tiling with its file, which `test_reptile.py` checks
     independently.
   - It is too big for a game level: 361+ tiles against 16–32 in Rep-tiles'
     rep-tile levels. A small known rep-tiling (F at k = 8) could
     be a level instead.
