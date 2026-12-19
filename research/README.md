# Research

Experiments on open problems about tilings, using the games' exact geometry
read-only. Nothing here is part of either game: it is not an npm workspace,
CI does not build it, and it only imports `apps/reptiles/src` and
`@tiling/geometry` (never the other way round).

Run every script from `apps/reptiles`, so the workspace packages resolve:

```sh
cd apps/reptiles
npx vite-node ../../research/<script>.mts <args>
```

Results are written to `research/results/`, relative to the scripts, so a job
runs the same in a cloud session or on a laptop.

## Phase 0: colouring the aperiodic tilings

`src/aperiodicColourings.json` says the Spectre's, the hat's family's and the
Socolar–Taylor tile's windows need four colours, and a unit test checks this
by exhaustive search. Why?

- `oddwheel.mts <key>…`: for each tile of the level's whole patch, is the graph
  of its neighbours non-bipartite (an odd wheel, which needs four colours on
  its own)?
  - **Tile(1,1) and the Spectre:** yes, 49 of 559 tiles. Some tiles have seven
    neighbours in an odd cycle, so four colours are forced trivially.
  - **The hat and the turtle:** no odd wheel anywhere in 1156 tiles.
  - The hat's metatiles and the Socolar–Taylor tile have odd wheels too.
- `critical.mts hat`: grows a ball of hats until it is not 3-colourable (radius
  2, 17 tiles), then deletes tiles while it stays so, giving a **4-critical
  patch of 14 hats** with 27 adjacencies. It contains one mirrored hat and no
  odd wheel. → `results/critical-hat.json`
- `verify-critical.mts hat` rechecks it independently:
  - adjacency recomputed from the raw outlines (a shared boundary of positive
    length), not from the matching code;
  - a plain exhaustive 3-colouring search with no heuristics;
  - minimality, by removing each tile in turn;
  - a drawing with a 4-colouring. → `results/critical-hat.svg`

So every hat tiling that contains this patch needs four colours (every hat
tiling, if they all contain every patch the substitution makes). We found no
published lower bound. A 4-colouring is known: see Tatham's blog and the
"Growth Forms of Tilings" survey, arXiv 2508.19928. The result may well be
folklore, but this is a small, checkable certificate.

## Phases 1–2: polyforms on any tiling

- `lib/grid.ts` turns a big exact window of a tiling into a cell graph:
  - which cells share an edge, and each cell's depth from the rim;
  - the translation lattice (`latticeOf`, exact);
  - each cell's translation orbit.

  It covers the square, triangle and hexagon tilings, and every uniform,
  2-uniform, Laves and 2-isohedral tiling Rep-tiles can build.
- `lib/polyforms.ts` grows polyforms a cell at a time.
  - Placements are kept up to the tiling's own translations, the *fixed*
    count.
  - They are then counted up to congruence with the exact `congruenceKey`, the
    *free* count.
