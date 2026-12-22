# Polyforms on any tiling — handoff

## Question

How many n-cell polyforms are there on each of the 8 Laves and 20 2-isohedral
tilings? Most of these grids, the 2-isohedral ones especially, seem never to
have been enumerated. Enumeration is also the input to the Heesch sweep
(`../heesch`).

## The library

The library is `apps/reptiles/src/polyforms/`, tested by
`apps/reptiles/tests/unit/polyforms.test.ts` (a few seconds).

- **`grid.ts`, `buildGrid(key, size)`:** a big window of the tiling in exact
  ℤ[ζn] coordinates, as Rep-tiles builds them.
  - It covers the square, triangle and hexagon tilings, and every uniform,
    2-uniform, Laves (`lavesWindow` of the primal) and 2-isohedral tiling
    Rep-tiles can build.
  - It records which cells share an edge, each cell's depth from the rim, and
    the translation lattice: `latticeOf`, then Gauss-reduced, then put in a
    canonical basis.
  - It gives each cell's translation orbit, numbered by its exact residue.
- **`enumerate.ts`, `enumerate(grid, nMax)`:** grows polyforms one cell at a
  time.
  - Placements are kept up to the tiling's translations: the *fixed* count.
  - Then they are grouped by the exact `congruenceKey`: the *free* count. Each
    group is one free form, listed with every fixed placement of it, its
    orientations.
- **`lattice.ts`:**
  - `coordsOf` gives every cell as (orbit, i, j), checked exactly.
  - `abstractGrid` gives each orbit's edge and corner neighbours as offsets.
  - `eulerCharacteristic` is V − E + F, which is 1 exactly for a disc and so
    tells whether a form has a hole.

The free count is congruence of cell sets on that tiling. Polyabolos and
polydrafters are counted differently (by outline, with joins along unequal
edges), so the `tetrakis` and `kisrhombille` counts are not A006074 or
A056842.

## Results

Validated against OEIS, fixed and free, by `enumerate.mts`:

| Tiling | Sequences | Checked to |
|---|---|---|
| `square` (polyominoes) | A000105 / A001168 | n = 7 |
| `triangle` (polyiamonds) | A000577 / A001420 | n = 7 |
| `hexagon` (polyhexes) | A000228 / A001207 | n = 8 |
| `deltoidal` (polykites, the hat's grid) | A057786 | n = 8 |

`results/polyform-counts.json` (from `sweep.mts 6`) holds the free and fixed
counts to n = 6 on all 28 grids, and each grid's number of translation orbits.
A 2-isohedral grid's n = 1 count is 2: its two tiles.

`squaretrihexdual` and `squaretrihex2dual` are different tilings whose counts
agree only for small n. Their free counts match to n = 6 and their fixed counts
to n = 5. At n = 6 there are 680 fixed forms on the first and 681 on the
second, and at n = 7 there are 550 and 552 free ones. (An earlier version of
this file called the counts identical at every n.)

## Run

```sh
cd apps/reptiles
npx vite-node ../../research/polyforms/enumerate.mts hexagon 8            # vs OEIS
npx vite-node ../../research/polyforms/sweep.mts 6                        # → results/polyform-counts.json (minutes)
npx vite-node ../../research/polyforms/export-polyforms.mts fannedhexdual 5 6 7
sh ../../research/polyforms/export-all.sh 3 4 5 6 7                       # every Laves and 2-isohedral grid
```

`export-polyforms.mts` writes `results/forms-<tiling>.json` (gitignored, up to
tens of MB), which `../heesch` reads:
- the grid as (orbit, i, j) cells with each orbit's neighbours;
- for each n asked, every free form with all its orientations, and whether it
  has a hole.

Everything is in a canonical order: cells sorted, the least at i = j = 0,
orientations sorted, forms sorted by their first orientation. So a form's
index names the same shape however the file was made.

## Tried, and dead ends

- **A skewed lattice basis** (offsets like (−20, 1) on the triangle grid) made
  the hole test's box a sliver, which invented holes and gave the 7-iamond a
  false H_c = 0. Fixed by Gauss reduction in `grid.ts`.
- **A window-dependent frame.**
  - Orbit numbers, representative cells and the order of forms came from the
    window, which grows with n.
  - So re-exporting for larger n renumbered results already written: the
    fanned hexagonal dual's Heesch-4 form stopped being index 6 (it is #4
    in the canonical order).
  - Fixed: canonical basis, orbits numbered by residue, coordinates measured
    from the residue, canonical sort in the exporter. Everything was
    re-exported and the Heesch sweeps rerun.
- The window for n is `2.5n + 8` edges (`n + 4` on the regular grids), deep
  enough that no polyform reaches the rim. `enumerate` throws if one does.

## Next

- **Check OEIS** for each of the 28 count sequences. Submit the ones it lacks,
  starting with the 2-isohedral grids. Push the counts to n = 8 or 9 on a
  laptop first. Every fixed form of a size is held in memory at once, so
  memory may be the limit there.
- Faster enumeration if larger n is wanted: Redelmeier's algorithm on the
  abstract grid, instead of canonicalising every grown set.
