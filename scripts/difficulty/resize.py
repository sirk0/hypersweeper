"""Pick each board's geometry: about as many cells as the classic board, and
cells as close to their planar shape as the surface allows.

Two things are chosen here, and neither is the mine count (that is
``calibrate.py``, and it runs *after* this, because reshaping a window nudges
the cell count and so moves the mine count that lands on target).

**Size.** Classic Minesweeper is 81, 256 and 480 cells. Every board with a size
knob is moved inside +-15% of those. Some have no knob -- a sphere is 60 cells
because that is what the solid is -- and the fractals quantise by whole
substitution steps (the Sierpinski carpet goes 64, 512, 4096), so those keep
their geometry and are listed as exceptions.

**Shape.** On a wrapped surface ``ring`` and ``rows`` trade off at nearly
constant cell count, and that free axis is worth spending: a window whose
aspect does not match the surface's stretches every tile, which is why cells on
some donuts read as squashed ovals rather than the hexagons they are in the
plane. Among the windows that hit the count, the search takes the one whose
cells are closest to the shape they have in the plane -- their *own* shape,
measured by ``planar_shape``, so that a tiling whose tile is meant to be long
keeps it rather than having the wrap square it off -- and tunes the tube radius
jointly since that is the other half of what sets the surface's own
proportions.

**Square.** A flat board has nothing to distort, so its shape is the board's
own: as square as the tiling allows, as symmetric as it allows, and among
windows about as good as each other the one that carries the most mines. The
window is cut about any half-turn centre (``flat_centres``) at any extent that
falls between two rows of centroids (``flat_window_values``) -- not a whole
number of domains, which on most of the catalogue has no square board near 81
cells. See ``FLAT_ASPECT_WEIGHT``, ``SYMMETRY_WEIGHT`` and ``DENSITY_WEIGHT``.

**Fold.** No measure of cell shape can see one: a flat tile cutting through a
donut's axis is perfectly well-proportioned. So three bars rule folds out
directly -- ``MIN_WRAP_DOMAINS`` on the domains round the ring,
``MAX_TILE_TURN`` on how much of a closing direction one tile spans, and
``MAX_FACET_STEP`` on how much deeper it cuts than the tiles beside it.

Run: ``PYTHONPATH=. python -m scripts.difficulty.resize``
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from minesweeper.boards import presets as P
from minesweeper.boards.catalog import surface_of
from minesweeper.boards.core import boundary_components, euler_characteristic
from scripts.difficulty.metrics import (
    aspect,
    distortion_summary,
    indistinguishable_cells,
    near_twin_cells,
    tile_types_shown,
    vertex_types_shown,
)

ROOT = Path(__file__).resolve().parent.parent.parent
TARGETS = {"easy": 81, "medium": 256, "hard": 480}
BAND = 0.15
# the wider bar `tests/test_presets.py` fails on outright; see `collect`
OUTER_BAND = 0.25
# how hard to push shape against size; a window 10% off target is worth about
# as much as one 10% more distorted
SHAPE_WEIGHT = 1.0

# Which positional args are what, per builder. ``size`` are the knobs the
# search moves, ``mine`` the mine count it leaves alone, ``shape`` the trailing
# presentation arg (pixel scale, tube radius, seam cut) and ``lead`` how many
# leading args are not numbers at all (the Archimedean builders take the tiling
# key first).
SPEC: dict[str, dict] = {
    "square_board": dict(size=(0, 1), mine=2, shape=3, kind="scale"),
    "triangle_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    "triangle_grid_board": dict(size=(0, 1), mine=2, shape=3, kind="scale"),
    "hex_board": dict(size=(0, 1), mine=2, shape=3, kind="scale"),
    "hexhex_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    "hextri_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    "hextriangle_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    "square_diamond_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    "torus_board": dict(size=(0, 1), mine=2, shape=3, kind="tube"),
    "torus_triangle_board": dict(size=(0, 1), mine=2, shape=3, kind="tube"),
    "torus_hex_board": dict(size=(0, 1), mine=2, shape=3, kind="tube"),
    # The genus-2 board: the same two knobs as a donut, counting cells round
    # one of its two rings and one of its two tubes, and the same tube radius
    # for the shape term. Both directions close, so `_closed_tube` catches it
    # on the name -- and it is a square lattice, hence `SQUARE_LATTICE_CLOSED`
    # below.
    # ...and `waist`, which is this board's alone: the join has to stay a join
    # rather than becoming a third lobe, and no other measure here can see it
    # (see MAX_WAIST).
    "double_torus_board": dict(size=(0, 1), mine=2, shape=3, kind="tube",
                               waist=True),
    "double_torus_triangle_board": dict(size=(0, 1), mine=2, shape=3,
                                        kind="tube", waist=True),
    "double_torus_hex_board": dict(size=(0, 1), mine=2, shape=3, kind="tube",
                                   waist=True),
    # The trefoil knot: the donut's lattices on a tube round a knot, so the
    # donut's two knobs (along the knot, round the tube) and a tube that is a
    # *fraction of the knot's reach* rather than a radius -- see `"knot"` in
    # SHAPE_SWEEP. Both directions close (`_closed_tube`), and the square one
    # is the donut's graph exactly, so it takes the donut's playability floor
    # (`SQUARE_LATTICE_CLOSED`).
    # ...and `unit`, the length of one step of each knob, so the window's
    # aspect is read in lengths rather than counts (see `_window_aspect`): a
    # triangle step is half a side and a row sqrt(3)/2 of one, a hex row 1.5
    # and a hex column sqrt(3).
    "trefoil_board": dict(size=(0, 1), mine=2, shape=3, kind="knot"),
    "trefoil_triangle_board": dict(size=(0, 1), mine=2, shape=3, kind="knot",
                                   unit=(0.5, 3 ** 0.5 / 2)),
    "trefoil_hex_board": dict(size=(0, 1), mine=2, shape=3, kind="knot",
                              unit=(1.5, 3 ** 0.5)),
    # The real projective plane: a cubed sphere, a geodesic sphere and its
    # Goldberg dual with antipodes glued, so one knob, the frequency, and the
    # cell count is 3 * n**2 squares, 10 * f**2 triangles or 5 * f**2 + 1
    # hexagons. ``rigid`` as the Catalan
    # solids are: the cells sit on the sphere at the same spacing whatever f
    # is, and the shape term -- roundness -- would read "subdivide further"
    # as "less distorted" (the geodesic triangles do even out a little with
    # f) and pick the size for it. Size decides alone.
    "projective_board": dict(size=(0,), mine=1, shape=None, rigid=True),
    "projective_triangle_board": dict(size=(0,), mine=1, shape=None, rigid=True),
    "projective_hex_board": dict(size=(0,), mine=1, shape=None, rigid=True),
    # Boy's surface is the projective plane's square board cell for cell,
    # drawn on an immersion instead of its double cover: the same knob, and
    # ``rigid`` because roundness would only read the immersion's uneven
    # cell sizes as a reason to pick a different n.
    "boy_board": dict(size=(0,), mine=1, shape=None, rigid=True),
    "mobius_board": dict(size=(0, 1), mine=2, shape=None),
    "mobius_triangle_board": dict(size=(0, 1), mine=2, shape=None),
    "mobius_hex_board": dict(size=(0, 1), mine=2, shape=None),
    "klein_board": dict(size=(0, 1), mine=2, shape=3, kind="tubescale"),
    "klein_triangle_board": dict(size=(0, 1), mine=2, shape=3, kind="tubescale"),
    "klein_hex_board": dict(size=(0, 1), mine=2, shape=3, kind="tubescale"),
    "cylinder_board": dict(size=(0, 1), mine=2, shape=None),
    "cylinder_triangle_board": dict(size=(0, 1), mine=2, shape=None),
    "cylinder_hex_board": dict(size=(0, 1), mine=2, shape=None),
    # The Goldberg spheres: GP(f, 0) has one knob, the frequency, and
    # 10 * f**2 + 2 cells; the chiral GP(h, k) two that are not free -- see
    # `_grid_goldberg3`. ``rigid`` as the projective plane's Goldberg board is:
    # the hexagons sit on the sphere at the same spacing whatever the knob, and
    # roundness would only read "subdivide further" as "less distorted".
    "c180_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "gp21_board": dict(size=(1, 2), mine=0, shape=None, rigid=True,
                       grid="goldberg3"),
    # The geodesic icosahedron: `icosahedron_board`'s subdivision projected
    # onto the sphere, so the same one knob and 20 * f**2 cells; ``rigid`` for
    # the same reason as the Goldberg spheres.
    "sphere_triangle_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    # The spherical cube: `cube_board`'s grid drawn round by the equiangular
    # cube map, so one knob, the squares along an edge, and 6 * n**2 cells;
    # ``rigid`` for the same reason again.
    "sphere_square_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "cube_board": dict(size=(0,), mine=1, shape=None),
    # The three brick bonds laid on a cube: one knob, the blocks per face side.
    # ``rigid`` for the same reason the Catalan solids are -- every brick lies
    # flat on a face at every n, so the knob cannot distort one, and the shape
    # term measures *roundness*, which a 2-to-1 brick is never going to have.
    #
    # And deliberately **no ``lead``**, though the first argument is a bond key
    # and looks like the Archimedean rows'. ``lead`` does not mean "arg 0 is a
    # string": it means the knobs count copies of that tiling's periodic domain
    # around a seam, and every wrap bar downstream reads it that way. A cube
    # has no seam and n counts blocks on a face, so the bars measured a wrap
    # that is not there and threw out the 108-cell stacked-bond cube, leaving
    # 192 against a target of 81.
    "brick_cube_board": dict(size=(1,), mine=2, shape=None, rigid=True),
    "cube_frame_board": dict(size=(0, 1), mine=2, shape=None, grid="cubeframe"),
    # The one volume board. ``rigid`` for the same reason the brick cubes and
    # the Catalan solids are: every cell is a flat unit square at every n, so
    # the knob cannot distort one and the shape term -- which measures
    # roundness -- has nothing to say. Size then decides alone, and because the
    # only knob is the side of the cube it steps 64, 125, 216, 343, 512: coarse,
    # like a fractal's substitution levels, which is why ``cube3d`` is in
    # ``COARSE_GEOMETRY`` in tests/test_presets.py.
    "solid_cube_board": dict(size=(0,), mine=1, shape=None, rigid=True),
    "tetrahedron_board": dict(size=(1,), mine=0, shape=None),
    "tetrahedron_frame_board": dict(size=(1,), mine=0, shape=None),
    "octahedron_board": dict(size=(1,), mine=0, shape=None),
    "icosahedron_board": dict(size=(1,), mine=0, shape=None),
    "dodecahedron_board": dict(size=(1,), mine=0, shape=None),
    "stepped_bipyramid_board": dict(size=(0, 1), mine=2, shape=None,
                                    grid="bipyramid"),
    "stepped_pyramid_board": dict(size=(0, 1), mine=2, shape=None,
                                  grid="steppedpyramid"),
    # The Catalan solids: one knob each, the face subdivision, so the cell
    # count is (face count) * frequency**2 -- and for the two pentagonal ones
    # 5 * frequency**2 per face, frequency 0 meaning the bare pentagons.
    #
    # ``rigid`` because a Catalan solid's cells cannot be distorted by the
    # search at all: every one lies flat on a face of the solid, and the knob
    # only cuts those faces smaller. The shape term measures *roundness*, and a
    # Catalan face is by definition not round -- a golden rhombus, a kite, a
    # 30-30-120 sliver -- so left switched on it reads "subdivide further" as
    # "less distorted" and picks the board's size for it: it put a 300-cell
    # pentagonal hexecontahedron and a 240-cell triakis icosahedron on the easy
    # row against a target of 81. This is the same trap `planar_shape` fixes for
    # the brick bonds, in the one form it cannot fix: a pentagon's fan
    # quadrilaterals are not the pentagon, so there is no one planar tile to
    # measure them against. With nothing for shape to say, size decides alone.
    "triakis_tetrahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "rhombic_dodecahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "triakis_octahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "tetrakis_hexahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "deltoidal_icositetrahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "pentagonal_icositetrahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True, floor=0),
    "disdyakis_dodecahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "rhombic_triacontahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "triakis_icosahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "pentakis_dodecahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "deltoidal_hexecontahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "sphere_board": dict(size=(1,), mine=0, shape=None, rigid=True, floor=0),
    "disdyakis_triacontahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    # The cube group's Archimedean solids, cut the same way (boards/archimedean.py):
    # (face count) * frequency**2 cells, the truncated octahedron's hexagons
    # counting three rhombi each. ``rigid`` for the Catalan solids' reason --
    # every cell lies flat on a face at every frequency.
    "cuboctahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "truncated_octahedron_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    "snub_cube_board": dict(size=(1,), mine=0, shape=None, rigid=True),
    # ...and the icosahedral three, their big faces fanned into triangles first.
    # Their floor is 0, the solid uncut: 62, 62 and 92 cells, the only rung
    # anywhere near easy -- the first cut is already 110 to 270.
    "rhombicosidodecahedron_split_board": dict(size=(1,), mine=0, shape=None, rigid=True,
                                               floor=0),
    "truncated_icosidodecahedron_split_board": dict(size=(1,), mine=0, shape=None,
                                                    rigid=True, floor=0),
    "snub_dodecahedron_split_board": dict(size=(1,), mine=0, shape=None, rigid=True,
                                          floor=0),
    # aperiodic: ``keep`` is exact, the growth arg only has to be generous
    "penrose_board": dict(size=(3,), mine=1, shape=2, kind="scale", grow=0),
    "kitedart_board": dict(size=(3,), mine=1, shape=2, kind="scale", grow=0),
    "ammann_beenker_board": dict(size=(3,), mine=1, shape=2, kind="scale", grow=0),
    "spectre_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "hat_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "turtle_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "hat_metatiles_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "phyllotaxis_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "klaassen_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "pentaspiral5_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "pentaspiral6_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    "pentaspiral7_board": dict(size=(2,), mine=1, shape=3, kind="scale", grow=0),
    # the brick rings: one knob, the number of concentric rings, and the cell
    # count is 2 * rings**2 -- a fine enough ladder to hit every target
    # without a patch to trim, so neither ``grow`` nor ``coarse`` applies.
    # The board is a square, so the flat shape term is log(1) = 0 for every
    # candidate and the size penalty decides alone; no ``rigid`` needed.
    "brick_rings_board": dict(size=(0,), mine=1, shape=2, kind="scale"),
    # rep-tiles and fractals: one whole substitution step at a time
    "sphinx_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "chair_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "ltetromino_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "ppentomino_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "trapezoid_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "right_trapezoid_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "half_trapezoid_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "stretched_chair_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "rhombic_l_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "right_isosceles_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "drafter_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "ttetromino_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "five_triangle_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "carpet_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "pentaflake_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    "gosper_board": dict(size=(0,), mine=1, shape=2, kind="scale", coarse=True),
    # the hyperbolic discs: hyperbolic_board(p, q, shells, mines, scale). The
    # knob is the number of distance shells kept, which steps 5 to 14 cells
    # at a time -- fine enough to hit every target, so not ``coarse``. The
    # board is a disc, so the flat shape term is log(1) = 0 for every
    # candidate and the size penalty decides alone, as for the brick rings.
    "hyperbolic_board": dict(size=(2,), mine=3, shape=4, kind="scale"),
    # the uniform tilings of {7,3} (hyperbolic_uniform_board(p, q, op, shells,
    # mines, scale)): the same disc and the same knob, after the op
    "hyperbolic_uniform_board": dict(size=(3,), mine=4, shape=5, kind="scale"),
    # Böröczky's binary tiling (binary_board(top, levels, mines, scale)): two
    # knobs, but top * (2**levels - 1) cells rather than anything near their
    # product, so the product filter below would throw the right windows away.
    # Its candidates are enumerated instead (`_grid_binary`). The window is a
    # rectangle, so the flat shape term is its aspect ratio, and a square one
    # is ~2 tiles across the top whatever the depth.
    "binary_board": dict(size=(0, 1), mine=2, shape=3, kind="scale", grid="binary"),
    # the closed hyperbolic surfaces (hurwitz_board(surface, op, margin, mines,
    # scale)): one surface a mode, so no knob is the search's to turn -- the
    # surface fixes how many heptagons there are, and each row names the
    # tiling it is cut into ({7,3}, 6.6.7 or a subdivision, a rung per
    # difficulty). Every row is held as declared.
    "hurwitz_board": dict(size=(), mine=3, shape=None, rigid=True),
    # The Heesch board (heesch_pair_board(rings, mines, scale)): the rings are
    # the difficulty -- two, three and all four -- so there is no size to pick.
    "heesch_pair_board": dict(size=(), mine=1, shape=None, rigid=True),
    # ...and ``centre``, the half-turn centre the window is cut about, which
    # the search picks from `flat_centres` alongside the two extents
    "archimedean_board": dict(size=(1, 2), mine=3, shape=4, kind="scale", lead=1,
                              centre=5),
    "arch_torus_board": dict(size=(1, 2), mine=3, shape=4, kind="tube", lead=1,
                             torus=True),
    "arch_cylinder_board": dict(size=(1, 2), mine=3, shape=4, kind="cut", lead=1),
    "arch_mobius_board": dict(size=(1, 2), mine=3, shape=None, lead=1, halves=True),
    "arch_klein_board": dict(size=(1, 2), mine=3, shape=4, kind="tubescale", lead=1,
                             halves=True),
}
# ``halves``: the ring knob counts *half*-domains where the tiling glues its
# seam through a glide rather than a plain mirror -- see ``_wrap_copies``.
# ``torus``: the builder lays out the tiling's torus layout
# (``_torus_template``) rather than its wrap layout -- see ``_spec_layout``.

# Two solids whose two knobs are not independent: taken as a free grid they
# offer degenerate shapes at the right cell count -- a cube frame bored out to
# a one-cube hollow, which reads as a solid cube with a pinhole, and a stepped
# bipyramid two levels tall, which is a slab rather than a diamond. So their
# candidates are enumerated rather than swept.
#
#   * ``cube_frame_board(n, thickness)``: the hollow is ``n - 2*thickness``, and
#     it has to stay a real hollow -- a third of the cube, so the twelve edge
#     bars still read as bars.
#   * ``stepped_bipyramid_board(base, levels)``: the terraces must run all the
#     way to a single cube top and bottom, which is ``levels = (base + 1) / 2``
#     on an odd base.
#   * ``stepped_pyramid_board(base, levels)``: the same relation, one pyramid
#     rather than two mirrored ones -- the terraces still have to run all the
#     way to a single-cell apex, or a shallow window reads as a slab with one
#     lip rather than a pyramid.
def _grid_cubeframe() -> list[list[int]]:
    return [
        [n, thickness]
        for n in range(3, 17)
        for thickness in range(1, n // 2 + 1)
        if 2 * thickness < n and n - 2 * thickness >= math.ceil(n / 3)
    ]


def _grid_bipyramid() -> list[list[int]]:
    return [[base, (base + 1) // 2] for base in range(3, 24, 2)]


def _grid_steppedpyramid() -> list[list[int]]:
    return [[base, (base + 1) // 2] for base in range(3, 24, 2)]


# ``gp21_board(h, k)``: a class III Goldberg polyhedron needs ``k > 0`` and
# ``h > k`` (``(k, h)`` is the same board's mirror image), and ``h - k`` not a
# multiple of three, or lattice triangles centre on the icosahedron's edges
# (see `solids._geodesic_hk`). Cells are ``10 * (h*h + h*k + k*k) + 2``.
def _grid_goldberg3() -> list[list[int]]:
    return [[h, k] for h in range(2, 12) for k in range(1, h)
            if (h - k) % 3 != 0]


# ``binary_board(top, levels)``: every row doubles, so the count is
# ``top * (2**levels - 1)`` -- 1, 3, 7, 15 ... times the top row. A row deep
# enough for hard is far past anything near easy, so the grid is small.
def _grid_binary() -> list[list[int]]:
    return [[top, levels] for top in range(1, 9) for levels in range(2, 11)]


GRIDS = {
    "binary": _grid_binary,
    "goldberg3": _grid_goldberg3,
    "cubeframe": _grid_cubeframe,
    "bipyramid": _grid_bipyramid,
    "steppedpyramid": _grid_steppedpyramid,
}

# Fractal levels a difficulty may not use, and why. ``resize`` scores a coarse
# board on cell count alone, but the level below the one named here cannot be
# *played* at the difficulty: measured, the level-2 pentaflake is 36 cells, and
# the fewest mines that stop its opening click clearing the board outright
# already drag its win rate to 83% against an easy target of 96.5%. The
# level-3 patch calibrates cleanly at 10 mines. See `calibrate.opening_floor`.
COARSE_MIN_LEVEL = {("pentaflake", "easy"): 3}

# ...and the levels a coarse board may not *exceed*. Scored on cell count alone,
# the 30-60-90 triangle's 729-cell patch is nearer the hard target of 480 than
# its 243-cell one, and the five-triangle's 625 nearer than its 125 -- but both are
# long thin triangles (inradius 0.37 of a unit edge, against 0.5 for the
# carpet's 512 squares), and at that count their numbers stop reading. Past
# about 500 cells is where the glyphs go, so the level below is the hard board,
# told apart from medium by its mines.
COARSE_MAX_LEVEL = {("drafter", "hard"): 5, ("fivetriangle", "hard"): 3}

# The donut builders take a tube *radius* (a fraction of the ring radius); the
# Klein builders take a tube *scale* around 1.0. Same role -- the surface's own
# proportions, the other half of what sets cell distortion -- different units,
# and sweeping one over the other's range squashes the bottle.
#
# The trefoil's tube is a fraction of the knot's *reach* (TREFOIL_REACH in
# surfaces.py), the thickest tube it carries before its strands meet at the
# crossings, and the builder refuses 1 or more. That cap is what sets the
# board's proportions: the knot is about 7.6 tube circumferences long at 0.8,
# where a donut's ring is about 2.2 at a radius of 0.45, so its cells are
# rounder the fatter the tube and the search will lean on the top of the
# range. The range stops at 0.9 rather than nearer 1: the faces are flat
# chords, and at the closest crossing two tubes 0.95 of the reach apart leave
# a gap of a few hundredths that a coarse face can sag across.
SHAPE_SWEEP = {
    "tube": (0.28, 0.33, 0.38, 0.45, 0.52),
    "tubescale": (0.7, 0.85, 1.0, 1.15, 1.3),
    "knot": (0.5, 0.6, 0.7, 0.8, 0.9),
}

# How hard squareness pushes. A flat board is judged on the board's own aspect
# and a rolled one on its unrolled window, since the immersion hides it.
FLAT_ASPECT_WEIGHT = 4.0
# How much a ragged outline costs a flat board: FILL_WEIGHT * log(box / area),
# the bounding box against the tiles actually in it. Aspect alone is measured on
# that box, so a window cut through a ring of tiles -- the kisrhombille's fans,
# a dodecagon row's triangles -- reads as square while a third of its rim is
# teeth. Relative, not a bar: a hexagonal tiling never fills its box better
# than about 0.86, the square ones fill it exactly, and a window that cuts
# through its tiling where a whole-domain one would not pays 2 * log(0.86/0.78)
# = 0.2 for it, about what a 5% longer side does. At half that, the three-brick
# basket weave's hard board kept a rim of part-blocks (fill 0.95) over whole
# ones 26 bricks bigger, and the snub hexagonal easy board a sawtooth edge.
FILL_WEIGHT = 2.0
# ...and how much a flat window's symmetry is worth: log(8 / order), so a
# square window that keeps all eight of the square's motions beats one that
# keeps only the half turn and a mirror by 0.15 * log 2 -- about what a 3.5%
# longer side costs. Enough to settle near-ties, never to buy a lopsided board.
SYMMETRY_WEIGHT = 0.15
# A flat window can be as square as another and still carry far fewer mines,
# because its edge is lined with tiles that touch almost nothing (a corner
# triangle of the truncated hexagonal tiling sees one dodecagon) and every one
# of them is a guess. Nothing geometric sees that, so the few best windows of a
# row are calibrated -- briefly, at DENSITY_EFFORT of a full run -- and the
# score pays DENSITY_WEIGHT * log(best density / this density): a third fewer
# mines costs what a 10% longer side does. Only windows within DENSITY_SLACK of
# the best geometric score are offered, so density settles between boards that
# are all about as square, and never trades a square board for a lopsided one.
DENSITY_WEIGHT = 1.0
DENSITY_SLACK = 0.3
DENSITY_SHORTLIST = 4
DENSITY_EFFORT = 0.5
# The extreme of the same thing: a window whose edge forces so many guesses
# that no mine count brings it to the target at all (`fair: false` -- the
# calibration's verdict, the floor being the opening click) -- a rim of
# triangles each touching a single dodecagon, say. An unfair window pays
# UNFAIR_PENALTY -- what a side 28%
# longer costs -- and when every window on the shortlist is unfair the search
# reads on down the ranking, UNFAIR_EXTRA windows at most, for a fair one.
# A tiling that is unfair at every size (rhombille, triakis) keeps its squarest.
UNFAIR_PENALTY = 1.0
UNFAIR_EXTRA = 8
# ...and how much less square that fair window may be than the squarest on
# the shortlist: squareness comes first, and fairness and density choose only
# between boards that are all nearly as square as the tiling allows.
SQUARE_SLACK = 1.15
# cells this close to regular are not stretched; the no-regression bar on cell
# shape never bites below it
SHAPE_BAR_FLOOR = 1.15
# ...and what the Mobius strip is allowed instead, buying board shape with tile
# shape (see the note where it is applied)
MOBIUS_SHAPE_BAR = 1.8
# A tube or strip needs enough segments around to read as one: pushing for a
# square window alone will happily return a Mobius band 5 cells around and 15
# across, which is a twisted lozenge rather than a loop. Counted in *cells*
# around the seam, not in domain copies -- a triakis domain is two tiles wide
# and twelve cells big, so a ring of twelve domains is a 288-cell board and the
# bar in domain units rejects every easy window there is (see `_wrap_cells`).
MIN_RING = 12
# ...and, on a donut or a bottle, a floor in *domain copies* under the ring.
# Three copies round a loop is not a loop: the immersion has three flat facets
# to bend through a full turn, so it folds like paper instead of curving --
# which is what the Klein kisrhombille and triakis easy boards (3x1 and 3x2
# windows) actually looked like. Only the ring: the tube may legitimately be
# one domain deep where the domain is tall, and 24 shipped rows are, so a
# floor on both directions rejects boards nothing is wrong with.
#
# Deliberately in domain copies rather than in tiles, and deliberately not
# MIN_RING. Which knob is the long way round is not fixed: a donut's two
# circumferences differ by its tube radius, so the *right* window is lopsided,
# and which knob carries the lopsidedness varies by builder -- measured,
# `torushex` at 6 tiles around and 14 across distorts its cells by 1.08 where
# the 12-around window a seam bar would force distorts them by 2.01. A tile
# count is no better: kisrhombille packs 24 very unequal triangles into a
# domain, so the median tile span says its domain is 2.4 tiles wide when the
# thing that actually has to bend is the domain. On a closed surface the
# immersion really does stretch what does not fit, so cell distortion can be
# trusted to pick the ratio; this only has to rule out the folds it cannot
# see, and every window it rejects is one of five.
MIN_WRAP_DOMAINS = 4

# ...and the same sentence again, measured on the tile instead of the domain:
# no single tile may span more than a quarter of a direction that *closes*.
#
# The two are not the same bar, because a domain is not one tile. A window can
# have plenty of domains round a loop and still hand one tile a huge slice of
# the other one: the three-brick basket weave packs twelve cells into a 2x2
# domain and six of them are a whole domain long, so one row of domains across
# the tube gives those tiles **half the turn**. A tile is drawn flat, and a
# flat quadrilateral spanning half a circle is a plate through its axis -- what
# `torusbasketweave3` and `kleinbasketweave3` easy shipped as, a broken ring of
# slabs with the tube missing between them. `MIN_WRAP_DOMAINS` cannot see it
# (seven domains round the ring is plenty) and neither can cell distortion,
# which measures each tile's own shape and finds those plates perfectly
# well-proportioned.
#
# A quarter is where the shipped catalogue stops looking like a surface,
# measured board by board: at half a turn the tile passes through the axis; at
# a third (`toruskisrhombille`, `torusfloret`, `torusdeltoidal` easy) the ring
# is visibly holed; at a quarter (`torustrihex`, `torusbasketweave` easy) it is
# chunky but whole, and a dozen shipped rows sit exactly there. Applied to the
# seam on every wrapped surface and to the tube as well on the closed ones --
# a cylinder's rim and a Mobius band's edge are open, so only their seam turns,
# and a *flat* board has no seam at all, so the bar does not apply to it.
MAX_TILE_TURN = 0.25
# ...and how far over it a window may be and still count as on it. A dozen
# shipped rows sit at exactly a quarter -- `torustrihex`, `torusrhombille`,
# `torustriakis`, `kleinstaggeredtri` easy among them -- and land 3e-8 above it,
# because a template's vertices are rounded to about six places before any of
# this is measured. The slack has to clear that noise and nothing else: the
# nearest real value below a quarter is a fifth.
TILE_TURN_SLACK = 1e-4

# ...and one more time, on what the tiles do *to each other*.
#
# The bar above asks how deep one tile cuts; this asks whether its neighbours
# cut as deep. A tile spanning an angle `2*pi*f` of a closing direction is a
# chord, so its middle sits `1 - cos(pi*f)` of the radius inside the surface --
# call that the tile's sag. Where every tile sags alike the board is a prism
# and reads as one: `torusstackedbond` easy is four equal facets round its
# tube, chunky and perfectly whole. Where they do not, the shallow tiles stand
# proud of the deep ones by the difference, and the surface reads as loose
# slabs with the sides of the deep tiles showing between them -- which is what
# `kleinbasketweave3` medium shipped as. Its 2 x 2 domain holds bricks a third
# of a domain tall laid against bricks a whole domain tall, so with two domains
# round the tube one course sags 0.29 of the radius where the course beside it
# sags 0.03, and a quarter-turn plate juts through three fine ones.
#
# The step is what the eye reads, not the turn: measured over the shipped
# catalogue the two part company exactly on the uneven domains. A fifth of the
# radius is where a board stops looking like a surface -- photographed row by
# row, `torustriakis`, `torusbasketweave3` and `torustrunctrihex` easy sit at
# 0.23 to 0.26 and are visibly holed, `torusrhombille` and `torussnubhex` easy
# at 0.16 are chunky and whole -- and, like the turn, it applies to the seam on
# every wrapped surface and to the tube as well on the closed ones. Unlike the
# turn it gives way to the size band (see `collect`), so the three named above
# still ship: at 81 cells their domain has nothing better to offer.
MAX_FACET_STEP = 0.20
# ...and what the same measure is worth as a *term*, for the rows whose tiling
# is too coarse to meet the bar at the classic easy size. Only the excess
# counts: a window inside the bar pays nothing, so this cannot pull a board
# that was already smooth enough into a different window for a hundredth of a
# radius, and among the windows that are left to a coarse tiling the least
# folded one wins by enough to outweigh a few percent of cell count -- which is
# what it takes to keep `torusbasketweave3` easy off a one-domain tube, where
# a single brick would take a whole half turn.
FOLD_WEIGHT = 3.0

# How hard a window is pushed off one whose rim keeps near-twins the builder
# could not peel (see `near_twin_cells`), charged on the share of the board
# they make up. A coin flip outranks squareness: at 1.0 the tetrakis hard row
# kept an 11x11 window with 40 of them over a 10x12 with none, the same 480
# cells a fifth off square. At 4.0 a tenth of the cells costs about what that
# fifth does -- still nothing like enough to leave the size band for.
NEAR_TWIN_WEIGHT = 4.0

# How wide the join of a *merged* board may be, over the width of one of the
# pieces it joins (`waist_ratio`). Only the double torus has one, and it is the
# one thing about that board no other measure here can see: cell distortion
# scores each tile's own shape and finds a broad flat waist perfectly
# well-proportioned, while the topology is a genus-2 surface either way.
#
# Measured on the shipped windows: a join two thirds the width of a donut reads
# as two rings merged, and one the full width reads as a single blob with two
# holes in it -- which is what `doubletorus` easy shipped as, at 98%, because
# the search had no reason not to spend the tube radius on rounder cells. Three
# quarters is where the two readings part, and it costs nothing: at the same
# 112 cells the easy board drops from 98% to 71%, and medium and hard land on
# the classic size exactly rather than near it.
#
# Two things push it up. A fat tube widens the join outright -- the true
# half-width is sqrt((1 + r)**2 - separation**2), so it grows with r much
# faster than the donut does -- and a coarse ring quantises the cut outward,
# since a cell goes if *any* of its corners is past the plane: easy at 9 cells
# round the ring over-removed by 1.31x where hard at 24 over-removes by 1.03x.
# So the bar is really a bar on both, and the search trades them off itself.
MAX_WAIST = 0.75


def waist_ratio(board) -> float:
    """How wide a merged board's join is, over the width of one of the pieces
    it joins: 0 for a board with no join at all.

    The join is the ring of vertices the two pieces share, which the double
    torus puts on the plane x = 0; the piece is a donut, whose width across
    that plane's own axis is the full span of the board. Both are read off the
    polygons, so nothing here needs to know the builder's arguments.
    """
    span = 0.0
    seam = 0.0
    for polygon in board.polygons.values():
        for x, y, *_ in polygon:
            span = max(span, abs(y))
            if abs(x) < 1e-9:
                seam = max(seam, abs(y))
    return seam / span if span else 0.0


def _best_waist(builder: str, spec: dict, trial: list) -> float:
    """``waist_ratio`` at the thinnest tube the shape sweep offers, which by
    monotonicity is the narrowest join this window can be given."""
    cand = list(trial)
    sweep = SHAPE_SWEEP.get(spec.get("kind", ""))
    if sweep and spec.get("shape") is not None:
        cand = _pad(builder, cand, spec["shape"])
        cand[spec["shape"]] = min(sweep)
    try:
        return waist_ratio(_build(builder, cand))
    except Exception:
        return float("inf")

# And a *playability* bar, on the square-lattice donut and bottle only.
#
# A wrap direction six cells long is a ring the mines can slide around: with
# two of them in one six-cell slice and the rest of the board solved, the two
# arrangements are indistinguishable and the endgame is a guess. Measured, the
# 14x6 square donut tops out at 82% against an easy target of 96.5% however
# its mines are counted, and 9x9 hits 96.5% exactly; the 13x6 Klein bottle
# goes from 76% to 96.0% at 10x8. Both were flagged unfair, and neither needed
# to be.
#
# Restricted to these two builders because it is not a general truth and the
# measurement says so: `torushex` at 6 cells around and 14 across wins 96.2%
# and has the best-shaped cells of any window at its size (1.08 against 1.61
# for the squarer one). Six hexagons around a ring are not six squares around
# a ring -- a hexagon has six neighbours and its rings interlock -- so the bar
# is written where it was measured rather than assumed everywhere.
MIN_WRAP_CELLS = 8
# ...and the double donut, which is the same square lattice closing both ways,
# twice -- and measured on it directly rather than inherited: 8x6 tops out at
# 92.0% against an easy target of 96.5% however its mines are counted, and 8x8
# reaches 100%. Which matters, because 8x6 is otherwise the best easy board the
# builder has (80 cells, bang on the target, and a join only 71% wide) and
# nothing else here would have refused it. The floor also stands in for
# MAX_TILE_TURN, as it does for the other two: these knobs count cells, so
# nothing else can see that four round a tube is a square prism.
#
# The tri and hex double donuts are deliberately *not* here. The ceiling is a
# property of the square lattice's eight neighbours, and this bar is written
# where it was measured rather than assumed everywhere -- the same reason
# `torushex` at six around is not covered.
# The trefoil's square board is the donut's graph cell for cell -- the knot
# only changes where it is drawn -- so the donut's measurement is its own.
SQUARE_LATTICE_CLOSED = {"torus_board", "klein_board", "double_torus_board",
                         "trefoil_board"}
ROLLED_ASPECT_WEIGHT = 1.2


def _layout(builder: str, tiling: str):
    """The template a builder lays out: the tiling's own for the flat board,
    and for a wrapped one the layout its surfaces glue (``_wrap_template`` --
    the same template, bar the tilings that wrap turned a quarter turn or
    moved onto a glide line)."""
    from minesweeper.boards.tilings import _arch_template

    if builder == "archimedean_board":
        return _arch_template(tiling)
    return _spec_layout(SPEC.get(builder, {}), tiling)


def _spec_layout(spec: dict, tiling: str):
    """The wrapped layout a builder's knobs count copies of: the donut's own
    torus layout (``_torus_template``) for the builder that declares
    ``torus``, otherwise the layout every wrapped surface glues
    (``_wrap_template``). The tile measures below are cached per layout, so
    the donut and the strips of one tiling never read each other's."""
    from minesweeper.boards.tilings import _torus_template, _wrap_template

    return (_torus_template(tiling) if spec.get("torus")
            else _wrap_template(tiling))


