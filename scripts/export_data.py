"""Generate the shared JSON config both front-ends read (`data/*.json`).

The pygame (Python) and Three.js (TypeScript) apps read the same geometry
configuration so it cannot drift and is never written twice. This script is the
single generator:

  * ``data/catalog.json`` — surface specs, the regular tiling specs,
    difficulties, the menu taxonomy/labels (the pure-data leaves of
    ``catalog.py``; the derivations stay in code in both languages), and
    ``modeInfo``: every mode's full label and taxonomy, flattened. That one is
    not for the menus — it is what lets the analytics collector name a board
    without importing the catalog. See docs/agents/metrics.md.
  * ``data/presets.json`` — the difficulty presets for the ported modes, as
    ``{mode: {builder, mineArg, args: {difficulty: [...]}}}``. ``mineArg`` is
    the index of the mine count among the builder's positional args: the
    Python builders take it, the TypeScript ones do not (their geometry knows
    nothing of mines), so the web app splits it out. Only modes that both
    front-ends build live here; more move over as later milestones port them
    (the rest stay in ``presets.py`` until then). Python floats and JS numbers
    are both IEEE-754 doubles and JSON round-trips them exactly.

After editing the source tables below, run ``PYTHONPATH=. python
scripts/export_data.py`` and commit the regenerated JSON. ``catalog.py`` /
``presets.py`` then *load* these files, so the JSON is the source of truth;
this script re-emits them in canonical form (a CI job diffs the result).

Usage: PYTHONPATH=. python scripts/export_data.py
"""

from __future__ import annotations

import inspect
import json
from pathlib import Path

from minesweeper.boards.catalog import (
    APERIODIC_MODES,
    FAMILY_LABELS,
    FRACTAL_MODES,
    HEESCH_MODES,
    HYPERBOLIC_MODES,
    MANIFOLD_LABELS,
    MANIFOLD_ORDER,
    MENU_ROOT,
    MENU_ROOT_LABELS,
    MODE_LABELS,
    PICKER_REGULAR,
    REGULAR_TILINGS,
    REPTILE_MODES,
    SHAPED_MODES,
    SOLID_GROUP_LABELS,
    SOLID_GROUP_MEMBERS,
    SOLID_GROUP_ORDER,
    SOLO_LABELS,
    SPIRAL_MODES,
    SURFACE_SPECS,
    TILING_SPECS,
    surface_of,
)
from minesweeper.boards.core import DIFFICULTIES
from minesweeper.boards.tilings import ARCH_TILINGS

DATA = Path(__file__).resolve().parent.parent / "data"


def _surface_json(s) -> dict:
    return {
        "key": s.key,
        "label": s.label,
        "prefix": s.prefix,
        "is3d": s.is_3d,
        "needsMirror": s.needs_mirror,
        "needsFlip": s.needs_flip,
        "boundaryComponents": s.boundary_components,
        "euler": s.euler,
        "tilt": s.tilt,
        "tilings": sorted(s.tilings) if s.tilings is not None else None,
        "caution": s.caution,
    }


def _tiling_json(t) -> dict:
    return {
        "key": t.key,
        "label": t.label,
        "chiral": t.chiral,
        "modeOverrides": dict(t.mode_overrides),
    }


# mode -> the tiling it is made of. Two sources, because a mode is a tiling
# either through the (tiling x surface) product or by being a shaped cut-out of
# one; neither can be recovered by stripping a prefix. Mirrors the TypeScript
# `tilingOf` and `shapedTiling`.
_MODE_TILING = {
    **{t.mode(s): t.key
       for t in TILING_SPECS for s in SURFACE_SPECS if t.allows(s)},
    **{m: key for key, modes in SHAPED_MODES.items() for m in modes},
}
_ARCH_FAMILY = {t.key: t.family for t in ARCH_TILINGS}
_MODE_SOLID_GROUP = {
    m: g for g in SOLID_GROUP_ORDER for m in SOLID_GROUP_MEMBERS[g]
}


def _mode_family(mode: str, tiling: str) -> str:
    """The picker family a mode belongs to, as a key. Mirrors the TypeScript
    `familyOf` (apps/hypersweeper/src/ui/boardFacts.ts), which returns the same thing as a
    label; a key is what goes in the dataset, so a label rewording cannot break
    a dashboard."""
    if tiling:
        # every regular tiling predates the ARCH_TILINGS registry
        return _ARCH_FAMILY.get(tiling, "regular")
    if mode in APERIODIC_MODES:
        return "aperiodic"
    if mode in SPIRAL_MODES:
        return "spiral"
    if mode in REPTILE_MODES:
        return "reptile"
    if mode in FRACTAL_MODES:
        return "fractal"
    if mode in HEESCH_MODES:
        return "heesch"
    if mode in HYPERBOLIC_MODES:
        return "hyperbolic"
    return _MODE_SOLID_GROUP.get(mode, "")


