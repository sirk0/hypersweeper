# Colouring the aperiodic tilings — handoff

## Question

Rep-tiles colours each aperiodic window properly: no two tiles of one colour
share an edge. `apps/reptiles/src/aperiodicColourings.json` uses four colours on
the Spectre's, the hat family's and the Socolar–Taylor tile's windows, and a
unit test shows by exhaustive search that three cannot be enough. **Why?** And
does every hat tiling need four?

## Results

- **Tile(1,1) and the Spectre** need four colours for a trivial reason. 49 of
  the 559 tiles in the patch have an *odd wheel*: their neighbours contain an
  odd cycle, so the tile and that cycle need four colours on their own.
- **The hat and the turtle** have no odd wheel anywhere in 1156 tiles. The
  reason is less local.
  - `critical.mts` grows a ball of hats until it is not 3-colourable: radius
    2, 17 tiles.
  - It then deletes tiles while the patch stays not 3-colourable. That leaves
    14 hats: none can go, but it is not the smallest such set.
  - `smallest.py` finds the smallest: **11 hats** with 20 adjacencies, one of
    them mirrored, and no odd wheel. No set of 10 or fewer tiles of the
    1156-tile patch needs four colours.
  - Saved as `results/critical-hat.json` and drawn with a 4-colouring in
    `results/critical-hat.svg`.
  - The turtle's patch has the same adjacencies, tile for tile, so all of this
    holds for it too.
- **The hat's metatiles** (220 odd wheels) and **the Socolar–Taylor tile** (61)
  have odd wheels. The Mystic patch has none.
- **Every hat tiling needs exactly four colours.** So does every tiling by
  Tile(a, b) with a, b > 0 and a ≠ b.
  - *At least four.* The 1156-tile patch is one H supertile. Smith, Myers,
    Kaplan and Goodman-Strauss (arXiv 2303.10798) prove that the tiles of any
    hat tiling group into metatiles, those into supertiles, and so on at every
    level, and every supertile holds an H of the level below. So every hat
    tiling contains this H supertile, or its mirror image, and the 11 hats in it.
  - This does not need every patch to occur in every tiling. The same paper
    leaves that open (its conclusion: there may be tilings with fault lines).
    An earlier version of this file assumed it.
  - *At most four.* The tiles are discs, so any finite patch is a planar map
    and has a 4-colouring (the four colour theorem). By compactness (de Bruijn
    and Erdős) so has the whole tiling. Tatham's blog gives an explicit way.
  - The four colours in "Growth Forms of Tilings" (arXiv 2508.19928) are not
    such a colouring: they mark which metatile a hat belongs to, and hats of
    one colour touch. An earlier version of this file cited it as one.
  - *Other a and b:* all these tilings are combinatorially equivalent (same
    paper, section 6).
  - No published lower bound was found. The result may well be folklore, but
    this patch is a small, checkable certificate.

### Why radius 4 is enough

`smallest.py --radius 4 --below 11` looks at the ball of 4 steps round every
tile. Take a smallest set S that needs four colours, with 10 tiles or fewer.
In S every tile has at least 3 neighbours, and removing one tile never
disconnects it (else 3-colourings of the parts would fit together). Suppose
some tile of S were 5 steps from another, within S. Counting by distance from
the first: 1 tile, then at least 3, then at least 2 at distance 2 and 2 at
distance 3, and the far tile with its 3 neighbours, all at distance 4 or more:
12 tiles. So S lies in the ball of radius 4 round any of its tiles.

## How it was checked

`verify-critical.mts` shares no code with the search:

- adjacency is recomputed from the raw outlines, as a shared boundary of
  positive length, in floats (not from `patchMarks.ts`'s matching);
- a plain exhaustive 3-colouring search, with no heuristics, finds none;
- minimality: with any one tile removed, the rest is 3-colourable.

`test_smallest.py` checks the committed patch again from its file, by trying
all 3¹¹ colourings, in CI.

## Run

```sh
cd apps/reptiles
npx vite-node ../../research/colouring/oddwheel.mts hat spectre tile11 turtle hatmetatiles socolartaylor mystic
npx vite-node ../../research/colouring/critical.mts hat            # seconds: a minimal set (overwrites critical-hat.json)
npx vite-node ../../research/colouring/adjacency.mts hat           # seconds → results/adjacency-hat.json
(cd ../../research && .venv/bin/python colouring/smallest.py hat --radius 2)             # seconds → results/critical-hat.json
(cd ../../research && .venv/bin/python colouring/smallest.py hat --radius 4 --below 11)  # under a minute: nothing smaller
npx vite-node ../../research/colouring/verify-critical.mts hat     # seconds → results/critical-hat.svg
```

## Next

- **A Rep-tiles level** (planned): the 11-hat patch as a board coloured in
  four. Or a "colour it in three" puzzle that cannot be done, as a teaching
  level.
- If none of this is in the literature, write it up as a note.