def _rolled_flat(builder: str) -> bool:
    """The surfaces a flat sheet rolls onto with little or no stretching."""
    return "cylinder" in builder or "mobius" in builder


def _mobius_band_clamped(builder: str, spec: dict, trial: list) -> bool:
    """Does the immersion have to narrow this Mobius band to draw it?

    ``arch_mobius_board`` draws a band as wide as the window is tall, which is
    what keeps its tiles their planar shape -- but only up to
    ``MOBIUS_HALF_WIDTH``, past which the loop's hole closes to a point and the
    band folds through its own axis. Beyond that the extra rows buy no width at
    all: they are squeezed into the same band, so every tile is stretched
    further round the loop and nothing is gained. Measured, the staggered
    triangular strip asked for a half-width of 1.09 and got 0.70, which drew it
    as a nearly closed disc of slivers three times longer than they are wide,
    where every uncapped strip in the catalogue draws its tiles at two.

    So a clamped window is rejected outright rather than scored: the board it
    draws is not the board the window describes, and the search's own aspect
    term -- which reads the window, not the drawing -- would go on rewarding
    rows that only make the tiles worse.
    """
    if builder != "arch_mobius_board":
        return False
    from minesweeper.boards.surfaces import MOBIUS_HALF_WIDTH, mobius_half_width

    try:
        template = _layout(builder, trial[0])
        ring, rows = trial[spec["size"][0]], trial[spec["size"][1]]
    except Exception:
        return False
    halves = ring if template.glide else 2 * ring
    length = halves * template.width / 2
    if length <= 0:
        return False
    strip = rows * template.height
    return mobius_half_width(strip, length) >= MOBIUS_HALF_WIDTH - 1e-9


