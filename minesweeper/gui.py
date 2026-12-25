"""Pygame GUI for minesweeper.

Run with ``python -m minesweeper``. The menu picks a topology (flat,
sphere, donut, Möbius strip, cylinder), then a tiling and difficulty.
In game: left-click reveals (on a revealed number: chords), right-click
flags, the face button or ``n`` restarts, ``1``/``2``/``3`` switch
difficulty, the ``<`` button or ``Escape`` goes back to the menu. On 3D
boards, drag with the left button (or use the arrow keys) to rotate the
surface.

Rendering: the whole UI is drawn on an internal canvas at ``UI_SCALE``
times the window size and smooth-downscaled every frame (full-scene
supersampling), which antialiases polygon edges, text and glyphs.
Screens work entirely in canvas coordinates; the App scales mouse
input up to match.
"""

from __future__ import annotations

import argparse
import asyncio
import importlib
import math
import os
import random
import sys
import time

import pygame

from minesweeper.boards import (
    _PENTA_RINGS,
    DIFFICULTIES,
    FAMILY_LABELS,
    FAMILY_MEMBERS,
    FLAT_ONLY_FAMILIES,
    MANIFOLD_LABELS,
    MANIFOLD_ORDER,
    MENU_ROOT,
    MENU_ROOT_LABELS,
    MODE_LABELS,
    MODES_3D,
    SOLID_GROUP_LABELS,
    SOLID_GROUP_MEMBERS,
    SUBSTITUTIONS,
    _brick_rings_tiles,
    _klaassen_tiles,
    _pentaspiral_tiles,
    _z7_to_xy,
    binary_board,
    board_xy,
    build_board,
    family_rows,
    five_triangles,
    heesch_pair_board,
    hyperbolic_board,
    hyperbolic_uniform_board,
    newell_normal,
    picker_families,
    picker_modes,
    place_point,
    substitution_placements,
    surface_of,
    view_hint,
)
from minesweeper.boards.hat import _hat_metatiles
from minesweeper.boards.hurwitz import CLOSED_SURFACES, SURFACE_MODES
from minesweeper.boards.surfaces import _boy_point, _trefoil_core
from minesweeper.game import CellState, Game, GameState

# pygame.gfxdraw gives antialiased primitives on the desktop but does not
# exist in the pygame wasm build (pygbag); there the browser build falls
# back to pygame.draw and relies on the full-scene supersampling for
# smoothing. importlib (not a plain import statement) keeps pygbag's
# dependency scanner from searching PyPI for "pygame.gfxdraw".
if sys.platform != "emscripten":
    importlib.import_module("pygame.gfxdraw")
_GFX = getattr(pygame, "gfxdraw", None)

UI_SCALE = 2  # supersampling factor: canvas pixels per window pixel
S = UI_SCALE

IS_WEB = sys.platform == "emscripten"  # the pygbag/browser build

MARGIN = 10 * S
HEADER = 64 * S

# Canvas width at which the header controls are drawn full-size. On narrower
# boards the whole header shrinks proportionally (see ``_header_scale``) so
# the back/flag group, the centred counters+face and the scroll arrows never
# collide. On the web -- where each board is scaled to fill the window width
# -- the header also grows on boards wider than this, so the controls keep
# one constant physical size across all boards; the desktop (canvas shown
# 1:1) clamps at full size instead.
HEADER_REF_W = 470 * S

# Fallback design width (in canvas pixels) on the web build. Every screen
# reports its own width via ``web_ref_width`` (game boards their natural
# width, so each fills the window edge to edge); this constant is only the
# presenter's fallback when none is given.
WEB_REF_WIDTH = 560 * S

# Upper bound on the web framebuffer's longest side, to stay well under the
# browser's max canvas/texture size on large/HiDPI desktop windows (see
# ``_WebPresenter._resize``). Phones stay well below it, so their rendering is
# unchanged.
WEB_MAX_FB = 2048

# Most-portrait aspect (width / height) a screen is stretched to fill. A window
# narrower than this -- a desktop browser dragged thin, thinner than any phone
# -- would otherwise spread the title/board/buttons ever further apart over an
# ever taller canvas; past this point the screen keeps this aspect and the
# presenter centres it with background instead (see ``viewport_height``). Phones
# sit above it, so they still fill the window top to bottom.
WEB_MIN_ASPECT = 0.42

# classic minesweeper grays. HIDDEN_FACE/REVEALED_FACE split wider and cooler
# than the original (189, 189, 189) / (205, 205, 205): the web build's classic
# board reads against a light page now, so the hidden/opened step has to carry
# state on its own rather than share the job with the bevel. Quoted back by
# `tests/test_theme_sync.py` against `SHAPE_PALETTE.board.mono` in
# apps/hypersweeper/src/render/shapePalette.ts, so the two move together.
BG = (192, 192, 192)
HIDDEN_FACE = (139, 148, 156)
REVEALED_FACE = (223, 228, 232)
EXPLODED_FACE = (252, 84, 72)
BEVEL_LIGHT = (250, 250, 250)
BEVEL_DARK = (122, 122, 122)
GRID_LINE = (166, 166, 166)
PANEL = (24, 24, 26)
COUNTER_FG = (255, 70, 60)
TEXT = (38, 40, 44)
MUTED = (108, 112, 120)
BUTTON = (202, 202, 202)
BUTTON_HOVER = (216, 216, 216)
BUTTON_ARMED = (236, 150, 144)  # flag-mode toggle when switched on
SELECTED = (170, 182, 202)
FLAG_COLOR = (216, 32, 32)
MINE_COLOR = (34, 36, 40)
FACE_YELLOW = (255, 202, 76)

# flat modern indigo used by the menu icons: a mid tone plus a lighter and a
# darker shade, kept well separated so the isometric 3D solids (cube,
# tetrahedron, sphere faces) still read their three faces. The darkest also
# doubles as the shape outline.
ICON_BLUE = (99, 102, 241)        # indigo-500, the mid tone
ICON_BLUE_LIGHT = (159, 166, 252)  # light face / accent shapes
ICON_BLUE_DARK = (67, 56, 202)     # dark face on the 3D solids + detail lines
ICON_OUTLINE = (79, 82, 194)       # soft same-hue hairline round the shapes

# The pygame window icon: Sand's cream ground under a terracotta pentagon cell
# and the flat mine. The TS build's icons (apps/hypersweeper/scripts/make-icons.mts) have
# since moved to Sand's per-shape colours — an olive pentagon — and to Icon
# Composer; this one is the pygame game's own and was left as it was.
ICON_GROUND = (245, 234, 216)   # #f5ead8
ICON_ACCENT = (198, 113, 57)    # #c67139
ICON_FACETS = (                 # the chamfer, in edge order from the top
    (216, 155, 112),  # upper right
    (129, 71, 33),    # right
    (134, 74, 35),    # bottom
    (220, 165, 125),  # lower left
    (242, 217, 193),  # upper left, the lit one
)
ICON_FACE = (204, 126, 75)      # the top face
ICON_MINE = (31, 35, 43)        # #1f232b, MINE_COLORS.flatCasing
ICON_GLINT = (244, 241, 232)    # #f4f1e8

NUMBER_COLORS = {
    1: (28, 60, 220),
    2: (30, 130, 44),
    3: (215, 34, 34),
    4: (18, 20, 144),
    5: (134, 28, 28),
    6: (36, 138, 138),
    7: (30, 30, 32),
    8: (118, 118, 122),
    9: (128, 24, 128),
    10: (190, 98, 8),
    11: (170, 20, 88),
    12: (60, 60, 64),
}

# pygame's key constants are not populated yet at import time in the wasm
# build (pygbag), so fall back to the stable SDL keycodes for 1/2/3
DIFFICULTY_KEYS = {
    getattr(pygame, "K_1", 49): "easy",
    getattr(pygame, "K_2", 50): "medium",
    getattr(pygame, "K_3", 51): "hard",
}

DRAG_THRESHOLD = 5 * S  # canvas pixels of motion that make a click a drag

LIGHT = (0.37, 0.46, 0.81)  # normalized light direction for 3D shading

TILE_LIGHT_DIR = (-0.55, -0.83)  # screen-space light for the tile bevels


# -- UI theme ------------------------------------------------------------------
#
# The chrome (menu screen, difficulty buttons, header controls) is themeable.
# ``set_theme`` reassigns the palette module globals below and a few style
# knobs; every draw site reads those globals each frame, so switching a theme
# re-skins the whole UI at runtime. The board tiles keep the classic beveled
# look regardless of theme. Sizes here are given in screen units and scaled by
# ``S`` when applied. Each theme is a plain dict so the screenshot harness and
# tests can enumerate them by name.
THEMES: dict[str, dict] = {
    # the original Windows-95 gray look, kept for comparison
    "classic": {
        "label": "Classic",
        "style": "classic",
        "radius": 0,
        "bg": (192, 192, 192),
        "text": (38, 40, 44),
        "muted": (108, 112, 120),
        "button": (202, 202, 202),
        "button_hover": (216, 216, 216),
        "button_armed": (236, 150, 144),
        "selected": (170, 182, 202),
        "accent": None,
        "border": None,
        "panel": (24, 24, 26),
        "counter_fg": (255, 70, 60),
    },
    # 1. Flat Material -- white cards, indigo accent, soft drop shadows
    "flat": {
        "label": "Flat Material",
        "style": "flat",
        "radius": 12,
        "bg": (244, 245, 248),
        "text": (31, 36, 48),
        "muted": (110, 116, 130),
        "button": (255, 255, 255),
        "button_hover": (243, 244, 250),
        "button_armed": (255, 224, 224),
        "selected": (226, 229, 253),
        "accent": (99, 102, 241),
        "on_accent": (255, 255, 255),
        "border": (228, 231, 238),
        "panel": (32, 35, 52),
        "counter_fg": (255, 92, 92),
        "shadow": {"offset": (0, 3 * S), "color": (28, 32, 52),
                   "max_alpha": 40, "spread": 4 * S},
    },
    # 2. Soft Neumorphism -- one tone, dual soft shadows, tactile
    "neumorph": {
        "label": "Soft Neumorphism",
        "style": "neumorph",
        "radius": 16,
        "bg": (228, 231, 240),
        "text": (74, 84, 104),
        "muted": (142, 150, 168),
        "button": (228, 231, 240),
        "button_hover": (233, 236, 245),
        "button_armed": (233, 205, 208),
        "selected": (221, 225, 246),
        "accent": (99, 110, 214),
        "on_accent": (255, 255, 255),
        "border": None,
        "panel": (56, 61, 82),
        "counter_fg": (150, 160, 245),
        "neu": ((255, 255, 255), (176, 183, 201), round(4 * S)),
    },
    # 3. Minimal iOS / Cupertino -- pill buttons, system blue, airy
    "ios": {
        "label": "Minimal iOS",
        "style": "pill",
        "pill": True,
        "radius": 14,
        "bg": (242, 242, 247),
        "text": (28, 28, 30),
        "muted": (142, 142, 147),
        "button": (255, 255, 255),
        "button_hover": (247, 247, 250),
        "button_armed": (255, 224, 224),
        "selected": (221, 234, 255),
        "accent": (10, 132, 255),
        "on_accent": (255, 255, 255),
        "border": (223, 224, 229),
        "panel": (28, 28, 30),
        "counter_fg": (255, 92, 92),
        "shadow": {"offset": (0, 2 * S), "color": (60, 62, 74),
                   "max_alpha": 26, "spread": 3 * S},
    },
    # 4. Glassmorphism -- pastel gradient, translucent frosted buttons
    "glass": {
        "label": "Glassmorphism",
        "style": "glass",
        "radius": 16,
        "bg": (221, 230, 255),
        "bg2": (243, 231, 255),
        "text": (42, 47, 69),
        "muted": (96, 102, 128),
        "button": (255, 255, 255),
        "button_hover": (255, 255, 255),
        "button_armed": (255, 176, 176),
        "selected": (170, 178, 255),
        "accent": (108, 99, 255),
        "on_accent": (255, 255, 255),
        "border": None,
        "panel": (46, 48, 82),
        "counter_fg": (255, 104, 138),
    },
    # 5. Warm Paper / Editorial -- warm off-white, cream cards, terracotta
    "paper": {
        "label": "Warm Paper",
        "style": "paper",
        "radius": 10,
        "bg": (250, 247, 242),
        "text": (43, 38, 34),
        "muted": (140, 129, 116),
        "button": (255, 253, 249),
        "button_hover": (248, 244, 237),
        "button_armed": (240, 208, 194),
        "selected": (244, 223, 210),
        "accent": (201, 111, 74),
        "on_accent": (255, 255, 255),
        "border": (236, 230, 220),
        "panel": (58, 50, 44),
        "counter_fg": (233, 143, 96),
        "shadow": {"offset": (0, 2 * S), "color": (120, 100, 80),
                   "max_alpha": 30, "spread": 3 * S},
    },
}

# style knobs written by ``set_theme`` and read by the draw helpers
_THEME = "classic"
_BUTTON_STYLE = "classic"
_RADIUS = 0
_PILL = False
_SHADOW: dict | None = None
_BORDER: tuple | None = None
_ACCENT: tuple | None = None
_ON_ACCENT: tuple = (255, 255, 255)
_NEU: tuple | None = None
_BG2: tuple | None = None


def set_theme(name: str) -> None:
    """Switch the active UI theme, re-skinning menus and buttons."""
    global BG, TEXT, MUTED, BUTTON, BUTTON_HOVER, BUTTON_ARMED, SELECTED
    global PANEL, COUNTER_FG
    global _THEME, _BUTTON_STYLE, _RADIUS, _PILL, _SHADOW, _BORDER
    global _ACCENT, _ON_ACCENT, _NEU, _BG2
    t = THEMES[name]
    _THEME = name
    BG = t["bg"]
    _BG2 = t.get("bg2")
    TEXT = t["text"]
    MUTED = t["muted"]
    BUTTON = t["button"]
    BUTTON_HOVER = t["button_hover"]
    BUTTON_ARMED = t["button_armed"]
    SELECTED = t["selected"]
    PANEL = t["panel"]
    COUNTER_FG = t["counter_fg"]
    _BUTTON_STYLE = t["style"]
    _RADIUS = round(t.get("radius", 0) * S)
    _PILL = t.get("pill", False)
    _SHADOW = t.get("shadow")
    _BORDER = t.get("border")
    _ACCENT = t.get("accent")
    _ON_ACCENT = t.get("on_accent", (255, 255, 255))
    _NEU = t.get("neu")


# apply the default modern look at import; the game reads the theme lazily
set_theme("ios")


# Factor that turns a window/display mouse coordinate into a canvas
# coordinate. SDL reports mouse positions in the resolution the display was
# opened at, which is not a fixed multiple of the canvas: a high-DPI desktop
# window uses logical points, and the browser build uses a device-pixel
# framebuffer sized to the page. The active presenter keeps this in sync each
# frame (see ``_DesktopPresenter`` / ``_WebPresenter``); it defaults to the
# supersampling factor so headless code and tests behave as before. The
# transform is affine -- (scale_x, scale_y, offset_x, offset_y) -- so the web
# build can letterbox the canvas inside a full-window framebuffer and still map
# clicks back to canvas coordinates.
_MOUSE_TO_CANVAS: tuple[float, float, float, float] = (float(S), float(S), 0.0, 0.0)


def canvas_mouse() -> tuple[int, int]:
    """Mouse position in canvas coordinates."""
    x, y = pygame.mouse.get_pos()
    sx, sy, ox, oy = _MOUSE_TO_CANVAS
    return (round(x * sx + ox), round(y * sy + oy))


def _set_mouse_transform(
    scale: tuple[float, float], offset: tuple[float, float] = (0.0, 0.0)
) -> None:
    """Record the affine map from SDL's mouse coordinates onto the canvas, so
    clicks stay accurate whatever resolution the window/framebuffer was opened
    at and wherever the canvas sits inside it."""
    global _MOUSE_TO_CANVAS
    _MOUSE_TO_CANVAS = (scale[0], scale[1], offset[0], offset[1])


def _set_mouse_scale(
    canvas_size: tuple[int, int], display_size: tuple[int, int]
) -> None:
    """Convenience for the common case: the canvas covers the whole display."""
    _set_mouse_transform(
        (canvas_size[0] / display_size[0], canvas_size[1] / display_size[1])
    )


# -- geometry helpers -------------------------------------------------------


def centroid(vertices: list[tuple[float, float]]) -> tuple[float, float]:
    """The cell's centre: its vertex mean, or -- for a tile bent enough that
    the mean falls outside it, which only Klaassen's heptagon is -- the middle
    of the biggest circle it holds (``label_point``)."""
    n = len(vertices)
    mean = (sum(x for x, _ in vertices) / n, sum(y for _, y in vertices) / n)
    if n > 3 and not point_in_polygon(mean, vertices):
        return label_point(vertices)
    return mean


def label_point(vertices: list[tuple[float, float]]) -> tuple[float, float]:
    """The interior point farthest from the boundary (the pole of
    inaccessibility), by a grid search refined three times -- the same search
    as ``labelPoint`` in apps/hypersweeper/src/render/boardMesh.ts."""
    xs = [x for x, _ in vertices]
    ys = [y for _, y in vertices]
    steps = 24
    x0, y0, w, h = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
    best, best_dist = ((x0 + w / 2), (y0 + h / 2)), -math.inf
    n = len(vertices)
    for _ in range(4):
        for i in range(steps + 1):
            for j in range(steps + 1):
                p = (x0 + w * i / steps, y0 + h * j / steps)
                if not point_in_polygon(p, vertices):
                    continue
                d = min(_dist_point_segment(p, vertices[k], vertices[(k + 1) % n])
                        for k in range(n))
                if d > best_dist:
                    best, best_dist = p, d
        w, h = w * 4 / steps, h * 4 / steps
        x0, y0 = best[0] - w / 2, best[1] - h / 2
    return best


def shrink_polygon(vertices, factor: float):
    cx, cy = centroid(vertices)
    return [(cx + (x - cx) * factor, cy + (y - cy) * factor) for x, y in vertices]


def _dist_point_segment(p, a, b) -> float:
    px, py = p
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    length_sq = dx * dx + dy * dy
    t = 0.0 if length_sq == 0 else max(
        0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length_sq)
    )
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy)


def inradius(vertices: list[tuple[float, float]]) -> float:
    """Distance from the centroid to the nearest edge — how big a glyph
    fits inside the cell."""
    return clearance(centroid(vertices), vertices)


def clearance(center: tuple[float, float], vertices) -> float:
    """Distance from a point to the nearest edge of a polygon."""
    n = len(vertices)
    return min(
        _dist_point_segment(center, vertices[i], vertices[(i + 1) % n])
        for i in range(n)
    )


