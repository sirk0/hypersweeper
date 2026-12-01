# Rep-tiles launch posts

Drafts for Reddit and a few other communities, written to be pasted as is.
Every fact in them is the game's own (the App Store listing in
`../ios/AppStore/` is the source for the numbers). The game is free on every
platform, with no ads or in-app purchases, and its source is public under the
MIT licence.

Links used throughout:

- Web, no install: <https://tiling-games.pages.dev/rep-tiles/>
- The Spectre, straight to the level: <https://tiling-games.pages.dev/rep-tiles/?level=spectre>
- The Spectre with its matching rule: <https://tiling-games.pages.dev/rep-tiles/?level=spectre.rules>
- Tile(1,1): <https://tiling-games.pages.dev/rep-tiles/?level=tile11>
- App Store (iPhone and iPad), free: <https://apps.apple.com/us/app/rep-tiles-puzzle/id6838100108>
- Source (MIT): <https://github.com/sirk0/hypersweeper>. The repo is named for the first game in it,
  Hypersweeper (minesweeper on flat, hyperbolic and 3D boards). Rep-tiles is
  `apps/reptiles/`, and the geometry both games share is `packages/geometry/`.
  Link the repo root and name the folder; a deep link into `tree/master/…`
  breaks the day a file moves.

## The media

Everything is rendered from the game by the scripts that make the App Store
assets, so the posts and the store page show the same thing. The App Store
files are git-ignored; re-render them with the commands below.

| Asset                                                                                                      | Where it comes from                                                     | Use it for                                                                                   |
| ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Spectre clip, desktop** 1920×1080, ~30 s, sound, drawn mouse pointer                                     | `LEVEL=spectre DEVICES=desktop npm run store-videos`                    | The lead video for r/tiling, r/puzzlegames, r/IndieGaming, r/WebGames                        |
| **Spectre clip, desktop, whole board** (from empty, longer)                                                | `LEVEL=spectre DEVICES=desktop FULL=1 npm run store-videos`             | r/tiling and r/geometry, where people want to watch it fill                                  |
| **Spectre clip, iPhone** 886×1920                                                                          | `LEVEL=spectre DEVICES=iphone-6.9 npm run store-videos`                 | r/iosgaming; a portrait clip for Mastodon/Bluesky                                            |
| **Tile(1,1) app preview**, iPhone / iPad / Duo                                                             | `npm run store-videos` (the default level)                              | Already the store's app preview: r/iosgaming, r/iPadGaming                                   |
| **Product page banner** 3840×1646, the Spectre substitution grown four times                               | `DEVICES=header npm run store-screenshots`                              | The opening image of r/mathpics and r/tiling galleries; Show HN's og image is the site's own |
| **Store screenshots** 01-penrose, 02-hat, 03-ammann-beenker-colours, 04-jigsaw, 05-cairo-lines, 06-tilings | `DEVICES=iphone-6.9 npm run store-screenshots`                          | The r/iosgaming gallery; images 2–6 of every other gallery                                   |
| **Spectre stills** (part laid, finished, matching rule, the tiling's page)                                 | the screenshot script with the Spectre scenes (see the note at the end) | Gallery image 1 everywhere the Spectre leads                                                 |

Reddit takes one video _or_ a gallery (up to 20 images) per post, not both.
Where a post below says "video", put the gallery's best two images in the
first comment instead.

## Order and timing

One community a day, never two the same day (Reddit's spam filter reads
cross-posts of the same link as spam, and mods talk). Post in the morning US
Eastern, Tuesday to Thursday. Stay in the comments for the first two hours —
that is what keeps a post up. Read each sidebar first: the rules below are the
usual ones, not checked against this week's sidebar.

1. **r/tiling** — the friendliest audience, small but exactly right. Gets the
   most technical post; its comments will tell you what the others will ask.
2. **r/geometry**
3. **r/puzzlegames** (and r/puzzlevideogames a few days later, reworded)
4. **r/WebGames** — the web build with no sign-up is exactly what it wants
5. **r/iosgaming** — check the dev-post flair / self-promotion day
6. **r/mathpics** — an image post, the link in a comment
7. **r/IndieGaming** / **r/indiegames** — the video, short title
8. **Show HN** (not Reddit) — a weekday morning US Pacific

---

## r/tiling

**Title:** I made a puzzle game out of 141 tilings — here's the Spectre, which
you cover with copies of itself and never have to flip

**Post type:** video (Spectre, desktop, whole board), then gallery in the first
comment: Spectre with its matching rule, the banner, the hat, Penrose rhombi.

**Body:**

> I've been building a drag-and-drop tiling puzzle, Rep-tiles. You get a region
> cut out of a tiling and a tray of tiles, and you cover the region exactly.
> Any exact cover wins, not just the one the board was cut from — which on the
> Spectre is the whole difficulty: nearly two in three of the places a Spectre
> fits are wrong a few tiles later, and you find out by being boxed into a corner and taking
> tiles back off.
>
> A few things this sub might care about:
>
> - **The Spectre is played as a chiral tile.** There's no flip button on its
>   levels, only rotation in 30° steps, because the Spectre tiles without its
>   mirror image. Its straight-edged parent, Tile(1,1), is there too.
> - **Coordinates are exact.** Every vertex is a cyclotomic integer, not a
>   float, so tiles meet exactly and "does this fit" is never a rounding
>   question.
> - **Matching rules are read off the substitution.** For the aperiodic tiles
>   (Spectre, hat, turtle, Tile(1,1), Ammann–Beenker…) the game grows a patch,
>   records which edges ever meet which, and draws the finest edge rule that
>   patch obeys. On the Spectre that comes out as one kind of arrow; on
>   Ammann–Beenker it comes out as Ammann's own arrows.
> - **141 tilings in all**: regular, uniform and 2-uniform, star polygons,
>   Laves, the pentagonal tilings, girih, brick bonds, spirals, rep-tiles like
>   the sphinx and the chair, and the aperiodic ones. Each is cut into several
>   boards, plain or with matching rules, colourings, or jigsaw edges.
>
> It's free and runs in the browser with no sign-up:
> https://tiling-games.pages.dev/rep-tiles/?level=spectre (there's a free
> iPhone/iPad app too, no ads).
>
> It's open source (MIT): https://github.com/sirk0/hypersweeper — the game is `apps/reptiles/`,
> the tilings themselves are `packages/geometry/`, and the rule-reading is
> `apps/reptiles/src/patchMarks.ts`. The same geometry also runs a
> minesweeper on hyperbolic and 3D boards in the same repo.
>
> I'd love to know which tilings are missing. If there's one you'd want to
> play, tell me.