def _closed_tube(builder: str) -> bool:
    """The surfaces whose *second* knob wraps as well as the first.

    A cylinder and a Mobius strip have an open second direction -- a rim and
    an edge -- so only the seam needs enough tiles around it. A donut and a
    Klein bottle close both ways, and a window one or two domains tall gives
    the tube a cross-section of three or four facets. So does the trefoil
    knot, which is a donut drawn round a knot.
    """
    return "torus" in builder or "klein" in builder or "trefoil" in builder


# how many windows to actually build per row; the rest are further from the
# target count than these and would lose on size anyway
CANDIDATE_LIMIT = 70
# ...and a much looser cap on the fallback net below. That net exists for the
# rows where a bar rejects every window near the target, and it is sorted by
# closeness to the target, so cutting it at seventy reproduces exactly the
# starvation it was added to relieve: the double donut's smallest legal easy
# window (8x8 per donut, 126 cells) sits 178 candidates down a list whose
# first 177 the knob floor throws out. Only the fallback passes build it, and
# only for a row nothing else could size, so the cost is a few hundred boards
# on the handful of rows that get there.
WIDE_CANDIDATE_LIMIT = 1500

# how lopsided an unrolled window may be before it reads as a hoop, not a board
MAX_WINDOW_ASPECT = 15.0

# Single rows whose size is decided by something this search cannot see, with
# the reason -- kept as they ship, for one difficulty only.
#
# The classic 9x9 and 16x16 boards are the classic boards: there is nothing to
# search. The classic *expert* board, 30x16, is not on this list. It is still
# the yardstick hard is calibrated against (`calibrate.CLASSIC`), but a flat
# board here is square, and the shipped square hard board is 22x22, searched
# and calibrated like any other row.
#
# A substitution board deals many windows onto its patch, and only those that
# play like the centred one (scripts/difficulty/windows.py) -- so the centred
# window has to be a *typical* one, and nothing here measures that. On the
# kite-and-dart hard board at 480 tiles it is not: the solver wins 0.55 of its
# games where the median window gives 0.42 (2.6 standard deviations out), and
# 3 windows of 96 played like it. Measured across the band, the centred window
# is typical at 450 tiles (0.41 against a median of 0.43), so that is the size.
PINNED_ROWS = {
    ("square", "easy"): "the classic beginner board",
    ("square", "medium"): "the classic intermediate board",
    ("kitedart", "hard"): "the centred window plays like a typical one at 450",
    # Two hyperbolic trims whose rims are mostly forced guesses: 4.8.12 at 259
    # cells calibrates to 6 mines (2.3%) where its 235 and 247 take 14, and
    # 4.12.12 at 253 to 3, fewer than its easy board's 4, where 289 takes 5.
    ("hyperbolic4812", "medium"): "259 cells is all coin flips at the rim; 247 plays like 235",
    ("hyperbolic41212", "medium"): "253 cells is all coin flips at the rim; 289 does not",
    # 3.16.16's triangles each see three 16-gons and nothing else, so a mine
    # on one is a coin flip more often than not: every medium trim from 193 to
    # 305 cells plays far under the target at its opening floor (0.43-0.76)
    # except 209, which calibrates. Fairness outranks the size band here.
    ("hyperbolic31616", "medium"): "the one medium trim that calibrates (209 cells, 18% under)",
    # 3.14.14's hard trims from 414 to 498 cells all take 7 to 11 mines; 484
    # took 8, fewer than its medium board's 9, and 442 takes 11.
    ("hyperbolic31414", "hard"): "484 cells took fewer mines than medium; 442 does not",
}


def _defaults(builder: str) -> list:
    """The builder's own default for each positional arg."""
    import inspect

    params = list(inspect.signature(P._JSON_BUILDERS[builder]).parameters.values())
    return [
        p.default if p.default is not inspect.Parameter.empty else None
        for p in params
    ]


def _pad(builder: str, args: list, upto: int) -> list:
    """Make ``args`` long enough to address index ``upto``.

    A preset may stop before a trailing arg it is happy to default (plenty of
    torus rows omit the tube radius), but the search needs to *set* it.
    """
    out = list(args)
    defaults = _defaults(builder)
    while len(out) <= upto:
        out.append(defaults[len(out)])
    return out


def _build(builder: str, args: list):
    return P._JSON_BUILDERS[builder](*args)


