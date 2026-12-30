# Shared configuration (`data/*.json`) — single source of truth

Two front-ends read this config: the Python/pygame game and the
TypeScript/Three.js app in `apps/hypersweeper/`. To keep them from drifting, the *pure-data
leaves* live in repo-root JSON that **both** read — so a value is never written
twice.

- `data/catalog.json` — `SURFACE_SPECS`, the regular `TilingSpec` rows,
  `DIFFICULTIES`, `SOLO_LABELS`, and the menu taxonomy/labels (including
  `menu.solidGroups`, the solid pages), and `tilingNotations`, the
  2-uniform tilings' vertex-type symbols the web menu shows under their
  labels, and their 2-isohedral duals' (the same with a Laves V in front),
  from `ArchTiling.notation` in `tilings.py`. `catalog.py`
  loads these via `boards/_data.py`; the *derivations* stay in code.
- `data/presets.json` — the difficulty presets for the **ported** modes
  (the flat regular ones — square/triangle/trigrid/hex/hexhex/hextriangle —
  the solids, the regular-tiling surface wraps, every Archimedean/Laves
  tiling × surface, the aperiodic tilings — penrose/kitedart/ammannbeenker/spectre/hat/turtle/hatmetatiles —
  and the spirals — phyllotaxis/klaassen/pentaspiral5/6/7/brickrings), as
  `{mode: {builder, mineArg, args}}`. The Archimedean/Laves rows carry the
  tiling key as their first arg. The args are positional for the *Python*
  builder, mine count included; `mineArg` — written by
  `scripts/export_data.py` from the builder's signature — says which arg that
  is, because the TypeScript builders take no mine count and
  `apps/hypersweeper/src/modes/presets.ts` splits it out. `presets.py` loads every row into `_PRESETS`
  via `_JSON_BUILDERS`; `_PRESETS` starts empty and holds only any
  still-unported one-offs. The Archimedean rows are generated from the
  compact `ARCH_PRESETS` table by `scripts/export_data.py`, so that table
  is their authoring source.
- `data/conformance.json` — board statistics (cell/mine/euler/boundary/…)
  per ported mode × difficulty, the TypeScript conformance oracle. Its
  `seeds` block repeats the aperiodic substitution modes (penrose,
  kitedart, ammannbeenker, spectre, hat, turtle, hatmetatiles) at fixed game seeds, where one preset is a family of boards
  rather than a single one — see "The aperiodic boards" in
  [`geometry.md`](geometry.md).
- `data/windows.json` — which windows onto those aperiodic patches a
  board may be dealt from, measured with the reference solver so that every
  one of them plays like the window the mine count was fitted on. Read by
  `presets.window_for` / `windowFor`. Like `data/difficulty.json` it is
  **measured**, not exported: `scripts/difficulty/windows.py` writes it, it
  costs solver time no CI job should spend, and `data-sync` therefore does
  not regenerate it.
- `data/sizes.json` — the sizes a custom board can have in the TypeScript app,
  and the presets' cell counts. Also measured: `scripts/difficulty/sizes.py`
  writes it with `resize.py`'s own search. Re-run it with `--only <mode>` for a
  new board or a preset whose window moved; `custom.test.ts` fails until then.

- `data/distortion.json` — the wrapped boards whose cells their surface draws
  too far out of shape, per difficulty, with what was measured (cell shape
  against the flat tiling's own and against a regular polygon, edge stretch,
  bend, folded cells). Measured,
  not exported: `scripts/difficulty/distortion.py` writes it in a few seconds
  and `data-sync` does not re-run it, so re-run it by hand after changing a
  wrapped preset window or adding a wrapped tiling. The TypeScript app reads it
  (`apps/hypersweeper/src/modes/distortion.ts`) to mark the menu row and to keep the board
  out of the random pools at that difficulty.

`scripts/export_data.py` and `scripts/export_conformance.py` regenerate
the rest from the Python side; the CI `data-sync` job re-runs them and fails
on any diff. `make web-prepare` copies `data/` into the pygbag stage so
the Python web build finds it at runtime.

A **mode** is the string `build_board` takes. For a periodic tiling it is
`surface.prefix + tiling.key` (e.g. `torustrihex`); `catalog.mode_for`
is the only place that convention lives. Solids/aperiodic/shaped modes
are one-offs listed directly in the `SOLID_GROUP_MEMBERS` /
`APERIODIC_MODES` / `SPIRAL_MODES` tuples (and `SHAPED_MODES`, which maps a regular tiling
key to the shaped flat boards cut from it) with labels in `SOLO_LABELS`.


## UI chrome (`data/ui/screens.json`)

UI-screen chrome (header slots, menu structure, difficulty rows, themes, smiley
faces) is declared once in **`data/ui/screens.json`** at the repo root and read
by both front-ends, so the pygame and TypeScript UIs can be kept in sync from a
single source rather than hand-matched. `apps/hypersweeper/src/config/screens.ts` gives the TS app
compile-time types over it. The same shared-`data/` approach covers the board
catalog and presets above.

Shared does not mean identical. `apps/hypersweeper/src/modes/catalog.ts` is a faithful port of
`minesweeper/boards/catalog.py` over `data/catalog.json` — and where the two
menus deliberately differ (the promoted regular tilings, the shaped-board
family's own label, the home page's random pools), the difference is *derived*
in that file's "web menu" section rather than pushed into the shared JSON. So
`data/catalog.json` keeps describing the pygame menu, its exporter still
round-trips (`tests/test_data_sync.py`), and `apps/hypersweeper/tests/unit/catalog.test.ts` pins
the port while `apps/hypersweeper/tests/unit/menu.test.ts` pins the web shape.


## The conformance oracle, and the one rule it cannot see

Both front-ends build their boards from the **same** `data/*.json`, and a
conformance oracle (`data/conformance.json`) asserts the two implementations
produce identical boards.

That oracle is **combinatorial** — cell, edge and vertex counts, Euler
characteristic, boundary components — which is everything the two ports can
disagree about *structurally* and nothing they can disagree about
*positionally*. The counts are of the *board*: a drawing that covers it twice
(the projective plane's sphere) is divided by its sheets, and a patch of its
cover (the closed hyperbolic surfaces) is counted off `Board.quotient`, each
cell's corners as the surface's own ids (`mesh_loops` / `meshLoops`). One rule moves points without changing any of those counts:
`straightVertices` / `straightenPositions` put a vertex the tiling runs
*through* (a neighbour's corner sitting inside a tile's edge) back onto the
chord its line has become, so a three-brick basket-weave block is drawn as one
flat patch rather than three strips each cutting its own chord. The oracle is
blind to it, so `scripts/export_straighten_fixture.py` dumps the rules and the
resulting geometry into `apps/hypersweeper/tests/unit/straighten.fixture.json` and
`apps/hypersweeper/tests/unit/straighten.test.ts` compares the TypeScript port against them coordinate by
coordinate. Regenerate the fixture whenever the rule or a basket-weave preset
changes. See "Recipe: add an isogonal (non-edge-to-edge) tiling" in
[`board-recipes.md`](board-recipes.md) for why the rule skips unbroken lines
and rim vertices.