def point_in_polygon(point: tuple[float, float], vertices) -> bool:
    x, y = point
    inside = False
    j = len(vertices) - 1
    for i in range(len(vertices)):
        xi, yi = vertices[i]
        xj, yj = vertices[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def fill_polygon(surface, vertices, color) -> None:
    """Filled polygon, antialiased where gfxdraw is available."""
    points = [(int(x), int(y)) for x, y in vertices]
    if _GFX is None:
        pygame.draw.polygon(surface, color, points)
    else:
        _GFX.filled_polygon(surface, points, color)
        _GFX.aapolygon(surface, points, color)


def outline_polygon(surface, points, color) -> None:
    if _GFX is None:
        pygame.draw.polygon(surface, color, points, 1)
    else:
        _GFX.aapolygon(surface, points, color)


def fill_circle(surface, cx, cy, radius, color) -> None:
    if _GFX is None:
        pygame.draw.circle(surface, color, (cx, cy), radius)
    else:
        _GFX.filled_circle(surface, cx, cy, radius, color)
        _GFX.aacircle(surface, cx, cy, radius, color)


def scale_color(color, factor: float):
    return tuple(min(255, int(c * factor)) for c in color)


def draw_tile(surface, vertices, base, *, raised: bool, shade: float = 1.0) -> None:
    """A classic minesweeper tile on an arbitrary convex polygon: raised
    tiles get light bevels on the edges facing the light (up-left) and
    dark bevels opposite; revealed tiles lie flat with a thin outline."""
    fill_polygon(surface, vertices, scale_color(base, shade))
    cx, cy = centroid(vertices)
    if raised:
        inset = shrink_polygon(vertices, 0.93)
        n = len(inset)
        for i in range(n):
            a, b = inset[i], inset[(i + 1) % n]
            mx, my = (a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy
            length = math.hypot(mx, my) or 1.0
            facing = (mx * TILE_LIGHT_DIR[0] + my * TILE_LIGHT_DIR[1]) / length
            bevel = BEVEL_LIGHT if facing > 0 else BEVEL_DARK
            pygame.draw.line(surface, scale_color(bevel, shade), a, b, 2 * S)
    else:
        points = [(int(x), int(y)) for x, y in vertices]
        outline_polygon(surface, points, scale_color(GRID_LINE, shade))


# -- 3D math -----------------------------------------------------------------


IDENTITY = ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))


def rot_x(angle: float):
    c, s = math.cos(angle), math.sin(angle)
    return ((1.0, 0.0, 0.0), (0.0, c, -s), (0.0, s, c))


def rot_y(angle: float):
    c, s = math.cos(angle), math.sin(angle)
    return ((c, 0.0, s), (0.0, 1.0, 0.0), (-s, 0.0, c))


def mat_mul(a, b):
    return tuple(
        tuple(sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3))
        for i in range(3)
    )


def mat_apply(m, v):
    return tuple(sum(m[i][k] * v[k] for k in range(3)) for i in range(3))


_FONT_DIR = os.path.join(os.path.dirname(__file__), "assets", "fonts")


class FontCache:
    """Caches ``pygame.font.Font`` objects, keyed by pixel size.

    Text is drawn from TTFs vendored in ``assets/fonts`` so the game looks
    identical on desktop and in the browser (pygbag has no system fonts, so
    ``SysFont`` there silently fell back to pygame's generic default).
    ``get`` returns the UI face (Rubik, already bold); ``counter`` returns
    the segmented-LCD face (DSEG7) used for the mine/timer counters.
    ``FAMILY`` is only a last-resort fallback if a bundled file is missing.
    """

    FAMILY = "menlo, couriernew, monospace"
    _UI_FILE = os.path.join(_FONT_DIR, "Rubik-Bold.ttf")
    _COUNTER_FILE = os.path.join(_FONT_DIR, "DSEG7Classic-Bold.ttf")

    def __init__(self) -> None:
        pygame.font.init()
        self._ui: dict[int, pygame.font.Font] = {}
        self._counter: dict[int, pygame.font.Font] = {}

    def get(self, size: int) -> pygame.font.Font:
        """The UI/label/tile-number face."""
        if size not in self._ui:
            self._ui[size] = self._load(self._UI_FILE, size)
        return self._ui[size]

    def counter(self, size: int) -> pygame.font.Font:
        """The 7-segment LCD face for the mine/timer counters."""
        if size not in self._counter:
            self._counter[size] = self._load(self._COUNTER_FILE, size)
        return self._counter[size]

    def _load(self, path: str, size: int) -> pygame.font.Font:
        try:
            return pygame.font.Font(path, size)
        except (OSError, pygame.error):
            pass  # bundled file missing/unreadable; fall back to a system face
        try:
            font = pygame.font.SysFont(self.FAMILY, size, bold=True)
        except Exception:  # no system fonts in the browser (pygbag)
            font = pygame.font.Font(None, size)
            font.set_bold(True)
        return font


# -- glyphs ------------------------------------------------------------------