def _topology_ok(mode: str, board) -> bool:
    """A wrapped board must still be the surface it claims to be."""
    try:
        surface = surface_of(mode)
    except Exception:
        return True
    if surface is None or not getattr(surface, "is_3d", False):
        return True
    want = surface.boundary_components
    try:
        if boundary_components(board) != want:
            return False
        # ...and, on a closed surface, the genus with it: a window that glues
        # its seam wrong is still closed. Read off the SurfaceSpec rather than
        # assumed zero -- the double torus is -2.
        if want == 0 and euler_characteristic(board) != surface.euler:
            return False
    except Exception:
        return False
    return True


def shows_tiling(args: list, board) -> bool:
    """Does the window show the tiling it is named after?

    Asked of the 2-uniform tilings and their 2-isohedral duals, the ones a
    window can miss: every interior
    vertex of any other periodic board has the tiling's one configuration, but
    a 2-uniform one has two, and a strip of a tiling built in courses can hold
    only one of them. ``cylsquarerows3`` easy was 23 domains round and a third
    of one long -- three square courses and no triangle course, the square
    tiling under another name -- and three more easy cylinders of the
    one-edge-wide course tilings showed one vertex type of their two. The
    aspect term had spent their cells going round the tube, which is what it
    is for; nothing said a window has to reach far enough along it to be the
    tiling at all. A hard bar, like the topology one: no other measure trades
    against it.
    """
    from minesweeper.boards.tilings import ARCH_TILINGS

    tiling = next((t for t in ARCH_TILINGS
                   if args and t.key == args[0] and t.vertex_types), None)
    if tiling is None:
        return True
    # a 2-isohedral tiling carries its primal's vertex types, which are its
    # own two *tiles* (see `tile_types_shown`), so the window must hold an
    # interior tile of each rather than a vertex of each
    shown = (tile_types_shown if tiling.family == "2-isohedral"
             else vertex_types_shown)
    return len(shown(board, tiling.vertex_types)) == len(tiling.vertex_types)


def _candidate_values(current, coarse: bool, domains: bool = True,
                      floor: int = 1) -> list:
    """Values to try for one size knob.

    The Archimedean builders count *domain copies*, each worth several cells,
    so several dozen is plenty. The plain surface builders count **cells**, and
    the shipped presets already go well past that -- ``mobiustri`` hard was 49
    around -- so they need a much wider range. Capping them at 40 leaves the
    search no long-and-thin window at 480 cells and it settles for a squarish
    one whose triangles are badly stretched.

    Sixty domains rather than forty, because a domain can be one tile wide: a
    staggered-triangular Mobius strip has to be about 47 domains around before
    it is long enough that the immersion can draw its 480 cells without
    narrowing the band (see ``_mobius_band_clamped``), and at forty there was
    no such window in the grid at all. Windows are filtered on their product
    before any board is built, so the wider range costs a list, not a search.
    """
    if coarse:  # a fractal level is a whole substitution step -- up to ten,
        # for the rep-2 isosceles right triangle, which needs eight to reach
        # 256 cells (the walk stops as soon as a level overshoots, so the
        # faster growers never build the big ones)
        return list(range(1, 11))
    if isinstance(current, float) and not float(current).is_integer():
        frac = current - math.floor(current)
        return [n + frac for n in range(1, 31)]
    return list(range(floor, 61 if domains else 161))


def _cylinder_rows(tiling: str, limit: int = 40) -> list[float]:
    """The row counts ``arch_cylinder_board`` will accept for a tiling: those
    that land the strip's centre line on one of the template's flip levels."""
    from minesweeper.boards.tilings import _wrap_template

    template = _wrap_template(tiling)
    half = template.height / 2
    fractions = {round(((flip - template.cut) / half) % 1.0, 6)
                 for flip in template.flips}
    rows = {round(whole + fraction, 6)
            for fraction in fractions for whole in range(limit)}
    # half a domain is a real window, not a degenerate one: a Laves domain
    # can be a dozen cells tall, and the tilings whose only flip level is
    # halfway up (deltoidal, triakis) have nothing shorter to offer an easy
    # board. What rules out a bracelet is MIN_RING, further down.
    return sorted(value for value in rows if value > 0.25)


def _mobius_rows(tiling: str, limit: int = 31) -> list[float]:
    """The row counts ``arch_mobius_board`` will accept for a tiling: those
    that make ``rows + 2*cut/height`` whole, so the seam glues the band's rim
    to itself through the template's mirror.

    Enumerated rather than read off the seed's fractional part, for the same
    reason as ``_cylinder_rows``: a band under one domain tall is a real
    window. Every uniform domain is short enough that a Mobius strip of it is
    at least one domain across, but a 2-uniform domain can be four to nine
    edges tall -- ``trirhombitrihex`` is 4.7 -- and its easy band is five
    sevenths of one, which ``n + frac`` from ``n = 1`` never offered.
    """
    from minesweeper.boards.tilings import _wrap_template

    template = _wrap_template(tiling)
    fraction = round((-2 * template.cut / template.height) % 1.0, 6) % 1.0
    return [value for value in (round(whole + fraction, 6)
                                for whole in range(limit)) if value > 0.25]


def _flat_patch(tiling: str) -> dict:
    """A patch of the flat tiling big enough to cut any hard window from:
    each tile's centroid and side count, its vertices and its edge midpoints,
    in the template's own units. Shared by the two helpers below."""
    from minesweeper.boards.tilings import _arch_template

    template = _arch_template(tiling)
    width, height = template.width, template.height
    # the hard band's top, in domain areas, with room to spare on every side
    side = math.sqrt(1.4 * TARGETS["hard"] * width * height / len(template.cells))
    span_x = math.ceil(side / width) + 6
    span_y = math.ceil(side / height) + 6

    def position(key):
        m, n, tag = key
        vx, vy = template.verts[tag]
        return (m * width + vx, n * height + vy)

    tiles, vertices, midpoints, corners = [], set(), set(), []
    for m in range(span_x):
        for n in range(span_y):
            for _, refs in template.cells:
                points = [position((m + dm, n + dn, tag)) for tag, dm, dn in refs]
                tiles.append((sum(x for x, _ in points) / len(points),
                              sum(y for _, y in points) / len(points), len(points)))
                corners.append(points)
                for i, (x, y) in enumerate(points):
                    nx_, ny_ = points[(i + 1) % len(points)]
                    vertices.add((round(x, 9), round(y, 9)))
                    midpoints.add((round((x + nx_) / 2, 9), round((y + ny_) / 2, 9)))
    return dict(template=template, tiles=tiles, vertices=vertices,
                midpoints=midpoints, corners=corners,
                middle=(span_x * width / 2, span_y * height / 2))


_FLAT_PATCHES: dict[str, dict] = {}


def _patch(tiling: str) -> dict:
    if tiling not in _FLAT_PATCHES:
        _FLAT_PATCHES[tiling] = _flat_patch(tiling)
    return _FLAT_PATCHES[tiling]


def flat_centres(tiling: str) -> list[tuple[float, float]]:
    """Every point a flat window of ``tiling`` can be centred on and stay
    symmetric: its half-turn centres, one per class under translation, in
    domain coordinates.

    ``archimedean_board`` centres on one of these by default -- the template's
    declared centre, or its biggest tile -- and it is usually the most
    symmetric one. But a window's size is a whole number of *rows about the
    centre*, so the centre decides which sizes are square at all: a three-brick
    basket weave centred where four blocks meet has square windows of four
    blocks and six blocks (48 and 108 bricks) and nothing between, while one
    centred on a block has five (75). So the search tries every one.

    A symmetry centre lies on a tile centroid, a vertex or an edge midpoint, so
    those are the candidates, and a candidate is kept when a half turn about it
    maps every tile near it onto a tile with as many sides. A tiling with no
    half turn at all (three-scale triangular) has none, and keeps its default.
    """
    patch = _patch(tiling)
    template = patch["template"]
    width, height = template.width, template.height
    tol = 1e-5

    def key(x, y, sides):
        return (round(x / tol), round(y / tol), sides)

    # tiles by centroid and side count, and the vertices with them: a set of
    # centroids can be centrally symmetric when the tiles are not (the
    # three-scale triangular tiling's up and down triangles share one lattice)
    present = ({key(x, y, s) for x, y, s in patch["tiles"]}
               | {key(x, y, 0) for x, y in patch["vertices"]})
    mx, my = patch["middle"]
    # far enough to see several domains, never past the patch's own edge
    reach = min(2.5 * max(width, height), min(mx, my) / 2)
    near = [(x, y, s) for x, y, s in patch["tiles"]
            if abs(x - mx) <= reach + 2 * width and abs(y - my) <= reach + 2 * height]
    near += [(x, y, 0) for x, y in patch["vertices"]
             if abs(x - mx) <= reach + 2 * width and abs(y - my) <= reach + 2 * height]

    def maps_onto_itself(motion, cx, cy) -> bool:
        for x, y, s in near:
            if abs(x - cx) > reach or abs(y - cy) > reach:
                continue
            rx, ry = motion(x, y)
            if not any(key(rx + dx * tol, ry + dy * tol, s) in present
                       for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                return False
        return True

    def is_centre(cx, cy) -> bool:
        return maps_onto_itself(lambda x, y: (2 * cx - x, 2 * cy - y), cx, cy)

    def translates(a, b) -> bool:
        """Is ``b`` ``a`` moved by a translation of the tiling? Then the two
        centre the same windows, and only one is worth searching."""
        tx, ty = b[0] - a[0], b[1] - a[1]
        return maps_onto_itself(lambda x, y: (x + tx, y + ty), a[0], a[1])

    # one domain's worth of candidates, from the copy at the middle
    ox = math.floor(mx / width) * width
    oy = math.floor(my / height) * height
    points = ({(x, y) for x, y, _ in patch["tiles"]}
              | patch["vertices"] | patch["midpoints"])
    found: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for x, y in sorted(points):
        if not (ox - 1e-9 <= x < ox + width - 1e-9
                and oy - 1e-9 <= y < oy + height - 1e-9):
            continue
        domain = (round((x - ox) % width, 6) % round(width, 6),
                  round((y - oy) % height, 6) % round(height, 6))
        if any(domain == seen for seen, _ in found):
            continue
        if not is_centre(x, y):
            continue
        if any(translates(point, (x, y)) for _, point in found):
            continue
        found.append((domain, (x, y)))
    # the builder's own centre first, so a tie keeps the window the builder
    # would have cut anyway (and the preset needs no `centre` argument)
    own = template.centre
    centres = [domain for domain, _ in found]
    if own is not None:
        centres.sort(key=lambda c: not any(
            translates((c[0] + ox, c[1] + oy), (own[0] + ox, own[1] + oy))
            for _ in [0]))
    return centres


def flat_window_values(tiling: str, centre: tuple[float, float],
                       axis: int) -> list[float]:
    """The window extents worth trying about ``centre`` along ``axis``, in
    domains (``archimedean_board``'s ``nx``/``ny``).

    A tile is on the board when it fits in the window whole, so along one
    axis it needs the window's half-extent to reach its farthest corner from
    the centre, and the board changes only as the edge passes one of those
    reaches. Each extent offered is the midpoint between two consecutive ones:
    every distinct window, and none with a corner on its edge, where a
    rounding error would decide whether the tile is in.
    """
    patch = _patch(tiling)
    template = patch["template"]
    unit = template.width if axis == 0 else template.height
    mx, my = patch["middle"]
    cx = centre[0] + math.floor(mx / template.width) * template.width
    cy = centre[1] + math.floor(my / template.height) * template.height
    middle = cx if axis == 0 else cy
    # reaches the patch has whole: two domains short of its edge on this axis
    limit = (mx if axis == 0 else my) - 2 * unit
    reaches = sorted({round(max(abs(point[axis] - middle) for point in points), 6)
                      for points in patch["corners"]})
    reaches = [r for r in reaches if r <= limit]
    values = []
    for low, high in zip(reaches, reaches[1:]):
        value = round((low + high) / unit, 3)  # 2 * midpoint / unit
        half = value * unit / 2
        if low + 1e-4 < half < high - 1e-4:
            values.append(value)
    return values


def _flat_grids(tiling: str, target: int, limit: int, loose: bool = False) -> list[list]:
    """Candidate ``[nx, ny, centre]`` windows for a flat Archimedean board,
    nearest the target size and squarest first (both estimated from the
    extents alone -- nothing is built here).

    The estimate is of the board, not of the box: a tile is kept only when it
    fits whole, so a band about a tile wide round the inside of the box holds
    the tiles that do not, and what the board covers is the box less that
    band. Read off the bare box, the estimate put every right-sized window
    past the cut -- a kisrhombille box that holds 84 tiles is half again the
    area of 84 tiles -- and the search never built one.
    """
    from minesweeper.boards.tilings import _arch_template

    template = _arch_template(tiling)
    width, height = template.width, template.height
    per = len(template.cells)
    tile = math.sqrt(width * height / per)  # a typical tile's width
    lo, hi = (0.25, 4.0) if loose else (0.7, 1.35)
    out = []
    for centre in flat_centres(tiling) or [None]:
        at = centre if centre is not None else (0.0, 0.0)
        xs = flat_window_values(tiling, at, 0)
        ys = flat_window_values(tiling, at, 1)
        for a in xs:
            for b in ys:
                across, down = a * width - tile, b * height - tile
                if across <= 0 or down <= 0:
                    continue
                cells = across * down / (tile * tile)
                if not lo * target <= cells <= hi * target:
                    continue
                estimate = (abs(math.log(cells / target))
                            + FLAT_ASPECT_WEIGHT * abs(math.log(across / down)))
                out.append((estimate, [a, b, list(centre) if centre else None]))
    out.sort(key=lambda row: row[0])
    return [grid for _, grid in out[:limit]]


def _same_board(one, other) -> bool:
    """Do two flat boards draw the same tiles?

    Up to a ten-thousandth of the board: a template's vertices are stored to
    six decimals, so the same window cut from another copy of the domain sits
    a few 1e-7 off, which is not a different board.
    """
    if len(one.polygons) != len(other.polygons) or not one.width or not other.width:
        return False
    if abs(one.width / other.width - 1) > 1e-4 or abs(one.height / other.height - 1) > 1e-4:
        return False

    def shape(board):
        unit = board.width / 1e4
        return sorted(tuple(sorted((round(x / unit), round(y / unit)) for x, y in polygon))
                      for polygon in board.polygons.values())
    return shape(one) == shape(other)


def _area(polygon) -> float:
    return abs(sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1)
                   in zip(polygon, polygon[1:] + polygon[:1]))) / 2