## r/geometry

**Title:** Covering a region with Spectre tiles is a lot harder than it looks
— a puzzle game I built on exact geometry

**Post type:** gallery: Spectre part laid, Spectre finished, Cairo pentagons
with lines (05), the 2-uniform jigsaw (04), the Tilings catalog (06).

**Body:**

> Rep-tiles is a tiling puzzle: a region cut from a tiling, a tray of tiles,
> cover it exactly. Any exact cover counts, so six triangles where the
> board had a hexagon are fine — and you can also lay tiles into a corner the
> board can't be finished from, and have to back out.
>
> Image 1 is the Spectre, the 2023 chiral aperiodic monotile: it only rotates,
> never flips. The rest are some of the other 140 tilings — Cairo pentagons
> with a line rule (each line has to carry on across the edge), a 2-uniform
> tiling cut as a jigsaw, and the catalog.
>
> Under the hood every vertex is an exact cyclotomic integer, so adjacency is
> exact, and difficulty is measured by a simulated player that counts how many
> tiles fit somewhere that turns out wrong. The Spectre and the hat come out
> at the top for exactly that reason.
>
> Free to play in the browser: https://tiling-games.pages.dev/rep-tiles/
> Source (MIT), if you want to see how the exact geometry works: https://github.com/sirk0/hypersweeper

## r/puzzlegames

**Title:** Rep-tiles: cover the shape exactly, from hexagons to tiles that
never repeat

**Post type:** video (Spectre, desktop, ~30 s cut).