def draw_mine(surface, center, radius) -> None:
    cx, cy = int(center[0]), int(center[1])
    r = max(3, int(radius * 0.5))
    spike = radius * 0.85
    width = max(2, int(radius * 0.14))
    for dx, dy in ((1, 0), (0, 1), (0.7, 0.7), (0.7, -0.7)):
        start = (cx - dx * spike, cy - dy * spike)
        end = (cx + dx * spike, cy + dy * spike)
        pygame.draw.line(surface, MINE_COLOR, start, end, width)
    fill_circle(surface, cx, cy, r, MINE_COLOR)
    glint = max(1, r // 3)
    fill_circle(surface, cx - r // 3, cy - r // 3, glint, (255, 255, 255))


def draw_flag(surface, center, radius, *, wrong: bool) -> None:
    cx, cy = center
    top, bottom = cy - radius * 0.9, cy + radius * 0.9
    width = max(2, int(radius * 0.12))
    pygame.draw.line(surface, MINE_COLOR, (cx, top), (cx, bottom), width)
    fill_polygon(
        surface,
        [(cx, top), (cx - radius * 0.9, top + radius * 0.45), (cx, top + radius * 0.9)],
        FLAG_COLOR,
    )
    if wrong:  # misplaced flag revealed at game end
        r = radius * 0.95
        pygame.draw.line(surface, MINE_COLOR, (cx - r, cy - r), (cx + r, cy + r), width + 1)
        pygame.draw.line(surface, MINE_COLOR, (cx - r, cy + r), (cx + r, cy - r), width + 1)


def _draw_smiley_raw(surface, center, radius: int, state: GameState) -> None:
    """Smiley geometry at an arbitrary radius (drawn supersampled and
    cached by :func:`smiley_sprite`)."""
    cx, cy = int(center[0]), int(center[1])
    fill_circle(surface, cx, cy, radius, FACE_YELLOW)
    dark = (60, 46, 12)
    stroke = max(2, radius // 7)
    eye_dx, eye_y = int(radius * 0.38), cy - int(radius * 0.25)
    if state is GameState.LOST:
        for ex in (cx - eye_dx, cx + eye_dx):
            e = max(2, radius // 5)
            pygame.draw.line(surface, dark, (ex - e, eye_y - e), (ex + e, eye_y + e), stroke)
            pygame.draw.line(surface, dark, (ex - e, eye_y + e), (ex + e, eye_y - e), stroke)
        mouth = pygame.Rect(0, 0, radius, int(radius * 0.7))
        mouth.center = (cx, cy + int(radius * 0.62))
        pygame.draw.arc(surface, dark, mouth, math.radians(35), math.radians(145), stroke)
    else:
        if state is GameState.WON:  # sunglasses
            glass = max(3, radius // 3)
            for ex in (cx - eye_dx, cx + eye_dx):
                pygame.draw.rect(
                    surface, dark,
                    pygame.Rect(ex - glass // 2 - 1, eye_y - glass // 2, glass + 2, glass),
                    border_radius=max(2, glass // 3),
                )
            pygame.draw.line(
                surface, dark,
                (cx - eye_dx - glass, eye_y - 1), (cx + eye_dx + glass, eye_y - 1),
                stroke,
            )
        else:
            for ex in (cx - eye_dx, cx + eye_dx):
                fill_circle(surface, ex, eye_y, max(2, radius // 6), dark)
        mouth = pygame.Rect(0, 0, radius, int(radius * 0.8))
        mouth.center = (cx, cy + int(radius * 0.1))
        pygame.draw.arc(surface, dark, mouth, math.radians(215), math.radians(325), stroke)


_smiley_cache: dict[tuple[int, str], pygame.Surface] = {}


def smiley_sprite(radius: int, state: GameState) -> pygame.Surface:
    """The face button smiley, supersampled at 4x and cached."""
    key = (radius, state.value)
    if key not in _smiley_cache:
        big = radius * 4
        sprite = pygame.Surface((big * 2 + 4, big * 2 + 4), pygame.SRCALPHA)
        _draw_smiley_raw(sprite, (big + 2, big + 2), big, state)
        _smiley_cache[key] = pygame.transform.smoothscale(
            sprite, (radius * 2 + 1, radius * 2 + 1)
        )
    return _smiley_cache[key]


def make_icon(size: int = 512, *, bleed: bool = False) -> pygame.Surface:
    """App icon: the flat mine on a terracotta pentagon cell, on Sand's cream plate.

    A flat cream plate carries a chamfered terracotta pentagon -- five facets
    shaded by where each faces the light -- and the flat mine at its centre.

    With ``bleed`` the plate fills the whole canvas with square corners,
    for the iOS home-screen icon: iOS paints any transparency black and
    applies its own rounded-square mask, so a full-bleed plate comes out
    matching the macOS dock icon instead of floating on black.
    """
    icon = pygame.Surface((size, size), pygame.SRCALPHA)
    margin = 0 if bleed else int(size * 0.05)
    plate = pygame.Rect(margin, margin, size - 2 * margin, size - 2 * margin)
    corner = 0 if bleed else int(size * 0.225)

    # flat cream plate, clipped to the rounded rectangle
    grad = pygame.Surface(icon.get_size(), pygame.SRCALPHA)
    pygame.draw.rect(grad, (*ICON_GROUND, 255), plate)
    mask = pygame.Surface(icon.get_size(), pygame.SRCALPHA)
    pygame.draw.rect(mask, (255, 255, 255, 255), plate, border_radius=corner)
    grad.blit(mask, (0, 0), special_flags=pygame.BLEND_RGBA_MIN)
    icon.blit(grad, (0, 0))

    # terracotta pentagon cell, chamfered: five facets round a flat top face
    cx = cy = size / 2
    r = size * 0.44
    center_y = cy + r * 0.048  # bbox-centre the point-up pentagon
    outer = _ngon_points(cx, center_y, r, 5, -90)
    inner = _ngon_points(cx, center_y - r * 0.0136, r * 0.859, 5, -90)
    fill_polygon(icon, outer, ICON_ACCENT)
    for k in range(5):
        fill_polygon(icon, [outer[k], outer[(k + 1) % 5],
                            inner[(k + 1) % 5], inner[k]], ICON_FACETS[k])
    fill_polygon(icon, inner, ICON_FACE)

    # the flat mine: disc, eight butt-capped spikes, one square glint
    body = r * 0.307
    width = max(3, int(body * 0.2))
    for k in range(8):
        a = math.radians(45 * k)
        ca, sa = math.cos(a), math.sin(a)
        my = center_y + r * 0.0545
        pygame.draw.line(
            icon, ICON_MINE,
            (cx + ca * body * 0.6, my + sa * body * 0.6),
            (cx + ca * body * 1.42, my + sa * body * 1.42), width,
        )
    fill_circle(icon, int(cx), int(center_y + r * 0.0545), int(body), ICON_MINE)
    g = body * 0.3
    pygame.draw.rect(icon, ICON_GLINT, pygame.Rect(
        cx - body * 0.52, center_y + r * 0.0545 - body * 0.52, g, g))
    return icon


def _bevel(surface, rect, fill, *, pressed: bool = False, border: int = 2 * S) -> None:
    """The classic Windows-95 3D beveled rectangle."""
    pygame.draw.rect(surface, fill, rect)
    top_left, bottom_right = (
        (BEVEL_DARK, BEVEL_LIGHT) if pressed else (BEVEL_LIGHT, BEVEL_DARK)
    )
    pygame.draw.line(surface, top_left, rect.topleft, rect.topright, border)
    pygame.draw.line(surface, top_left, rect.topleft, rect.bottomleft, border)
    pygame.draw.line(surface, bottom_right, rect.bottomleft, rect.bottomright, border)
    pygame.draw.line(surface, bottom_right, rect.topright, rect.bottomright, border)


def _soft_shadow(
    surface, rect, radius, *, offset=(0, 3 * S), color=(20, 22, 32),
    max_alpha: int = 40, layers: int = 5, spread=3 * S,
) -> None:
    """A feathered rounded drop shadow, drawn on a small local overlay."""
    ox, oy = round(offset[0]), round(offset[1])
    spread = round(spread)
    pad = spread + max(abs(ox), abs(oy)) + 1
    overlay = pygame.Surface(
        (rect.width + 2 * pad, rect.height + 2 * pad), pygame.SRCALPHA
    )
    local = pygame.Rect(pad + ox, pad + oy, rect.width, rect.height)
    for i in range(layers, 0, -1):
        grow = round(spread * i / layers)
        alpha = round(max_alpha / layers * (layers - i + 1))
        pygame.draw.rect(
            overlay, (*color, alpha), local.inflate(grow * 2, grow * 2),
            border_radius=radius + grow,
        )
    surface.blit(overlay, (rect.left - pad, rect.top - pad))


def draw_background(surface, rect=None) -> None:
    """Fill the screen background: a flat wash, or a vertical gradient when
    the active theme sets a second colour (glassmorphism)."""
    if _BG2 is None:
        surface.fill(BG)
        return
    width, height = surface.get_size()
    steps = 64
    for i in range(steps):
        t = i / (steps - 1)
        color = tuple(round(a + (b - a) * t) for a, b in zip(BG, _BG2))
        band = pygame.Rect(0, height * i // steps, width, height // steps + 2)
        surface.fill(color, band)


def _round_button(surface, rect, fill, *, selected: bool, radius: int) -> None:
    """A flat rounded button (Material / iOS / paper themes)."""
    if _PILL:
        radius = rect.height // 2
    if _SHADOW is not None:
        _soft_shadow(surface, rect, radius, **_SHADOW)
    pygame.draw.rect(surface, fill, rect, border_radius=radius)
    if selected and _ACCENT is not None:
        pygame.draw.rect(surface, _ACCENT, rect, max(2, round(2 * S)),
                         border_radius=radius)
    elif _BORDER is not None:
        pygame.draw.rect(surface, _BORDER, rect, max(1, round(S)),
                         border_radius=radius)


def _glass_button(surface, rect, fill, *, selected: bool, radius: int) -> None:
    """A translucent frosted button with a top gloss and hairline edge."""
    _soft_shadow(surface, rect, radius, offset=(0, 4 * S), color=(70, 74, 110),
                 max_alpha=44, spread=5 * S)
    panel = pygame.Surface((rect.width, rect.height), pygame.SRCALPHA)
    local = panel.get_rect()
    pygame.draw.rect(panel, (*fill, 150), local, border_radius=radius)
    gloss = pygame.Rect(0, 0, rect.width, rect.height // 2)
    pygame.draw.rect(panel, (255, 255, 255, 55), gloss, border_radius=radius)
    edge = (*_ACCENT, 210) if (selected and _ACCENT) else (255, 255, 255, 190)
    pygame.draw.rect(panel, edge, local, max(1, round(1.5 * S)), border_radius=radius)
    surface.blit(panel, rect.topleft)


def _neumorph_button(
    surface, rect, fill, *, pressed: bool, selected: bool, radius: int
) -> None:
    """A soft extruded (or, when active, inset) button in one tone."""
    light, dark, dist = _NEU
    if pressed or selected:
        base = SELECTED if selected else scale_color(fill, 0.96)
        pygame.draw.rect(surface, base, rect, border_radius=radius)
        pygame.draw.rect(surface, scale_color(dark, 1.0), rect.inflate(-round(2 * S),
                         -round(2 * S)), max(1, round(S)), border_radius=radius)
        if selected and _ACCENT is not None:
            pygame.draw.rect(surface, _ACCENT, rect, max(2, round(2 * S)),
                             border_radius=radius)
    else:
        _soft_shadow(surface, rect, radius, offset=(dist, dist), color=dark,
                     max_alpha=95, spread=dist + 2 * S)
        _soft_shadow(surface, rect, radius, offset=(-dist, -dist), color=light,
                     max_alpha=160, spread=dist + 2 * S)
        pygame.draw.rect(surface, fill, rect, border_radius=radius)


def draw_button(
    surface, rect, fill, *, pressed: bool = False, selected: bool = False,
    border: int = 2 * S,
) -> None:
    """Draw a themed button/panel. Dispatches on the active theme's style;
    ``selected`` gives the accent treatment, ``pressed`` the classic sink."""
    if _BUTTON_STYLE == "classic":
        _bevel(surface, rect, fill, pressed=pressed, border=border)
    elif _BUTTON_STYLE == "glass":
        _glass_button(surface, rect, fill, selected=selected, radius=_RADIUS)
    elif _BUTTON_STYLE == "neumorph":
        _neumorph_button(surface, rect, fill, pressed=pressed, selected=selected,
                         radius=_RADIUS)
    else:  # flat / pill / paper
        _round_button(surface, rect, fill, selected=selected, radius=_RADIUS)


# call sites drew classic bevels via ``bevel_rect``; keep the name as the
# themed entry point so the header/menu need no signature changes
bevel_rect = draw_button


# -- menu icons ---------------------------------------------------------------

ICON_SIZE = 44 * S
_icon_cache: dict[str, pygame.Surface] = {}


def _ngon_points(cx, cy, r, n, rotation=0):
    return [
        (cx + r * math.cos(math.radians(360 / n * k + rotation)),
         cy + r * math.sin(math.radians(360 / n * k + rotation)))
        for k in range(n)
    ]


def _hexagon_points(cx, cy, r, rotation=30):
    return _ngon_points(cx, cy, r, 6, rotation)


def _smooth_curve(control, steps=8):
    """A Catmull-Rom spline through ``control`` (endpoints duplicated), so
    a few hand-placed points read as one smooth curve."""
    pts = [control[0], *control, control[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(steps):
            t = k / steps
            t2, t3 = t * t, t * t * t
            out.append(tuple(
                0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - dd) * t2
                       + (-a + 3 * b - 3 * c + dd) * t3)
                for a, b, c, dd in zip(p0, p1, p2, p3)
            ))
    out.append(control[-1])
    return out


def _tube_polygon(centerline, radius):
    """A filled band of half-width ``radius`` running along ``centerline``
    (a list of points): offset each point left and right by the local
    normal and join the two sides into one closed polygon."""
    n = len(centerline)
    left, right = [], []
    for i, (x, y) in enumerate(centerline):
        ax, ay = centerline[max(0, i - 1)]
        bx, by = centerline[min(n - 1, i + 1)]
        tx, ty = bx - ax, by - ay
        length = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / length, tx / length
        left.append((x + nx * radius, y + ny * radius))
        right.append((x - nx * radius, y - ny * radius))
    return left + right[::-1]


def _round_corners(points, radius, steps: int = 5):
    """Return ``points`` with each corner replaced by a short rounded arc.

    Softens the sharp geometric glyphs into a modern flat look. Each corner
    becomes a small quadratic curve tucked ``radius`` back along both edges
    (capped at half the shorter edge so short edges never overshoot)."""
    pts = [(float(x), float(y)) for x, y in points]
    n = len(pts)
    out = []
    for i in range(n):
        prev, cur, nxt = pts[(i - 1) % n], pts[i], pts[(i + 1) % n]

        def toward(nb):
            vx, vy = nb[0] - cur[0], nb[1] - cur[1]
            dist = math.hypot(vx, vy) or 1.0
            r = min(radius, dist / 2)
            return (cur[0] + vx / dist * r, cur[1] + vy / dist * r)

        a, b = toward(prev), toward(nxt)
        for k in range(steps + 1):
            t = k / steps
            mt = 1 - t
            out.append((
                mt * mt * a[0] + 2 * mt * t * cur[0] + t * t * b[0],
                mt * mt * a[1] + 2 * mt * t * cur[1] + t * t * b[1],
            ))
    return out


# corner radius for the menu glyphs, in the supersampled render space
_ICON_CORNER = ICON_SIZE * 4 * 0.03


def _icon_shape(surface, points, fill=ICON_BLUE, outline=ICON_OUTLINE, width=4):
    points = _round_corners(points, _ICON_CORNER)
    fill_polygon(surface, points, fill)
    pts = [(int(x), int(y)) for x, y in points]
    pygame.draw.lines(surface, outline, True, pts, max(2, width - 1))
    outline_polygon(surface, pts, outline)


def _icon_gloss(surface, bbox: pygame.Rect, alpha: int = 70) -> None:
    """No-op: the menu icons are flat now.

    The icons used to carry a glossy elliptical highlight, the main
    skeuomorphic tell in the old look. The flat modern design draws none,
    but every icon still calls this at the end, so it is kept as a no-op to
    leave those call sites untouched.
    """


def _icon_badge(s, cx, cy, r, shape: str) -> None:
    """A small light shape marking which tiling a surface uses."""
    if shape == "tri":
        points = [(cx, cy - r), (cx - r * 0.95, cy + r * 0.8), (cx + r * 0.95, cy + r * 0.8)]
    elif shape == "hex":
        points = _hexagon_points(cx, cy, r)
    else:  # square
        points = [(cx - r, cy - r), (cx + r, cy - r), (cx + r, cy + r), (cx - r, cy + r)]
    _icon_shape(s, points, fill=ICON_BLUE_LIGHT, width=4)


# menu keys that reuse another key's drawing
_ICON_ALIASES = {
    "tri": "trigrid",
    "aperiodic": "penrose",
    "spiral": "phyllotaxis",
    "reptile": "sphinx",
    "fractal": "pentaflake",
    "heesch": "heeschpair",
    "hyperbolic": "hyperbolic73",  # the family row: the game's namesake
    # the solid-group home rows borrow one of their own members' icons:
    # there is no board named "platonic", "archimedean" or "catalan" to draw
    "platonic": "tetrahedron",
    "archimedean": "cubocta",
    "catalan": "rhombictriaconta",
    "polyhedra": "steppedbipyramid",  # frames, stepped pyramids, brick cubes
    "volume": "cube3d",     # the "Volumes" row: its only board
    "classic": "square",    # the "Classic" home entry: flat squares
    "manifolds": "torus",   # the "Flat manifolds" home entry
    "random": "start",      # the "Random" picker entry
}


# The hyperbolic boards' icons: how many distance shells to draw -- the central
# polygon, its ring, and the next ring's nearest cells, which is as much as
# reads at icon size.
_HYPERBOLIC_ICON_SHELLS = {"hyperbolic93": 4, "hyperbolic83": 4, "hyperbolic73": 4, "hyperbolic74": 4,
                           "hyperbolic64": 4, "hyperbolic54": 4, "hyperbolic55": 4,
                           "hyperbolic45": 5, "hyperbolic46": 6,
                           "hyperbolic667": 4, "hyperbolic3737": 4, "hyperbolic3474": 5,
                           "hyperbolic4614": 5, "hyperbolic37": 5, "hyperbolic38": 5,
                           "hyperbolic669": 3,
                           "hyperbolic31414": 4, "hyperbolic31616": 4,
                           "hyperbolic668": 4, "hyperbolic3838": 4, "hyperbolic3484": 5,
                           "hyperbolic4616": 5, "hyperbolic588": 5, "hyperbolic41010": 5,
                           "hyperbolic4545": 5, "hyperbolic4445": 5, "hyperbolic4810": 5,
                           "hyperbolic688": 5, "hyperbolic41212": 5, "hyperbolic4646": 5,
                           "hyperbolic4446": 4, "hyperbolic4812": 4, "hyperbolic51010": 4,
                           "bolza": 4, "quartic": 4, "dyck": 4, "bring": 5,
                           "macbeath": 4, "triplet": 4, "genus2hex": 4,
                           "schwarz": 4, "genus5": 4, "doubleklein": 4,
                           "crosscap9": 4}
# The uniform ones are Wythoff's operations on a {p,q}, as (p, q, op); every
# other hyperbolic mode is ``hyperbolic{p}{q}``. The closed surface draws the
# same disc as its tiling's, with every face of the surface's tiling lit (a
# Hurwitz surface's heptagons) rather than the central one: on a surface with
# no rim every one of them is a full cell. Must match `HYPERBOLIC_UNIFORM` in
# apps/hypersweeper/src/ui/icons.ts.
_HYPERBOLIC_UNIFORM = {
    "hyperbolic667": (7, 3, "zip"),
    "hyperbolic31414": (7, 3, "truncate"),
    "hyperbolic3737": (7, 3, "ambo"),
    "hyperbolic3474": (7, 3, "expand"),
    "hyperbolic4614": (7, 3, "bevel"),
    "hyperbolic668": (8, 3, "zip"),
    "hyperbolic31616": (8, 3, "truncate"),
    "hyperbolic3838": (8, 3, "ambo"),
    "hyperbolic3484": (8, 3, "expand"),
    "hyperbolic4616": (8, 3, "bevel"),
    "hyperbolic588": (5, 4, "zip"),
    "hyperbolic41010": (5, 4, "truncate"),
    "hyperbolic4545": (5, 4, "ambo"),
    "hyperbolic4445": (5, 4, "expand"),
    "hyperbolic4810": (5, 4, "bevel"),
    "hyperbolic688": (6, 4, "zip"),
    "hyperbolic41212": (6, 4, "truncate"),
    "hyperbolic4646": (6, 4, "ambo"),
    "hyperbolic4446": (6, 4, "expand"),
    "hyperbolic4812": (6, 4, "bevel"),
    "hyperbolic51010": (5, 5, "zip"),
    "hyperbolic669": (9, 3, "zip"),
    "bolza": (8, 3, "zip"),
    "genus2hex": (6, 4, "expand"),
    "quartic": (7, 3, "zip"),
    "dyck": (8, 3, "zip"),
    "schwarz": (6, 4, "expand"),
    "bring": (5, 4, "expand"),
    "genus5": (8, 3, "zip"),
    "macbeath": (7, 3, "zip"),
    "triplet": (7, 3, "zip"),
    "doubleklein": (6, 4, "expand"),
    "crosscap9": (8, 3, "zip"),
}
# The closed surfaces (boards/hurwitz.py), whose icon lights every face of the
# surface's own tiling, by its side count.
_CLOSED_SURFACE_MODES = {mode: CLOSED_SURFACES[surface].p
                         for surface, mode in SURFACE_MODES.items()}


# How each flat-faced solid drawn by `_icon_solid` -- the Catalan solids and
# the Archimedean ones cut into boards -- is turned before projecting, in degrees
# about x then y, chosen so the face the solid is named for reads rather than
# pointing straight at or away from the viewer.
_ARCHIMEDEAN_FLAT = ("cubocta", "truncocta", "snubcube", "rhombicosidodecasplit",
                     "truncicosidodecasplit", "snubdodecsplit")
_SOLID_VIEW = {
    "cubocta": (-20, 22),
    "truncocta": (-20, 22),
    "snubcube": (-18, 20),
    "rhombicosidodecasplit": (-16, 15),
    "truncicosidodecasplit": (-16, 15),
    "snubdodecsplit": (-14, 20),
    "triakistetra": (-18, 20),
    "rhombicdodeca": (-20, 12),
    "triakisocta": (-22, 18),
    "tetrakishexa": (-20, 12),
    "deltoidalicositetra": (-20, 15),
    "pentagonalicositetra": (-18, 20),
    "disdyakisdodeca": (-22, 18),
    "rhombictriaconta": (-14, 20),
    "triakisicosa": (-18, 22),
    "pentakisdodeca": (-20, 20),
    "deltoidalhexeconta": (-16, 18),
    "sphere": (-18, 12),
    "disdyakistriaconta": (-16, 20),
}
assert set(_SOLID_VIEW) == set(SOLID_GROUP_MEMBERS["catalan"]) | set(_ARCHIMEDEAN_FLAT)


def _icon_solid(surface, mode: str, d: float) -> None:
    """A flat-faced solid's icon (a Catalan solid, or an Archimedean solid cut
    into a board): the real board, seen head-on.

    Unlike the rest of these icons -- which are hand-drawn figures -- there is
    no drawing of a disdyakis triacontahedron that a reader could tell from a
    pentakis dodecahedron, so each is built at its own easy preset, its front
    faces projected orthographically and shaded by how far each tilts from the
    viewer. What the icon shows is the board a tap on that row opens.
    """
    board = build_board(mode, "easy")
    pitch, yaw = (math.radians(a) for a in _SOLID_VIEW[mode])
    cp, sp, cy, sy = math.cos(pitch), math.sin(pitch), math.cos(yaw), math.sin(yaw)

    def project(point):
        x, y, z = point
        x, z = x * cy + z * sy, z * cy - x * sy
        y, z = y * cp - z * sp, z * cp + y * sp
        return x, y, z

    scale = d * 0.44 / board.radius
    faces = []
    for polygon in board.polygons.values():
        turned = [project(p) for p in polygon]
        normal = newell_normal(turned)
        length = math.hypot(*normal)
        if length == 0 or normal[2] <= 0:  # back-face cull
            continue
        faces.append((
            sum(p[2] for p in turned) / len(turned),
            [(d / 2 + p[0] * scale, d / 2 - p[1] * scale) for p in turned],
            normal[2] / length,
        ))
    for _, points, lit in sorted(faces):
        # the same three tones the hand-drawn solids use, picked by how square
        # the facet is to the viewer
        fill = ICON_BLUE_LIGHT if lit > 0.86 else (
            ICON_BLUE if lit > 0.55 else ICON_BLUE_DARK)
        pts = [(int(x), int(y)) for x, y in points]
        fill_polygon(surface, points, fill)
        outline_polygon(surface, pts, ICON_OUTLINE)


def _icon_boy(surface, d: float) -> None:
    """Boy's surface's icon: its immersion (`_boy_point`, the board's own)
    meshed over one hemisphere -- which covers the projective plane once --
    seen from the side with its three-fold axis nearly upright, as the board
    starts. Two-sided, so nothing is culled: far quads first, each shaded by
    how squarely it faces the viewer, from either side."""
    pitch, yaw = math.radians(-100), math.radians(20)
    cp, sp, cy, sy = math.cos(pitch), math.sin(pitch), math.cos(yaw), math.sin(yaw)

    def project(point):
        x, y, z = point
        y, z = y * cp - z * sp, z * cp + y * sp
        x, z = x * cy + z * sy, z * cy - x * sy
        return x, y, z

    steps_u, steps_v = 36, 10
    grid = [[project(_boy_point((math.sin(v) * math.cos(u), math.sin(v) * math.sin(u),
                                 math.cos(v))))
             for v in (math.pi / 2 * j / steps_v for j in range(steps_v + 1))]
            for u in (2 * math.pi * i / steps_u for i in range(steps_u + 1))]
    points = [p for row in grid for p in row]
    lo_x, hi_x = min(p[0] for p in points), max(p[0] for p in points)
    lo_y, hi_y = min(p[1] for p in points), max(p[1] for p in points)
    scale = d * 0.88 / max(hi_x - lo_x, hi_y - lo_y)
    mid_x, mid_y = (lo_x + hi_x) / 2, (lo_y + hi_y) / 2
    faces = []
    for i in range(steps_u):
        for j in range(steps_v):
            quad = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]]
            normal = newell_normal(quad)
            length = math.hypot(*normal)
            if length == 0:
                continue
            faces.append((
                sum(p[2] for p in quad) / 4,
                [(d / 2 + (p[0] - mid_x) * scale, d / 2 - (p[1] - mid_y) * scale)
                 for p in quad],
                abs(normal[2]) / length,
            ))
    for _, quad, lit in sorted(faces):
        fill = ICON_BLUE_LIGHT if lit > 0.86 else (
            ICON_BLUE if lit > 0.5 else ICON_BLUE_DARK)
        fill_polygon(surface, quad, fill)
        outline_polygon(surface, [(int(x), int(y)) for x, y in quad], fill)


def _render_icon(key: str) -> pygame.Surface:
    """Draw a menu icon supersampled at 4x, then smooth-scale down."""
    d = ICON_SIZE * 4
    s = pygame.Surface((d, d), pygame.SRCALPHA)
    c = d / 2

    key = _ICON_ALIASES.get(key, key)

    if key == "start":
        # a question mark: a hooked stroke over a dot, for the random-board
        # Start button
        control = [
            (d * 0.34, d * 0.30), (d * 0.38, d * 0.16), (d * 0.54, d * 0.11),
            (d * 0.70, d * 0.18), (d * 0.72, d * 0.35), (d * 0.58, d * 0.46),
            (d * 0.50, d * 0.55), (d * 0.50, d * 0.64),
        ]
        _icon_shape(s, _tube_polygon(_smooth_curve(control), d * 0.055), width=4)
        fill_circle(s, int(d * 0.5), int(d * 0.8), int(d * 0.075), ICON_BLUE)
        pygame.draw.circle(s, ICON_BLUE_DARK, (int(d * 0.5), int(d * 0.8)),
                           int(d * 0.075), 4)
        _icon_gloss(s, pygame.Rect(d * 0.3, d * 0.1, d * 0.44, d * 0.5), 70)
    elif key == "regular":
        # the three regular tilings, one tile each
        _icon_shape(s, _ngon_points(d * 0.29, d * 0.31, d * 0.25, 3, -90),
                    fill=ICON_BLUE_LIGHT)
        _icon_shape(s, _ngon_points(d * 0.73, d * 0.29, d * 0.23, 4, 45))
        _icon_shape(s, _hexagon_points(d * 0.5, d * 0.73, d * 0.25))
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.86))
    elif key == "uniform":
        # one shape of each kind: the group of uniform tilings
        _icon_shape(s, [(d * 0.08, d * 0.08), (d * 0.48, d * 0.08),
                        (d * 0.48, d * 0.48), (d * 0.08, d * 0.48)])
        _icon_shape(s, _hexagon_points(d * 0.72, d * 0.28, d * 0.22))
        _icon_shape(s, [(d * 0.28, d * 0.9), (d * 0.08, d * 0.55),
                        (d * 0.48, d * 0.55)], fill=ICON_BLUE_LIGHT)
        _icon_shape(s, [(d * 0.52, d * 0.55), (d * 0.92, d * 0.55),
                        (d * 0.92, d * 0.9), (d * 0.52, d * 0.9)])
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.08, d * 0.84, d * 0.84))
    elif key == "dual":
        # the Laves (dual) tilings: a pentagon and a rhombus, the shapes of
        # the two best-known duals (Cairo and rhombille)
        _icon_shape(s, _ngon_points(d * 0.34, d * 0.36, d * 0.28, 5, -90))
        _icon_shape(s, [(d * 0.72, d * 0.34), (d * 0.92, d * 0.62),
                        (d * 0.72, d * 0.9), (d * 0.52, d * 0.62)],
                    fill=ICON_BLUE_LIGHT)
        _icon_shape(s, [(d * 0.12, d * 0.66), (d * 0.44, d * 0.66),
                        (d * 0.3, d * 0.94), (d * -0.02, d * 0.94)],
                    fill=ICON_BLUE_LIGHT)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.08, d * 0.86, d * 0.84))
    elif key == "rectangle":
        # the Congruent rectangles family row: three courses of brick in a
        # running bond, the plainest picture of a staggered rectangle tiling
        # (the tilings under it fall back to the plain badge, as the isogonal
        # ones do)
        h, gap = d * 0.2, d * 0.04
        for row in range(3):
            y = d * 0.22 + row * (h + gap)
            offset = -d * 0.28 if row % 2 else 0.0
            for i in range(-1, 2):
                x = c + offset + i * (d * 0.56 + gap)
                _icon_shape(s, [(x - d * 0.28, y), (x + d * 0.28, y),
                                (x + d * 0.28, y + h), (x - d * 0.28, y + h)],
                            fill=ICON_BLUE_LIGHT if row % 2 else ICON_BLUE)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.2, d * 0.84, d * 0.6))
    elif key in ("flat", "square", "torus_tile"):
        gap, tile = d * 0.04, d * 0.42
        for ix in (0, 1):
            for iy in (0, 1):
                x = c - tile - gap / 2 + ix * (tile + gap)
                y = c - tile - gap / 2 + iy * (tile + gap)
                rect = [(x, y), (x + tile, y), (x + tile, y + tile), (x, y + tile)]
                _icon_shape(s, rect)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.08, d * 0.84, d * 0.84))
    elif key == "triangle":
        outer = [(c, d * 0.08), (d * 0.05, d * 0.9), (d * 0.95, d * 0.9)]
        _icon_shape(s, outer)
        inner = [(c - d * 0.22, d * 0.49), (c + d * 0.22, d * 0.49), (c, d * 0.9)]
        fill_polygon(s, inner, (0, 0, 0, 0))
        pygame.draw.lines(
            s, ICON_BLUE_DARK, True, [(int(x), int(y)) for x, y in inner], 5
        )
        _icon_gloss(s, pygame.Rect(d * 0.15, d * 0.1, d * 0.7, d * 0.7))
    elif key == "trigrid":
        w = d * 0.46
        for i in range(3):
            x = d * 0.04 + i * w * 0.5
            if i % 2 == 0:
                points = [(x, d * 0.85), (x + w, d * 0.85), (x + w / 2, d * 0.18)]
            else:
                points = [(x, d * 0.18), (x + w, d * 0.18), (x + w / 2, d * 0.85)]
            _icon_shape(s, points)
        _icon_gloss(s, pygame.Rect(d * 0.05, d * 0.12, d * 0.9, d * 0.75))
    elif key == "hex":
        _icon_shape(s, _hexagon_points(c, c, d * 0.44))
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.85))
    elif key == "hextri":
        # the hexagonal triangle board: one hexagon cut into six triangles,
        # vertices left and right the way the board's outline sits
        h = _hexagon_points(c, c, d * 0.46, 0)
        for k in range(6):
            _icon_shape(s, [h[k], h[(k + 1) % 6], (c, c)],
                        fill=ICON_BLUE if k % 2 else ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.12, d * 0.88, d * 0.76))
    elif key == "squarediamond":
        # the square tiling turned 45 degrees, on the radius-2 board: thirteen
        # diamonds whose centres are (u, v) with max(|u|, |v|) <= 2 and the two
        # the same parity -- a square outline with the sawtooth edge that is
        # what the board is for. The lattice unit is a half-diagonal, so the
        # patch spans 6 of them corner to corner.
        r = d * 0.92 / 6
        for v in range(-2, 3):
            for u in range(-2, 3):
                if (u + v) % 2:
                    continue
                cx, cy = c + u * r, c + v * r
                _icon_shape(s, [(cx, cy - r), (cx + r, cy),
                                (cx, cy + r), (cx - r, cy)])
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.08, d * 0.84, d * 0.84))
    elif key == "hexhex":
        r = d * 0.155
        centers = [(c, c)] + [
            (c + 2 * r * 0.95 * math.cos(math.radians(60 * k)),
             c + 2 * r * 0.95 * math.sin(math.radians(60 * k)))
            for k in range(6)
        ]
        for hx, hy in centers:
            _icon_shape(s, _hexagon_points(hx, hy, r), width=4)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.08, d * 0.84, d * 0.84))
    elif key == "penrose":
        # a sun of five thick rhombi
        side, diag = d * 0.3, d * 0.3 * 1.618
        for k in range(5):
            angle = math.radians(72 * k - 90)
            points = [
                (c, c),
                (c + side * math.cos(angle - math.radians(36)),
                 c + side * math.sin(angle - math.radians(36))),
                (c + diag * math.cos(angle), c + diag * math.sin(angle)),
                (c + side * math.cos(angle + math.radians(36)),
                 c + side * math.sin(angle + math.radians(36))),
            ]
            _icon_shape(s, points, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.06, d * 0.84, d * 0.6))
    elif key == "kitedart":
        # the star: five darts, tips at the centre, and a kite in each notch,
        # its 144-degree tail in the dart's reflex corner
        r = d * 0.485 / 1.618  # as far out as the rhombi's star reaches

        def at(deg, radius):
            return (c + radius * r * math.cos(math.radians(deg)),
                    c + radius * r * math.sin(math.radians(deg)))

        for k in range(5):
            a = 72 * k - 90
            _icon_shape(s, [at(a, 0), at(a - 36, 1), at(a, 0.618), at(a + 36, 1)],
                        width=4)
            _icon_shape(s, [at(a, 0.618), at(a - 36, 1), at(a, 1.618), at(a + 36, 1)],
                        fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.06, d * 0.84, d * 0.6))
    elif key == "ammannbeenker":
        # the tiling's eight-fold centre: the star of eight 45-degree rhombi,
        # and the eight squares its 90-degree notches hold
        side = d * 0.46 / (1 + math.sqrt(2))
        u = [(math.cos(math.radians(45 * k - 90)), math.sin(math.radians(45 * k - 90)))
             for k in range(10)]

        def at(*steps):
            return (c + side * sum(u[k][0] for k in steps),
                    c + side * sum(u[k][1] for k in steps))

        for k in range(8):
            _icon_shape(s, [at(), at(k), at(k, k + 1), at(k + 1)],
                        fill=ICON_BLUE_LIGHT, width=3)
            _icon_shape(s, [at(k + 1), at(k, k + 1), at(k, k + 1, k + 2), at(k + 1, k + 2)],
                        fill=ICON_BLUE, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.6))
    elif key in ("spectre", "hat", "turtle"):
        # the monotile itself, one tile filling the icon: the hat is Kaplan's
        # outline (hex coordinates, the long side two short edges in a line);
        # the turtle is the same walk with every edge's length swapped -- a
        # short edge (or the doubled one) sqrt3 times as long, a long one sqrt3
        # times shorter -- and the Spectre is Tile(1,1), its fourteen unit
        # steps at multiples of 30 degrees
        hr3 = math.sqrt(3) / 2
        ab = [(0, 0), (-1, -1), (0, -2), (2, -2), (2, -1), (4, -2), (5, -1),
              (4, 0), (3, 0), (2, 2), (0, 3), (0, 2), (-1, 2)]
        raw = [(a + 0.5 * b, hr3 * b) for a, b in ab]
        if key == "turtle":
            hat, raw = raw, [(0.0, 0.0)]
            for (px, py), (qx, qy) in zip(hat[:-1], hat[1:]):
                dx, dy = qx - px, qy - py
                k = 1 / math.sqrt(3) if abs(math.hypot(dx, dy) - math.sqrt(3)) < 1e-9 else math.sqrt(3)
                raw.append((raw[-1][0] + dx * k, raw[-1][1] + dy * k))
        elif key == "spectre":
            raw = [(0.0, 0.0)]
            for direction in (0, 10, 1, 3, 0, 2, 5, 7, 4, 6, 6, 8, 11):
                raw.append((raw[-1][0] + math.cos(direction * math.pi / 6),
                            raw[-1][1] + math.sin(direction * math.pi / 6)))
        xs = [p[0] for p in raw]
        ys = [p[1] for p in raw]
        span = max(max(xs) - min(xs), max(ys) - min(ys))
        sc = d * 0.82 / span
        ox = (d - (max(xs) - min(xs)) * sc) / 2
        oy = (d - (max(ys) - min(ys)) * sc) / 2
        pts = [(ox + (x - min(xs)) * sc, oy + (max(ys) - y) * sc) for x, y in raw]
        _icon_shape(s, pts, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.06, d * 0.8, d * 0.55))
    elif key == "hatmetatiles":
        # the four metatiles of a once-substituted H -- the H hexagons in one
        # shade, the triangle, parallelograms and pentagons in the other
        hr3 = math.sqrt(3) / 2
        metas = _hat_metatiles(1)
        polygons = [[(a + 0.5 * b, hr3 * b) for a, b in m.corners] for m in metas]
        xs = [x for poly in polygons for x, _ in poly]
        ys = [y for poly in polygons for _, y in poly]
        sc = d * 0.86 / max(max(xs) - min(xs), max(ys) - min(ys))
        ox = (d - (max(xs) - min(xs)) * sc) / 2
        oy = (d - (max(ys) - min(ys)) * sc) / 2
        for m, poly in zip(metas, polygons):
            _icon_shape(s, [(ox + (x - min(xs)) * sc, oy + (max(ys) - y) * sc) for x, y in poly],
                        fill=ICON_BLUE_LIGHT if m.kind == "H" else ICON_BLUE, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.6))
    elif key == "heeschpair":
        # the tile alone, as the hat's rows are: a ring of it is a blob this small
        tile = heesch_pair_board(1, 1, 1).polygons[(0, 0)]
        xs, ys = [x for x, _ in tile], [y for _, y in tile]
        sc = d * 0.9 / (max(xs) - min(xs))
        mx, my = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        _icon_shape(s, [(d / 2 + (x - mx) * sc, d / 2 + (y - my) * sc) for x, y in tile],
                    width=4)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.2, d * 0.88, d * 0.45))
    elif key == "phyllotaxis":
        # the innermost ten tiles of the spiral: the five 72/144 hexagons
        # that meet at the centre, and the five of the odd wedges, offset
        # one edge out -- the offset that starts the arms turning
        u = [(math.cos(math.radians(36 * k)), math.sin(math.radians(36 * k)))
             for k in range(3)]
        hexagon = [(0.0, 0.0), u[0],
                   (u[0][0] + u[1][0], u[0][1] + u[1][1]),
                   (sum(p[0] for p in u), sum(p[1] for p in u)),
                   (u[1][0] + u[2][0], u[1][1] + u[2][1]),
                   u[2]]
        # |D| + |u1|: the tip of an odd wedge's tile, the patch's outer radius
        r = d * 0.46 / (2 + 2 * math.cos(math.radians(36)))
        for k in range(10):
            angle = math.radians(36 * k - 90)
            cos_a, sin_a = math.cos(angle), math.sin(angle)
            offset = u[1] if k % 2 else (0.0, 0.0)
            _icon_shape(s, [(c + r * ((x + offset[0]) * cos_a - (y + offset[1]) * sin_a),
                             c + r * ((x + offset[0]) * sin_a + (y + offset[1]) * cos_a))
                            for x, y in hexagon],
                        fill=ICON_BLUE if k % 2 else ICON_BLUE_LIGHT, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.6))
    elif key == "klaassen":
        # the seed and the first three hubs of the chain it starts: the
        # nine-tile fan where the chain turns back on itself (lighter), and
        # the three fans of four that already curl it into the spiral's arm
        tiles = [(key_, [_z7_to_xy(v) for v in ids])
                 for key_, ids in _klaassen_tiles(1) if key_[0] <= 3]
        xs = [x for _, pts in tiles for x, _ in pts]
        ys = [y for _, pts in tiles for _, y in pts]
        sc = d * 0.9 / max(max(xs) - min(xs), max(ys) - min(ys))
        ox = (d - (max(xs) - min(xs)) * sc) / 2
        oy = (d - (max(ys) - min(ys)) * sc) / 2
        for (hub, _), pts in tiles:
            _icon_shape(s, [(ox + (x - min(xs)) * sc, oy + (max(ys) - y) * sc)
                            for x, y in pts],
                        fill=ICON_BLUE_LIGHT if hub == 0 else ICON_BLUE, width=2)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.6))
    elif key.startswith("pentaspiral"):
        # the innermost ring of hexagons, each drawn as its two pentagons: the
        # n that meet at the centre and the n of the odd wedges offset one
        # side out, the half with the 360/n corner lighter
        fold = int(key[len("pentaspiral"):])
        _, to_xy = _PENTA_RINGS[fold]
        tiles = [(key_[3], [to_xy(p) for p, _, _ in corners])
                 for key_, corners in _pentaspiral_tiles(fold, 1)]
        xs = [x for _, pts in tiles for x, _ in pts]
        ys = [y for _, pts in tiles for _, y in pts]
        sc = d * 0.9 / max(max(xs) - min(xs), max(ys) - min(ys))
        ox = (d - (max(xs) - min(xs)) * sc) / 2
        oy = (d - (max(ys) - min(ys)) * sc) / 2
        for half, pts in tiles:
            _icon_shape(s, [(ox + (x - min(xs)) * sc, oy + (max(ys) - y) * sc)
                            for x, y in pts],
                        fill=ICON_BLUE if half else ICON_BLUE_LIGHT, width=2)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.06, d * 0.88, d * 0.6))
    elif key == "brickrings":
        # the two-ring board, eight bricks in a 4x4 square: the smallest patch
        # that already shows a ring closing round the core. The core's own two
        # bricks are picked out in the darker tone -- it is what the rings nest
        # about, and what tells the board from a plain bond at icon size
        tiles = _brick_rings_tiles(2)
        min_x = min(x for x, _, _, _ in tiles)
        min_y = min(y for _, y, _, _ in tiles)
        sc = d * 0.84 / 4
        o = (d - 4 * sc) / 2
        for x, y, w, h in tiles:
            left, top = o + (x - min_x) * sc, o + (4 - (y - min_y) - h) * sc
            core = x >= -1 and x + w <= 1 and y >= -1 and y + h <= 1
            _icon_shape(s, [(left, top), (left + w * sc, top),
                            (left + w * sc, top + h * sc), (left, top + h * sc)],
                        fill=ICON_BLUE if core else ICON_BLUE_LIGHT, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.06, d * 0.84, d * 0.55))
    elif key in SUBSTITUTIONS or key == "fivetriangle":
        # the substitution itself: the once-smaller tiles that fill one tile
        # (four for most rep-tiles, two to sixteen for the rest, eight around
        # a hole for the carpet), drawn from the board's own geometry -- turned
        # the way the board stands, for the two triangles whose inflation turns
        if key == "fivetriangle":
            # no lattice substitution: its five triangles, cut once
            polygons = [list(tri) for tri in five_triangles(1)]
        else:
            tile = SUBSTITUTIONS[key]
            to_xy = board_xy(tile, 1)
            polygons = [[to_xy(place_point(tile, at, v)) for v in tile.outline]
                        for at in substitution_placements(tile, 1)]
        pts = [p for polygon in polygons for p in polygon]
        min_x, max_x = min(x for x, _ in pts), max(x for x, _ in pts)
        min_y, max_y = min(y for _, y in pts), max(y for _, y in pts)
        sc = d * 0.84 / max(max_x - min_x, max_y - min_y)
        ox = (d - (max_x - min_x) * sc) / 2
        oy = (d - (max_y - min_y) * sc) / 2
        for i, polygon in enumerate(polygons):
            _icon_shape(s, [(ox + (x - min_x) * sc, oy + (max_y - y) * sc)
                            for x, y in polygon],
                        fill=ICON_BLUE if i % 2 else ICON_BLUE_LIGHT, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.06, d * 0.84, d * 0.55))
    elif key == "hyperbolicbinary":
        # the binary tiling's top three rows, two tiles, four and eight: each
        # row half the width of the one above, the top row lighter
        board = binary_board(2, 3, 1, scale=1)
        sc = d * 0.9 / board.width
        ox, oy = (d - board.width * sc) / 2, (d - board.height * sc) / 2
        for (row, _), polygon in board.polygons.items():
            pts = [(ox + x * sc, oy + y * sc) for x, y in polygon]
            _icon_shape(s, pts, fill=ICON_BLUE_LIGHT if row == 0 else ICON_BLUE, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.06, d * 0.84, d * 0.55))
    elif key in _HYPERBOLIC_ICON_SHELLS:
        # the board itself, a ring and a half deep, in the disc whose rim it never
        # reaches: drawn with its geodesic arcs and no corner rounding, since
        # the arcs are what make it read as the Poincare disc
        central = 1
        if key in _HYPERBOLIC_UNIFORM:
            board = hyperbolic_uniform_board(*_HYPERBOLIC_UNIFORM[key],
                                             _HYPERBOLIC_ICON_SHELLS[key], 1, scale=1)
        else:
            p, q = int(key[-2]), int(key[-1])
            board = hyperbolic_board(p, q, _HYPERBOLIC_ICON_SHELLS[key], 1, scale=1)
            if p == 3:
                central = q  # {3,q}: the star round the central vertex
        r = d * 0.46
        sc = 2 * r / board.width
        pygame.draw.circle(s, ICON_OUTLINE, (int(c), int(c)), int(r), 4)
        for cell, polygon in board.polygons.items():
            pts = [(c - r + x * sc, c - r + y * sc) for x, y in polygon]
            lit = (sum(board.corner_mask[cell]) == _CLOSED_SURFACE_MODES[key]
                   if key in _CLOSED_SURFACE_MODES else cell < central)
            fill_polygon(s, pts, ICON_BLUE_LIGHT if lit else ICON_BLUE)
            ipts = [(int(x), int(y)) for x, y in pts]
            pygame.draw.lines(s, ICON_OUTLINE, True, ipts, 3)
            outline_polygon(s, ipts, ICON_OUTLINE)
    elif key == "elongated":
        # a square row under a triangle row
        _icon_shape(s, [(d * 0.12, d * 0.5), (d * 0.5, d * 0.5),
                        (d * 0.5, d * 0.88), (d * 0.12, d * 0.88)], width=4)
        _icon_shape(s, [(d * 0.5, d * 0.5), (d * 0.88, d * 0.5),
                        (d * 0.88, d * 0.88), (d * 0.5, d * 0.88)], width=4)
        _icon_shape(s, [(d * 0.12, d * 0.5), (d * 0.5, d * 0.5), (d * 0.31, d * 0.12)],
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_shape(s, [(d * 0.5, d * 0.5), (d * 0.31, d * 0.12), (d * 0.69, d * 0.12)],
                    width=4)
        _icon_shape(s, [(d * 0.5, d * 0.5), (d * 0.88, d * 0.5), (d * 0.69, d * 0.12)],
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.1, d * 0.8, d * 0.7))
    elif key == "snubsquare":
        # an upright and a tilted square joined by triangles
        _icon_shape(s, _ngon_points(d * 0.32, d * 0.62, d * 0.26, 4, 45), width=4)
        _icon_shape(s, _ngon_points(d * 0.68, d * 0.36, d * 0.26, 4, 15), width=4)
        _icon_shape(s, [(d * 0.32, d * 0.25), (d * 0.5, d * 0.44), (d * 0.58, d * 0.14)],
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_shape(s, [(d * 0.5, d * 0.6), (d * 0.72, d * 0.82), (d * 0.86, d * 0.6)],
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.6))
    elif key == "trihex":
        _icon_shape(s, _hexagon_points(c, c, d * 0.3, 0), width=4)
        for k in range(3):
            angle = math.radians(120 * k - 90)
            tx = c + d * 0.42 * math.cos(angle)
            ty = c + d * 0.42 * math.sin(angle)
            _icon_shape(
                s, _ngon_points(tx, ty, d * 0.15, 3, 120 * k - 90),
                fill=ICON_BLUE_LIGHT, width=4,
            )
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.7))
    elif key == "snubhex":
        _icon_shape(s, _hexagon_points(c, c, d * 0.28), width=4)
        for k in range(6):
            angle = math.radians(60 * k)
            tx = c + d * 0.4 * math.cos(angle)
            ty = c + d * 0.4 * math.sin(angle)
            _icon_shape(
                s, _ngon_points(tx, ty, d * 0.12, 3, 60 * k + 30),
                fill=ICON_BLUE_LIGHT, width=3,
            )
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.7))
    elif key == "truncsquare":
        _icon_shape(s, _ngon_points(c, c, d * 0.42, 8, 22.5), width=4)
        _icon_shape(s, _ngon_points(d * 0.85, d * 0.85, d * 0.13, 4, 45),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.8))
    elif key == "trunchex":
        _icon_shape(s, _ngon_points(c, c, d * 0.42, 12, 15), width=4)
        _icon_shape(s, _ngon_points(d * 0.86, d * 0.82, d * 0.13, 3, -90),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.8))
    elif key == "rhombitrihex":
        # a hexagon with a square on top and a triangle in a corner
        _icon_shape(s, _hexagon_points(c, c + d * 0.06, d * 0.28, 0), width=4)
        _icon_shape(s, _ngon_points(c, d * 0.2, d * 0.13, 4, 45),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_shape(s, _ngon_points(d * 0.84, d * 0.8, d * 0.12, 3, 30),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.7))
    elif key == "trunctrihex":
        # a dodecagon flanked by a hexagon and a square badge
        _icon_shape(s, _ngon_points(c, c, d * 0.42, 12, 15), width=4)
        _icon_shape(s, _hexagon_points(d * 0.83, d * 0.83, d * 0.13, 0),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_shape(s, _ngon_points(d * 0.17, d * 0.83, d * 0.11, 4, 45),
                    fill=ICON_BLUE_LIGHT, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.8))
    elif key == "prismaticpent":
        # rows of pentagons: two stacked (the dual of elongated triangular)
        _icon_shape(s, _ngon_points(c, d * 0.32, d * 0.26, 5, -90), width=4)
        _icon_shape(s, _ngon_points(c, d * 0.68, d * 0.26, 5, 90),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.14, d * 0.08, d * 0.72, d * 0.7))
    elif key == "cairo":
        # two pentagons in the Cairo basketweave (dual of snub square)
        _icon_shape(s, _ngon_points(d * 0.37, d * 0.4, d * 0.28, 5, -108), width=4)
        _icon_shape(s, _ngon_points(d * 0.63, d * 0.6, d * 0.28, 5, 72),
                    fill=ICON_BLUE_LIGHT, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.08, d * 0.08, d * 0.84, d * 0.7))
    elif key == "rhombille":
        # three rhombi meeting as an isometric cube (dual of trihexagonal)
        h = _hexagon_points(c, c, d * 0.42, -90)
        _icon_shape(s, [h[0], h[1], (c, c), h[5]], fill=ICON_BLUE_LIGHT, width=4)
        _icon_shape(s, [h[1], h[2], h[3], (c, c)], fill=ICON_BLUE, width=4)
        _icon_shape(s, [h[5], (c, c), h[3], h[4]], fill=ICON_BLUE_DARK, width=4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.4))
    elif key == "floret":
        # six pentagons pinwheeling round a centre (dual of snub hexagonal)
        for k in range(6):
            angle = math.radians(60 * k)
            px = c + d * 0.24 * math.cos(angle)
            py = c + d * 0.24 * math.sin(angle)
            _icon_shape(s, _ngon_points(px, py, d * 0.17, 5, 60 * k + 20),
                        fill=ICON_BLUE_LIGHT if k % 2 else ICON_BLUE, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.7))
    elif key == "tetrakis":
        # a square cut by both diagonals into four triangles
        sq = [(d * 0.12, d * 0.12), (d * 0.88, d * 0.12),
              (d * 0.88, d * 0.88), (d * 0.12, d * 0.88)]
        _icon_shape(s, sq, width=4)
        for a, b in (((c, c), sq[0]), ((c, c), sq[1]), ((c, c), sq[2]), ((c, c), sq[3])):
            pygame.draw.line(s, ICON_BLUE_DARK, a, b, 4)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.12, d * 0.76, d * 0.4))
    elif key == "triakis":
        # a triangle split from its centre into three (dual of trunc. hex.)
        outer = _ngon_points(c, c + d * 0.04, d * 0.46, 3, -90)
        _icon_shape(s, outer, width=4)
        for v in outer:
            pygame.draw.line(s, ICON_BLUE_DARK, (c, c + d * 0.04), v, 4)
        _icon_gloss(s, pygame.Rect(d * 0.18, d * 0.1, d * 0.64, d * 0.4))
    elif key == "deltoidal":
        # a ring of kites round a centre (dual of rhombitrihexagonal)
        h = _hexagon_points(c, c, d * 0.44, 0)
        mids = [( (h[k][0] + h[(k+1) % 6][0]) / 2, (h[k][1] + h[(k+1) % 6][1]) / 2 )
                for k in range(6)]
        for k in range(6):
            kite = [(c, c), mids[k - 1], h[k], mids[k]]
            _icon_shape(s, kite, fill=ICON_BLUE_LIGHT if k % 2 else ICON_BLUE, width=3)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.4))
    elif key == "kisrhombille":
        # a hexagon barycentrically cut into twelve right triangles
        h = _hexagon_points(c, c, d * 0.44, 0)
        mids = [( (h[k][0] + h[(k+1) % 6][0]) / 2, (h[k][1] + h[(k+1) % 6][1]) / 2 )
                for k in range(6)]
        _icon_shape(s, h, width=4)
        for pt in list(h) + mids:
            pygame.draw.line(s, ICON_BLUE_DARK, (c, c), pt, 3)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.08, d * 0.8, d * 0.4))
    elif key == "spheretri":
        fill_circle(s, int(c), int(c), int(d * 0.44), ICON_BLUE)
        pygame.draw.circle(s, ICON_BLUE_DARK, (int(c), int(c)), int(d * 0.44), 4)
        _icon_badge(s, c, c, d * 0.2, "tri")
    elif key == "spheresquare":
        fill_circle(s, int(c), int(c), int(d * 0.44), ICON_BLUE)
        pygame.draw.circle(s, ICON_BLUE_DARK, (int(c), int(c)), int(d * 0.44), 4)
        _icon_badge(s, c, c, d * 0.2, "square")
    elif key in ("sphere", "gp21", "c180"):
        fill_circle(s, int(c), int(c), int(d * 0.44), ICON_BLUE)
        pygame.draw.circle(s, ICON_BLUE_DARK, (int(c), int(c)), int(d * 0.44), 4)
        # pentagon center for the pentagonal hexecontahedron, hexagon for the
        # two Goldberg spheres
        sides = 6 if key in ("gp21", "c180") else 5
        inner = [
            (c + d * 0.2 * math.cos(math.radians(360 / sides * k - 90)),
             c + d * 0.2 * math.sin(math.radians(360 / sides * k - 90)))
            for k in range(sides)
        ]
        _icon_shape(s, inner, fill=ICON_BLUE_LIGHT, width=4)
        if key in ("gp21", "c180"):  # bond lines, fullerene style
            for k in range(sides):
                angle = math.radians(360 / sides * k - 90)
                x1 = c + d * 0.2 * math.cos(angle)
                y1 = c + d * 0.2 * math.sin(angle)
                x2 = c + d * 0.41 * math.cos(angle)
                y2 = c + d * 0.41 * math.sin(angle)
                pygame.draw.line(s, ICON_BLUE_DARK, (x1, y1), (x2, y2), 4)
        _icon_gloss(s, pygame.Rect(d * 0.13, d * 0.06, d * 0.62, d * 0.62), 90)
    elif key == "cube":
        # an isometric cube: three visible rhombic faces, grid-lined
        r = d * 0.4
        h = _hexagon_points(c, c, r, -90)  # h0 top, then clockwise
        faces = [
            ([h[0], h[1], (c, c), h[5]], ICON_BLUE_LIGHT),  # top
            ([h[1], h[2], h[3], (c, c)], ICON_BLUE),        # right
            ([h[5], (c, c), h[3], h[4]], ICON_BLUE_DARK),   # left
        ]

        def lerp(a, b, t):
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

        for quad, fill in faces:
            _icon_shape(s, quad, fill=fill, width=4)
            a, b, cc, dd = quad  # sides a-b and d-c, a-d and b-c
            for k in (1, 2):
                t = k / 3
                pygame.draw.line(s, ICON_BLUE_DARK, lerp(a, b, t), lerp(dd, cc, t), 3)
                pygame.draw.line(s, ICON_BLUE_DARK, lerp(a, dd, t), lerp(b, cc, t), 3)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.1, d * 0.76, d * 0.4))
    elif key in ("cubestackedbond", "cubebasketweave", "cubebasketweave3"):
        # the cube again, its three visible faces laid in brick courses
        # rather than ruled into squares: two blocks each way, each block
        # cut into the bond's bricks and, for the weaves, turned a quarter
        # on a checkerboard -- which is the whole of a weave. (The real
        # board runs its courses along a different axis on each pair of
        # faces; at icon size that reads as noise, so all three are drawn
        # the same way round.)
        courses, checkered = {"cubestackedbond": (2, False),
                              "cubebasketweave": (2, True),
                              "cubebasketweave3": (3, True)}[key]
        r = d * 0.4
        h = _hexagon_points(c, c, r, -90)  # h0 top, then clockwise
        faces = [
            ([h[0], h[1], (c, c), h[5]], ICON_BLUE_LIGHT),  # top
            ([h[1], h[2], h[3], (c, c)], ICON_BLUE),        # right
            ([h[5], (c, c), h[3], h[4]], ICON_BLUE_DARK),   # left
        ]
        for quad, fill in faces:
            _icon_shape(s, quad, fill=fill, width=4)
            a, b, _far, dd = quad  # a parallelogram: a + (b-a) + (dd-a)

            def at(u, v, a=a, b=b, dd=dd):
                return (a[0] + (b[0] - a[0]) * u + (dd[0] - a[0]) * v,
                        a[1] + (b[1] - a[1]) * u + (dd[1] - a[1]) * v)

            for bi in range(2):
                for bj in range(2):
                    turned = checkered and (bi + bj) % 2 == 1
                    for k in range(1, courses):
                        t = k / courses / 2
                        if turned:
                            ends = (at(bi / 2 + t, bj / 2),
                                    at(bi / 2 + t, bj / 2 + 0.5))
                        else:
                            ends = (at(bi / 2, bj / 2 + t),
                                    at(bi / 2 + 0.5, bj / 2 + t))
                        pygame.draw.line(s, ICON_BLUE_DARK, *ends, 3)
            pygame.draw.line(s, ICON_BLUE_DARK, at(0.5, 0), at(0.5, 1), 3)
            pygame.draw.line(s, ICON_BLUE_DARK, at(0, 0.5), at(1, 0.5), 3)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.1, d * 0.76, d * 0.4))
    elif key == "cubebrickrings":
        # the cube again, each visible face the two-ring board (the flat
        # board's own icon), its bricks outlined: four along the face's rows,
        # two up each side, two in the core. (As for the bonds, all three are
        # drawn the same way round; the real board turns them face to face.)
        r = d * 0.4
        h = _hexagon_points(c, c, r, -90)  # h0 top, then clockwise
        faces = [
            ([h[0], h[1], (c, c), h[5]], ICON_BLUE_LIGHT),  # top
            ([h[1], h[2], h[3], (c, c)], ICON_BLUE),        # right
            ([h[5], (c, c), h[3], h[4]], ICON_BLUE_DARK),   # left
        ]
        for quad, fill in faces:
            _icon_shape(s, quad, fill=fill, width=4)
            a, b, _far, dd = quad  # a parallelogram: a + (b-a) + (dd-a)

            def at(u, v, a=a, b=b, dd=dd):
                return (a[0] + (b[0] - a[0]) * u + (dd[0] - a[0]) * v,
                        a[1] + (b[1] - a[1]) * u + (dd[1] - a[1]) * v)

            for x, y, w, hh in _brick_rings_tiles(2):
                u0, v0, u1, v1 = (x + 2) / 4, (y + 2) / 4, (x + w + 2) / 4, (y + hh + 2) / 4
                pygame.draw.lines(s, ICON_BLUE_DARK, True,
                                  [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], 3)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.1, d * 0.76, d * 0.4))
    elif key == "cubeframe":
        # an isometric cube with a square hole punched through each of the
        # three visible faces: the bored-out Menger frame
        r = d * 0.4
        h = _hexagon_points(c, c, r, -90)  # h0 top, then clockwise
        faces = [
            ([h[0], h[1], (c, c), h[5]], ICON_BLUE_LIGHT),  # top
            ([h[1], h[2], h[3], (c, c)], ICON_BLUE),        # right
            ([h[5], (c, c), h[3], h[4]], ICON_BLUE_DARK),   # left
        ]
        for quad, fill in faces:
            _icon_shape(s, quad, fill=fill, width=4)
            fx = sum(p[0] for p in quad) / 4
            fy = sum(p[1] for p in quad) / 4
            hole = [(fx + (px - fx) * 0.44, fy + (py - fy) * 0.44) for px, py in quad]
            fill_polygon(s, hole, (0, 0, 0, 0))
            pygame.draw.lines(
                s, ICON_BLUE_DARK, True, [(int(x), int(y)) for x, y in hole], 3
            )
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.1, d * 0.76, d * 0.4))
    elif key == "cube3d":
        # the cube of cubes, taken apart the way the board draws it: four
        # square sheets in a 2x2, each one further back than the last and so
        # a little smaller and a little higher up the icon
        cols, per = 2, 3
        span = d * 0.36            # a sheet at the front
        gap = d * 0.09
        block = span + gap
        left = c - block + gap / 2
        top = c - block + gap / 2
        for k in range(4):
            shrink = 1 - 0.08 * k  # perspective: the far sheets are smaller
            side = span * shrink
            ox = left + (k % cols) * block + (span - side) / 2
            oy = top + (k // cols) * block + (span - side) / 2 - d * 0.012 * k
            step = side / per
            for i in range(per):
                for j in range(per):
                    tile = [
                        (ox + i * step, oy + j * step),
                        (ox + (i + 1) * step, oy + j * step),
                        (ox + (i + 1) * step, oy + (j + 1) * step),
                        (ox + i * step, oy + (j + 1) * step),
                    ]
                    _icon_shape(s, tile, fill=ICON_BLUE, width=2)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.1, d * 0.76, d * 0.4))
    elif key == "steppedbipyramid":
        # a terraced diamond: square slabs widest at the equator, tapering
        # up and down (a stepped bipyramid seen head-on)
        widths = (0.34, 0.58, 0.82, 0.58, 0.34)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE_LIGHT, ICON_BLUE,
                  ICON_BLUE_DARK, ICON_BLUE_DARK)
        slab = d * 0.135
        top = c - slab * len(widths) / 2
        for idx, w in enumerate(widths):
            ww = d * w
            y = top + idx * slab
            rect = [(c - ww / 2, y), (c + ww / 2, y),
                    (c + ww / 2, y + slab), (c - ww / 2, y + slab)]
            _icon_shape(s, rect, fill=shades[idx], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.14, d * 0.76, d * 0.34))
    elif key == "steppedpyramid":
        # a single terraced triangle: square slabs narrowest at a one-cell
        # apex, widening to the foundation (half of the bipyramid's diamond,
        # with nothing mirrored below it)
        widths = (0.34, 0.58, 0.82)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK)
        slab = d * 0.16
        top = c - slab * len(widths) / 2
        for idx, w in enumerate(widths):
            ww = d * w
            y = top + idx * slab
            rect = [(c - ww / 2, y), (c + ww / 2, y),
                    (c + ww / 2, y + slab), (c - ww / 2, y + slab)]
            _icon_shape(s, rect, fill=shades[idx], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.12, d * 0.14, d * 0.76, d * 0.34))
    elif key == "tetrahedron":
        # a tetrahedron seen down a vertex: outer triangle with edges to
        # the center, each sub-face lightly triangulated
        outer = _ngon_points(c, c + d * 0.04, d * 0.46, 3, -90)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK)

        def lerp(a, b, t):
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

        for k in range(3):
            a, b = outer[k], outer[(k + 1) % 3]
            _icon_shape(s, [a, b, (c, c)], fill=shades[k], width=4)
            mid = lerp(a, b, 0.5)
            pygame.draw.line(s, ICON_BLUE_DARK, mid, (c, c), 3)
            pygame.draw.line(s, ICON_BLUE_DARK, lerp(a, (c, c), 0.5), lerp(b, (c, c), 0.5), 3)
        _icon_gloss(s, pygame.Rect(d * 0.18, d * 0.1, d * 0.64, d * 0.4))
    elif key == "tetraframe":
        # a level-1 Sierpiński tetrahedron seen down a vertex: the three
        # corner sub-triangles kept, the middle triangle removed
        outer = _ngon_points(c, c + d * 0.04, d * 0.46, 3, -90)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK)

        def lerp(a, b, t):
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)

        mids = [lerp(outer[k], outer[(k + 1) % 3], 0.5) for k in range(3)]
        for k in range(3):
            _icon_shape(s, [outer[k], mids[k], mids[(k - 1) % 3]],
                        fill=shades[k], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.18, d * 0.1, d * 0.64, d * 0.4))
    elif key == "octahedron":
        # an octahedron seen down a 4-fold vertex axis: outer square with
        # spokes to the center, each quadrant a separate face
        outer = _ngon_points(c, c + d * 0.04, d * 0.46, 4, -90)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK, ICON_BLUE)
        for k in range(4):
            a, b = outer[k], outer[(k + 1) % 4]
            _icon_shape(s, [a, b, (c, c)], fill=shades[k], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.18, d * 0.1, d * 0.64, d * 0.4))
    elif key == "icosahedron":
        # an icosahedron seen down a 5-fold vertex axis: outer pentagon
        # with spokes to the center, echoing the snub dodecahedron's ring
        outer = _ngon_points(c, c + d * 0.04, d * 0.46, 5, -90)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK, ICON_BLUE,
                  ICON_BLUE_LIGHT)
        for k in range(5):
            a, b = outer[k], outer[(k + 1) % 5]
            _icon_shape(s, [a, b, (c, c)], fill=shades[k], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.18, d * 0.1, d * 0.64, d * 0.4))
    elif key == "dodecahedron":
        # one pentagonal face fanned into 5 triangles from its centre --
        # exactly the wedge tiling the board itself uses -- echoing how the
        # hextri icon shows one hexagon cut into six triangles
        h = _ngon_points(c, c, d * 0.46, 5, -90)
        shades = (ICON_BLUE_LIGHT, ICON_BLUE, ICON_BLUE_DARK, ICON_BLUE,
                  ICON_BLUE_LIGHT)
        for k in range(5):
            _icon_shape(s, [h[k], h[(k + 1) % 5], (c, c)],
                        fill=shades[k], width=4)
        _icon_gloss(s, pygame.Rect(d * 0.06, d * 0.12, d * 0.88, d * 0.76))
    elif key == "torus":
        band = pygame.Rect(d * 0.04, d * 0.22, d * 0.92, d * 0.56)
        pygame.draw.ellipse(s, ICON_BLUE, band)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, band, 4)
        hole = pygame.Rect(0, 0, d * 0.34, d * 0.18)
        hole.center = (int(c), int(c))
        pygame.draw.ellipse(s, (0, 0, 0, 0), hole)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, hole, 4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.24, d * 0.8, d * 0.34), 80)
    elif key == "doubletorus":
        # the same donut twice, overlapping rather than touching -- a point of
        # each one's outer rim on the other's inner rim, which is what merges
        # them into the figure of eight the genus-2 board reads as
        for cx in (d * 0.31, d * 0.69):
            band = pygame.Rect(0, 0, d * 0.56, d * 0.4)
            band.center = (int(cx), int(c))
            pygame.draw.ellipse(s, ICON_BLUE, band)
            pygame.draw.ellipse(s, ICON_BLUE_DARK, band, 4)
        # ...both bands first: they overlap at the waist, so a hole punched
        # before its neighbour is drawn would be painted back over. Redrawing
        # the fills over the outlines then clears the two arcs that cross the
        # merged middle, which the board has cut away.
        for cx in (d * 0.31, d * 0.69):
            band = pygame.Rect(0, 0, d * 0.56, d * 0.4)
            band.center = (int(cx), int(c))
            pygame.draw.ellipse(s, ICON_BLUE, band.inflate(-4, -4))
        for cx in (d * 0.31, d * 0.69):
            hole = pygame.Rect(0, 0, d * 0.2, d * 0.12)
            hole.center = (int(cx), int(c))
            pygame.draw.ellipse(s, (0, 0, 0, 0), hole)
            pygame.draw.ellipse(s, ICON_BLUE_DARK, hole, 4)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.34, d * 0.8, d * 0.22), 80)
    elif key == "trefoil":
        # the knot's own centre line seen down its three-fold axis, drawn as a
        # thick outlined tube -- the whole loop once, then the strands above
        # the mid-plane again as unbroken runs, so each crossing shows which
        # one passes over without a seam at every joint
        n, width = 120, d * 0.13
        core = [_trefoil_core(2 * math.pi * k / n)[0] for k in range(n)]
        span = max(max(abs(x), abs(y)) for x, y, _ in core)
        scale = (d * 0.5 - width * 0.75) / span
        pts = [(c + x * scale, c - y * scale) for x, y, _ in core]

        def tube(run, closed):
            # an open run's outline stops a segment short of either end, and
            # its fill is capped at every point: the run continues a strand
            # already drawn, so its ends must melt into it rather than draw
            # the line caps across it
            m = len(run) - (0 if closed else 1)
            for colour, w, ks in ((ICON_BLUE_DARK, width + 6,
                                   range(m) if closed else range(1, m - 1)),
                                  (ICON_BLUE, width, range(m))):
                for k in ks:
                    a, b = run[k], run[(k + 1) % len(run)]
                    pygame.draw.line(s, colour, a, b, int(w))
                    pygame.draw.circle(s, colour, b, w / 2)
                    if not closed and colour == ICON_BLUE:
                        pygame.draw.circle(s, colour, a, w / 2)

        tube(pts, closed=True)
        # every crossing is a strand at the top of the knot over one at the
        # bottom (z = +-1/3 exactly), so the over-strands are the runs near
        # the top -- trimmed short of the mid-plane, where nothing crosses
        top = max(z for _, _, z in core)
        start = next(k for k in range(n) if core[k][2] <= 0)
        run = []
        for k in range(start, start + n + 1):
            if core[k % n][2] > 0.5 * top:
                run.append(pts[k % n])
            elif run:
                tube(run, closed=False)
                run = []
        _icon_gloss(s, pygame.Rect(d * 0.14, d * 0.08, d * 0.72, d * 0.3), 80)
    elif key == "projective":
        # a hemisphere tipped toward the viewer -- the projective plane's
        # textbook model, its rim glued to itself across the middle: the
        # bowl's lower half, then its open rim seen from above, the inside a
        # shade darker than the outside
        bowl = pygame.Rect(d * 0.06, d * 0.14, d * 0.88, d * 0.78)
        pygame.draw.ellipse(s, ICON_BLUE, bowl)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, bowl, 4)
        cover = pygame.Rect(0, 0, d, bowl.centery - 0)
        pygame.draw.rect(s, (0, 0, 0, 0), cover)
        rim = pygame.Rect(d * 0.06, bowl.centery - d * 0.17, d * 0.88, d * 0.34)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, rim)
        pygame.draw.ellipse(s, ICON_BLUE_LIGHT, rim, 4)
        _icon_gloss(s, pygame.Rect(d * 0.14, d * 0.6, d * 0.72, d * 0.16), 80)
    elif key == "boy":
        _icon_boy(s, d)
    elif key == "mobius":
        band = pygame.Rect(d * 0.05, d * 0.16, d * 0.9, d * 0.68)
        pygame.draw.ellipse(s, ICON_BLUE, band)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, band, 4)
        hole = pygame.Rect(0, 0, d * 0.42, d * 0.26)
        hole.center = (int(c), int(c))
        pygame.draw.ellipse(s, (0, 0, 0, 0), hole)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, hole, 4)
        # the twist at the front
        pygame.draw.line(s, ICON_BLUE_DARK, (c - d * 0.09, d * 0.84), (c + d * 0.09, d * 0.63), 6)
        pygame.draw.line(s, ICON_BLUE_LIGHT, (c - d * 0.09, d * 0.63), (c + d * 0.09, d * 0.84), 6)
        _icon_gloss(s, pygame.Rect(d * 0.1, d * 0.18, d * 0.8, d * 0.3), 80)
    elif key == "cylinder":
        top = pygame.Rect(d * 0.18, d * 0.08, d * 0.64, d * 0.24)
        body = [
            (d * 0.18, d * 0.2), (d * 0.82, d * 0.2),
            (d * 0.82, d * 0.8), (d * 0.18, d * 0.8),
        ]
        fill_polygon(s, body, ICON_BLUE)
        bottom = pygame.Rect(d * 0.18, d * 0.68, d * 0.64, d * 0.24)
        pygame.draw.ellipse(s, ICON_BLUE, bottom)
        pygame.draw.arc(s, ICON_BLUE_DARK, bottom, math.radians(180), math.radians(360), 4)
        pygame.draw.line(s, ICON_BLUE_DARK, (d * 0.18, d * 0.2), (d * 0.18, d * 0.8), 4)
        pygame.draw.line(s, ICON_BLUE_DARK, (d * 0.82, d * 0.2), (d * 0.82, d * 0.8), 4)
        pygame.draw.ellipse(s, ICON_BLUE_LIGHT, top)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, top, 4)
        _icon_gloss(s, pygame.Rect(d * 0.2, d * 0.26, d * 0.6, d * 0.5), 60)
    elif key == "klein":
        # the classic Klein bottle: a bulb whose neck arcs over the top and
        # dives back in through the shoulder, opening into the interior
        control = [
            (d * 0.50, d * 0.64),   # the mouth, deep inside the bulb
            (d * 0.50, d * 0.40),
            (d * 0.52, d * 0.24),
            (d * 0.62, d * 0.15),
            (d * 0.75, d * 0.16),
            (d * 0.84, d * 0.28),
            (d * 0.82, d * 0.45),
            (d * 0.70, d * 0.57),   # plunging back toward the bulb
            (d * 0.58, d * 0.62),
        ]
        tube = _tube_polygon(_smooth_curve(control), d * 0.085)
        _icon_shape(s, tube, width=4)
        # the bulb, drawn over the neck's lower end so the neck dives behind
        body = pygame.Rect(d * 0.12, d * 0.42, d * 0.54, d * 0.5)
        pygame.draw.ellipse(s, ICON_BLUE, body)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, body, 4)
        # the hole where the neck passes through the bulb's shoulder into the
        # interior -- the Klein bottle's signature
        hole = pygame.Rect(0, 0, d * 0.2, d * 0.14)
        hole.center = (int(d * 0.5), int(d * 0.6))
        pygame.draw.ellipse(s, (0, 0, 0, 0), hole)
        pygame.draw.ellipse(s, ICON_BLUE_DARK, hole, 4)
        _icon_gloss(s, pygame.Rect(d * 0.5, d * 0.12, d * 0.36, d * 0.32), 70)
    elif key in _SOLID_VIEW:
        _icon_solid(s, key, d)
    else:
        fill_circle(s, int(c), int(c), int(d * 0.4), ICON_BLUE)
        pygame.draw.circle(s, ICON_BLUE_DARK, (int(c), int(c)), int(d * 0.4), 2)

    return s  # supersampled; menu_icon scales it down