def fill(board) -> float:
    """How much of a flat board's bounding box its tiles cover, in (0, 1]."""
    box = (board.width or 0) * (board.height or 0)
    if not box:
        return 1.0
    return min(1.0, sum(_area(list(p)) for p in board.polygons.values()) / box)


def loose_tiles(board) -> int:
    """Tiles that share no edge with the rest of the board -- hung on by a
    single corner, like the kisrhombille's triangles at a window's corners.

    A window cut between rows of centroids can keep one: its centroid is in,
    every tile it shared an edge with is out. It is a tile the player sees
    float off the board, and a cell whose only neighbours meet it at a point
    says almost nothing about them. An edge is a pair of corners, so a
    T-vertex tiling's split edge matches the small tile's whole one.
    """
    def key(point):
        return (round(point[0], 3), round(point[1], 3))

    owners: dict = {}
    for cell, polygon in board.polygons.items():
        points = [key(p) for p in polygon]
        for a, b in zip(points, points[1:] + points[:1]):
            owners.setdefault(frozenset((a, b)), []).append(cell)
    shared = {cell for cells in owners.values() if len(cells) > 1 for cell in cells}
    return sum(1 for cell in board.polygons if cell not in shared)


def _straight_grain_edges(tiling: str, board) -> bool:
    """Does a grained tiling's window end on each grain line in one straight
    run? ``test_the_edge_is_one_straight_run``'s own measure, imported as
    `_symmetric_enough` imports the symmetry one: a window ends on the grain
    by construction, but peeling a near-twin off its rim can take a tile out
    of the middle of that edge and leave a notch."""
    try:
        from minesweeper.boards.tilings import _arch_template
        from tests.test_boards import _outline_at
    except Exception:
        return True  # tooling should not fail because the suite moved
    template = _arch_template(tiling)
    polygons = list(board.polygons.values())
    for axis, period in enumerate(template.grain):
        if not period:
            continue
        other = 1 - axis
        values = [point[other] for p in polygons for point in p]
        low, high = min(values), max(values)
        for side in (max, min):
            edge = side(point[axis] for p in polygons for point in p)
            on = [abs(_outline_at(polygons, axis, other,
                                  low + (high - low) * (i + 0.5) / 400, side) - edge) < 1e-6
                  for i in range(400)]
            if sum(1 for i, here in enumerate(on) if here and (i == 0 or not on[i - 1])) != 1:
                return False
    return True


def window_symmetries(board) -> int:
    """The order of a flat board's symmetry group about its own centre: how
    many of the square's eight motions -- the identity, the half and quarter
    turns, the two axis mirrors and the two diagonal ones -- carry every tile
    onto a tile with as many sides.

    The symmetry *bar* (``_symmetric_enough``) asks only for the half turn and,
    on a reflective tiling, a mirror. This is what tells two windows that pass
    it apart: a square window on a square tiling's four-fold centre keeps the
    quarter turn and both diagonals as well, and a rectangle cannot.
    """
    tiles = []
    for polygon in board.polygons.values():
        tiles.append((sum(x for x, _ in polygon) / len(polygon),
                      sum(y for _, y in polygon) / len(polygon), len(polygon)))
    if not tiles:
        return 1
    cx = sum(x for x, _, _ in tiles) / len(tiles)
    cy = sum(y for _, y, _ in tiles) / len(tiles)
    edge = min(math.dist(p[i], p[(i + 1) % len(p)])
               for p in board.polygons.values() for i in range(len(p)))
    tol = 0.05 * edge
    grid: dict = {}
    for x, y, s in tiles:
        grid.setdefault((round(x / tol), round(y / tol)), []).append((x, y, s))

    def present(x, y, s) -> bool:
        gx, gy = round(x / tol), round(y / tol)
        return any(abs(px - x) < tol and abs(py - y) < tol and ps == s
                   for i in (-1, 0, 1) for j in (-1, 0, 1)
                   for px, py, ps in grid.get((gx + i, gy + j), ()))

    motions = (
        lambda dx, dy: (-dx, -dy),   # half turn
        lambda dx, dy: (-dy, dx),    # quarter turn
        lambda dx, dy: (-dx, dy),    # mirror across the vertical axis
        lambda dx, dy: (dx, -dy),    # ...and the horizontal one
        lambda dx, dy: (dy, dx),     # the two diagonals
        lambda dx, dy: (-dy, -dx),
        lambda dx, dy: (dy, -dx),    # three-quarter turn
    )
    order = 1
    for motion in motions:
        if all(present(cx + mx, cy + my, s)
               for x, y, s in tiles for mx, my in [motion(x - cx, y - cy)]):
            order += 1
    return order


def _rescale(builder: str, spec: dict, trial: list, before) -> list:
    """Keep a flat board the size on screen it already was.

    A flat board's trailing arg is a pixel scale, and each family has its own
    convention for it -- the classic board keeps a constant *cell* size, the
    Archimedean rows a constant board *width*. Rather than impose one, hold the
    board's width steady and let the extra cells be smaller, which is what the
    hand-tuned rows were already doing as difficulty rose.
    """
    if spec.get("kind") != "scale" or spec.get("shape") is None:
        return trial
    if builder == "square_board":
        # the classic board keeps the classic cell, whatever its size
        return trial
    trial = _pad(builder, trial, spec["shape"])
    probe_args = list(trial)
    probe_args[spec["shape"]] = 1.0
    try:
        unit = _build(builder, probe_args)
        if unit.width and getattr(before, "width", 0):
            trial[spec["shape"]] = round(before.width / unit.width, 3)
    except Exception:
        pass
    return trial


def _symmetric_enough(mode: str, board, is_flat: bool) -> bool:
    """Does a flat board still read as a symmetric window of its tiling?

    The board-shape convention (the ``AGENT NOTE`` in ``boards/tilings.py``)
    says a symmetric tiling must give a symmetric board, and
    ``test_flat_board_is_symmetric`` is what enforces it. That test's measure is
    imported here rather than reimplemented -- a second copy of a subtle
    geometric check is a second thing to drift -- and imported lazily, since it
    drags in the whole test module.
    """
    if not is_flat:
        return True
    try:
        from tests.test_boards import _ARCH_CONFIGS, _NO_HALF_TURN, TestArchimedean
    except Exception:
        return True  # tooling should not fail because the suite moved
    # Only the Archimedean windows are held to this. The named shaped boards --
    # triangle, hexhex, hextri, hextriangle, squarediamond -- are deliberately *not*
    # rectangles but polygons of their tiling's own symmetry, and a triangle
    # has three-fold symmetry, not the two-fold the measure looks for. Applied
    # to them it rejects every real board and leaves the degenerate one-cell
    # patch, which is trivially symmetric and not a game.
    if mode not in _ARCH_CONFIGS or mode in _NO_HALF_TURN:
        return True
    try:
        rotation = TestArchimedean._symmetry(
            board, lambda cx, cy, x, y: (2 * cx - x, 2 * cy - y)
        )
        # exactly, as the test asks: a window cut midway between rows of
        # centroids about a true half-turn centre has every tile's partner,
        # and one about a point that only nearly is one is the wrong window
        if rotation < 1.0:
            return False
        if mode in TestArchimedean.REFLECTIVE:
            lr = TestArchimedean._symmetry(
                board, lambda cx, cy, x, y: (2 * cx - x, y)
            )
            tb = TestArchimedean._symmetry(
                board, lambda cx, cy, x, y: (x, 2 * cy - y)
            )
            if max(lr, tb) < 1.0:
                return False
    except Exception:
        return True
    return True


def _window_aspect(builder: str, spec: dict, trial: list) -> float:
    """How far the *unrolled* window is from square, as a ratio >= 1.

    A cylinder and a Mobius strip are developable -- rolling a flat sheet into
    a tube distorts nothing -- so cell distortion is blind to their
    proportions, and without this a search that only minimises distortion is
    free to return a 40-around, 1-row bracelet. Measured in the tiling's own
    domain units where there are any -- whole domains, so a glide seam's
    half-domain ring knob does not read as twice the loop it is (see
    ``_wrap_copies``) -- and in raw knob counts otherwise.

    The cap this feeds is deliberately loose. These boards are *meant* to be
    long and thin: the wrapped surfaces have always been many cells around and
    few across (``mobius_triangle_board(28, 4, ...)``), and their triangles are
    only near-equilateral when they are. A tight cap here rejects the good
    windows and keeps a squarer one whose cells are badly stretched.
    """
    knobs = spec["size"]
    if len(knobs) != 2:
        return 1.0
    a, b = _wrap_copies(spec, trial, 0), trial[knobs[1]]
    if not a or not b:
        return float("inf")
    if spec.get("unit"):
        # Counts are not lengths on the triangle and hex lattices: a ring of 64
        # triangles is 32 sides long, and four rows are 3.5 sides tall, so the
        # knob ratio of 16 is a window of 9. Nothing else ever came near the
        # cap for it to matter -- but the trefoil is a knot about seven tubes
        # long, and read in counts the cap refused its best triangle windows.
        # Declared per builder (only the trefoil's) so no row already shipped
        # moves under it.
        a, b = a * spec["unit"][0], b * spec["unit"][1]
    if spec.get("lead"):
        try:
            template = _layout(builder, trial[0])
            a, b = a * template.width, b * template.height
        except Exception:
            pass
    ratio = a / b
    return max(ratio, 1 / ratio)


_TILE_SPAN: dict[tuple[str, bool], tuple[float, float]] = {}


def _tile_span(tiling: str, torus: bool = False) -> tuple[float, float]:
    """Median tile width and height in one domain of an Archimedean template.

    A wrap knob counts *domain copies*, and a domain is anything from one tile
    wide (the stacked bond) to nearly four (truncated hexagonal). Dividing the
    domain's size by this turns a knob into the number of tiles that direction
    actually closes over, which is what ``MIN_RING`` and ``MIN_TUBE`` mean.
    """
    if (tiling, torus) not in _TILE_SPAN:
        import statistics

        template = _spec_layout({"torus": torus}, tiling)
        widths, heights = [], []
        for _name, refs in template.cells:
            xs = [template.verts[tag][0] + dm * template.width
                  for tag, dm, _dn in refs]
            ys = [template.verts[tag][1] + dn * template.height
                  for tag, _dm, dn in refs]
            widths.append(max(xs) - min(xs))
            heights.append(max(ys) - min(ys))
        _TILE_SPAN[tiling, torus] = (statistics.median(widths) or 1.0,
                                     statistics.median(heights) or 1.0)
    return _TILE_SPAN[tiling, torus]


_TILE_FRACTIONS: dict[tuple[str, bool],
                      tuple[tuple[float, ...], tuple[float, ...]]] = {}


def tile_fractions(tiling: str, torus: bool = False
                   ) -> tuple[tuple[float, ...], tuple[float, ...]]:
    """Every tile's width and height, as fractions of one domain.

    The median span above answers "how many tiles is a domain"; this answers
    "how much of a domain is each tile", which is the question a fold asks (see
    ``MAX_TILE_TURN`` and ``MAX_FACET_STEP``). The two part company exactly
    where a domain holds tiles of very different sizes -- the three-brick
    basket weave's median height is a sixth of its domain and its largest a
    half.

    Measured to the tile's **anchors**, not to its own corners: a vertex the
    tiling runs through is placed on the chord between the corners its line
    runs between (``_straight_vertices``, ``_wrapped_positions``), so a tile
    cornered on such vertices does not cut a chord of its own -- it is a strip
    of the bigger flat patch they span, and that patch is the facet the fold is
    a property of. The three-brick basket weave is the case: its bricks are
    thirds of a square block, and once the block is flat the tube is a ring of
    whole blocks rather than a ring of bricks a third the depth of the ones
    beside them.
    """
    if (tiling, torus) not in _TILE_FRACTIONS:
        template = _spec_layout({"torus": torus}, tiling)
        widths, heights = [], []
        for _name, refs in template.cells:
            corners = []
            for tag, dm, dn in refs:
                rule = template.straight.get(tag)
                if rule is None:
                    corners.append((tag, dm, dn))
                    continue
                _t, (tag_a, dm_a, dn_a), (tag_b, dm_b, dn_b) = rule
                corners.append((tag_a, dm + dm_a, dn + dn_a))
                corners.append((tag_b, dm + dm_b, dn + dn_b))
            xs = [template.verts[tag][0] + dm * template.width
                  for tag, dm, _dn in corners]
            ys = [template.verts[tag][1] + dn * template.height
                  for tag, _dm, dn in corners]
            widths.append((max(xs) - min(xs)) / template.width)
            heights.append((max(ys) - min(ys)) / template.height)
        _TILE_FRACTIONS[tiling, torus] = (tuple(widths) or (1.0,),
                                          tuple(heights) or (1.0,))
    return _TILE_FRACTIONS[tiling, torus]


def widest_tile(tiling: str, torus: bool = False) -> tuple[float, float]:
    """The biggest tile's width and height, as fractions of one domain."""
    widths, heights = tile_fractions(tiling, torus)
    return max(widths), max(heights)


def _wrap_copies(spec: dict, trial: list, axis: int) -> float:
    """How many whole domain copies the window closes over along ``axis``.

    Not always the knob: a Mobius strip and a Klein bottle glue their seam
    through the template's horizontal mirror, and a tiling whose mirror is a
    *glide* -- mirror plus half a domain: snub square, Cairo, staggered
    triangular and both basket weaves -- takes its ring knob in half-domains,
    which must then be odd for the seam to close. Read
    straight, the knob says a `kleinbasketweave` ring is twice the loop it is,
    and every measure below that divides by it halves what a tile actually
    spans.
    """
    knobs = spec["size"]
    copies = float(trial[knobs[axis]])
    if axis == 0 and spec.get("halves"):
        try:
            from minesweeper.boards.tilings import _wrap_template

            if _wrap_template(trial[0]).glide:
                copies /= 2
        except Exception:
            pass
    return copies


def _knot_tube_turn(builder: str, trial: list) -> float:
    """What fraction of the trefoil's tube one tile spans: ``MAX_TILE_TURN``
    for the plain trefoil builders, whose knobs count cells.

    On a donut the curvature does this job -- a tube two cells round is two
    flat plates, and cell distortion sees them bent through the ring. On the
    knot it does not: two rows round the tube put both faces of a cell pair on
    the same four points, and the distortion score rates those coincident
    plates as near-perfect rectangles (1.07, the best window it was offered).
    So the quarter turn is counted directly. A square or a triangle spans one
    row of ``tube``; a hexagon of the offset lattice spans 4 of the ``3 *
    rows`` vertex steps round the tube, so it needs six rows.
    """
    if builder == "trefoil_hex_board":
        return 4 / (3 * trial[0])
    if builder in ("trefoil_board", "trefoil_triangle_board"):
        return 1 / trial[1]
    return 0.0


