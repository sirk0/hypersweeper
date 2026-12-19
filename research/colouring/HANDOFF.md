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
    a **4-critical patch of 14 hats** with 27 adjacencies. It contains one
    mirrored hat and no odd wheel.
  - Saved as `results/critical-hat.json` and drawn with a 4-colouring in
    `results/critical-hat.svg`.
- **The hat's metatiles** (220 odd wheels) and **the Socolar–Taylor tile** (61)
  have odd wheels. The Mystic patch has none.
- Every hat tiling that contains the 14-hat patch therefore needs four colours.
  - If every hat tiling contains every patch the substitution makes (local
    isomorphism, which holds for the substitution's hull), then every hat
    tiling does.
  - A 4-colouring of the hat tiling is known: Tatham's blog, and "Growth Forms
    of Tilings", arXiv 2508.19928.
  - No published lower bound was found. The result may well be folklore, but
    this patch is a small, checkable certificate.

## How it was checked

`verify-critical.mts` shares no code with the search:

- adjacency is recomputed from the raw outlines, as a shared boundary of
  positive length, in floats (not from `patchMarks.ts`'s matching);
- a plain exhaustive 3-colouring search, with no heuristics, finds none;
- minimality: with any one tile removed, the rest is 3-colourable.

## Run

```sh
cd apps/reptiles
npx vite-node ../../research/colouring/oddwheel.mts hat spectre tile11 turtle hatmetatiles socolartaylor mystic
npx vite-node ../../research/colouring/critical.mts hat            # seconds → results/critical-hat.json
npx vite-node ../../research/colouring/verify-critical.mts hat     # seconds → results/critical-hat.svg
```

## Next

- **A Rep-tiles level** (planned): the 14-hat patch as a board coloured in
  four. Or a "colour it in three" puzzle that cannot be done, as a teaching
  level.
- Look for a smaller 4-critical patch:
  - grow balls from other centres (every hat of the patch, and mirrored hats);
  - try both sides of the turtle, and Tile(a, b) for other a, b — the Spectre
    family is the degenerate case.
- The turtle has no odd wheel either, so it may have a critical patch of its
  own. Run `critical.mts turtle`.
- If none of this is in the literature, write it up as a note.