- `enumerate.mts <tiling> <n>` checks itself against OEIS. All of these match,
  both fixed and free counts:

  | Tiling | Sequences | Checked to |
  |---|---|---|
  | `square` (polyominoes) | A000105 / A001168 | n = 7 |
  | `triangle` (polyiamonds) | A000577 / A001420 | n = 7 |
  | `hexagon` (polyhexes) | A000228 / A001207 | n = 8 |
  | `deltoidal` (polykites, the hat's family) | A057786 | n = 8 |

- `sweep.mts <n> [family…]` counts on every Laves and 2-isohedral tiling →
  `results/polyform-counts.json`.
  - The 2-isohedral grids appear not to have been enumerated before.
  - Their n = 1 count is 2: the two tile shapes.

Note that the free count here is congruence of the cell sets on that tiling.
Polyabolos and polydrafters are counted differently (by outline, and with
joins along unequal edges), so the `tetrakis` and `kisrhombille` counts are not
A006074 or A056842.

## Phase 3: Heesch numbers and which polyforms tile

Two halves, joined by a JSON file:

- **`export-polyforms.mts <tiling> <n>…`** writes `results/forms-<tiling>.json`
  (`lib/abstract.ts`):
  - every cell of the infinite tiling as (orbit, i, j), so translations are
    integer offsets and no window bounds anything;
  - each orbit's edge neighbours and corner neighbours (the halo);
  - every free polyform, with all its orientations on the grid and whether it
    has a hole (Euler characteristic).

  The lattice basis is Gauss-reduced first. A skewed basis made the hole test's
  box a sliver and invented holes; this was caught on the 7-iamond.
- **`heesch.py <tiling> <n>`** (in `.venv`, `pip install python-sat`) runs the
  following for each polyform without a hole:
  1. Periodic test: does it exactly cover a torus (the plane modulo a sublattice
     of the tiling's lattice) with ≤ 4 copies per period? If so, it tiles.
  2. Kaplan's SAT formula F_n ("Heesch numbers of unmarked polyforms", 2021),
     clause for clause, for n = 1, 2, 3. If a corona fails, the shape provably
     does not tile.
  3. Periodic test again with ≤ 8 copies, then coronas up to the cap (6), then
     periodic with ≤ 12. A shape that gets all the way through is
     "unresolved", which would make it a candidate aperiodic tile.

  H_h allows holes in the outer corona. H_c forbids them: each packing is
  searched for holes and every hole found is cut off by a clause, as Kaplan
  does, until a hole-free packing or UNSAT. The SAT solver is CaDiCaL.

**Validated against every row of Kaplan's tables in range**, H_c and H_h,
exactly:

| Shapes | Sizes |
|---|---|
| polyominoes | 7, 8, 9 |
| polyhexes | 6, 7 |
| polyiamonds | 7, 9 |

Then all 8 Laves and 20 2-isohedral tilings at n = 3–7, and the fanned
hexagonal dual to n = 10: a few minutes in all. `run-all.sh` and
`export-all.sh` drive the sweep. `summarize.py` folds the runs into
`results/heesch-summary.json` (counts, and every shape with H_h ≥ 2 with its
coronas). The full per-run files are regenerated, not committed.

### Results

- **No shape is unresolved.** Every polyform here either tiles periodically or
  provably does not tile.
- **A 6-cell polyform on the fanned hexagonal dual grid has H_c = H_h = 4.**
  That's `fannedhexdual`, the dual of the fanned hexagonal 2-uniform tiling,
  shape index 6 at n = 6.
  - Its coronas are concentric rings of 6, 12, 18 and 24 copies:
    `results/corona-fannedhexdual-6-6.png`.
  - A 5-corona is UNSAT under CaDiCaL, Glucose and MiniSat alike.
  - The 4-corona was checked directly against the definition: no overlap,
    every inner copy's halo covered, each copy touching the previous corona
    and none earlier, no hole.
  - For scale: the record is H = 6 (Bašić 2021). In Kaplan's tables, H_c = 3
    first appears among polyominoes at n = 17, and H_c = 4 among polyhexes at
    n = 11.
  - Its neighbours on the same grid: a 5-cell shape with H = 3, and H = 3
    again at n = 8 and 9. Nothing above 4 up to n = 10.
- Every other new grid reaches at most H = 2 by n = 7 (`studdedtridual`:
  H_h = 3 at n = 5).

Caveat: these are Heesch numbers *on the grid*, Kaplan's convention for
polyforms. Copies are placed only where they are unions of grid cells. A
shape's Heesch number among all rigid motions can only be the same or higher.

`draw.py <tiling> <n> <index>` draws a shape's coronas to SVG.

## Next

- Push the fanned hexagonal dual, and the other grids, to larger n on a laptop
  (`run-all.sh`, `JOBS=` sets the parallelism): the hunt for H ≥ 7.
- Phase 4: open rep-tile cases.

Long runs belong on a laptop: they are resumable batches that write results
here.