def _mode_info(mode: str) -> dict:
    """One mode's full name and taxonomy.

    ``surface`` is the SurfaceSpec key for a (tiling x surface) mode, "solid"
    for a board in a solid group, and "flat" for the rest — the shaped,
    aperiodic, spiral, rep-tile, fractal, Heesch and hyperbolic boards are one-off modes with no SurfaceSpec behind
    them, and they are still on the plane. That makes the column total, so a
    dashboard can group by it without a null case.
    """
    surface = surface_of(mode)
    label = MODE_LABELS.get(mode, mode)
    if surface is not None and surface.key != "flat":
        label = f"{label} · {surface.label}"
    tiling = _MODE_TILING.get(mode, "")
    if surface is not None:
        surface_key = surface.key
    elif mode in _MODE_SOLID_GROUP:
        surface_key = "solid"
    else:
        surface_key = "flat"
    return {
        "label": label,
        "tiling": tiling,
        "surface": surface_key,
        "family": _mode_family(mode, tiling),
    }


def build_catalog() -> dict:
    return {
        "_comment": "Generated by scripts/export_data.py from catalog.py — the "
        "shared source both front-ends read. Edit here (or the Python source) "
        "and re-run the exporter; do not hand-edit downstream copies.",
        "difficulties": list(DIFFICULTIES),
        "surfaces": [_surface_json(s) for s in SURFACE_SPECS],
        "regularTilings": [_tiling_json(t) for t in REGULAR_TILINGS],
        "soloLabels": dict(SOLO_LABELS),
        # tiling key -> its symbol as the literature writes it ("[3⁶; 3⁴.6]₁"),
        # for the 2-uniform tilings, whose labels are words. The menu shows it
        # under the label; TestTwoUniform checks it against vertex_types.
        "tilingNotations": {t.key: t.notation for t in ARCH_TILINGS if t.notation},
        # Flattened per-mode names and taxonomy. Every other block here is a
        # registry the menus derive from; this one is the derivation, written
        # out, because the analytics collector cannot run it — it is a Worker
        # bundle with no catalog in it. See docs/agents/metrics.md.
        "modeInfo": {m: _mode_info(m) for m in sorted(MODE_LABELS)},
        "menu": {
            "root": list(MENU_ROOT),
            # a solid group's row takes its label from the group itself, so
            # only the entries that are not solid groups are stored here
            "rootLabels": {
                k: v for k, v in MENU_ROOT_LABELS.items()
                if k not in SOLID_GROUP_LABELS
            },
            "manifoldOrder": list(MANIFOLD_ORDER),
            "manifoldLabels": dict(MANIFOLD_LABELS),
            "pickerRegular": list(PICKER_REGULAR),
            "aperiodic": list(APERIODIC_MODES),
            "spiral": list(SPIRAL_MODES),
            "reptile": list(REPTILE_MODES),
            "fractal": list(FRACTAL_MODES),
            "heesch": list(HEESCH_MODES),
            "hyperbolic": list(HYPERBOLIC_MODES),
            "familyLabels": dict(FAMILY_LABELS),
            "solidGroups": [
                {
                    "key": g,
                    "label": SOLID_GROUP_LABELS[g],
                    "modes": list(SOLID_GROUP_MEMBERS[g]),
                }
                for g in SOLID_GROUP_ORDER
            ],
            "shapedModes": {k: list(v) for k, v in SHAPED_MODES.items()},
        },
    }


# Archimedean/Laves surface -> builder name. The compact ARCH_PRESETS table
# in presets.py is the authoring source; it is expanded into per-mode rows here.
_ARCH_BUILDER_NAMES = {
    "flat": "archimedean_board",
    "torus": "arch_torus_board",
    "cylinder": "arch_cylinder_board",
    "mobius": "arch_mobius_board",
    "klein": "arch_klein_board",
}


def _mine_arg(builder: str) -> int:
    """Where a builder's ``mine_count`` sits among its positional args."""
    from minesweeper.boards.presets import _JSON_BUILDERS

    return list(inspect.signature(_JSON_BUILDERS[builder]).parameters).index("mine_count")


def build_presets() -> dict:
    # presets.py loads presets.json, so the regular/solid rows are their own
    # source of truth; the Archimedean/Laves rows are (re)generated from the
    # ARCH_PRESETS table so the two representations cannot drift. This
    # normalises the whole file so the CI data-sync diff stays canonical.
    from minesweeper.boards.catalog import mode_for
    from minesweeper.boards.presets import ARCH_PRESETS

    committed = json.loads((DATA / "presets.json").read_text(encoding="utf-8"))
    arch_builders = set(_ARCH_BUILDER_NAMES.values())
    presets = {
        mode: spec
        for mode, spec in committed["presets"].items()
        if spec["builder"] not in arch_builders
    }
    for tiling, surfaces in ARCH_PRESETS.items():
        for surface, by_difficulty in surfaces.items():
            presets[mode_for(tiling, surface)] = {
                "builder": _ARCH_BUILDER_NAMES[surface],
                "args": {
                    # a flat window's centre is a point, a tuple in the table
                    # and a list in JSON
                    difficulty: [tiling, *(list(p) if isinstance(p, tuple) else p
                                           for p in params)]
                    for difficulty, params in by_difficulty.items()
                },
            }
    committed["presets"] = {
        mode: {"builder": spec["builder"], "mineArg": _mine_arg(spec["builder"]),
               "args": spec["args"]}
        for mode, spec in presets.items()
    }
    return committed


def main() -> int:
    DATA.mkdir(parents=True, exist_ok=True)
    for name, payload in (("catalog", build_catalog()), ("presets", build_presets())):
        path = DATA / f"{name}.json"
        text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
        path.write_text(text, encoding="utf-8")
        print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