def _tile_turn(spec: dict, trial: list, axis: int) -> float:
    """What fraction of a closing direction the widest tile spans.

    Zero -- nothing to reject -- for the builders whose knobs count cells
    rather than domain copies: there one tile *is* one step of the knob, so
    ``MIN_RING`` and ``MIN_WRAP_CELLS`` already say this.
    """
    knobs = spec["size"]
    if not spec.get("lead") or axis >= len(knobs):
        return 0.0
    try:
        copies = _wrap_copies(spec, trial, axis)
        if not copies:
            return float("inf")
        return widest_tile(trial[0], bool(spec.get("torus")))[axis] / copies
    except Exception:
        return 0.0


def _facet_step(spec: dict, trial: list, axis: int) -> float:
    """How far the deepest tile chord sits inside the shallowest, over the
    radius, around a closing direction (see ``MAX_FACET_STEP``).

    Zero for the builders whose knobs count cells: there every tile takes the
    same bite of the turn, so a prism is all they can be.
    """
    knobs = spec["size"]
    if not spec.get("lead") or axis >= len(knobs):
        return 0.0
    try:
        copies = _wrap_copies(spec, trial, axis)
        if not copies:
            return float("inf")
        sags = [1 - math.cos(math.pi * min(fraction / copies, 1.0))
                for fraction in tile_fractions(trial[0], bool(spec.get("torus")))[axis]]
        return max(sags) - min(sags)
    except Exception:
        return 0.0


def _wrap_cells(builder: str, spec: dict, trial: list, axis: int) -> float:
    """How many tiles the window closes over along ``axis`` (0 = seam, 1 = tube).

    The plain surface builders take the count in cells already; the
    Archimedean ones take it in domain copies -- half-domains on a glide seam,
    which ``_wrap_copies`` folds back -- so it is converted.
    """
    knobs = spec["size"]
    if axis >= len(knobs):
        return float("inf")
    count = _wrap_copies(spec, trial, axis)
    if not spec.get("lead"):
        return float(count)
    try:
        template = _layout(builder, trial[0])
    except Exception:
        return float(count)
    domain = template.width if axis == 0 else template.height
    # the slack absorbs the float division: a ring of exactly MIN_RING tiles
    # must not fail the bar because the width divides to 11.9999996
    return count * domain / _tile_span(trial[0], bool(spec.get("torus")))[axis] + 1e-6


def _rolled_screen_aspect(builder: str, spec: dict, trial: list) -> float:
    """How far a rolled board is from square *as drawn*, as a ratio >= 1.

    A cylinder's unrolled window and its silhouette are not the same shape:
    rolling a window of circumference ``c`` into a tube of height ``h`` draws a
    rectangle ``c / pi`` wide by ``h`` tall, so the square *window* the plain
    aspect term asks for is a tube three times taller than it is wide -- which
    is what every cylinder in the catalogue had become. Squaring the silhouette
    instead means an unrolled window about pi times wider than it is tall.

    Neither extreme is the answer on its own, which is why this is a term in
    the score rather than a bar: it pulls toward a square silhouette while cell
    distortion pulls back toward a square window, and the boards land between.
    """
    ratio = _window_aspect(builder, spec, trial)
    if not math.isfinite(ratio):
        return ratio
    knobs = spec["size"]
    a, b = _wrap_copies(spec, trial, 0), trial[knobs[1]]
    if not a or not b:
        return float("inf")
    if spec.get("lead"):
        try:
            template = _layout(builder, trial[0])
            a, b = a * template.width, b * template.height
        except Exception:
            pass
    drawn = (a / math.pi) / b
    return max(drawn, 1 / drawn)


_CORNERS: dict[str, dict[str, tuple[int, ...]]] = {}


def corner_indices(tiling: str) -> dict[str, tuple[int, ...]]:
    """Which vertices of each template cell are real corners, by cell name.

    A tiling that is not edge to edge -- the isogonal families and four of the
    five bonds -- carries **T-vertices**: the corner of a neighbour landing in
    the middle of this tile's edge, recorded by ``_insert_t_vertices`` so the
    shared-vertex adjacency still finds that neighbour. It sits at 180 degrees
    and is no corner of the shape, so an edge it splits must be measured whole
    or a square reads as a tile with two long sides and two short ones. This is
    the same thing ``tests/test_boards._corners`` drops and the renderer's
    shape colouring drops, decided here on the **flat** template, where a
    T-vertex is exactly collinear -- on a wrapped board the surface bends it,
    and on the stretched windows this measure exists to reject it can bend it
    further than a real corner.
    """
    if tiling not in _CORNERS:
        from minesweeper.boards.tilings import _arch_template

        template = _arch_template(tiling)
        out = {}
        for name, refs in template.cells:
            points = [(dm * template.width + template.verts[tag][0],
                       dn * template.height + template.verts[tag][1])
                      for tag, dm, dn in refs]
            n = len(points)
            keep = []
            for i in range(n):
                (bx, by), (px, py), (ax, ay) = points[i - 1], points[i], points[(i + 1) % n]
                v1, v2 = (bx - px, by - py), (ax - px, ay - py)
                angle = abs(math.atan2(v1[0] * v2[1] - v1[1] * v2[0],
                                       v1[0] * v2[0] + v1[1] * v2[1]))
                if abs(angle - math.pi) > 1e-3:
                    keep.append(i)
            out[name] = tuple(keep)
        _CORNERS[tiling] = out
    return _CORNERS[tiling]


_PLANAR: dict[str, tuple[float, float, float]] = {}


class _Polygons:
    """The one attribute ``edge_ratio`` reads, so a bare polygon dict can be
    measured without building a board around it."""

    def __init__(self, polygons: dict):
        self.polygons = polygons


def planar_shape(tiling: str) -> tuple[float, float, float]:
    """A tiling's own ``(distortion mean, p90, edge ratio)``, measured flat.

    The shape half of this search is "cells as close to their planar shape as
    the surface allows", and every measure of it is a measure of *roundness*:
    ``cell_distortion`` scores a tile against the regular polygon of the same
    side count, ``edge_ratio`` against a tile whose edges are all one length.
    For a tiling of regular polygons those are the same thing -- the planar
    tile already scores 1.0, so the only way a window moves the number is by
    stretching. For a tiling whose tile is *meant* to be long they are not, and
    the difference is not a rounding error: a congruent-rectangle bond is a
    2-to-1 brick (a 3-to-1 one in the three-brick basket weave), which scores
    1.13 to 1.47 undistorted.

    Left uncorrected, the search reads "rounder" as "better" and spends the
    surface's free axis on *squaring the bricks* -- which is not a less
    distorted board but a differently distorted one, and on the stacked bond,
    whose adjacency is the square tiling's already, it is a torus with no
    bricks left to see. Measured against the tiling's own tile instead, the
    same donut keeps them: 21x11 at a tube radius of 0.28 draws its rectangles
    at 2.11 to 1 where the window that minimises absolute roundness draws them
    at 1.48, squarer than the plane.

    Taken off the **template** rather than off a built flat board: the two
    agree to a fraction of a percent (a board trims part-cells at its edges,
    which reweights the mix a little where a domain holds tiles of several
    sizes), and the template needs neither a preset nor a window to exist.
    T-vertices are counted here exactly as the board counts them -- kept for
    the isoperimetric measure, which sees a polygon's side count, and dropped
    by ``corner_indices`` for the edge ratio, which measures its sides.
    """
    if tiling not in _PLANAR:
        from minesweeper.boards.tilings import _arch_template

        template = _arch_template(tiling)
        polygons = {
            (0, 0, name): [(dm * template.width + template.verts[tag][0],
                            dn * template.height + template.verts[tag][1])
                           for tag, dm, dn in refs]
            for name, refs in template.cells
        }
        mean, p90 = distortion_summary(polygons)
        _PLANAR[tiling] = (mean, p90,
                           edge_ratio(_Polygons(polygons),
                                      corner_indices(tiling)))
    return _PLANAR[tiling]


def _planar_reference(spec: dict, trial: list | None) -> tuple[float, float, float]:
    """The planar shape to measure a candidate window against.

    ``(1.0, 1.0, 1.0)`` -- a perfectly round tile -- for the builders that are
    not Archimedean, which are the square, triangular and hexagonal surfaces
    whose planar tiles really are regular. There the deviation below is the
    plain roundness measure this search has always used.
    """
    if not spec.get("lead") or not trial:
        return (1.0, 1.0, 1.0)
    try:
        return planar_shape(trial[0])
    except Exception:
        return (1.0, 1.0, 1.0)


def _off_planar(value: float, planar: float) -> float:
    """How far one shape measurement sits from its planar reference, as a
    ratio >= 1 in whichever direction it missed."""
    if value <= 0 or planar <= 0:
        return float("inf")
    return max(value / planar, planar / value)