def menu_icon(key: str, size: int = ICON_SIZE) -> pygame.Surface:
    cache_key = (key, size)
    if cache_key not in _icon_cache:
        _icon_cache[cache_key] = pygame.transform.smoothscale(
            _render_icon(key), (size, size)
        )
    return _icon_cache[cache_key]


# -- game screens ------------------------------------------------------------


class BaseGameScreen:
    """Shared game lifecycle, header and input handling; subclasses supply
    geometry (cell polygons, hit testing and board drawing)."""

    def __init__(self, mode: str, difficulty: str = "easy") -> None:
        self.mode = mode
        self.difficulty = difficulty
        # extra height handed down by the web presenter to fill the window; the
        # header stays at the top and the board is centred in the space below
        self._view_h: int | None = None
        # portrait viewport (a phone held upright, web build): clearly
        # landscape flat boards are shown turned a quarter-turn to use the
        # window width (see GameScreen._rotated)
        self._portrait = False
        # flag-mode toggle: off = a tap reveals, on = a tap flags. A control
        # preference (not game state), so new_game leaves it alone. It gives
        # touch/web players a reliable flag action where right-click is out of
        # reach; on the desktop right-click still flags regardless.
        self.flag_mode = False
        self.new_game()

    def new_game(self, difficulty: str | None = None) -> None:
        if difficulty is not None:
            self.difficulty = difficulty
        # A fresh patch as well as a fresh layout: the aperiodic
        # substitution boards keep only a window onto the tiling they grow, so
        # every game of one is played somewhere else in it (boards/aperiodic.py
        # ``_window``). Every other mode builds the same board regardless.
        self.board = build_board(self.mode, self.difficulty, random.getrandbits(32))
        self.game = Game(self.board.adjacency, self.board.mine_count)
        self.exploded = None
        self.started_at: float | None = None
        self.finished_at: float | None = None
        self._setup_geometry()

    def _setup_geometry(self) -> None:
        raise NotImplementedError

    def cell_at(self, pos):
        raise NotImplementedError

    def draw_board(self, surface, fonts: FontCache) -> None:
        raise NotImplementedError

    @property
    def natural_size(self) -> tuple[int, int]:
        """The board's own tight size, ignoring any web viewport padding."""
        raise NotImplementedError

    @property
    def size(self) -> tuple[int, int]:
        nat = self.natural_size
        if self._view_h is not None and self._view_h > nat[1]:
            return (nat[0], self._view_h)
        return nat

    @property
    def board_shift(self) -> int:
        """Downward shift that centres the board in the space below the header
        when the web presenter has given the screen extra height."""
        return max(0, (self.size[1] - self.natural_size[1]) // 2)

    def set_viewport_height(self, height: int) -> None:
        """Fill this much canvas height (web build); the desktop leaves it at
        the natural height, so its layout is unchanged."""
        if height == self._view_h:
            return
        self._view_h = height
        self._relayout()

    def set_portrait(self, portrait: bool) -> None:
        """Whether the window is taller than wide (web build; the desktop
        presenter always reports False). Landscape flat boards respond by
        turning a quarter-turn to fill the width."""
        if portrait == self._portrait:
            return
        self._portrait = portrait
        self._relayout()

    def _relayout(self) -> None:
        """Re-place geometry after the viewport height changed."""

    def wants_animation(self) -> bool:
        """Whether the screen needs periodic redraws with no input: true only
        while the clock is running, so the timer display keeps ticking.
        Everything else on a board changes solely in response to events."""
        return self.started_at is not None and self.finished_at is None

    # Each board scales by its own width on the web, filling the window edge
    # to edge; the header stays one constant physical size across boards via
    # _header_scale.
    @property
    def web_ref_width(self) -> int:
        return self.natural_size[0]

    @property
    def elapsed(self) -> int:
        if self.started_at is None:
            return 0
        end = self.finished_at if self.finished_at is not None else time.monotonic()
        return min(999, int(end - self.started_at))

    # Header layout: back and flag-mode hug the left edge, the mine counter /
    # face / timer sit as one centred group, and the scroll arrows (Klein
    # boards) hug the right edge. Everything is sized relative to
    # ``_header_scale`` so the row fits boards narrower than HEADER_REF_W;
    # on the web it also grows on wider boards, keeping the controls one
    # constant physical size on a phone whatever the board.

    @property
    def _natural_width(self) -> int:
        """Board width in canvas pixels. Kept separate from ``natural_size``
        because the header height depends on it (via ``_header_scale``)."""
        raise NotImplementedError

    @property
    def _header_scale(self) -> float:
        """Size factor for the header controls: shrinks them on boards
        narrower than HEADER_REF_W (everywhere), and grows them on wider
        boards on the web only -- there the presenter scales the whole canvas
        by the window width over the board width, so growing the header by
        width / HEADER_REF_W keeps its on-screen size constant across boards.
        The desktop shows the canvas 1:1, where a grown header would just be
        oversized."""
        scale = self._natural_width / HEADER_REF_W
        if scale > 1.0 and not IS_WEB:
            return 1.0
        return scale

    @property
    def _header_growth(self) -> float:
        """How far the header is drawn beyond full size (web, wide boards);
        the band height and midline scale along so the controls never overlap
        the board."""
        return max(1.0, self._header_scale)

    @property
    def _header_height(self) -> int:
        """Height of the header band between the top margin and the board."""
        return round(HEADER * self._header_growth)

    @property
    def _button_side(self) -> int:
        return round(48 * S * self._header_scale)

    @property
    def _header_gap(self) -> int:
        return round(6 * S * self._header_scale)

    @property
    def _header_mid(self) -> int:
        """Vertical midline the buttons and counters are centred on."""
        return MARGIN + round(26 * S * self._header_growth)

    def _button_at(self, midleft_x: int) -> pygame.Rect:
        side = self._button_side
        rect = pygame.Rect(0, 0, side, side)
        rect.midleft = (midleft_x, self._header_mid)
        return rect

    @property
    def face_rect(self) -> pygame.Rect:
        return self._button_at(self.size[0] // 2 - self._button_side // 2)

    @property
    def flag_rect(self) -> pygame.Rect:
        """The flag-mode toggle, right of the back button at the left edge."""
        return self._button_at(MARGIN + self._button_side + self._header_gap)

    @property
    def menu_rect(self) -> pygame.Rect:
        """The back-to-menu button in the header's left corner."""
        return self._button_at(MARGIN)

    # -- input ------------------------------------------------------------

    def handle_event(self, event: pygame.event.Event):
        """Returns "quit", "menu", or None."""
        if event.type == pygame.QUIT:
            return "quit"
        if event.type == pygame.KEYDOWN:
            if event.key == pygame.K_ESCAPE:
                return "menu"
            if event.key == pygame.K_n:
                self.new_game()
            elif event.key in DIFFICULTY_KEYS:
                self.new_game(DIFFICULTY_KEYS[event.key])
            else:
                self._handle_key(event)
        if event.type in (
            pygame.MOUSEBUTTONDOWN,
            pygame.MOUSEBUTTONUP,
            pygame.MOUSEMOTION,
        ):
            if event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
                if self.menu_rect.collidepoint(event.pos):
                    return "menu"
                if self.flag_rect.collidepoint(event.pos):
                    self.flag_mode = not self.flag_mode
                    return None  # consumed: don't fall through to the board
            self._handle_mouse(event)
        if event.type == pygame.MOUSEWHEEL:
            self._handle_wheel(event)
        return None

    def _handle_key(self, event) -> None:
        pass

    def _handle_wheel(self, event) -> None:
        pass

    def _handle_mouse(self, event) -> None:
        if event.type != pygame.MOUSEBUTTONDOWN:
            return
        if self.face_rect.collidepoint(event.pos):
            self.new_game()
            return
        cell = self.cell_at(event.pos)
        if cell is not None:
            if event.button == 1:
                if self.flag_mode:
                    self.game.toggle_flag(cell)
                else:
                    self.click(cell)
            elif event.button == 3:
                self.game.toggle_flag(cell)

    def click(self, cell) -> None:
        """Left-click: reveal a hidden cell, chord a revealed one."""
        if self.game.state is not GameState.PLAYING:
            return
        if self.started_at is None:
            self.started_at = time.monotonic()
        if self.game.cell_state(cell) is CellState.REVEALED:
            self.game.chord(cell)
        else:
            self.game.reveal(cell)
        if self.game.state is GameState.LOST and self.exploded is None:
            self.exploded = self.find_exploded(cell)
        if self.game.state is not GameState.PLAYING:
            self.finished_at = time.monotonic()

    def find_exploded(self, cell):
        """The mine that ended the game: the clicked cell or, after a bad
        chord, whichever revealed neighbor is a mine."""
        if self.game.is_mine(cell):
            return cell
        for n in self.game.neighbors(cell):
            if self.game.is_mine(n) and self.game.cell_state(n) is CellState.REVEALED:
                return n
        return cell

    # -- drawing ----------------------------------------------------------

    def draw(self, surface: pygame.Surface, fonts: FontCache) -> None:
        draw_background(surface)
        self.draw_header(surface, fonts)
        self.draw_board(surface, fonts)

    def draw_cell(
        self, surface, fonts, cell, vertices, center, glyph_radius, shade: float = 1.0
    ) -> None:
        game = self.game
        state = game.cell_state(cell)
        lost = game.state is GameState.LOST
        show_mine = lost and game.is_mine(cell) and state is not CellState.FLAGGED

        if state is CellState.REVEALED or show_mine:
            face = EXPLODED_FACE if cell == self.exploded else REVEALED_FACE
            draw_tile(surface, vertices, face, raised=False, shade=shade)
        else:
            draw_tile(surface, vertices, HIDDEN_FACE, raised=True, shade=shade)

        if show_mine:
            draw_mine(surface, center, glyph_radius)
        elif state is CellState.FLAGGED:
            wrong = lost and not game.is_mine(cell)
            draw_flag(surface, center, glyph_radius, wrong=wrong)
        elif state is CellState.REVEALED:
            n = game.adjacent_mines(cell)
            if n:
                color = NUMBER_COLORS.get(n, TEXT)
                size = max(10 * S, int(glyph_radius * 1.5))
                text = fonts.get(size).render(str(n), True, color)
                surface.blit(text, text.get_rect(center=center))

    def _draw_chevron(self, surface, rect: pygame.Rect, *, pointing_left: bool) -> None:
        u = self._header_scale
        arm, half_h = 6 * S * u, 10 * S * u
        tip_x = rect.centerx + (-arm if pointing_left else arm)
        base_x = rect.centerx + (arm if pointing_left else -arm)
        chevron = [
            (base_x, rect.centery - half_h),
            (tip_x, rect.centery),
            (base_x, rect.centery + half_h),
        ]
        pygame.draw.lines(surface, TEXT, False, chevron, max(2, round(3 * S * u)))

    def draw_header(self, surface, fonts: FontCache) -> None:
        mouse = canvas_mouse()
        u = self._header_scale
        gap = self._header_gap

        rect = self.menu_rect
        bevel_rect(surface, rect, BUTTON_HOVER if rect.collidepoint(mouse) else BUTTON)
        self._draw_chevron(surface, rect, pointing_left=True)

        flag = self.flag_rect
        if self.flag_mode:
            fill = BUTTON_ARMED
        else:
            fill = BUTTON_HOVER if flag.collidepoint(mouse) else BUTTON
        bevel_rect(surface, flag, fill, pressed=self.flag_mode)
        draw_flag(surface, flag.center, 13 * S * u, wrong=False)

        face = self.face_rect
        bevel_rect(surface, face, BUTTON_HOVER if face.collidepoint(mouse) else BUTTON)
        sprite = smiley_sprite(round(17 * S * u), self.game.state)
        surface.blit(sprite, sprite.get_rect(center=face.center))

        counter = f"{max(-99, min(999, self.game.flags_remaining)):03d}"
        counter_width = fonts.counter(self._counter_font_size).size(counter)[0]
        counter_width += round(20 * S * u)
        self.draw_counter(surface, fonts, counter, x=face.left - gap - counter_width)

        timer = f"{self.elapsed:03d}"
        self.draw_counter(surface, fonts, timer, x=face.right + gap)

        self._draw_nav_arrows(surface)

    def _draw_nav_arrows(self, surface) -> None:
        """Hook for extra header controls (the Klein scroll arrows in
        GameScreen3D). No-op for boards that do not scroll."""

    @property
    def _counter_font_size(self) -> int:
        return round(26 * S * self._header_scale)

    def draw_counter(self, surface, fonts: FontCache, value: str, *, x: int) -> None:
        u = self._header_scale
        text = fonts.counter(self._counter_font_size).render(value, True, COUNTER_FG)
        box = pygame.Rect(0, 0, text.get_width() + round(20 * S * u), round(44 * S * u))
        box.midleft = (x, self._header_mid)
        pygame.draw.rect(surface, PANEL, box, border_radius=round(6 * S * u))
        surface.blit(text, text.get_rect(center=box.center))


class GameScreen(BaseGameScreen):
    """Flat boards: static polygons straight from the board definition."""

    # A clearly landscape board (the classic 30x16 expert grid, aspect 1.875)
    # on a portrait phone would shrink to a sliver of the screen; shown a
    # quarter-turn sideways it fills the width instead. Roughly square boards
    # stay as designed -- turning them would look arbitrary for no gain. Every
    # shipped flat board is built square now, `square` hard included (22x22),
    # so none crosses the line; it stays for any board that does.
    ROTATE_ASPECT = 1.2  # width/height beyond which a portrait viewport rotates

    # The hexagon tiling's own flat boards (hex, hexhex, hextriangle) are
    # built roughly square by convention, so they never cross ROTATE_ASPECT --
    # but pointy-top hexagons read better as flat-top ones on a narrow phone,
    # which the same quarter-turn happens to produce as a side effect. hextri
    # (the triangular tiling on a hexagonal board) is square by the same
    # convention and shares the hexagon outline, so it gets the same always-
    # rotate treatment for a consistent silhouette across the hex-shaped
    # boards. All four always turn on a portrait viewport, aspect ratio aside.
    _ALWAYS_ROTATE_MODES = frozenset({"hex", "hexhex", "hextriangle", "hextri"})

    @property
    def _rotated(self) -> bool:
        if self.mode in self._ALWAYS_ROTATE_MODES:
            return self._portrait
        return (
            self._portrait
            and self.board.width > self.board.height * self.ROTATE_ASPECT
        )

    def _setup_geometry(self) -> None:
        offset_x = MARGIN
        offset_y = MARGIN + self._header_height + self.board_shift
        if self._rotated:  # quarter-turn: (x, y) -> (height - y, x)
            bh = self.board.height

            def place(x, y):
                return ((bh - y) * S + offset_x, x * S + offset_y)
        else:
            def place(x, y):
                return (x * S + offset_x, y * S + offset_y)
        self.polygons = {
            cell: [place(x, y) for x, y in vertices]
            for cell, vertices in self.board.polygons.items()
        }
        self.centers = {
            cell: centroid(vertices) for cell, vertices in self.polygons.items()
        }
        # a board that knows a better glyph spot than the mean (the darts of
        # the kite-and-dart tiling) says so, in the board's own coordinates
        for cell, anchor in (self.board.glyph_anchors or {}).items():
            self.centers[cell] = place(*anchor)
        # per cell: tilings like Penrose mix cells of different sizes
        self.glyph_radius = {
            cell: clearance(self.centers[cell], vertices) * 0.85
            for cell, vertices in self.polygons.items()
        }

    # re-place the polygons when the web viewport height or orientation changes
    _relayout = _setup_geometry

    @property
    def _natural_width(self) -> int:
        w = self.board.height if self._rotated else self.board.width
        return math.ceil(w * S) + 2 * MARGIN

    @property
    def natural_size(self) -> tuple[int, int]:
        h = self.board.width if self._rotated else self.board.height
        return (
            self._natural_width,
            math.ceil(h * S) + self._header_height + 2 * MARGIN,
        )

    def cell_at(self, pos):
        # A board drawn as a patch of its cover (the closed hyperbolic
        # surfaces) draws each cell several times; a tap on any copy is a
        # tap on the cell.
        faces = self.board.faces or {}
        for face, vertices in self.polygons.items():
            if point_in_polygon(pos, vertices):
                return faces.get(face, face)
        return None

    def draw_board(self, surface, fonts: FontCache) -> None:
        faces = self.board.faces or {}
        for face in self.polygons:
            self.draw_cell(
                surface, fonts, faces.get(face, face), self.polygons[face],
                self.centers[face], self.glyph_radius[face],
            )


class GameScreen3D(BaseGameScreen):
    """Curved boards rendered with an orthographic projection: faces are
    lit by a fixed light, depth-sorted and painted far to near. Closed
    surfaces cull back faces; open or one-sided surfaces (cylinder,
    Möbius strip) draw both sides. Dragging rotates; a short click
    reveals."""

    VIEWPORT = 540 * S
    ROTATE_SPEED = 0.008 / S  # radians per canvas pixel of drag

    def _initial_rotation(self):
        # flat-faced solids show only one face head-on; a 3/4 turn reveals
        # three faces at once. Every Catalan solid is flat-faced too, so the
        # group joins the list whole rather than a board at a time, and so are
        # the Archimedean solids cut into boards.
        if self.mode in ("cube", "tetrahedron", "cubeframe", "steppedbipyramid",
                        "octahedron", "icosahedron", "steppedpyramid",
                        "dodecahedron", "cubestackedbond", "cubebasketweave",
                        "cubebasketweave3", "cubebrickrings") or self.mode in SOLID_GROUP_MEMBERS["catalan"] \
                or self.mode in _ARCHIMEDEAN_FLAT:
            return mat_mul(rot_x(-0.5), rot_y(0.6))
        # a tetrahedron viewed down a 2-fold axis looks like a flat square;
        # turn to a vertex-first 3/4 view so the frame's gaps read clearly
        if self.mode == "tetraframe":
            return mat_mul(rot_x(-0.62), rot_y(0.45))
        # the cube of cubes is read off its slices, so it starts nearly face
        # on -- just enough pitch and yaw to show that the sheets step back
        # from one another, which is the only cue that says which slice is
        # which. Any more and the far sheets shrink and their numbers with them
        if self.mode == "cube3d":
            return mat_mul(rot_x(-0.14), rot_y(0.2))
        # the triakis tetrahedron is the shallowest solid here -- its pyramids
        # rise about a fifth of the way to the next face -- so the shared 3/4
        # turn lands square on one of them and the board reads as a flat
        # triangle. Down a vertex of the tetrahedron it was raised on, three
        # pyramids show at once and it reads as a solid
        if self.mode == "triakistetra":
            return mat_mul(rot_x(-0.95), rot_y(0.78))
        # the Klein bottle reads best from a 3/4 turn: the neck diving
        # through the body (the self-intersection) is then plainly visible
        if surface_of(self.mode) is not None and surface_of(self.mode).key == "klein":
            return mat_mul(rot_x(-0.4), rot_y(0.6))
        # wrapped surfaces tilt by their SurfaceSpec hint (donut, cylinder,
        # Möbius strip); everything else faces straight on
        tilt = view_hint(self.mode)
        return rot_x(tilt) if tilt is not None else IDENTITY

    def _setup_geometry(self) -> None:
        self.rotation = self._initial_rotation()
        self.scale = (self.VIEWPORT / 2 - 10 * S) / self.board.radius
        self._drag_from = None
        self._dragged = False
        self._frame = None  # projected geometry, rebuilt after rotation
        # scroll-to-shift: only boards that expose a ring translation (the
        # Klein bottle) support it. _remap sends each geometric face to the
        # game cell currently painted on it; scrolling walks it along cycle.
        self._cycle = self.board.cell_cycle
        self._cycle_inv = (
            {v: k for k, v in self._cycle.items()} if self._cycle else None
        )
        # A board drawn as a cover of itself (the projective plane, drawn as
        # the sphere) starts each face on the cell it is a copy of, so a
        # cell's two antipodal faces show one state.
        faces = self.board.faces
        self._remap = dict(faces) if faces else {c: c for c in self.board.polygons}
        self._scroll_accum = 0.0

    @property
    def _natural_width(self) -> int:
        return self.VIEWPORT + 2 * MARGIN

    @property
    def natural_size(self) -> tuple[int, int]:
        return (
            self._natural_width,
            self.VIEWPORT + self._header_height + 2 * MARGIN,
        )

    def _relayout(self) -> None:
        self._frame = None  # cy depends on board_shift; reproject

    def _project(self):
        """Rotate, cull, light and depth-sort the cells. Returns a
        far-to-near list of (depth, cell, polygon, center, radius, shade)."""
        if self._frame is not None:
            return self._frame
        cx = self.size[0] / 2
        cy = MARGIN + self._header_height + self.VIEWPORT / 2 + self.board_shift
        two_sided = self.board.two_sided
        frame = []
        for cell, points in self.board.polygons.items():
            rotated = [mat_apply(self.rotation, p) for p in points]
            normal = newell_normal(rotated)
            length = math.hypot(*normal) or 1.0
            n = (normal[0] / length, normal[1] / length, normal[2] / length)
            if not two_sided and n[2] <= 0:  # back face of a closed surface
                continue
            light = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]
            if two_sided:
                shade = 0.72 + 0.28 * abs(light)
                if n[2] < 0:
                    shade *= 0.82  # inside/back of the surface: dimmer
            else:
                shade = 0.78 + 0.22 * max(0.0, light)
            polygon = [
                (cx + x * self.scale, cy - y * self.scale) for x, y, _ in rotated
            ]
            depth = sum(z for _, _, z in rotated) / len(rotated)
            frame.append(
                (depth, cell, polygon, centroid(polygon),
                 inradius(polygon) * 0.8, shade)
            )
        frame.sort(key=lambda entry: entry[0])
        self._frame = frame
        return frame

    def rotate(self, dx_pixels: float, dy_pixels: float) -> None:
        turn = mat_mul(
            rot_x(-dy_pixels * self.ROTATE_SPEED),
            rot_y(dx_pixels * self.ROTATE_SPEED),
        )
        self.rotation = mat_mul(turn, self.rotation)
        self._frame = None

    def cell_at(self, pos):
        for entry in reversed(self._project()):  # near first
            if point_in_polygon(pos, entry[2]):
                return entry[1]
        return None

    def _game_cell(self, geom):
        """The game cell whose state is painted on geometric face ``geom``
        (identity unless the board has been scrolled)."""
        if geom is None:
            return None
        return self._remap.get(geom, geom)

    def _scroll_step(self, direction: int) -> None:
        """Walk every face one cell along the ring: ``direction`` > 0 forward
        (``_cycle``), < 0 backward (``_cycle_inv``). No-op off a Klein board."""
        if not self._cycle:
            return
        cyc = self._cycle if direction > 0 else self._cycle_inv
        self._remap = {g: cyc[c] for g, c in self._remap.items()}

    # the two Klein scroll arrows, hugging the header's right edge; shown
    # only when the board scrolls
    @property
    def scroll_back_rect(self) -> pygame.Rect:
        side, gap = self._button_side, self._header_gap
        return self._button_at(self.size[0] - MARGIN - 2 * side - gap)

    @property
    def scroll_fwd_rect(self) -> pygame.Rect:
        return self._button_at(self.size[0] - MARGIN - self._button_side)

    def _handle_wheel(self, event) -> None:
        """Scroll the cell contents one step along the ring per notch,
        rotating cells hidden by the self-intersection into view. The
        geometry never moves -- only which game cell each face shows."""
        if not self._cycle:
            return
        # precise_y is smooth on a touchpad (two-finger scroll) and +-1 per
        # notch on a wheel; step one cell each time a whole unit is crossed
        self._scroll_accum += getattr(event, "precise_y", event.y)
        while self._scroll_accum >= 1.0:
            self._scroll_accum -= 1.0
            self._scroll_step(1)
        while self._scroll_accum <= -1.0:
            self._scroll_accum += 1.0
            self._scroll_step(-1)

    def _handle_key(self, event) -> None:
        step = 40 * S  # canvas-pixels-worth of rotation per key press
        if event.key == pygame.K_LEFT:
            self.rotate(-step, 0)
        elif event.key == pygame.K_RIGHT:
            self.rotate(step, 0)
        elif event.key == pygame.K_UP:
            self.rotate(0, -step)
        elif event.key == pygame.K_DOWN:
            self.rotate(0, step)

    def _handle_mouse(self, event) -> None:
        if event.type == pygame.MOUSEBUTTONDOWN:
            if event.button == 1:
                if self.face_rect.collidepoint(event.pos):
                    self.new_game()
                    return
                if self._cycle:  # Klein scroll arrows (touch's mouse-wheel)
                    if self.scroll_back_rect.collidepoint(event.pos):
                        self._scroll_step(-1)
                        return
                    if self.scroll_fwd_rect.collidepoint(event.pos):
                        self._scroll_step(1)
                        return
                self._drag_from = event.pos
                self._dragged = False
            elif event.button == 3:
                cell = self._game_cell(self.cell_at(event.pos))
                if cell is not None:
                    self.game.toggle_flag(cell)
        elif event.type == pygame.MOUSEMOTION and self._drag_from is not None:
            if not self._dragged:
                moved = math.hypot(
                    event.pos[0] - self._drag_from[0],
                    event.pos[1] - self._drag_from[1],
                )
                if moved < DRAG_THRESHOLD:
                    return
                self._dragged = True
            # vertical drag is inverted: dragging up tilts the top toward you
            self.rotate(event.rel[0], -event.rel[1])
        elif event.type == pygame.MOUSEBUTTONUP and event.button == 1:
            if self._drag_from is not None and not self._dragged:
                cell = self._game_cell(self.cell_at(event.pos))
                if cell is not None:
                    if self.flag_mode:
                        self.game.toggle_flag(cell)
                    else:
                        self.click(cell)
            self._drag_from = None
            self._dragged = False

    def _draw_nav_arrows(self, surface) -> None:
        """Two chevron buttons that step the cell contents along the ring,
        the touch equivalent of the mouse wheel. Shown only on boards that
        scroll (the Klein bottle)."""
        if not self._cycle:
            return
        mouse = canvas_mouse()
        for rect, pointing_left in (
            (self.scroll_back_rect, True),
            (self.scroll_fwd_rect, False),
        ):
            fill = BUTTON_HOVER if rect.collidepoint(mouse) else BUTTON
            bevel_rect(surface, rect, fill)
            self._draw_chevron(surface, rect, pointing_left=pointing_left)

    def draw_board(self, surface, fonts: FontCache) -> None:
        for _, cell, polygon, center, glyph_radius, shade in self._project():
            self.draw_cell(surface, fonts, self._game_cell(cell),
                           polygon, center, glyph_radius, shade)


def make_screen(mode: str, difficulty: str) -> BaseGameScreen:
    cls = GameScreen3D if mode in MODES_3D else GameScreen
    return cls(mode, difficulty)


# -- menu screen ---------------------------------------------------------------


def _fit_label(fonts, text: str, avail: int, size: int, color) -> list:
    """A menu row's label as one or two rendered lines no wider than `avail`.

    One line, shrunk from `size` as far as 15 px; past that a label of
    several words breaks in two at the space that balances the lines best,
    both set at the largest size from 15 px down (to 11 px) that they fit in,
    so a wrapped label never outsizes its one-line neighbours -- a long worded
    name like "Turned dissected truncated hexagonal" stays readable in a
    two-column page instead of being cut off."""
    def render(line, at):
        return fonts.get(at).render(line, True, color)

    at = size
    label = render(text, at)
    while label.get_width() > avail and at > 15 * S:
        at -= 1 * S
        label = render(text, at)
    words = text.split(" ")
    if label.get_width() <= avail or len(words) < 2:
        while label.get_width() > avail and at > 11 * S:
            at -= 1 * S
            label = render(text, at)
        return [label]
    head, tail = min(
        ((" ".join(words[:i]), " ".join(words[i:])) for i in range(1, len(words))),
        key=lambda pair: max(len(pair[0]), len(pair[1])),
    )
    at = min(size, 15 * S)
    lines = [render(head, at), render(tail, at)]
    while max(line.get_width() for line in lines) > avail and at > 11 * S:
        at -= 1 * S
        lines = [render(head, at), render(tail, at)]
    return lines


class MenuScreen:
    """A five-item home page -- Classic, Flat, Flat manifolds, Sphere,
    Polyhedra -- leading straight into a geometry and, where it applies, a
    shared tiling picker parameterised by the surface it was reached through.
    The picker lists its families (Regular, Uniform, Laves and, on the plane,
    Aperiodic) plus a random option; a tiling a surface cannot carry (snub
    hexagonal on the Möbius strip) is shown disabled. Classic launches flat
    squares."""

    WIDTH = 460 * S
    ITEM_HEIGHT = 58 * S
    ITEM_STEP = 70 * S
    # A page longer than this wraps into two columns, reading down and then
    # across. One column of the 2-uniform family's twenty rows is taller than a
    # laptop screen, and the desktop window neither scrolls nor shrinks; the
    # longest single-column page is the thirteen Catalan solids.
    MAX_COLUMN_ROWS = 13

    def __init__(self, difficulty: str = "easy") -> None:
        self.difficulty = difficulty
        # navigation breadcrumb; [] is the home page. Entries name the chosen
        # home item and the selections under it (a surface, then a tiling
        # family); the tiling picker reads its surface off the path.
        self.path: list[str] = []
        # extra height handed down by the web presenter to fill the window; the
        # title stays at the top, the difficulty row drops to the bottom and the
        # mode list is centred in the space between
        self._view_h: int | None = None

    def set_viewport_height(self, height: int) -> None:
        self._view_h = height

    def set_portrait(self, portrait: bool) -> None:
        pass  # the menu is portrait-shaped already; nothing to turn

    def wants_animation(self) -> bool:
        """The menu is static: it only ever changes in response to input."""
        return False

    # -- navigation -------------------------------------------------------

    def _page(self) -> tuple[str, list[tuple[str, str, bool]]]:
        """(subtitle, items) for the current path; items are
        (key, label, enabled) rows."""
        p = self.path
        if not p:
            return "choose a board", [
                (k, MENU_ROOT_LABELS[k], True) for k in MENU_ROOT
            ]
        if p[0] == "flat":
            return self._picker_page("flat", "Flat", p[1:])
        if p[0] == "manifolds":
            if len(p) == 1:  # choose a surface
                return "choose a manifold", [
                    (s, MANIFOLD_LABELS[s], True) for s in MANIFOLD_ORDER
                ]
            return self._picker_page(p[1], MANIFOLD_LABELS[p[1]], p[2:])
        # a solid group -- Sphere, Platonic solids, Catalan solids or
        # Polyhedra: a flat list of boards, each row launching at once
        return f"{SOLID_GROUP_LABELS[p[0]]} — choose a board", [
            (m, MODE_LABELS[m], True) for m in SOLID_GROUP_MEMBERS[p[0]]
        ]

    def _picker_page(self, surface, surface_label, rest):
        """The tiling picker on `surface` (and its family submenus). The top
        page lists the families -- Regular, Uniform, Laves and, on the plane,
        Aperiodic -- and a random option; each family page launches its boards
        straight away."""
        if not rest:
            rows = [(fam, FAMILY_LABELS[fam], True)
                    for fam in picker_families(surface)]
            rows.append(("random", "Random", True))
            return f"{surface_label} — choose a tiling", rows
        fam = rest[0]
        heading = f"{surface_label} · {FAMILY_LABELS[fam]}"
        if fam in FLAT_ONLY_FAMILIES:
            # a family of one-off boards (aperiodic, rep-tile, fractal): its
            # rows are modes, and every one of them exists on the plane
            return heading, [(m, MODE_LABELS[m], True)
                             for m in FAMILY_MEMBERS[fam]]
        # a tiling the surface cannot carry (a chiral one on a mirror seam) is
        # shown greyed out rather than hidden, so the family always reads whole
        return heading, [
            (key, label, enabled)
            for key, label, _, enabled in family_rows(fam, surface)
        ]

    def _items(self) -> list[tuple[str, str, bool]]:
        """(key, label, enabled) rows for the current page."""
        return self._page()[1]

    def _subtitle(self) -> str:
        return self._page()[0]

    def _select(self, key: str):
        """Advance the navigation for the clicked (enabled) item, returning
        ("start", mode) to launch a game or None to stay in the menu."""
        p = self.path
        if not p:
            if key == "classic":  # flat squares, straight away
                return ("start", "square")
            self.path = [key]  # flat / manifolds / or one of the solid groups
            return None
        if p[0] == "flat":
            return self._select_picker("flat", p[1:], key)
        if p[0] == "manifolds":
            if len(p) == 1:  # picked a surface
                self.path.append(key)
                return None
            return self._select_picker(p[1], p[2:], key)
        # a solid group: every row launches its board straight away
        return ("start", key)

    def _select_picker(self, surface, rest, key):
        if not rest:  # the picker's top page: a family submenu, or random
            if key == "random":
                return ("start", random.choice(picker_modes(surface)))
            self.path.append(key)
            return None
        # a family page: every row names the board it launches
        for row_key, _, mode, enabled in family_rows(rest[0], surface):
            if row_key == key and enabled:
                return ("start", mode)
        return None

    def _back(self) -> None:
        if self.path:
            self.path.pop()

    def layout(self):
        items = self._items()
        item_height = self.ITEM_HEIGHT
        item_step = self.ITEM_STEP
        columns = 2 if len(items) > self.MAX_COLUMN_ROWS else 1
        margin = (50 if columns == 1 else 16) * S
        gap = 10 * S
        width = (self.WIDTH - 2 * margin - (columns - 1) * gap) // columns
        per_column = -(-len(items) // columns)
        rects = []
        top = 96 * S
        for i, (key, label, enabled) in enumerate(items):
            column, row = divmod(i, per_column)
            rects.append(
                (
                    pygame.Rect(margin + column * (width + gap),
                                top + row * item_step, width, item_height),
                    key,
                    label,
                    enabled,
                )
            )
        items_height = per_column * item_step
        natural_height = top + items_height + 14 * S + 40 * S + 30 * S
        # on the web the presenter hands down extra height to fill the window:
        # pin the difficulty row to the bottom and centre the modes between it
        # and the title
        total = (
            self._view_h
            if self._view_h is not None and self._view_h > natural_height
            else natural_height
        )
        diff_y = total - 30 * S - 40 * S
        shift = max(0, ((diff_y - 14 * S - top) - items_height) // 2)
        if shift:
            for rect, *_ in rects:
                rect.move_ip(0, shift)
        difficulty_buttons = []
        button_width = 110 * S
        x = (self.WIDTH - 3 * button_width - 2 * 12 * S) // 2
        for difficulty_key in DIFFICULTIES:
            difficulty_buttons.append(
                (pygame.Rect(x, diff_y, button_width, 40 * S), difficulty_key)
            )
            x += button_width + 12 * S
        back = (
            pygame.Rect(16 * S, 26 * S, 84 * S, 34 * S)
            if self.path
            else None
        )
        return {
            "items": rects,
            "difficulty": difficulty_buttons,
            "back": back,
            "height": total,
        }

    @property
    def natural_size(self) -> tuple[int, int]:
        view, self._view_h = self._view_h, None
        try:
            return (self.WIDTH, self.layout()["height"])
        finally:
            self._view_h = view

    @property
    def size(self) -> tuple[int, int]:
        return (self.WIDTH, self.layout()["height"])

    # the menu fills the browser window edge to edge (scaled to its own width)
    web_ref_width = WIDTH

    def handle_event(self, event: pygame.event.Event):
        """Returns "quit", ("start", mode), or None."""
        if event.type == pygame.QUIT:
            return "quit"
        if event.type == pygame.KEYDOWN:
            if event.key == pygame.K_ESCAPE:
                if self.path:
                    self._back()
                    return None
                return "quit"
            if event.key in DIFFICULTY_KEYS:
                self.difficulty = DIFFICULTY_KEYS[event.key]
        if event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
            layout = self.layout()
            if layout["back"] is not None and layout["back"].collidepoint(event.pos):
                self._back()
                return None
            for rect, difficulty_key in layout["difficulty"]:
                if rect.collidepoint(event.pos):
                    self.difficulty = difficulty_key
                    return None
            for rect, key, _, enabled in layout["items"]:
                if not rect.collidepoint(event.pos):
                    continue
                if not enabled:
                    return None
                return self._select(key)
        return None

    def draw(self, surface: pygame.Surface, fonts: FontCache) -> None:
        draw_background(surface)
        mouse = canvas_mouse()
        layout = self.layout()

        title = fonts.get(30 * S).render("HYPERSWEEPER", True, TEXT)
        surface.blit(title, title.get_rect(center=(self.WIDTH // 2, 44 * S)))
        subtitle = fonts.get(14 * S).render(self._subtitle(), True, MUTED)
        surface.blit(subtitle, subtitle.get_rect(center=(self.WIDTH // 2, 72 * S)))

        if layout["back"] is not None:
            rect = layout["back"]
            bevel_rect(
                surface, rect, BUTTON_HOVER if rect.collidepoint(mouse) else BUTTON
            )
            label = fonts.get(14 * S).render("< back", True, TEXT)
            surface.blit(label, label.get_rect(center=rect.center))

        label_size = 18 * S
        for rect, key, label_text, enabled in layout["items"]:
            # a two-column page has half the room, and the icon gives way first
            icon_size = 44 * S if rect.width > self.WIDTH // 2 else 32 * S
            hover = enabled and rect.collidepoint(mouse)
            bevel_rect(surface, rect, BUTTON_HOVER if hover else BUTTON)
            # the home "Flat" entry (which opens the tiling picker) shows a
            # hexagon; the flat-plane surface keeps its square icon elsewhere
            icon_key = "hex" if (not self.path and key == "flat") else key
            icon = menu_icon(icon_key, icon_size).copy()
            if not enabled:
                icon.set_alpha(70)
            surface.blit(icon, icon.get_rect(midleft=(rect.left + 10 * S, rect.centery)))
            text_x = rect.left + 10 * S + icon_size + 12 * S
            avail = rect.right - text_x - 10 * S  # shrink long labels to fit
            lines = _fit_label(fonts, label_text, avail, label_size,
                               TEXT if enabled else MUTED)
            line_h = lines[0].get_height()
            top = rect.centery - line_h * len(lines) // 2
            for i, line in enumerate(lines):
                surface.blit(line, line.get_rect(topleft=(text_x, top + i * line_h)))
            if not enabled:  # say why, quietly
                note = fonts.get(11 * S).render("impossible", True, MUTED)
                surface.blit(
                    note, note.get_rect(midright=(rect.right - 12 * S, rect.centery))
                )

        for rect, difficulty_key in layout["difficulty"]:
            selected = difficulty_key == self.difficulty
            fill = SELECTED if selected else (
                BUTTON_HOVER if rect.collidepoint(mouse) else BUTTON
            )
            draw_button(surface, rect, fill, pressed=selected, selected=selected)
            label_color = _ACCENT if (selected and _ACCENT is not None) else TEXT
            label = fonts.get(15 * S).render(
                difficulty_key.capitalize(), True, label_color
            )
            surface.blit(label, label.get_rect(center=rect.center))


# -- application -------------------------------------------------------------


def _scale_mouse_event(event: pygame.event.Event) -> pygame.event.Event:
    """Translate a window-space mouse event into canvas coordinates."""
    sx, sy, ox, oy = _MOUSE_TO_CANVAS
    if event.type in (pygame.MOUSEBUTTONDOWN, pygame.MOUSEBUTTONUP):
        return pygame.event.Event(
            event.type,
            pos=(round(event.pos[0] * sx + ox), round(event.pos[1] * sy + oy)),
            button=event.button,
        )
    if event.type == pygame.MOUSEMOTION:
        return pygame.event.Event(
            event.type,
            pos=(round(event.pos[0] * sx + ox), round(event.pos[1] * sy + oy)),
            rel=(round(event.rel[0] * sx), round(event.rel[1] * sy)),
            buttons=event.buttons,
        )
    return event


class _DesktopPresenter:
    """Presents the supersampled canvas in a high-DPI (Retina) window.

    The window is created at the logical point size (``canvas / S``) with
    ``allow_high_dpi`` so macOS gives it a backing store at the display's
    native pixel density -- twice the points on a Retina panel. We render
    through an ``_sdl2`` renderer/texture whose output is that full physical
    buffer, so the frame lands 1:1 on the device pixels instead of being a
    low-resolution surface the OS then upscales. On a 2x display the physical
    buffer equals the canvas size exactly, so the frame is presented with no
    resampling at all; on a 1x display it is smooth-downscaled (the same
    supersampling antialiasing as before)."""

    def __init__(self, icon: pygame.Surface) -> None:
        from pygame._sdl2 import video  # desktop only; absent in the wasm build

        self._video = video
        self._icon = icon
        self._window: object | None = None
        self._renderer: object | None = None
        self._points: tuple[int, int] | None = None
        self._drawable: tuple[int, int] = (0, 0)

    def ensure(self, canvas_size: tuple[int, int]) -> None:
        points = (canvas_size[0] // S, canvas_size[1] // S)
        if points == self._points:
            return
        self._points = points
        if self._window is None:
            self._window = self._video.Window(
                "Hypersweeper", size=points, allow_high_dpi=True
            )
            self._window.set_icon(self._icon)
            self._renderer = self._video.Renderer(self._window)
        else:
            self._window.size = points
        # the renderer output is the physical (Retina) pixel size of the window
        self._drawable = tuple(self._renderer.get_viewport().size)
        # SDL reports mouse events in the window's logical points, not pixels
        _set_mouse_scale(canvas_size, points)

    def take_resized(self) -> bool:
        # The desktop window is fixed to the canvas size; any OS resize/expose
        # arrives as a pygame event, which already forces a repaint.
        return False

    def viewport_height(self, ref_width: int, natural: tuple[int, int]) -> int:
        return natural[1]  # desktop keeps each screen's natural height

    def is_portrait(self) -> bool:
        return False  # desktop windows keep every board as designed

    def present(self, canvas: pygame.Surface, ref_width: int | None = None) -> None:
        self.ensure(canvas.get_size())
        frame = (
            canvas
            if self._drawable == canvas.get_size()
            else pygame.transform.smoothscale(canvas, self._drawable)
        )
        texture = self._video.Texture.from_surface(self._renderer, frame)
        self._renderer.clear()
        texture.draw()
        self._renderer.present()

    def close(self) -> None:
        if self._window is not None:
            self._window.destroy()


class _WebPresenter:
    """Presents the canvas in the browser, filling the whole window.

    pygbag's template sizes the canvas element once at boot and never revisits
    it. Previously we matched the framebuffer to the board's own aspect ratio,
    which left the canvas smaller than the window -- gaps (letterbox bars) above
    and below on a tall phone -- and, because the fit scale depended on each
    board's size, the whole UI changed scale from one screen to the next.

    Instead the framebuffer is the full visible viewport (``visualViewport`` so
    the mobile address bar is excluded, times ``devicePixelRatio`` so a
    Retina/HiDPI phone gets its extra sharpness), the CSS box is the full
    window, and the background fills it edge to edge -- no gaps, ever. The
    screen is drawn onto its own canvas, scaled by a factor derived from its
    ``web_ref_width`` and the window width (constant across boards), and pinned
    to the top so the counters/smiley sit just under the address bar; oversized
    screens are clamped down to stay fully on screen."""

    def __init__(self) -> None:
        import platform  # pygbag's platform module exposes the DOM

        self._dom = platform.window
        self._display: pygame.Surface | None = None
        self._phys: tuple[int, int] = (0, 0)
        self._resized = False  # framebuffer changed since the last take_resized

    def _viewport(self) -> tuple[float, float, float]:
        """The visible viewport (CSS px) and device-pixel ratio. ``visualViewport``
        excludes the mobile browser's address bar; ``innerWidth``/``innerHeight``
        are the fallback where it is missing."""
        dom = self._dom
        vv = getattr(dom, "visualViewport", None)
        w = (getattr(vv, "width", 0) if vv is not None else 0) or dom.innerWidth
        h = (getattr(vv, "height", 0) if vv is not None else 0) or dom.innerHeight
        dpr = getattr(dom, "devicePixelRatio", 1) or 1
        return w, h, dpr

    def _resize(self) -> tuple[int, int]:
        """Match the framebuffer and CSS box to the current viewport; returns the
        physical (device-pixel) size."""
        w, h, dpr = self._viewport()
        fb_w, fb_h = w * dpr, h * dpr
        # Cap the framebuffer's longest side. A maximised desktop window on a
        # HiDPI/4K display would otherwise make ``window x dpr`` several thousand
        # pixels, which allocates a huge surface and can exceed the browser's
        # max canvas/texture size (commonly 4096) -- a hard failure that never
        # shows on a phone. The CSS box still fills the window (same aspect
        # ratio, so no distortion or gaps); only the backing-store resolution is
        # bounded, costing a little sharpness on very large screens.
        shrink = min(1.0, WEB_MAX_FB / max(fb_w, fb_h, 1))
        phys = (max(1, round(fb_w * shrink)), max(1, round(fb_h * shrink)))
        if phys != self._phys:
            self._phys = phys
            self._resized = True
            self._display = pygame.display.set_mode(phys)
            style = self._dom.canvas.style
            style.width = f"{w}px"
            style.height = f"{h}px"
        return phys

    def take_resized(self) -> bool:
        """Whether the framebuffer changed (the browser window was resized)
        since the last call. The browser delivers no resize event -- the size
        is polled each frame -- so the loop uses this to force a repaint even
        when nothing else changed. ``set_mode`` also clears the display, so the
        skipped frame would otherwise leave the window blank."""
        resized, self._resized = self._resized, False
        return resized

    def ensure(self, canvas_size: tuple[int, int]) -> None:
        self._resize()

    def is_portrait(self) -> bool:
        """Whether the visible viewport is taller than wide -- a phone held
        upright. Landscape flat boards respond by turning a quarter-turn
        (``set_portrait``); a normal desktop browser window is wider than
        tall, so it never triggers this."""
        w, h, _ = self._viewport()
        return h > w

    def viewport_height(self, ref_width: int, natural: tuple[int, int]) -> int:
        """Canvas height the screen should fill so it reaches the bottom of the
        window at the shared scale (see ``present``), but never so tall that the
        screen is stretched thinner than ``WEB_MIN_ASPECT`` -- beyond that the
        window is narrower than a phone and ``present`` centres the screen with
        background rather than spreading its contents apart."""
        phys = self._resize()
        nat_w, nat_h = natural
        ref = ref_width or WEB_REF_WIDTH
        scale = min(phys[0] / ref, phys[0] / nat_w, phys[1] / nat_h)
        fill = round(phys[1] / scale)
        return max(nat_h, min(fill, round(nat_w / WEB_MIN_ASPECT)))

    def present(self, canvas: pygame.Surface, ref_width: int | None = None) -> None:
        phys = self._resize()
        assert self._display is not None
        nat = canvas.get_size()
        ref = ref_width or WEB_REF_WIDTH
        # device pixels per canvas pixel: fixed by the window width and the
        # design reference so it does not jump between boards, then clamped so
        # a screen wider or taller than the window still fits whole
        scale = min(phys[0] / ref, phys[0] / nat[0], phys[1] / nat[1])
        # clamp against float rounding so the centred blit always fits the frame
        size = (
            min(phys[0], max(1, round(nat[0] * scale))),
            min(phys[1], max(1, round(nat[1] * scale))),
        )
        # centre the screen; on a phone the padded canvas already fills the
        # height (offset ~0, header at the top), and a window wider or narrower
        # than the screen's aspect gets equal background above and below
        offset = ((phys[0] - size[0]) // 2, (phys[1] - size[1]) // 2)
        # Scale to a standalone surface and blit it, rather than scaling into a
        # subsurface of the display: pygbag's wasm SDL ignores the parent's row
        # pitch when the destination is a subsurface, so a centred screen (whose
        # width is less than the framebuffer's) came out sheared and tiled
        # across the frame. blit honours the pitch.
        scaled = pygame.transform.smoothscale(canvas, size)
        # Fill the margins with the scaled screen's own corner (a background
        # pixel) rather than with BG: pygbag's wasm SDL can render the blitted,
        # smooth-scaled background a hair differently from a flat fill of the
        # same colour, showing a faint seam where the centred screen meets the
        # margin. Sampling the blit's own result keeps them byte-identical.
        self._display.fill(scaled.get_at((0, 0)))
        self._display.blit(scaled, offset)
        pygame.display.flip()
        # map framebuffer clicks back through the centring offset and scale
        _set_mouse_transform(
            (1.0 / scale, 1.0 / scale),
            (-offset[0] / scale, -offset[1] / scale),
        )

    def close(self) -> None:
        pass


class App:
    def __init__(self, mode: str | None = None, difficulty: str = "easy") -> None:
        self.menu = MenuScreen(difficulty)
        self.screen = (
            make_screen(mode, difficulty) if mode is not None else self.menu
        )

    async def run_async(self) -> None:
        """Main loop. Async so the browser build (pygbag) can yield to the
        event loop every frame; on the desktop it runs under asyncio.run."""
        pygame.init()
        pygame.display.set_caption("Hypersweeper")
        if sys.platform == "emscripten":
            presenter: _WebPresenter | _DesktopPresenter = _WebPresenter()
        else:
            presenter = _DesktopPresenter(make_icon())
        # open the display before allocating the canvas so the canvas inherits
        # the display's pixel format -- otherwise the browser build's first
        # frames come out with red/blue swapped until the next set_mode
        presenter.ensure(self.screen.size)
        canvas = pygame.Surface(self.screen.size)
        fonts = FontCache()
        # Redraw only when something changes. The full-scene draw plus
        # supersampled downscale is by far the loop's biggest cost, so an idle
        # screen (the menu, a finished or not-yet-started board) that skips it
        # drops to near-zero CPU.
        #
        # Pacing differs by platform. On the desktop the loop blocks in
        # pygame.event.wait until real input arrives -- every change (input,
        # resize, expose) comes as an event -- so an idle app wakes only a
        # couple of times a second and uses ~0% CPU, instead of spinning the
        # event pump 30x/s. In the browser (pygbag) blocking would freeze the
        # single wasm thread, so there the loop yields real time with an awaited
        # sleep each frame (Clock.tick would busy-wait it to 100% CPU instead).
        is_web = sys.platform == "emscripten"
        frame = 1.0 / 30.0
        anim_interval = 0.25  # redraw cadence for the ticking timer (~4/s)
        idle_wait_ms = 1000  # desktop: cap the idle block so a repaint is never
        # stranded (input still wakes it instantly; this is only a safety net)
        running = True
        dirty = True  # always paint the first frame
        anim_deadline = 0.0
        pending: list[pygame.event.Event] = []  # event pulled by a blocking wait
        while running:
            start = time.monotonic()
            events = pending + pygame.event.get()
            pending = []
            for event in events:
                dirty = True  # any input may change what is shown
                result = self.screen.handle_event(_scale_mouse_event(event))
                if result == "quit":
                    running = False
                    break
                if result == "menu":
                    self.menu.difficulty = self.screen.difficulty
                    self.screen = self.menu
                elif isinstance(result, tuple) and result[0] == "start":
                    self.screen = make_screen(result[1], self.menu.difficulty)
            if not running:
                break
            # a portrait window (a phone held upright) turns landscape flat
            # boards sideways; must precede viewport_height, which reads the
            # possibly-swapped natural size
            self.screen.set_portrait(presenter.is_portrait())
            # let the presenter grow the screen to fill the window height; the
            # screen distributes the extra room (desktop leaves it at natural)
            self.screen.set_viewport_height(
                presenter.viewport_height(
                    self.screen.web_ref_width, self.screen.natural_size
                )
            )
            if canvas.get_size() != self.screen.size:
                canvas = pygame.Surface(self.screen.size)
                dirty = True  # size changed (board switch or window resize)
            if presenter.take_resized():
                dirty = True  # browser window resized (polled, no event)
            if self.screen.wants_animation() and start >= anim_deadline:
                dirty = True
                anim_deadline = start + anim_interval
            if dirty:
                self.screen.draw(canvas, fonts)
                presenter.present(canvas, self.screen.web_ref_width)
                dirty = False
            if is_web:
                # hand control back to the browser, paced to the frame rate
                await asyncio.sleep(max(0.0, frame - (time.monotonic() - start)))
            else:
                # Block until the next event instead of polling. A running
                # timer caps the wait at its next tick so the clock still
                # advances; an idle screen waits up to the safety-net cap.
                # wait() removes the event it returns, so carry it into the
                # next iteration's queue (NOEVENT means the wait timed out).
                if self.screen.wants_animation():
                    due_ms = max(1, round((anim_deadline - time.monotonic()) * 1000))
                    ev = pygame.event.wait(min(due_ms, idle_wait_ms))
                else:
                    ev = pygame.event.wait(idle_wait_ms)
                if ev.type != pygame.NOEVENT:
                    pending.append(ev)
        presenter.close()
        pygame.quit()

    def run(self) -> None:
        asyncio.run(self.run_async())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="minesweeper", description=__doc__)
    parser.add_argument(
        "--mode",
        choices=sorted(MODE_LABELS),
        help="skip the menu and start this board mode",
    )
    parser.add_argument(
        "difficulty",
        nargs="?",
        choices=sorted(DIFFICULTIES),
        default="easy",
        help="board preset (default: easy)",
    )
    parser.add_argument(
        "--theme",
        choices=sorted(THEMES),
        default=os.environ.get("MINESWEEPER_THEME", _THEME),
        help=f"UI theme for menus and buttons (default: {_THEME})",
    )
    args = parser.parse_args(argv)
    if args.theme in THEMES:
        set_theme(args.theme)
    App(args.mode, args.difficulty).run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