**Body:**

> I made a tiling puzzle: drag tiles from a tray onto an outlined board until
> it's covered with no gaps. Turn and flip the tray to make pieces fit. Any
> exact cover wins, so it's less "find the one answer" and more "don't paint
> yourself into a corner".
>
> - More than 3,400 levels across 141 tilings, from triangles and hexagons to
>   Penrose tiles, the hat and the Spectre (in the video)
> - Matching rules, colourings and jigsaw edges turn an easy board into a real
>   puzzle
> - Difficulty is measured, not guessed: Easy / Medium / Hard deal a random
>   level from that band
> - A hint that works out the exact next move, including "take this tile off"
> - Three stars a level, half-finished boards saved, light and dark themes
>
> Plays in the browser with no sign-up: https://tiling-games.pages.dev/rep-tiles/
> iPhone/iPad: https://apps.apple.com/us/app/rep-tiles-puzzle/id6838100108
> (free, no ads, no in-app purchases, no tracking, works offline)
> Open source: https://github.com/sirk0/hypersweeper
>
> Feedback welcome, especially on where the difficulty jumps too fast.

**r/puzzlevideogames, a few days later:** same body, title _"I built a
puzzle game where any exact cover wins — and the Spectre tile makes that
surprisingly hard"_, gallery instead of video.

## r/WebGames

**Title:** Rep-tiles — drag-and-drop tiling puzzle, 3,400+ levels, no sign-up

**Post type:** link post to <https://tiling-games.pages.dev/rep-tiles/> (the
sub wants the game link as the post). Then a comment:

