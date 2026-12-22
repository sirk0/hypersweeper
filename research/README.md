# Research

Open problems about tilings, attacked with the games' exact geometry and a SAT
solver. Nothing here ships in a game. One folder per direction, each with a
`HANDOFF.md`: the question, what has been tried and found, how to rerun it, and
what to try next. Start there.

| Direction | Question | Status | Handoff |
|---|---|---|---|
| [`colouring/`](colouring/) | Why do the hat's and the Spectre's windows need four colours? | Done: every hat tiling needs exactly four. The smallest patch that does has 11 hats | [HANDOFF](colouring/HANDOFF.md) |
| [`polyforms/`](polyforms/) | How many polyforms are there on each Laves and 2-isohedral grid? | Counts to n = 6 on all 28 grids. OEIS matched where it has the sequence | [HANDOFF](polyforms/HANDOFF.md) |
| [`heesch/`](heesch/) | Which polyforms on those grids tile, and what are the Heesch numbers of those that don't? | Swept to n = 7, to n = 10 on one grid. A hexiform with Heesch number 4. No candidate aperiodic tile. At least 1,886 shapes that do not tile on their grid tile off it | [HANDOFF](heesch/HANDOFF.md) |
| [`reptiles/`](reptiles/) | Gardner's open rep-tile cases: is the staircase hexomino rep-k² for k = 19–22, and F for k = 18, 22? | F: no, for every k ≡ 2 (mod 4), by a counting proof. Staircase: open, needs long runs | [HANDOFF](reptiles/HANDOFF.md) |

## Layout and rules

- **Reusable code lives in the game, tested.**
  - The polyform library is in `apps/reptiles/src/polyforms/`, with unit tests in
    `apps/reptiles/tests/unit/polyforms.test.ts`:
    - `grid.ts`: a tiling as an exact cell graph;
    - `enumerate.ts`: fixed and free polyforms;
    - `lattice.ts`: (orbit, i, j) coordinates, neighbours and holes.
  - It builds on Rep-tiles' exact geometry. It moves into `@tiling/geometry`
    with that geometry once a second game needs it.
  - The scripts here only import from it. They never change it.
- **The solvers live here.** They are Python with
  [python-sat](https://pysathq.github.io/), so the games never need them.
  - `heesch/heesch.py` computes Heesch numbers and runs the periodic tiling
    test.
  - `heesch/freeplace.py` proves that a shape tiles nothing wherever its
    copies lie, not only on its grid. It needs no SAT solver.
  - `heesch/conway.py` finds shapes that do tile off their grid, and builds
    the tiling to check it.
  - `reptiles/reptile.py` searches for rep-tiles by exact cover, after a
    counting test that can rule a case out at once.
  - `colouring/smallest.py` finds the fewest tiles that need four colours.
  - Their tests use small cases only and run in CI's `research` job (about 15
    seconds). `make lint` covers them too.
- **Coordinates are canonical.**
  - A cell is (orbit, i, j). The lattice basis, the orbit numbers and the
    origin of each orbit depend only on the tiling, not on the window it was
    built in.
  - Every orientation and every form is exported in one sorted normal form.
    So a form's index and cells mean the same thing in every run.
  - The first sweeps had a window-dependent frame: a re-export for larger n
    renumbered the orbits under results already written. The unit test
    "gives a cell the same coordinates whatever window it was built in" pins
    the fix.
- **Results:** each direction's `results/` keeps the summaries and solutions,
  which are small. Per-run files are regenerated and gitignored: the exported
  polyforms (`forms-*.json`, tens of MB) and each Heesch run's JSON. So are
  `logs/`.

## Setup

TypeScript scripts run with vite-node from `apps/reptiles`, so the workspace
packages resolve:

```sh
npm ci                                   # at the repo root
cd apps/reptiles
npx vite-node ../../research/<direction>/<script>.mts <args>
```

Python:

```sh
uv venv research/.venv --python 3.13
uv pip install --python research/.venv/bin/python -r research/requirements.txt
research/.venv/bin/python -m pytest research      # the solvers' tests, ~15 s
```

## Where to run what

- Validation, sweeps to n = 7 and small searches take seconds to minutes. A
  cloud session is fine.
- Long runs belong on a machine that stays up, such as a laptop under
  `caffeinate -i`: Heesch sweeps past n = 8, and the open rep-tile cases
  (hours to days each).
  - A cloud container can restart and kill background jobs. This has
    happened twice.
  - A Heesch sweep writes one file per tiling and size, so a stopped sweep is
    rerun only for what is missing.
  - A rep-tile search is one SAT call and cannot resume.
