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

- **No shape is unresolved on its grid.** Every polyform here either tiles
  periodically by unions of grid cells, or provably has no such tiling.
  - That is not "does not tile". Of the 32,075 non-tilers to n = 7 on the 28
    grids, at least 1,886 do tile the plane, off the grid ("Off the grid",
    below).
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
  to tile. On the grid each needs exactly 12 copies per period: the periodic
  test tries every period in ascending order, and none with fewer copies tiles.
  The last column is how many kinds of position the copies have (orbits under
  the tiling's own symmetries) in the most symmetric 12-copy tiling the solver
  returned. It is an upper bound for the shape's *isohedral number*.

  | Shape | Orbits | Off the grid |
  |---|---|---|
  | `cairo` n = 7 #290, #756 | 3 | not found |
  | `deltoidal` n = 6 #28 (a hexakite) | 2 | not found |
  | `kisrhombille` n = 7 #16 | 2 | not found |
  | `kisrhombille` n = 7 #53 | 2 | tiles with 2 copies per period: a quadrilateral |
  | `rhombille` n = 7 #30 | 2 | tiles with 2 copies per period |
  | `tetrakis` n = 7 #21 | 6 | tiles with 2 copies per period |

  So these are less remarkable than 12 copies per period suggests. Copies per
  period is not the isohedral number: a tiling with every copy in the same kind
  of position can have up to 12 per period. An earlier version of this file
  ran the two together.
- **Caveat:** these are Heesch numbers *on the grid*, Kaplan's convention for
  polyforms. Copies are placed only where they are unions of grid cells. The
  same goes for "nontiler": many of them do tile off the grid (next section).

## Off the grid — `conway.py` and `freeplace.py`

**`conway.py` finds grid non-tilers that tile.** It looks for a tiling by
translations and half turns (Conway's criterion on the real outline, cut
anywhere, also inside a side). Each one found is then built, and no two copies
overlap and the density is 1. So a "yes" is a proof, up to the guarded floating
point. "Not found" is no answer.

- Of the 35,634 forms without a hole at n = 3–7 on the 28 grids, 3,846 tile this
  way, and **1,886 of those are non-tilers on their grid**.
  `results/offgrid-tilers.json` lists them.
- A second program, written separately in C++ with a cruder search, found
  3,836 forms. All of them are among these.
- 1,756 have H_h = 0 on the grid, 124 have 1, and six have 2: `kisrhombille`
  n = 5 #11 and n = 7 #52, `rhombille` n = 7 #44, `tetrakis` n = 7 #12, #20 and
  #35. Their Heesch number is infinite.
- The count is a lower bound: tilings with quarter turns, third turns or
  glides, and tilings with copies in several kinds of position, are not looked
  for.

**`freeplace.py` proves the opposite:** that a shape tiles nothing *wherever its
copies lie*. A gap of less than 180° between copies can only be filled by a copy with a corner there and
an edge along the gap's first side, so there are finitely many ways to go on.
The search fills gap after gap. A pair of copies that always dies out is
banned from then on, and the shape is proved once one copy alone dies out. The
file's docstring has the argument, and the guard on its floating point.

- Check a shape with both before saying that it tiles nothing.
- **Proved to tile nothing, anywhere:** all thirteen shapes in
  `export-levels.py`, the Heesch-4 hexiform among them. The three polyhexes
  need no search: every tiling by a polyhex is on the grid (the docstring says
  why). Run on them anyway, it proves the hexahex and heptahex #203, and
  hasn't finished on heptahex #255.
- **Also proved to tile nothing, anywhere,** in seconds each: `cairo` n = 7 #32
  and #239, `deltoidal` n = 7 #102 and #246, `dissectedtrunchex2dual` n = 7
  #319, #409 and #436, `dissectedtrunchexdual` n = 5 #16 and n = 7 #388,
  `floret` n = 5 #58, `rhombille` n = 7 #53, `trirhombitrihexdual` n = 5 #32.
- **Not settled**, of the shapes with H_h ≥ 2 to n = 7 on the 28 grids:
  `dissectedtrunchex2dual` n = 7 #317, `dissectedtrunchexdual` n = 7 #202 and
  `studdedtridual` n = 5 #56 (each tried with 1,000 steps a pair), and one more:
  `fannedhexdual` n = 5 #20 (H = 3 on its grid) outruns the search with 20,000
  steps a pair. "Not proved" does not mean that it tiles.
- **Every form to n = 5, on the 28 grids** (`settle.py`, `results/settled.json`):

  | n | Tile on the grid | Tile, only off it | Tile nothing | Open |
  |---|---|---|---|---|
  | 3 | 55 | 75 | 65 | 19 |
  | 4 | 163 | 139 | 338 | 16 |
  | 5 | 177 | 233 | 1,519 | 56 |

  At n = 3, more shapes tile only off their grid than on it. The open ones were
  tried with 300 steps a pair; many may tile in a way `conway.py` does not look
  for.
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
research/.venv/bin/python research/heesch/conway.py --jobs 4                    # …and does it? → results/offgrid-tilers.json (2 min)
research/.venv/bin/python research/heesch/settle.py 3 4 5 --jobs 4               # both, for every form → results/settled.json (5 min)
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
2. **Settle the rest off the grid.** `results/settled.json` lists 91 open forms
   to n = 5. Add the other kinds of tiling with one kind of position (quarter
   and third turns, glides) to `conway.py`, then raise the budget. For n = 6 and
   7, `settle.py` takes about a second a form: a few hours on four cores. What
   nothing settles is the interesting list.
3. **Push the fanned hexagonal dual and the most promising grids to n = 11–14**
   on a laptop (`JOBS` = cores). The record hunt is H ≥ 7. Compare with
   Kaplan's tables for where high H appears on the classic grids: H_c = 3
   first appears among polyominoes at n = 17, and H_c = 4 among polyhexes at
   n = 11.
4. **Other grids:** the 2-uniform tilings themselves, the star tilings, the
   bonds. `buildGrid` takes any `templateWindow` key.
5. **Game levels.**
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
   - *Hypersweeper* (copies as cells): done for one shape, `heeschpair`, a
     pair of hexagons with five bumps and four notches: 2, 3 and 4 full rings,
     24, 48 and 78 cells ("The Heesch board" in `docs/agents/geometry.md`). It
     came from a search over marked polyhexes of 1 to 5 hexagons. The one other
     find with more rings is a straight bar of four hexagons (five rings, 131
     cells), left out because its first rings are long.
