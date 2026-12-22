# Heesch numbers and which polyforms tile — handoff

## Question

The *Heesch number* of a shape that does not tile is the most rings of copies
(coronas) that can surround it with no gaps and no overlaps. The record is 6
(Bašić, 2021). Which shapes have high Heesch numbers is wide open. A shape that
passes every corona test and still tiles no periodic pattern would be a
candidate aperiodic monotile.

Kaplan ("Heesch numbers of unmarked polyforms", 2021) computed them for
polyominoes, polyhexes, polyiamonds, polykites and others. **Here: every
polyform to n = 7 on the 8 Laves and 20 2-isohedral grids, most of which no one
has swept, and the fanned hexagonal dual to n = 10.**

## Method — `heesch.py`

It reads `../polyforms/results/forms-<tiling>.json`: the grid as
(orbit, i, j) cells, and every free form with all its orientations. Each form
without a hole goes through `classify`:

1. **Periodic test:** does the form exactly cover a torus (the plane modulo a
   sublattice of the tiling's lattice, in Hermite normal form) with ≤ 4 copies
   per period? This is solved with SAT. If yes, the form tiles: "tiler".
2. **Coronas 1–3:** Kaplan's formula F_n, clause for clause.
   - The variables are the placements in his sets T_k and the cells they
     cover.
   - The halo is the cells sharing at least a corner with a copy.
   - Each k-corona copy touches a (k−1)-corona copy and no earlier one.
   - If a corona is UNSAT, the form provably does not tile: "nontiler", with
     its Heesch number.
3. **Periodic test with ≤ 8 copies**, then coronas up to the cap (6), then the
   periodic test with ≤ 12. A form that gets through all of it is
   "unresolved".

There are two Heesch numbers:
- H_h allows holes in the outer corona.
- H_c does not. Every packing found is searched for enclosed holes, and each
  hole is cut off by a clause, as Kaplan does, until a hole-free packing or
  UNSAT.

Inner coronas are hole-free by construction, so H_c is H_h or H_h − 1. The
solver is CaDiCaL 1.5.3 (python-sat).

## Validation

These match every row of Kaplan's tables in range, H_c and H_h exactly:

| Shapes | Sizes |
|---|---|
| polyominoes | 7, 8, 9 |
| polyhexes | 6, 7 |
| polyiamonds | 7, 9 |

`test_heesch.py` pins a fast subset in CI (about ten seconds):
- the full tallies of the 7-iamonds, the 6-hexes and the fanned hexagonal
  dual's hexiforms;
- a 7-omino whose 1-corona must hold a hole (H_c = 0, H_h = 1), and two
  polyhexes;
- the Heesch-4 shape's coronas, checked from the cells: no overlap, no hole.

Its inputs are small slices of the exported forms in `fixtures/`
(`make_fixtures.py` recuts them).

## Results

All 28 Laves and 2-isohedral grids were swept at n = 3–7, and the fanned
hexagonal dual to n = 10: 150 runs over 31 tilings, regular grids included.
`results/heesch-summary.json` has every run's counts, each non-tiler with
H_h ≥ 2 with its cells and coronas (`notable`), and the large-period tilers
(`largePeriod`).

- **No shape is unresolved.** Every polyform here either tiles periodically or
  provably does not tile.
- **A hexiform with H_c = H_h = 4.** This is hexiform #4 at n = 6 on the fanned
  hexagonal dual (`fannedhexdual`), cells
  `[[0,0,0],[1,0,0],[2,0,0],[3,0,0],[4,0,0],[6,0,0]]`.
  - Its coronas are concentric rings of 6, 12, 18 and 24 copies, 61 copies in
    all: `results/corona-fannedhexdual-6-4.png`.
  - A 5-corona is UNSAT under CaDiCaL, Glucose and MiniSat alike.
  - The 4-corona was checked directly from its cells (`test_heesch.py`): no
    overlap, no hole.
  - For scale: in Kaplan's tables, H_c = 3 first appears among polyominoes at
    n = 17, and H_c = 4 among polyhexes at n = 11.
- **Heesch number 3** (H_c = H_h = 3 unless noted):

  | Grid | n | Index | Coronas |
  |---|---|---|---|
  | fanned hexagonal dual | 5 | 20 | 5, 13, 23 |
  | fanned hexagonal dual | 8 | 31 | 6, 12, 18 |
  | fanned hexagonal dual | 9 | 1684 | 6, 12, 18 |
  | hexagons | 7 | 255 | 6, 13, 19 — Kaplan's |
  | hexagons | 7 | 249 | H_c = 2, H_h = 3 — Kaplan's |
  | `studdedtridual` | 5 | 56 | H_c = 2, H_h = 3 |

  Nothing above 2 on the fanned hexagonal dual at n = 7 or 10.
- **Large-period tilers.** A few shapes pass all six coronas and are then found
  to tile. Each needs exactly 12 copies per period: the periodic test tries
  every period in ascending order, and none with fewer copies tiles.
  - `cairo` n = 7 #290 and #756;
  - `deltoidal` n = 6 #28 (a hexakite);
  - `kisrhombille` n = 7 #16 and #53;
  - `rhombille` n = 7 #30;
  - `tetrakis` n = 7 #21.

  Polyforms whose every tiling needs many copies per period are studied in
  their own right (the *isohedral number*), so these may deserve a look.
- **Caveat:** these are Heesch numbers *on the grid*, Kaplan's convention for
  polyforms. Copies are placed only where they are unions of grid cells. The
  same goes for "nontiler": some of them do tile off the grid (next section).

## Off the grid — `freeplace.py`

It proves that a shape tiles nothing *wherever its copies lie*. A gap of less
than 180° between copies can only be filled by a copy with a corner there and
an edge along the gap's first side, so there are finitely many ways to go on.
The search fills gap after gap. A pair of copies that always dies out is
banned from then on, and the shape is proved once one copy alone dies out. The
file's docstring has the argument, and the guard on its floating point.

- **Two grid non-tilers tile.** `kisrhombille` n = 5 #11 and n = 7 #52 are plain
  quadrilaterals, and every quadrilateral tiles the plane. Check a shape here
  before saying that it tiles nothing.
- **Proved to tile nothing, anywhere:** all thirteen shapes in
  `export-levels.py`, the Heesch-4 hexiform among them. The three polyhexes
  need no search: every tiling by a polyhex is on the grid (the docstring says
  why). Run on them anyway, it proves the hexahex and heptahex #203, and
  hasn't finished on heptahex #255.
- **Not settled:** `fannedhexdual` n = 5 #20 (H = 3 on its grid) outruns the
  search with 20,000 steps a pair. "Not proved" does not mean that it tiles.
- This settles tiling only. A shape's *Heesch number* off the grid may still be
  higher than on it.
- `test_freeplace.py` pins four of the levels, the two quadrilaterals and two
  tilers that must never be "proved".

## Run

```sh
# export the polyforms first (../polyforms), then:
research/.venv/bin/python research/heesch/heesch.py fannedhexdual 6            # → results/heesch-fannedhexdual-6.json
research/.venv/bin/python research/heesch/heesch.py fannedhexdual 6 --only 6   # one form
JOBS=8 sh research/heesch/run-all.sh 3 4 5 6 7                                 # every Laves and 2-isohedral grid
research/.venv/bin/python research/heesch/freeplace.py fannedhexdual 6 4        # does it tile off the grid?
research/.venv/bin/python research/heesch/summarize.py                         # → results/heesch-summary.json
research/.venv/bin/python research/heesch/draw.py fannedhexdual 6 <index>      # → results/corona-…svg
```

Times:
- a whole grid at n ≤ 7 takes seconds to a few minutes;
- the regular grids at n = 9 take 15–20 minutes each (square, triangle);
- the fanned hexagonal dual at n = 10 takes about 2 minutes.

## Tried, and dead ends

- **Slow `adjacent_to`.** Made translation-invariant, worked out once per
  orientation: about 6× faster.
- **Tilers that need 6+ copies per period were slow** in a single periodic
  test at a large bound. Fixed by a staged pipeline: cheap periodic test,
  then cheap coronas, then the larger periodic bounds.
- **A false H_c = 0 for the 7-iamond**, from a skewed lattice basis. Fixed
  (`../polyforms/HANDOFF.md`).
- **Results from a moving frame.** Fixed, and every run here redone
  (`../polyforms/HANDOFF.md`).
- **The 2024 literature** (Springer chapters on Heesch numbers of polyforms) is
  paywalled and was not read.

## Next

1. **Heesch numbers off the grid**, for the Heesch-4 shape first.
   `freeplace.py` proves that it tiles nothing anywhere, but its Heesch number
   among all rigid motions can still be higher than 4. Also settle
   `fannedhexdual` n = 5 #20: proved, it is one more level with three rings.
2. **Push the fanned hexagonal dual and the most promising grids to n = 11–14**
   on a laptop (`JOBS` = cores). The record hunt is H ≥ 7. Compare with
   Kaplan's tables for where high H appears on the classic grids: H_c = 3
   first appears among polyominoes at n = 17, and H_c = 4 among polyhexes at
   n = 11.
3. **Other grids:** the 2-uniform tilings themselves, the star tilings, the
   bonds. `buildGrid` takes any `templateWindow` key.
4. **Game levels.**
   - *Rep-tiles: done.* Thirteen levels form the Heesch family, in the
     Non-periodic group: nine of Heesch number 2, three of 3 and the H = 4
     fanned hexiform with all four of its rings (61 tiles). `LEVELS` in
     `export-levels.py` lists them.

     Each board is the shape and its coronas. The player fills it with
     copies of the shape.
     - `export-levels.py` re-solves the coronas and writes
       `apps/reptiles/src/heesch.json` (a few minutes). It needs the local
       `../polyforms/results/forms-*.json`.
     - It first proves that each shape tiles nothing anywhere
       (`freeplace.py`), then its number again: the next corona is UNSAT.
     - It writes each ring's copies as (orbit, i, j) cells.
     - `apps/reptiles/src/heesch.ts` turns them into exact polygons.
     - `apps/reptiles/tests/unit/heesch.test.ts` checks every copy and ring.

     To add a level, add a row to `LEVELS` in the script, re-run it, then run
     `npm run levels` and `ONLY=missing npm run difficulty` in
     `apps/reptiles`.
   - *Hypersweeper* (copies as cells): still planned.