> Dev here. Drag tiles from the tray to cover the board exactly; R / Shift+R
> rotate, F flips, X removes. It's free, works offline once loaded, and is
> open source (https://github.com/sirk0/hypersweeper). If you want the hardest-looking one
> first: https://tiling-games.pages.dev/rep-tiles/?level=spectre

## r/iosgaming

**Title:** [Dev] Rep-tiles — a free tiling puzzle with 3,400+ levels, no ads,
no IAP

**Post type:** video (the Tile(1,1) app preview, iPhone), then the six store
screenshots in a comment. Use the sub's dev flair.

**Body:**

> Rep-tiles is a drag-and-drop tessellation puzzle: cover the outlined shape
> exactly with the tiles in the tray. It starts with triangles and hexagons
> and goes all the way to tilings that never repeat — Penrose, the hat, the
> Spectre.
>
> - Free, with no ads, no in-app purchases, no account, no tracking
> - Open source (MIT): https://github.com/sirk0/hypersweeper
> - Works offline; stars and best times sync between iPhone and iPad through
>   iCloud
> - Haptics as tiles land, three sound themes, light and dark
> - Hints that work out the exact next move
>
> https://apps.apple.com/us/app/rep-tiles-puzzle/id6838100108
>
> Happy to answer anything.

## r/mathpics

**Title:** A finished board of Spectre tiles, the chiral aperiodic monotile,
from a puzzle game I made

**Post type:** gallery: Spectre finished, the banner (the substitution grown
four times), Spectre with its matching rule.

**First comment:**

> The banner is 4,401 Spectres from four rounds of the substitution; the
> board is a window of 33 of them, and the puzzle is to cover it exactly
> with copies of the tile, rotating but never flipping. The arrows in image 3
> are the edge rule the game reads off the substitution patch. Free to play
> here: https://tiling-games.pages.dev/rep-tiles/?level=spectre, and the
> source is at https://github.com/sirk0/hypersweeper.

## r/IndieGaming / r/indiegames

**Title:** My tiling puzzle game, with one of the strangest tiles in maths:
the Spectre, which only ever tiles the plane without repeating

**Post type:** video (Spectre, desktop, ~30 s). Short body:

> Rep-tiles — cover the board exactly, 141 tilings, 3,400+ levels. Free and
> open source. Web: https://tiling-games.pages.dev/rep-tiles/ · iOS:
> https://apps.apple.com/us/app/rep-tiles-puzzle/id6838100108 · Source:
> https://github.com/sirk0/hypersweeper

## Show HN (Hacker News)

**Title:** Show HN: Rep-tiles – an open-source tiling puzzle with exact
cyclotomic geometry

**URL:** https://tiling-games.pages.dev/rep-tiles/

**Text (first comment):**

> Rep-tiles is a drag-and-drop puzzle: cover a region cut from a tiling,
> exactly, with the tiles in a tray. Any exact cover wins.
>
> Some things that were fun to build:
>
> - All coordinates are cyclotomic integers (sums of roots of unity with
>   integer coefficients), so tiles meet exactly and vertex identity never
>   depends on rounding. That's what lets the Spectre, the hat and Penrose
>   tilings snap like squares do.
> - Matching rules for aperiodic tiles aren't hand-drawn: the game grows a
>   patch by substitution, classes edges by which ones ever meet, and draws
>   the finest rule that patch obeys. On Ammann–Beenker it comes out as
>   Ammann's own arrows.
> - Difficulty is measured by a simulated player that counts how much
>   rotating a board needs and how many placements fit but lead nowhere.
> - The store screenshots and app-preview videos are rendered frame by frame
>   on a fake clock with an OfflineAudioContext for the sound, so they're
>   deterministic.
>
> TypeScript with an SVG board, no framework; it works offline as a PWA, and
> there's a free iOS build via Capacitor. No ads, no tracking, no account.
>
> Source, MIT: https://github.com/sirk0/hypersweeper. The repo is named for the first
> game in it, Hypersweeper (minesweeper on hyperbolic and 3D boards), and
> both games share one geometry package. Try the Spectre:
> https://tiling-games.pages.dev/rep-tiles/?level=spectre

## Other places worth posting

- **Mathstodon (mathstodon.xyz)** and **Bluesky** — where the tiling people
  are. Post the portrait Spectre clip with the r/mathpics text. Craig Kaplan
  and Chaim Goodman-Strauss (two of the Spectre's discoverers) post there;
  credit the paper, _A chiral aperiodic monotile_ (Smith, Myers, Kaplan,
  Goodman-Strauss), rather than tag them asking for attention.
- **The Aperiodical** (aperiodical.com) — takes reader submissions and runs
  the Carnival of Mathematics; a short "a puzzle game on 141 tilings" note
  fits.
- **r/math** — only in a "what are you working on" thread or with mod
  approval; it removes self-promotion.
- **r/gamedev** — Screenshot Saturday thread, or a write-up of the
  deterministic video pipeline; not a launch post.
- **r/iPadGaming**. Not r/AppHookup: it is for paid apps on sale, and a game
  that is always free does not qualify.
- **r/opensource**, **r/coolgithubprojects**, **r/typescript** (its
  showcase rules), **r/webdev** (Showoff Saturday): the code is the post
  there. Lead with the exact geometry and the deterministic video renderer,
  and link the repo first and the game second.
- **TouchArcade forums** (iPhone and iPad games), and **Product Hunt** once the
  others have produced a few comments to quote.
- **Infinite Einstein Tiles** (a Steam game on the hat) has an audience that
  will like this; mention the difference — 141 tilings, the Spectre, any
  exact cover — if anyone brings it up, rather than posting in its spaces.

## Rendering the Spectre stills

The store screenshot script has a fixed list of nine scenes, none of them the
Spectre. For these posts the stills were rendered with a throwaway copy of
`scripts/make-store-screenshots.mts` whose `SCENES` were

```ts
{ name: "spectre-start", query: "level=spectre", laid: 0.3 },
{ name: "spectre-half", query: "level=spectre", laid: 0.6 },
{ name: "spectre-done", query: "level=spectre", laid: 1 },
{ name: "tile11-half", query: "level=tile11", laid: 0.6 },
{ name: "spectre-rules", query: "level=spectre.rules", laid: 0.5 },
{ name: "spectre-tiling", query: "tiling=spectre" },
```

plus a `desktop` device, 1280×800 at 2x with no `native`. The App Store takes
ten screenshots and the listing uses nine, so a `10-spectre` scene
(`level=spectre`, `laid: 0.6`) in the real script would put the Spectre on
the store page as well.