def edge_ratio(board, corners: dict[str, tuple[int, ...]] | None = None) -> float:
    """Median longest-to-shortest edge over the board's tiles.

    The suite already holds some modes to a bar on this
    (``TestPolygonShapes._EDGE_RATIO_LIMITS`` wants wrapped triangles
    near-equilateral), and it measures something the isoperimetric quotient
    does not: a tile can be the right roundness overall and still be built from
    one long edge and two short ones. Rather than copy those per-mode limits
    here, the search simply refuses to make any board's cells worse-shaped than
    it already found them.

    ``corners`` names the vertices that really are corners, per template cell
    name (see ``corner_indices``); without it a T-vertex's two half-edges are
    counted as two short sides, which stands the measure on its head. Measured
    that way an *undistorted* staggered-triangular donut scores 2.05 -- a whole
    edge against its neighbour's half -- and the 3.3-to-1 stretched one scores
    1.13, because the stretch happens to even the two out. The bar is a
    no-regression bar, so it then locks the search inside the stretched window
    it should be replacing.
    """
    ratios = []
    for cell, points in board.polygons.items():
        keep = None
        if corners is not None and isinstance(cell, tuple):
            keep = corners.get(cell[-1])
        if keep is not None:
            points = [points[i] for i in keep]
        n = len(points)
        if n < 3:
            continue
        edges = [math.dist(points[i], points[(i + 1) % n]) for i in range(n)]
        shortest = min(edges)
        if shortest > 0:
            ratios.append(max(edges) / shortest)
    if not ratios:
        return 1.0
    ratios.sort()
    return ratios[len(ratios) // 2]


def _score(mode: str, board, target: int, is_flat: bool,
           builder: str = "", spec: dict | None = None,
           trial: list | None = None) -> float:
    n = len(board.adjacency)
    size_penalty = abs(math.log(n / target))
    if not is_flat:
        # A flat board keeps every tile that fits its box, a rim near-twin
        # included, and is calibrated as drawn (the density and fairness
        # terms in `_refine_flat` price the guesses in); a strip peels its
        # near-twins and is pushed off windows that leave one it cannot.
        size_penalty += NEAR_TWIN_WEIGHT * near_twin_cells(board.adjacency) / n
    if spec is not None and spec.get("rigid"):
        return size_penalty
    if is_flat:
        shape_penalty = (FLAT_ASPECT_WEIGHT * math.log(aspect(board))
                         + FILL_WEIGHT * math.log(1 / max(fill(board), 1e-6)))
    else:
        mean, p90 = distortion_summary(board.polygons)
        # ...against the tiling's *own* tile, not against a regular polygon:
        # a window that rounds a brick off into a square has not undone the
        # wrap's distortion, it has added its own (see `planar_shape`).
        base_mean, base_p90, _ = _planar_reference(spec or {}, trial)
        shape_penalty = (math.log(_off_planar(mean, base_mean))
                         + 0.5 * math.log(_off_planar(p90, base_p90)))
        # A cylinder is developable and a Mobius strip nearly so: rolling a
        # sheet into a tube stretches almost nothing, so cell distortion is
        # blind to their proportions and the search is free to return a tube 6
        # cells around and 80 tall. On those two the window aspect is the only
        # signal there is, and it has to carry real weight -- the tiles may end
        # up a little more stretched, which on a strip is the right trade for a
        # board you can actually read.
        if spec is not None and trial is not None and _rolled_flat(builder):
            shape_penalty += ROLLED_ASPECT_WEIGHT * math.log(
                _rolled_screen_aspect(builder, spec, trial)
            )
        # ...and the fold, as a term as well as a bar. Where the bar has to be
        # dropped -- a domain of a dozen cells has too few copies to spend on
        # an 81-cell donut -- something still has to prefer the least folded of
        # the windows that are left, and nothing else here can see a fold at
        # all: distortion measures each tile's own shape and finds a plate
        # through the tube's axis perfectly well-proportioned.
        if spec is not None and trial is not None:
            axes = (0, 1) if _closed_tube(builder) else (0,)
            step = max(_facet_step(spec, trial, axis) for axis in axes)
            shape_penalty += FOLD_WEIGHT * max(step - MAX_FACET_STEP, 0.0)
    return size_penalty + SHAPE_WEIGHT * shape_penalty


def search(mode: str, builder: str, args: list, difficulty: str,
           density: bool = True) -> dict:
    """Best geometry for one (mode, difficulty), or the current one if the
    board has no size knob. ``density`` switches off the calibration of the
    flat shortlist (see DENSITY_WEIGHT), for a quick look at the geometry."""
    spec = SPEC[builder]
    target = TARGETS[difficulty]
    probe = _build(builder, args)
    is_flat = probe.__class__.__name__ == "Board"

    if (mode, difficulty) in PINNED_ROWS:
        return dict(args=list(args), cells=len(probe.adjacency), fixed=True,
                    reason=PINNED_ROWS[mode, difficulty])

    if not spec["size"]:
        return dict(args=list(args), cells=len(probe.adjacency), fixed=True,
                    reason="the cell count is the solid")

    knobs = spec["size"]
    coarse = spec.get("coarse", False)
    grow = spec.get("grow")

    best = None
    if grow is not None:
        # aperiodic: keep exactly the target, growing the patch until the kept
        # block is a small fraction of it -- or the substitution's own outline
        # is what the board reads as, which on the phyllotactic spiral is a
        # ten-pointed star. The range has to run well past the growth a small
        # board needs: the spiral's patch is 10*rings**2, so a 480-cell board
        # only stops being a star at twelve rings.
        for growth in range(2, 26):
            trial = list(args)
            trial[grow] = growth
            trial[knobs[0]] = target
            try:
                board = _build(builder, trial)
            except Exception:
                continue
            if len(board.adjacency) < target:
                continue
            full = list(trial)
            full[knobs[0]] = None
            try:
                patch = len(_build(builder, full).adjacency)
            except Exception:
                patch = len(board.adjacency)
            if patch < 3 * target and growth < 25:
                continue
            # The same absolute fairness bar the window search below holds: a
            # trim can cut away exactly the neighbours that told two cells
            # apart, and a pair of twins is a coin flip the player is dealt
            # whatever they do. Measured, Ammann-Beenker's 256-cell trim leaves
            # ten (rhombus pairs at the square's corners, their outer
            # neighbours just past it), and no mine count calibrates that board
            # to medium. So step the trim outward from the target, nearest
            # first and inside the size band, to the first count with none --
            # and keep the target if there is no such count.
            if indistinguishable_cells(board.adjacency):
                for n in sorted(range(math.ceil(target * (1 - BAND)),
                                      math.floor(target * (1 + BAND)) + 1),
                                key=lambda n: (abs(n - target), n)):
                    fairer = list(trial)
                    fairer[knobs[0]] = n
                    candidate = _build(builder, fairer)
                    if not indistinguishable_cells(candidate.adjacency):
                        trial, board = fairer, candidate
                        break
            trial = _rescale(builder, spec, trial, probe)
            board = _build(builder, trial)
            mean, p90 = distortion_summary(board.polygons)
            best = dict(args=trial, cells=len(board.adjacency), score=0.0,
                        distortionMean=round(mean, 4), distortionP90=round(p90, 4),
                        indistinguishable=indistinguishable_cells(board.adjacency),
                        patch=patch)
            break
        if best is None:
            best = dict(args=list(args), cells=len(probe.adjacency), fixed=True,
                        reason="no patch large enough")
        return best

    grids: list[list] = []
    wider: list[list] = []
    domains = bool(spec.get("lead"))
    if spec.get("grid"):
        grids = GRIDS[spec["grid"]]()
    elif builder == "archimedean_board" and flat_centres(args[0]):
        # A flat window is any rectangle about a half-turn centre, cut midway
        # between rows of centroids -- not a whole number of domains, which on
        # a domain a dozen tiles big and far from square has no square board
        # near 81 cells at all (see `flat_window_values`). The candidates come
        # ranked by an estimate of size and squareness; the builds below judge.
        grids = _flat_grids(args[0], target, 3 * CANDIDATE_LIMIT)
        wider = _flat_grids(args[0], target, WIDE_CANDIDATE_LIMIT, loose=True)
    elif len(knobs) == 1:
        # One knob, and cell count rises with it -- often quadratically
        # (``cube_board`` is 6n**2, ``hexhex_board`` 3r**2-3r+1). Walk upwards
        # and stop as soon as the board overshoots, or a range wide enough for
        # the two-knob builders would ask for a 150,000-cell cube.
        floor = COARSE_MIN_LEVEL.get((mode, difficulty), 0) if coarse else 0
        ceiling = (COARSE_MAX_LEVEL.get((mode, difficulty), math.inf)
                   if coarse else math.inf)
        grids = []
        for value in _candidate_values(args[knobs[0]], coarse, domains,
                                       spec.get("floor", 1)):
            if value < floor or value > ceiling:
                continue
            trial = list(args)
            trial[knobs[0]] = value
            try:
                n = len(_build(builder, trial).adjacency)
            except Exception:
                continue
            grids.append([value])
            if n > 3 * target:
                break
    else:
        va = _candidate_values(args[knobs[0]], coarse, domains,
                               spec.get("floor", 1))
        if builder == "arch_cylinder_board":
            # a cylinder's row count is not a free knob: it is what puts the
            # strip's centre line on a height where the tiling reverses y, or
            # the board's two rims are different curves and the builder
            # refuses it (see arch_cylinder_board)
            vb = _cylinder_rows(args[0])
        elif builder == "arch_mobius_board":
            # ...and a Mobius strip's is what closes its seam through the
            # mirror (see arch_mobius_board and _mobius_rows)
            vb = _mobius_rows(args[0])
        else:
            vb = _candidate_values(args[knobs[1]], coarse, domains,
                                   spec.get("floor", 1))
        grids = [[a, b] for a in va for b in vb]
        # Building every combination is thousands of boards per row, and each
        # build is followed by a topology check and two shape measurements that
        # all walk every polygon. Cell count is very nearly proportional to the
        # product of the two knobs (they count copies of a fixed domain), so
        # measure the constant off the current preset, keep only products that
        # could land in the band, and take the closest few dozen of those. The
        # proportionality is not exact -- a seam can round a row up or down --
        # so the kept range is wider than the band itself.
        per = len(probe.adjacency) / max(1e-9, args[knobs[0]] * args[knobs[1]])
        want = target / per
        near = sorted(grids, key=lambda g: abs(math.log(g[0] * g[1]
                                                        / max(1e-9, want))))
        grids = [g for g in near
                 if 0.7 * want <= g[0] * g[1] <= 1.35 * want][:CANDIDATE_LIMIT]
        # ...and a wider net for the fallback passes. A tiling with a big
        # domain can have no window at all near the target that also reads as
        # the surface: kisrhombille packs 24 cells into a domain two tiles
        # wide, so the smallest Mobius strip of it with enough segments to
        # close as a band is 144 cells against an easy target of 81. A board
        # half again too big beats a twisted lozenge, but only the wide net
        # can see it.
        wider = [g for g in near
                 if 0.25 * want <= g[0] * g[1] <= 4.0 * want][:WIDE_CANDIDATE_LIMIT]

    lo, hi = target * (1 - BAND), target * (1 + BAND)
    # the tilings that are not edge to edge need their T-vertices dropped
    # before any tile of theirs is measured (see `corner_indices`)
    corners = corner_indices(args[0]) if spec.get("lead") else None
    # Prefer not to hand back cells worse-shaped than the ones already
    # shipping -- but never let that veto a board whose cells are fine in
    # absolute terms. Measured against a degenerate 6-around, 80-tall tube
    # whose cells happen to be square to the third decimal, a purely relative
    # bar rejects the 21x23 cylinder for having cells at 1.107 instead of
    # 1.061, and so defends the very shape it should be replacing. Under the
    # floor, a tile is not stretched by any standard worth enforcing.
    # Measured, again, as a deviation from the tiling's own tile rather than
    # from a regular one: a bond's flat edge ratio is 2 (3 on the three-brick
    # basket weave), and a bar that reads those as already-bad both refuses
    # every faithful window and waves through the squashed one. With a planar
    # reference of 1.0 -- every builder that is not Archimedean -- this is the
    # ratio it has always been.
    base_edge = _planar_reference(spec, args)[2]
    # The trefoil's windows are judged at its thinnest tube (see `collect`),
    # so the seed is measured there too: held at the seed's own tube, the bar
    # was set by a fatter, rounder board than any window was then compared at,
    # and the easy board grew a ring every time it was re-run.
    reference = probe
    if spec.get("kind") == "knot":
        thin = _pad(builder, list(args), spec["shape"])
        thin[spec["shape"]] = min(SHAPE_SWEEP["knot"])
        reference = _build(builder, thin)
    shape_bar = (float("inf") if spec.get("rigid")
                 else max(_off_planar(edge_ratio(reference, corners), base_edge) * 1.02,
                          SHAPE_BAR_FLOOR))
    if _rolled_flat(builder) and "mobius" in builder:
        # A Mobius strip closes with a half twist, so a *wide* one is stretched
        # by the immersion however its window is chosen: keeping its tiles
        # near-regular forces a band 80 cells around and 6 across, which reads
        # as a hoop rather than a board. Here the board's shape is worth more
        # than the tiles', so the cell-shape bar is loosened to let the aspect
        # term pick a squarer strip.
        shape_bar = max(shape_bar, MOBIUS_SHAPE_BAR)

    def band_penalty(n: int) -> float:
        # Two tiers, because the size bands are two bars rather than one:
        # missing +-15% is what the search is trying not to do, and missing
        # +-25% as well is what `test_no_board_is_far_from_the_classic_size`
        # refuses outright. Without the second tier a size score of pure
        # |log| picks 326 cells over 198 against a 256 target -- a hair
        # closer in log terms, and the only one of the two the suite fails.
        # Out of the band, size stops being one term among several and
        # becomes the thing to minimise: the shape terms are tuned to
        # choose between windows that are all about the right size, and
        # left to compete on their own they will take a 288-cell cylinder
        # over a 144-cell one against a target of 81 for a better aspect.
        penalty = 10.0 + 2.0 * abs(math.log(n / target))
        if not (target * (1 - OUTER_BAND) <= n <= target * (1 + OUTER_BAND)):
            penalty += 1.0
        return penalty

    def collect(in_band: bool, keep_shape: bool, fair: bool = True,
                net: list | None = None, fold: bool = True) -> list:
        found = []
        for values in (grids if net is None else net):
            trial = list(args)
            for knob, value in zip(knobs, values):
                trial[knob] = value
            if len(values) > len(knobs):  # a flat window's centre, too
                trial = _pad(builder, trial, spec["centre"])
                trial[spec["centre"]] = values[len(knobs)]
            if spec.get("kind") == "knot":
                # The trefoil refuses a window whose chords sag into another
                # strand, and how much sag it can take shrinks as the tube
                # fattens -- so judged at the seed's tube, which windows exist
                # at all depended on the seed, and each re-run grew the easy
                # board by a ring. Judged at the thinnest tube the sweep below
                # offers, every window that can be built at some tube is in;
                # the sweep then picks the tube, as `_best_waist` does for the
                # double torus's join.
                trial = _pad(builder, trial, spec["shape"])
                trial[spec["shape"]] = min(SHAPE_SWEEP["knot"])
            try:
                board = _build(builder, trial)
            except Exception:
                continue
            n = len(board.adjacency)
            if in_band and not (lo <= n <= hi):
                continue
            if not _topology_ok(mode, board):
                continue
            if not shows_tiling(trial, board):
                continue
            # A window shaped like a bracelet -- 40 domains around, one row
            # across -- can have perfectly square cells and still be a bad
            # board. On a cylinder, which is developable, cell distortion
            # cannot see that at all, so degenerate proportions are ruled out
            # here rather than traded off in the score, where they would fight
            # the distortion term on the curved surfaces that do not need it.
            if _window_aspect(builder, spec, trial) > MAX_WINDOW_ASPECT:
                continue
            # Enough tiles around whatever actually closes, or the immersion
            # folds the window instead of wrapping it. A cylinder and a strip
            # close one way and are developable, so the seam carries the whole
            # bar; a donut and a bottle close both ways and only need a floor
            # under the smaller of the two, distortion having the casting vote
            # on the ratio.
            if len(knobs) == 2:
                if _rolled_flat(builder):
                    if _wrap_cells(builder, spec, trial, 0) < MIN_RING:
                        continue
                elif _closed_tube(builder) and spec.get("lead"):
                    # whole domains: a glide seam's knob counts halves, and
                    # `kleinbasketweave3` easy passing this bar at five of
                    # them -- two and a half copies round a Klein bottle -- is
                    # what it looked like
                    if _wrap_copies(spec, trial, 0) < MIN_WRAP_DOMAINS:
                        continue
                elif builder in SQUARE_LATTICE_CLOSED:
                    if min(trial[knobs[0]], trial[knobs[1]]) < MIN_WRAP_CELLS:
                        continue
            # ...and no one tile taking more than a quarter turn of anything
            # that closes: the seam on any wrapped surface, the tube as well
            # on a donut or a bottle, and neither on a plane (see
            # MAX_TILE_TURN)
            if not is_flat:
                axes = (0, 1) if _closed_tube(builder) else (0,)
                if any(_tile_turn(spec, trial, axis)
                       > MAX_TILE_TURN + TILE_TURN_SLACK for axis in axes):
                    continue
                if _knot_tube_turn(builder, trial) > MAX_TILE_TURN + TILE_TURN_SLACK:
                    continue
                # ...and no tile cutting a chord its neighbours stand proud
                # of, which is the same fold seen from the side (see
                # MAX_FACET_STEP). Unlike the quarter above, this one gives
                # way: every shipped row can keep its widest tile under a
                # quarter turn at the classic size, and the coarse-domain
                # tilings cannot keep the step under a fifth as well.
                if fold and any(_facet_step(spec, trial, axis)
                                > MAX_FACET_STEP + TILE_TURN_SLACK
                                for axis in axes):
                    continue
            # ...and, on a board that is two boards merged, a join that stays
            # a join (see MAX_WAIST). Judged at the *thinnest* tube the sweep
            # below will offer rather than at this trial's: the window search
            # holds the shape knob at whatever the row currently ships, and a
            # window whose join is too wide at a fat tube is often the best
            # one at a thin one -- which is exactly the trade the sweep is
            # there to make. The ratio rises with the tube radius (measured:
            # a fatter tube widens the true join and quantises the cut wider
            # too), so the thinnest is the whole test.
            #
            # Unlike the facet step this one does *not* give way to the size
            # band, and that is the point of it: below the sizes where a merge
            # is possible at all the best join available is 100% wide, so a bar
            # that yields simply hands back the blob it exists to forbid. What
            # it costs is two exempt easy rows (see EXEMPT_ROWS in
            # tests/test_presets.py) -- a triangular or hexagonal double donut
            # small enough for the easy band cannot be one.
            if spec.get("waist") and _best_waist(builder, spec, trial) > MAX_WAIST:
                continue
            # ...and a band no wider than the immersion will actually draw
            if _mobius_band_clamped(builder, spec, trial):
                continue
            if keep_shape and not is_flat and _off_planar(
                    edge_ratio(board, corners), base_edge) > shape_bar:
                continue
            # ...and, flat, no tile hung on by a corner (see `loose_tiles`),
            # and on a grained tiling an edge that is one straight run. The
            # flat board's shape bars, which give way where the cell one does.
            if keep_shape and is_flat and spec.get("lead") and (
                    loose_tiles(board) or not _straight_grain_edges(trial[0], board)):
                continue
            # A window can hit the cell count, keep its topology and still not
            # be a puzzle: three cells around a cylinder gives every cell the
            # same closed neighbourhood, so no number can ever separate them
            # and the endgame is coin flips. The bar is absolute rather than
            # "no worse than before" -- measured against a board that is
            # already all twins, a relative bar permits itself.
            if fair and indistinguishable_cells(board.adjacency) > 0:
                continue
            penalty = 0.0 if in_band else band_penalty(n)
            found.append((
                _score(mode, board, target, is_flat, builder, spec, trial) + penalty,
                trial, n,
            ))
        return found

    # Right size and no worse cells is the goal; but a board at half the target
    # size is a worse outcome than one whose tiles are slightly more stretched,
    # so the shape guard gives way before the size does, and size gives way
    # only when nothing in the band builds at all.
    #
    # The facet-step guard sits between the two, and giving way at all is the
    # point: a tiling whose domain is a dozen cells has only a handful of
    # domains to spend on an 81-cell donut, and no arrangement of seven of them
    # is smooth. Held hard, the bar answered `torustriakis` and
    # `torustrunctrihex` easy with 180- and 216-cell boards -- twice the
    # classic easy size, which is not an easier outcome than a chunky one. So a
    # chunky window in the band beats a smooth one far outside it, and the flag
    # is recorded either way (`folded` below) so the report says which boards
    # could not be smoothed. `MAX_TILE_TURN` is not in this cascade: every row
    # in the catalogue can meet it in band, so it stays the hard bar it was.
    scored = (
        collect(in_band=True, keep_shape=True)
        or collect(in_band=True, keep_shape=False)
        or collect(in_band=True, keep_shape=True, fold=False)
        or collect(in_band=True, keep_shape=False, fold=False)
        or collect(in_band=False, keep_shape=True)
        or collect(in_band=False, keep_shape=False)
        or collect(in_band=False, keep_shape=True, fold=False)
        or collect(in_band=False, keep_shape=False, fold=False)
        or collect(in_band=False, keep_shape=True, net=wider, fold=False)
        or collect(in_band=False, keep_shape=False, net=wider, fold=False)
        # last resort only: a board of indistinguishable twins is barely a
        # puzzle, so it is preferred to nothing at all and to nothing else
        or collect(in_band=True, keep_shape=False, fair=False, fold=False)
        or collect(in_band=False, keep_shape=False, fair=False, fold=False)
        or collect(in_band=False, keep_shape=False, fair=False, net=wider,
                   fold=False)
    )
    if not scored:
        return dict(args=list(args), cells=len(probe.adjacency), fixed=True,
                    reason="no window builds at this size")
    scored.sort(key=lambda row: row[0])
    # Symmetry is checked on the winners rather than on every candidate: for a
    # face-transitive tiling every tile is a possible rotation centre, so the
    # measure scans all of them against all cells, and running that on seventy
    # windows a row costs more than the rest of the search put together.
    def first_symmetric(rows: list) -> int:
        for index, (_, trial, _) in enumerate(rows):
            try:
                if _symmetric_enough(mode, _build(builder, trial), is_flat):
                    return index
            except Exception:
                continue
        return -1

    index = first_symmetric(scored)
    if index < 0:
        # No window of the right size reads as a symmetric patch of this
        # tiling. Symmetry is the harder bar -- the suite fails on it, and a
        # lopsided window is the thing the board-shape convention exists to
        # forbid -- so widen the size search rather than ship the asymmetry.
        wider = sorted(collect(in_band=False, keep_shape=False, fold=False),
                       key=lambda r: r[0])
        index = first_symmetric(wider)
        if index >= 0:
            scored = wider
    scored = scored[max(index, 0):]

    # Among flat windows about as good as the best, the more symmetric one and
    # the one that carries more mines (see SYMMETRY_WEIGHT, DENSITY_WEIGHT)
    measured: dict[str, dict] = {}
    if is_flat and not coarse and spec.get("lead"):
        scored = _refine_flat(mode, difficulty, builder, scored, density, measured)

    # tune the surface's own proportions against the best few windows: the
    # window and the tube radius together are what set cell distortion
    if spec.get("kind") in SHAPE_SWEEP and spec["shape"] is not None:
        def sweep(keep_shape: bool) -> list:
            out = []
            for _, trial, n in scored[:3]:
                for radius in SHAPE_SWEEP[spec["kind"]]:
                    cand = _pad(builder, trial, spec["shape"])
                    cand[spec["shape"]] = radius
                    try:
                        board = _build(builder, cand)
                    except Exception:
                        continue
                    # the radius reshapes the cells too, so it faces the same
                    # bars the window did -- otherwise a fatter tube buys a
                    # better isoperimetric score by stretching every tile, and
                    # on a merged board it widens the join straight back past
                    # MAX_WAIST
                    if keep_shape and _off_planar(
                            edge_ratio(board, corners), base_edge) > shape_bar:
                        continue
                    if spec.get("waist") and waist_ratio(board) > MAX_WAIST:
                        continue
                    # ...and on the trefoil with the size band's penalty kept:
                    # the windows came out of `collect` ranked with it, and
                    # re-ranked without it an out-of-band row trades size back
                    # for shape -- its easy board grew two rings a re-run, each
                    # result raising the cell-shape bar the next was held to.
                    # Scoped to the knot because every builder's sweep has the
                    # same gap, and closing it everywhere re-measures 17
                    # shipped rows (the double torus, and the coarse-domain
                    # torus and Klein tilings) differently -- a change to
                    # make on purpose, with their boards looked at, not as a
                    # side effect of this one.
                    knot_band = (spec.get("kind") == "knot"
                                 and not lo <= n <= hi)
                    out.append((_score(mode, board, TARGETS[difficulty], False,
                                       builder, spec, cand)
                                + (band_penalty(n) if knot_band else 0.0),
                                cand, n))
            return out

        # ...and where the two bars leave no radius at all, the *shape* one
        # gives way, not the join. It is a no-regression bar measured against
        # whatever the row currently ships, so a bad seed can shut the sweep
        # down entirely; the join bar is absolute, and a window kept at the
        # seed's radius because the sweep came back empty is how a 100%-wide
        # join survived the bar that exists to forbid it.
        refined = sweep(keep_shape=True) or sweep(keep_shape=False)
        if refined:
            refined.sort(key=lambda row: row[0])
            scored = refined

    score, trial, n = scored[0]
    extra = measured.get(json.dumps(trial), {})
    trial = _drop_default_centre(builder, spec, trial)
    # A flat board's trailing arg is a pixel scale, and each family has its own
    # convention for it (the classic board keeps a constant *cell* size, the
    # Archimedean rows a constant board *width*). Rather than impose one, keep
    # the board the size on screen it already was and let the extra cells be
    # smaller -- which is what the hand-tuned rows were already doing as
    # difficulty rose.
    if is_flat:
        trial = _rescale(builder, spec, trial, probe)
    board = _build(builder, trial)
    mean, p90 = distortion_summary(board.polygons)
    result = dict(
        args=trial,
        cells=len(board.adjacency),
        score=round(score, 4),
        distortionMean=round(mean, 4),
        distortionP90=round(p90, 4),
        indistinguishable=indistinguishable_cells(board.adjacency),
        **extra,
    )
    if is_flat:
        result["aspect"] = round(aspect(board), 4)
        result["fill"] = round(fill(board), 4)
    if not is_flat and spec.get("lead"):
        axes = (0, 1) if _closed_tube(builder) else (0,)
        step = max(_facet_step(spec, trial, axis) for axis in axes)
        result["facetStep"] = round(step, 4)
        if step > MAX_FACET_STEP + TILE_TURN_SLACK:
            # kept on the record: this window is the least folded one of the
            # right size, not one that met the bar
            result["folded"] = True
    return result


def _refine_flat(mode: str, difficulty: str, builder: str, scored: list,
                 density: bool, measured: dict) -> list:
    """Re-rank the flat windows within DENSITY_SLACK of the best by symmetry
    and, when ``density``, by the mines a short calibration lets them carry
    and whether it can bring them to the target at all.

    ``scored`` arrives sorted and starting at a symmetric window; only
    symmetric ones are shortlisted, so the winner still passes the bar.
    ``measured`` collects what was found, keyed by the trial, for the record.
    """
    best = scored[0][0]
    rows = iter(scored)

    def next_symmetric(ceiling: float, widest: float = float("inf")):
        for row in rows:
            if row[0] > ceiling:
                return None
            try:
                board = _build(builder, row[1])
            except Exception:
                continue
            if aspect(board) > widest:
                continue
            if _symmetric_enough(mode, board, True):
                return row, board
        return None

    shortlist = []
    while len(shortlist) < DENSITY_SHORTLIST:
        found = next_symmetric(best + DENSITY_SLACK)
        if found is None:
            break
        shortlist.append(found)
    if not shortlist or (len(shortlist) < 2 and not density):
        return scored

    ranked = []

    def measure(row, board) -> dict:
        score, trial, n = row
        order = window_symmetries(board)
        info = {"symmetries": order}
        score += SYMMETRY_WEIGHT * math.log(8 / order)
        if density:
            info["density"], info["fair"] = _quick_density(mode, difficulty,
                                                           builder, trial)
            if not info["fair"]:
                score += UNFAIR_PENALTY
        measured[json.dumps(trial)] = info
        ranked.append([score, trial, n, info])
        return info

    infos = [measure(row, board) for row, board in shortlist]
    if density and not any(info["fair"] for info in infos):
        # every window about as square as the best is one no mine count can
        # bring to target: read on down the ranking for one that can be --
        # but only among windows nearly as square as the squarest here
        # (SQUARE_SLACK). Fairness picks between square boards; it never buys
        # a lopsided one, which is what an unbounded search returned when
        # every square window of a tiling was unfair (kisrhombille easy at
        # 1.73 to 1, triakis at 3.5).
        widest = SQUARE_SLACK * min(aspect(board) for _, board in shortlist)
        for _ in range(UNFAIR_EXTRA):
            found = next_symmetric(best + UNFAIR_PENALTY, widest)
            if found is None or measure(*found)["fair"]:
                break
    if density:
        most = max(info["density"] for *_, info in ranked)
        for row in ranked:
            row[0] += DENSITY_WEIGHT * math.log(most / max(row[3]["density"], 1e-6))
    ranked.sort(key=lambda row: row[0])
    kept = {json.dumps(trial) for _, trial, _, _ in ranked}
    return ([(score, trial, n) for score, trial, n, _ in ranked]
            + [row for row in scored if json.dumps(row[1]) not in kept])


def _quick_density(mode: str, difficulty: str, builder: str,
                   trial: list) -> tuple[float, bool]:
    """The mine density a short calibration settles a window on, and whether
    it could bring the window to the target at all."""
    from scripts.difficulty import calibrate

    calibrate.EFFORT = DENSITY_EFFORT
    targets = json.loads((Path(__file__).parent / "targets.json").read_text())
    row = calibrate.calibrate_row((mode, difficulty, builder, list(trial),
                                   targets[difficulty]))
    return round(row["mines"] / row["cells"], 4), bool(row.get("fair", True))


def _drop_default_centre(builder: str, spec: dict, trial: list) -> list:
    """Leave the ``centre`` argument off when the builder would cut the same
    window without it -- most rows, and every row that shipped before it."""
    index = spec.get("centre")
    if index is None or len(trial) <= index:
        return trial
    bare = trial[:index]
    if trial[index] is None:
        return bare
    try:
        if _same_board(_build(builder, trial), _build(builder, bare)):
            return bare
    except Exception:
        pass
    return trial


def _one(job: tuple) -> tuple:
    mode, builder, args, difficulty, density = job
    before = len(_build(builder, args).adjacency)
    return mode, difficulty, before, search(mode, builder, args, difficulty,
                                            density)


def _share_reused_scales(out: dict[str, dict]) -> None:
    """Draw two difficulties of the same patch at the same size.

    A row is searched on its own, and ``_rescale`` keeps each board the width
    it already had -- right while every difficulty is a different board, wrong
    for the fractals, where two difficulties can be the *same* patch differing
    only in mine count. Left alone, the pentaflake's easy board inherits the
    width of the level-2 patch it replaced and is drawn at 60% of its own
    medium, which are the same 216 cells. Hardest wins: it is the row whose
    width the level was tuned at.
    """
    for spec in out.values():
        builder = spec["builder"]
        knobs = SPEC[builder]
        if not knobs.get("coarse") or knobs.get("shape") is None:
            continue
        shape, level = knobs["shape"], knobs["size"][0]
        rows = [spec["args"].get(d) for d in ("hard", "medium", "easy")]
        scale: dict[int, float] = {}
        for row in rows:
            if row is None or len(row["args"]) <= shape:
                continue
            scale.setdefault(row["args"][level], row["args"][shape])
            row["args"][shape] = scale[row["args"][level]]


def main() -> int:
    import argparse
    import multiprocessing as mp

    parser = argparse.ArgumentParser()
    parser.add_argument("--jobs", type=int, default=max(1, mp.cpu_count() - 1))
    parser.add_argument("--only", default="", help="comma-separated modes")
    parser.add_argument("--no-density", action="store_true",
                        help="skip calibrating the flat shortlists (geometry only)")
    options = parser.parse_args()

    presets = json.loads((ROOT / "data" / "presets.json").read_text())["presets"]
    only = {mode for mode in options.only.split(",") if mode}
    path = Path(__file__).parent / "geometry.json"
    # searching one family only: every row not asked for keeps what it already
    # measured, so the file stays whole for `apply`
    out: dict[str, dict] = (
        {mode: spec for mode, spec in json.loads(path.read_text()).items()
         if mode in presets}
        if only and path.exists() else {}
    )
    jobs = []
    for mode, spec in sorted(presets.items()):
        builder = spec["builder"]
        if builder not in SPEC:
            print(f"  !! no knob spec for {builder} ({mode})")
            continue
        if only and mode not in only:
            continue
        out[mode] = {"builder": builder, "args": {}}
        for difficulty in ("easy", "medium", "hard"):
            jobs.append((mode, builder, list(spec["args"][difficulty]), difficulty,
                         not options.no_density))

    print(f"{len(jobs)} rows on {options.jobs} workers")
    if options.jobs == 1:
        results = map(_one, jobs)
    else:
        results = mp.Pool(options.jobs).imap_unordered(_one, jobs, chunksize=1)
    for i, (mode, difficulty, before, result) in enumerate(results, 1):
        out[mode]["args"][difficulty] = result
        flag = f"  [fixed: {result.get('reason')}]" if result.get("fixed") else ""
        print(
            f"[{i}/{len(jobs)}] {mode:26s} {difficulty:6s} "
            f"{before:5d} -> {result['cells']:5d}"
            f"  (target {TARGETS[difficulty]}){flag}",
            flush=True,
        )
    _share_reused_scales(out)
    path.write_text(json.dumps(out, indent=2) + "\n")
    print(f"\nwrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
