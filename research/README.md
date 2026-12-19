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

## Next

- Phase 3: Heesch numbers (coronas) and an isohedral/periodic classifier for
  each polyform, validated against Kaplan's published polyomino, polyiamond,
  polyhex and polykite tables, then run on the new grids.
- Phase 4: open rep-tile cases.

Long runs belong on a laptop: they are resumable batches that write results
here.
