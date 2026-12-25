"""The difficulty convention, pinned.

Every board's easy/medium/hard should be about the size of the classic
Minesweeper board at that difficulty, and carry a mine count calibrated so it
plays at about the same win probability. The calibration itself is a
multi-hour simulation and does not belong in a sub-second suite -- what belongs
here is the part that *stays* true afterwards: the sizes, and the fact that the
list of boards which cannot meet the convention is short, known, and does not
quietly grow.

Sizes are read from ``data/conformance.json``, which the exporter regenerates
from the real builders, so this checks the shipped numbers rather than
rebuilding 480 boards.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from minesweeper.boards.core import DIFFICULTIES

DATA = Path(__file__).resolve().parent.parent / "data"
CLASSIC = {"easy": 81, "medium": 256, "hard": 480}
BAND = 0.15

# Boards whose cell count is not ours to choose. It is a property of the
# geometry rather than a preset someone forgot to tune, and it was checked by
# enumerating what the builder can actually produce near the target rather
# than assumed: a knob that steps over the target. The rep-tiles and fractals
# move by whole substitution steps (the carpet goes 64, 512, 4096); the polyhedra grow
# quadratically, so `cube_board` offers 54 then 96 around an 81 target and
# `tetrahedron_board` 64 then 100; `hextri_board` is 54 then 96.
#
# Anything else outside the band is a bug in the preset, not a new exception:
# add it here only after checking the builder genuinely cannot land closer.
# The rep-tiles and fractals move by whole substitution steps; `cube3d` moves by whole
# *layers*, which is the same thing said about a volume: its only knob is
# the side of the cube, so it offers 64 then 125 around an 81 target and 216
# then 343 around 256. Hard (512 against 480) lands in the band on its own;
# the mode is exempted whole because the reason is the geometry, not the row.
# The Heesch board has four rings and no more, 24, 48 and 78 cells at two, three
# and four: its tile cannot tile the plane, so there is no bigger one to deal.
COARSE_GEOMETRY = {"sphinx", "chair", "ltetromino", "ppentomino", "trapezoid",
                   "righttrapezoid", "halftrapezoid", "stretchedchair",
                   "rhombicl", "rightisosceles", "drafter", "ttetromino",
                   "fivetriangle", "carpet", "pentaflake", "gosper", "cube3d",
                   "heeschpair"}
# A closed hyperbolic surface's cell counts are fixed by its genus: the board
# grows only by changing its tiling, and the rungs are {7,3}, 6.6.7 and the
# Goldberg--Coxeter subdivisions -- 12(g - 1), 40(g - 1), then 54(g - 1),
# 124(g - 1) and 222(g - 1) cells. The genus-14 Hurwitz surface's smallest is
# 156, against an easy target of 81, and its rungs go 156, 520, 702; no row of
# it can land in the band. (Klein's quartic, the Bolza surface and most
# others do at all three, Macbeath's surface at easy and medium, Dyck's at medium and Bring's at
# medium and hard -- their other rows are in EXEMPT_ROWS.)
GENUS_BOUND = {"triplet"}
EXEMPT = COARSE_GEOMETRY | GENUS_BOUND

# Single rows where the size band loses to a bar that matters more. Keyed by
# (mode, difficulty) so exempting one board does not quietly exempt its other
# two difficulties.
EXEMPT_ROWS = {
    # Macbeath's surface (genus 7) steps 240 -> 324 -> 744 cells: 6.6.7, then
    # GC(2,0), then GC(3,0). 324 is 32% under hard's 480 and 744 is 55% over;
    # 324 keeps the view holding most of the surface at once, which is how the
    # board plays best (see `hurwitz.COVER_COPIES`), and its mines make it hard.
    ("macbeath", "hard"),
    # Dyck's surface (genus 3, 12 octagons) subdivides as 16n^2 - 4 cells:
    # 60, 140, 252, 396, 572 for GC(2,0) .. GC(6,0). Easy is GC(2,0), 26%
    # under 81, so all three rows are one tiling -- octagons among hexagons --
    # rather than opening on its 3.4.8.4 (92 cells, the one size that tiling
    # comes in). Hard is GC(5,0), 17.5% under 480, with 572 19% over; a
    # GC(n,m) that lands (GC(3,3), 428) needs a skewed subdivision. The smaller
    # keeps more of the surface in view, as Macbeath's hard does.
    ("dyck", "easy"),
    ("dyck", "hard"),
    # Bring's surface (genus 4, 24 pentagons of {5,4}) has nothing near 81:
    # {5,4} is 24 cells, 4.5.4.5 and 5.8.8 are 54, 4.4.4.5 is 114 (41% over),
    # and the square subdivisions start at 114 too. 114 leads into its
    # subdivided medium and hard, 264 and 474, both in the band.
    ("bring", "easy"),
    # The P surface (genus 3, 8 hexagons of {6,4}) subdivides as 12n^2 - 4:
    # 44, 104, 188, 296, 428. Its Wythoff tilings are 20 and 44, so easy is
    # GC(3,0), 28% over 81, with 44 the only other choice.
    ("schwarz", "easy"),
    # Kisrhombille packs 24 cells into a domain two tiles wide, so the
    # smallest strip of it with enough tiles around to *close* as one --
    # rather than crumple into a twisted lozenge, which three domains around
    # does -- is six domains: 144 cells, 120 once its rim's near-twins are
    # peeled. Reading as the surface outranks the size band
    # (`resize.MIN_RING`). The cylinder's half-domain tube peels to 72.
    ("mobiuskisrhombille", "easy"),
    # Tritrunctrihexagonal's strip is cut just below a row of dodecagons (the
    # one cut whose rim pins no near-twin by a corner), so a Mobius band of it
    # closes its seam only at whole domains plus a sliver, and the narrowest
    # that the immersion draws at its full width is five domains round: 170.
    ("mobiustritrunctrihex", "easy"),
    # The same arithmetic on a donut and a bottle, from the other bar: a tile
    # may not span more than a quarter of a direction that closes, or it is
    # drawn as a flat plate through the axis rather than a facet of a tube
    # (`resize.MAX_TILE_TURN`). Kisrhombille's tallest triangle is a third of
    # its domain, so the tube needs two domain rows, the ring needs four, and
    # 4x2 of a 24-cell domain is 192 cells with nothing smaller legal. Snub
    # hexagonal is the same story on an 18-cell domain: 4x2 is 144, and one
    # row across gave its widest tile 0.43 of the turn.
    ("toruskisrhombille", "easy"),
    ("kleinkisrhombille", "easy"),
    ("torussnubhex", "easy"),
    # Ten 2-uniform donuts are the same arithmetic on bigger domains. A
    # 2-uniform rectangle holds 16 to 42 cells, and in all but hexrings the
    # tallest tile is over a quarter of the domain's height, so the tube takes
    # two rows and the ring four domains: 4x2 of the domain is the smallest
    # legal window -- 128 to 336 cells, the counts beside each row. Hexrings'
    # tallest tile is 0.24 of its 36-cell domain, so it closes in one row
    # (4x1). Turning the domain a quarter turn (`_ArchTemplate.torus`) puts its
    # long side round the ring instead, four times over, and makes every one of
    # these bigger still; it is only elongated3, whose strip layout is already
    # turned, that it brings inside the band. Where the 4x2 window is also the
    # closest to 256, medium ships it too.
    ("torusstuddedtri", "easy"),            # 4x2 of 26 = 208
    ("torusstuddedtri2", "easy"),           # 4x2 of 42 = 336
    ("torusstuddedtri2", "medium"),         # ...and nothing smaller at all
    ("torustrirhombitrihex", "easy"),       # 4x2 of 22 = 176, turned
    ("torustritrunctrihex", "easy"),        # 4x2 of 32 = 256
    ("torusfannedhex", "easy"),             # 4x2 of 16 = 128
    ("torussnubelongated2", "easy"),        # 4x2 of 36 = 288
    ("torusdissectedtrunchex", "easy"),     # 4x2 of 30 = 240
    ("torusdissectedtrunchex2", "easy"),    # 4x2 of 30 = 240
    ("torushexrings", "easy"),              # 4x1 of 36 = 144
    ("torusdodecarhombitrihex", "easy"),    # 4x2 of 24 = 192
    # And once more from `resize.MIN_WRAP_DOMAINS`, on the tiling whose ring
    # knob counts *half*-domains. A Klein bottle glues the three-brick basket
    # weave's seam through a glide, so the odd ring counts the search can offer
    # step two halves -- one whole domain -- at a time, and four whole domains
    # round the ring is the fewest that reads as a loop rather than a crumpled
    # sheet. Nine halves of a 12-cell domain, two domains deep, is 108 cells,
    # and the next window down is two and a half domains round: what shipped
    # before, and what drew as gaps and slivers.
    ("kleinbasketweave3", "easy"),
    # A brick cube's only knob is the blocks per face side, and each block
    # holds a whole bond -- two bricks for the stacked bond and the basket
    # weave, three for the three-brick weave -- so the ladder is 6 * bricks *
    # n**2 and the two-brick bonds step 48 -> 108 -> 192 straight past an
    # 81-cell target. 108 is the closer of the two by a long way (48 is barely
    # half the target), and there is nothing in between: a face is square, so n
    # is one number rather than two, and half a block is not a block. The
    # three-brick weave needs no exemption -- its 18 n**2 ladder puts 72 inside
    # the band -- which is the whole difference between the rows.
    ("cubestackedbond", "easy"),   # 48 or 108
    ("cubebasketweave", "easy"),   # 48 or 108
    # The brick-rings cube steps the same 12 n**2 ladder for its own reason: a
    # face is n whole rings, 2 n**2 bricks, and a ring cannot be cut in half.
    ("cubebrickrings", "easy"),    # 48 or 108
    # The stepped bipyramid's terraces have to run all the way to a single
    # cube at each apex, or it is a slab rather than a diamond, and that fixes
    # `levels` to (base + 1) / 2 on an odd base. The solid then steps 38 -> 64
    # -> 102 cells, and 102 is the closest thing to 81 that is actually a
    # bipyramid.
    ("steppedbipyramid", "easy"),
    # The dodecahedron's tile is a pentagon fanned into 5 triangles from its
    # own centre, and its only size knob subdivides that fan further --
    # `frequency**2` per wedge, so the board steps 60 -> 240 -> 540 cells.
    # `frequency` cannot go below 1 (that is the plain fan itself, no
    # subdivision at all), so 60 is the closest an 81-cell target can be hit;
    # 240 and 540 both land inside the ordinary band against 256 and 480.
    ("dodecahedron", "easy"),
    # The Catalan solids, whose ladder is the same shape as the dodecahedron's
    # and much coarser: a solid of F faces cut `frequency` ways along each edge
    # is F * frequency**2 cells, so the rungs are F, 4F, 9F, 16F -- the second
    # is already four times the first. Against an easy target of 81 that leaves
    # a 12-face solid choosing between 48 and 108, a 24-face one between 24 and
    # 96, a 60-face one between 60 and 240, and a 120-face one between 120 and
    # 480. The rows below are the ones where neither rung lands within 25%; the
    # ones that miss only the inner band are counted against
    # NEAR_MISS_ALLOWANCE like every other near-miss.
    ("triakistetra", "easy"),      # 48 or 108
    ("rhombicdodeca", "easy"),     # 48 or 108
    ("disdyakisdodeca", "easy"),   # 48 or 192
    ("rhombictriaconta", "easy"),  # 30 or 120
    ("pentakisdodeca", "easy"),    # 60 or 240
    ("deltoidalhexeconta", "easy"),  # 60 or 240
    ("disdyakistriaconta", "easy"),  # 120 or 480
    ("disdyakistriaconta", "medium"),  # 120 or 480
    # ...and the triakis icosahedron's small rung is not merely small, it is
    # unplayable: at frequency 1 every one of its 60 triangles has an
    # indistinguishable twin (the two halves of a pyramid face share a closed
    # neighbourhood), exactly as the flat triakis tilings do, so the win rate
    # would be a coin flip per mine at any density. 240 is the first rung that
    # is a puzzle at all, and a board three times too big beats one that cannot
    # be played -- `resize` rules the small rung out on `metrics`, not on size.
    ("triakisicosa", "easy"),
    # The two chiral ones are coarser again, because a pentagon cannot be cut
    # into pentagons: the only subdivision fans each face into five
    # quadrilaterals first, so the very first step multiplies by five and the
    # ladder is 24 -> 120 -> 480 and 60 -> 300 -> 1200. Both of the pentagonal
    # icositetrahedron's small rows and both of the hexecontahedron's outer
    # ones are that step, not a preset left untuned.
    ("pentagonalicositetra", "easy"),    # 24 or 120
    ("pentagonalicositetra", "medium"),  # 120 or 480
    ("sphere", "easy"),                  # 60 or 300
    ("sphere", "hard"),                  # 300 or 1200
    # The cube group's Archimedean solids are cut the Catalan way, so their
    # ladders are (face count) * frequency**2 too -- 14, 56, 126, 224, 504 for
    # the cuboctahedron, 30, 120, 270, 480 for the truncated octahedron (each
    # hexagon three rhombi), 38, 152, 342, 608 for the snub cube. Every easy
    # row falls between two rungs, and the snub cube's 38-face step clears all
    # three targets: 152 or 342 against 256, 342 or 608 against 480, each the
    # nearer of the two and still beyond the outer band.
    ("cubocta", "easy"),                 # 56 or 126
    ("truncocta", "easy"),               # 30 or 120
    ("snubcube", "easy"),                # 38 or 152
    ("snubcube", "medium"),              # 152 or 342
    ("snubcube", "hard"),                # 342 or 608
    # The icosahedral three are cut the same way once their pentagons, hexagons
    # and decagons are fanned into triangles, which makes their ladders steeper
    # still. Below the first cut is the solid uncut, one cell per face
    # (frequency 0), so the ladders run 62, 110, 440; 62, 270, 1080; 92, 140,
    # 560, and a row between two rungs takes the nearer one in log terms. The
    # two 62-cell easy rows are inside the outer band and counted as near
    # misses; these are the rows beyond it.
    ("rhombicosidodecasplit", "medium"),  # 110 or 440
    ("truncicosidodecasplit", "hard"),   # 270 or 1080
    ("snubdodecsplit", "medium"),        # 140 or 560
    # The double torus pays for its genus twice over: it is two donuts, so its
    # window buys twice the cells a donut's does, and the merge has to stay
    # narrower than the donuts it merges (`resize.MAX_WAIST`) or the board
    # reads as one blob with two holes rather than two rings. Every easy row
    # here is one of those two costs, and both are the geometry rather than a
    # preset left untuned.
    #
    # Squares: eight cells is the floor on either direction of a closed square
    # lattice (`resize.MIN_WRAP_CELLS` -- measured on this board: 8x6 is 80
    # cells, bang on the target, with a join only 71% wide, and tops out at
    # 92.0% against a target win rate of 96.5%), and 8x8 twice over less the
    # block each donut gives up is 104.
    ("doubletorus", "easy"),             # 104, and 8 cells each way is the floor
    # Triangles and hexagons: no floor applies to either, and both have plenty
    # of windows in the easy band -- but every one of them has a join the full
    # width of a donut, because there are too few cells round the ring for the
    # cut to land anywhere but wide. The narrowest join a triangular merge can
    # have is at 24x6, which is 256 cells; a hexagonal one at 6x19, which is
    # 196. Reading as the surface outranks the size band, as it does for the
    # coarse-domain tilings above, and here the alternative is precisely the
    # blob MAX_WAIST exists to forbid.
    ("doubletorustri", "easy"),          # 256; nothing smaller keeps its waist
    ("doubletorushex", "easy"),          # 196; likewise
    # The trefoil knot is a donut drawn round a knot, and the knot is long: at
    # the fattest tube it can carry without its strands meeting
    # (`surfaces.TREFOIL_REACH`) it is still ~6 tube circumferences round. Two
    # floors then meet. Round the tube, the donut's own: a square board is the
    # donut's graph cell for cell, so `resize.MIN_WRAP_CELLS` (8) is measured
    # on it already, and a triangle may take no more than a quarter turn of
    # the tube (`resize._knot_tube_turn`, 4 rows). Along the knot, the faces
    # are flat chords and must not sag into another strand
    # (`surfaces._trefoil_sag`): even at the thinnest tube the search offers,
    # half the reach, that takes 16 slats or 32 triangles. So the smallest
    # boards are 16x8 = 128 squares and 32x4 = 128 triangles; the search took
    # 36x4 = 144 for the triangles, a slightly fatter tube buying much rounder
    # cells. Hexagons fit: 6x16 = 96, inside the outer band.
    ("trefoil", "easy"),                 # 128: 8 round the tube, 16 along
    ("trefoiltri", "easy"),              # 144; 128 is the floor
}

# Everything else is held to two bars rather than one. A single +-15% rule
# would be a lie: a tiling's window moves by whole domains (4 to 12 cells at a
# time), the polyhedra grow quadratically, and a wrapped board also has to keep
# its topology and its cell shape -- so a handful of boards genuinely cannot
# land inside 15% and 96 cells against a target of 81 is the closest the
# builder offers. What must stay true is that no board is *far* off, and that
# the near-misses stay a handful.
OUTER_BAND = 0.25
# At most this share may sit outside +-15%. Easy is the hardest target to hit:
# a tiling's window steps by a whole domain, which is 12-24 cells on several of
# them, and against a target of 81 that is a step of 15-30% -- so a board often
# has 84 and 96 to choose from and nothing between. The bar is set just above
# what those steps force, so it still catches the convention rotting.
#
# It went from 8% to 11% when `resize.MAX_TILE_TURN` arrived. That bar stops a
# single tile spanning more than a quarter of a direction that closes, and on a
# donut or a bottle the cheapest way to satisfy it is a second row of domains
# across the tube -- which doubles the step the *other* knob has to move in.
# Seven easy rows (`torusdeltoidal`, `torusfloret`, `torusrhombitrihex`,
# `torustrunctrihex` and their Klein counterparts) therefore go from 84 cells
# to 96 with nothing in between, and 96 against 81 is 18.5%. That is the step
# the geometry forces, not a preset drifting: every one of them was folded at
# 84 and is a surface at 96.
#
# It went from 11% to 12% when the Catalan solids arrived, for the same kind of
# reason: a 24-face solid's easy row has 24 and 96 to choose from and nothing
# between, so the triakis octahedron, the tetrakis hexahedron and the deltoidal
# icositetrahedron each land at 96. Their rows are inside the outer band, so
# they are counted here rather than exempted (see EXEMPT_ROWS).
NEAR_MISS_ALLOWANCE = 0.12


def _conformance() -> dict:
    return json.loads((DATA / "conformance.json").read_text())["modes"]


def _modes() -> list[str]:
    return sorted(_conformance())


class TestBoardSizes:
    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_no_board_is_far_from_the_classic_size(self, difficulty):
        """A board's size is a difficulty, not a per-tiling accident.

        This is the hard bar: the old presets had easy boards of 16 cells and
        hard boards of 1152, and nothing like that may come back.
        """
        conformance = _conformance()
        target = CLASSIC[difficulty]
        strays = {
            mode: stats[difficulty]["cellCount"]
            for mode, stats in conformance.items()
            if mode not in EXEMPT
            and (mode, difficulty) not in EXEMPT_ROWS
            and not (
                target * (1 - OUTER_BAND)
                <= stats[difficulty]["cellCount"]
                <= target * (1 + OUTER_BAND)
            )
        }
        assert strays == {}, (
            f"{difficulty} boards outside +-{OUTER_BAND:.0%} of {target}: {strays}"
        )

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_nearly_every_board_hits_the_classic_size(self, difficulty):
        """And this is the soft one: the near-misses stay a handful, so the
        convention cannot rot one board at a time."""
        conformance = _conformance()
        target = CLASSIC[difficulty]
        counts = [
            stats[difficulty]["cellCount"]
            for mode, stats in conformance.items()
            if mode not in EXEMPT and (mode, difficulty) not in EXEMPT_ROWS
        ]
        misses = [
            n for n in counts
            if not (target * (1 - BAND) <= n <= target * (1 + BAND))
        ]
        assert len(misses) <= NEAR_MISS_ALLOWANCE * len(counts), (
            f"{len(misses)} of {len(counts)} {difficulty} boards are outside "
            f"+-{BAND:.0%} of {target} cells"
        )

    def test_the_exemptions_are_all_real_modes(self):
        """A stale name here would silently exempt nothing."""
        modes = set(_modes())
        assert EXEMPT <= modes, f"unknown modes exempted: {EXEMPT - modes}"
        assert {m for m, _ in EXEMPT_ROWS} <= modes, "unknown row exempted"

    def test_the_classic_board_is_the_classic_board(self):
        """Everything else is calibrated against it, so it does not drift.

        Easy and medium ship as the classic boards themselves. Hard does not:
        flat boards are square, so `square` hard is 22x22 -- but the yardstick
        it and every other hard row is calibrated against is still the classic
        30x16 with 99 mines, built by `calibrate.CLASSIC` rather than read off
        the preset.
        """
        from scripts.difficulty.calibrate import CLASSIC

        square = _conformance()["square"]
        assert (square["easy"]["cellCount"], square["easy"]["mineCount"]) == (81, 10)
        assert (square["medium"]["cellCount"], square["medium"]["mineCount"]) == (
            256, 40,
        )
        assert square["hard"]["cellCount"] == 22 * 22
        assert CLASSIC == {"easy": (9, 9, 10), "medium": (16, 16, 40),
                           "hard": (16, 30, 99)}

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_difficulty_is_not_decided_by_a_single_density(self, difficulty):
        """The whole point of the calibration: boards differ in degree, so
        they must differ in density. If every board landed on one number, the
        calibration has been bypassed and the flat convention is back."""
        conformance = _conformance()
        densities = {
            stats[difficulty]["mineCount"] / stats[difficulty]["cellCount"]
            for stats in conformance.values()
        }
        assert max(densities) - min(densities) > 0.05

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_every_board_is_playable(self, difficulty):
        conformance = _conformance()
        for mode, stats in conformance.items():
            cells = stats[difficulty]["cellCount"]
            mines = stats[difficulty]["mineCount"]
            assert 0 < mines < cells, f"{mode}/{difficulty}: {mines} of {cells}"


class TestWrappedWindowsDoNotFold:
    """No shipped wrapped board may hand one tile a big slice of a turn.

    A tile is drawn flat, so a tile spanning half of a direction that closes is
    a plate through that tube's axis rather than a facet of it -- which is what
    `torusbasketweave3` and `kleinbasketweave3` easy once shipped as, a broken
    ring of slabs, and what twenty more donut and bottle rows shipped as more
    mildly. Nothing else in the suite can see it: the topology is right (a fold
    is still a torus combinatorially) and every tile's own shape measures fine.

    The bar itself lives with the search that has to apply it
    (`resize.MAX_TILE_TURN`); this is the same rule read back off the shipped
    presets, so a hand-edited window cannot reintroduce the fold.
    """

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_no_tile_spans_more_than_a_quarter_of_a_closing_direction(self, difficulty):
        from scripts.difficulty.resize import (
            MAX_TILE_TURN,
            SPEC,
            TILE_TURN_SLACK,
            _closed_tube,
            _tile_turn,
        )

        presets = json.loads((DATA / "presets.json").read_text())["presets"]
        folded = {}
        for mode, spec in presets.items():
            builder = spec["builder"]
            # only the wrapped Archimedean builders: a plane has no seam, and
            # the plain surface builders count cells rather than domains, so
            # one tile is one step of the knob by construction
            if builder not in SPEC or not SPEC[builder].get("lead"):
                continue
            if builder == "archimedean_board":
                continue
            axes = (0, 1) if _closed_tube(builder) else (0,)
            turn = max(_tile_turn(SPEC[builder], spec["args"][difficulty], a)
                       for a in axes)
            if turn > MAX_TILE_TURN + TILE_TURN_SLACK:
                folded[mode] = round(turn, 3)
        assert folded == {}, (
            f"{difficulty} windows whose widest tile spans more than "
            f"{MAX_TILE_TURN:.0%} of a turn: {folded}"
        )

    # The rows whose tiling is too coarse to keep its facet step under the bar
    # at the classic size, and what they measure. A domain of a dozen cells has
    # only seven copies to spend on an 81-cell donut, and no arrangement of
    # seven is smooth; the alternative the search offered was a 216-cell "easy"
    # board, which is not an easier outcome than a chunky one. So these are
    # listed rather than fixed -- and listed exactly, so that a window drifting
    # further into the fold is still a failure.
    #
    # The two basket weaves are not among them any more, and not because their
    # windows moved: their bricks are thirds of a square block, and once the
    # block is drawn flat (`_straight_vertices`) the tube is a ring of whole
    # blocks rather than a ring of bricks a third the depth of the ones beside
    # them, so the step it measures is zero.
    CHUNKY = {
        ("torustriakis", "easy"): 0.259,
        ("torustriakis", "medium"): 0.259,
        ("kleintriakis", "easy"): 0.259,
        ("kleintriakis", "medium"): 0.259,
        ("kleintriakis", "hard"): 0.259,
        ("torustrunctrihex", "easy"): 0.227,
        ("kleintrunctrihex", "easy"): 0.227,
        ("torusherringbone", "easy"): 0.217,
        ("torustetrakis", "easy"): 0.217,
        ("kleintetrakis", "easy"): 0.217,
        ("torusrotatedhex", "easy"): 0.206,
        # The 2-uniform donuts: a dodecagon or a hexagon beside triangles, on a
        # tube one or two domains round. tritrunctrihex and hexrings are at
        # their smallest window already (EXEMPT_ROWS), so smoothing them would
        # take a bigger board still; the other three are at the easy size,
        # where the step gives way to the band as it does for the rows above.
        ("torustritrunctrihex", "easy"): 0.231,
        ("torustritrunctrihex", "medium"): 0.231,
        ("torushexrings", "easy"): 0.225,
        ("torusdodecasquare", "easy"): 0.276,
        ("torushexbands", "easy"): 0.217,
        ("torussquaretrihex2", "easy"): 0.217,
    }

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_no_tile_cuts_a_chord_its_neighbours_stand_proud_of(self, difficulty):
        """...and the same fold seen from the side.

        The bar above asks how deep one tile cuts; this asks whether the tiles
        beside it cut as deep. Where they do the board is a prism and reads as
        one -- `torusstackedbond` easy is four equal facets round its tube,
        chunky and whole. Where they do not the shallow tiles stand proud of
        the deep ones and the surface reads as loose slabs, which is what
        `kleinbasketweave3` medium shipped as: bricks a third of a domain tall
        against bricks a whole domain tall, two domains round the tube, one
        course sagging 0.29 of the radius beside a course sagging 0.03.

        See `resize.MAX_FACET_STEP`; `CHUNKY` above is the measured list of
        rows whose tiling cannot do better at the classic size.
        """
        from scripts.difficulty.resize import (
            MAX_FACET_STEP,
            SPEC,
            TILE_TURN_SLACK,
            _closed_tube,
            _facet_step,
        )

        presets = json.loads((DATA / "presets.json").read_text())["presets"]
        stepped = {}
        for mode, spec in presets.items():
            builder = spec["builder"]
            if builder not in SPEC or not SPEC[builder].get("lead"):
                continue
            if builder == "archimedean_board":
                continue
            axes = (0, 1) if _closed_tube(builder) else (0,)
            step = max(_facet_step(SPEC[builder], spec["args"][difficulty], a)
                       for a in axes)
            if step > MAX_FACET_STEP + TILE_TURN_SLACK:
                stepped[mode] = round(step, 3)
        expected = {mode: value for (mode, level), value in self.CHUNKY.items()
                    if level == difficulty}
        assert stepped == expected, (
            f"{difficulty} windows whose deepest tile chord sits more than "
            f"{MAX_FACET_STEP:.0%} of the radius inside the shallowest: "
            f"{stepped}"
        )


class TestMergedWindowsKeepTheirJoinAJoin:
    """No shipped merged board may draw a join as wide as the pieces it joins.

    A genus-2 board is two donuts merged, and nothing else in the suite can see
    how *much* of them the merge ate: the topology is genus 2 either way, and
    cell distortion scores each tile's own shape and finds a broad flat waist
    perfectly well-proportioned. Left to itself the search spent the tube radius
    on rounder cells and `doubletorus` easy shipped with a join the full width
    of a donut -- one blob with two holes in it rather than two rings.

    The bar lives with the search that has to apply it (`resize.MAX_WAIST`);
    this is the same rule read back off the shipped presets, so a hand-edited
    window cannot put the blob back.
    """

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_no_join_is_as_wide_as_the_boards_it_joins(self, difficulty):
        from minesweeper.boards.presets import build_board
        from scripts.difficulty.resize import MAX_WAIST, SPEC, waist_ratio

        presets = json.loads((DATA / "presets.json").read_text())["presets"]
        wide = {}
        for mode, spec in presets.items():
            if not SPEC.get(spec["builder"], {}).get("waist"):
                continue
            ratio = waist_ratio(build_board(mode, difficulty))
            if ratio > MAX_WAIST:
                wide[mode] = round(ratio, 3)
        assert wide == {}, (
            f"{difficulty} merged boards whose join is more than "
            f"{MAX_WAIST:.0%} of the width of one piece: {wide}"
        )


class TestEveryWindowShowsItsTiling:
    """No shipped 2-uniform board may leave out one of its two vertex types.

    A 2-uniform tiling is two kinds of corner, and a strip of one built in
    courses can hold only one of them: `cylsquarerows3` easy shipped 23 domains
    round and a third of one long, three courses of squares and no triangle at
    all -- the square tiling under another name -- and three more easy
    cylinders (`elongated2`, `elongated3`, `squarerows2`) each showed one type
    of their two. The bar lives with the search (`resize.shows_tiling`); this
    reads it back off the shipped presets, plane and cylinder alike.
    """

    @pytest.mark.parametrize("difficulty", DIFFICULTIES)
    def test_every_two_uniform_board_shows_both_vertex_types(self, difficulty):
        from minesweeper.boards.presets import build_board
        from scripts.difficulty.resize import shows_tiling

        presets = json.loads((DATA / "presets.json").read_text())["presets"]
        missing = [
            mode for mode, spec in presets.items()
            if not shows_tiling(spec["args"][difficulty],
                                build_board(mode, difficulty))
        ]
        assert missing == [], (
            f"{difficulty} boards missing one of their tiling's vertex types: "
            f"{missing}"
        )


class TestDifficultyOrdering:
    @pytest.mark.parametrize("mode", _modes())
    def test_harder_is_never_smaller_and_never_sparser(self, mode):
        """Easy -> medium -> hard must not go backwards on both axes at once:
        a harder board is bigger, or denser, or both."""
        stats = _conformance()[mode]
        for lower, upper in (("easy", "medium"), ("medium", "hard")):
            a, b = stats[lower], stats[upper]
            bigger = b["cellCount"] > a["cellCount"]
            denser = (
                b["mineCount"] / b["cellCount"] > a["mineCount"] / a["cellCount"]
            )
            assert bigger or denser, (
                f"{mode}: {upper} is neither bigger nor denser than {lower}"
            )
