// Port of the data-driven parts of minesweeper/boards/catalog.py, reading the
// same data/catalog.json. M1 needs the flat regular modes; the derivations
// mirror the Python and grow as later milestones port more of the catalog.
import catalog from "@tiling/data/catalog.json";
import presetsData from "@tiling/data/presets.json";
import { ARCH_TILINGS, wrapTemplate } from "@tiling/geometry";

export interface SurfaceSpec {
  key: string;
  label: string;
  prefix: string;
  is3d: boolean;
  needsMirror: boolean;
  needsFlip: boolean;
  boundaryComponents: number | null;
  /** Euler characteristic: 0 for every surface a plane wraps onto in one
   * piece, -2 for the double torus (genus 2), null for the plane. */
  euler: number | null;
  tilt: number | null;
  tilings: string[] | null;
  /** A warning shown against every board on this surface, which also keeps
   * them out of the random deals (see `surfaceCaution`); null for most. */
  caution: string | null;
}

export interface TilingSpec {
  key: string;
  label: string;
  chiral: boolean;
  /** Some horizontal mirror or half turn maps the tiling onto itself with y
   * reversed, so a strip of it can end in two rims that are the same curve — a
   * cylinder. p3 (three-scale triangular) has neither; see ArchTemplate.flips.
   * The regular tilings in data/catalog.json omit it, and all three do. */
  reversesY?: boolean;
  modeOverrides: Record<string, string>;
  /** The only surfaces this tiling has preset windows on; absent means every
   * surface its symmetry allows. Set per family, by ARCH_FAMILY_SURFACES. */
  surfaces?: readonly string[];
  /** A 2-uniform tiling's symbol as the literature writes it, "[3⁶; 3⁴.6]₁" —
   * its label is words, so the menu shows this underneath. */
  notation?: string;
}

export const DIFFICULTIES = catalog.difficulties as string[];
export const SURFACE_SPECS = catalog.surfaces as SurfaceSpec[];
export const SURFACES = new Map(SURFACE_SPECS.map((s) => [s.key, s]));
export const REGULAR_TILINGS = catalog.regularTilings as TilingSpec[];
export const SOLO_LABELS = catalog.soloLabels as Record<string, string>;
export const MENU = catalog.menu;
const TILING_NOTATIONS = catalog.tilingNotations as Record<string, string>;

// The Archimedean (uniform) tilings and their Laves duals are lifted from the
// tilings.ts ARCH_TILINGS registry — the one place they are declared — exactly
// as catalog.py lifts them from ARCH_TILINGS. A tiling whose wrap layout
// (`wrapTemplate`) has no mirror or glide on y = 0 is chiral (snub hexagonal,
// floret pentagonal), which gates it out of the orientation-reversing Möbius /
// Klein surfaces; one whose
// template never reverses y at all (three-scale triangular, p3) is gated out of
// the cylinder, whose two rims have to be the same curve.
// The ARCH_TILINGS families that reach only some surfaces: the rest have no
// preset windows for them yet. Their members are tilings all the same (a
// rectangular domain a surface could be glued from), unlike the one-off boards
// of FLAT_ONLY_FAMILIES below — so they are gated here, by TilingSpec.surfaces,
// rather than by being kept out of the picker. "Other" is the plane alone (no
// cut chosen); the 2-uniform tilings have cuts, and so a
// cylinder and (all but the p6 studdedtri2) a Möbius strip, and a donut, which
// needs no cut, but no Klein windows. Their duals, the 2-isohedral tilings,
// are the plane alone for now, as "Other" is: no cut chosen — and so are the
// pentagonal tilings. Mirrors _FAMILY_SURFACES in catalog.py.
const ARCH_FAMILY_SURFACES: Record<string, readonly string[]> = {
  "2-uniform": ["flat", "cylinder", "mobius", "torus"],
  "2-isohedral": ["flat"],
  pentagonal: ["flat"],
  other: ["flat"],
};

export const ARCH_TILING_SPECS: TilingSpec[] = ARCH_TILINGS.map((t) => ({
  key: t.key,
  label: t.label,
  chiral: wrapTemplate(t.key).mirror === null,
  reversesY: wrapTemplate(t.key).flips.length > 0,
  modeOverrides: {},
  ...(ARCH_FAMILY_SURFACES[t.family] !== undefined
    ? { surfaces: ARCH_FAMILY_SURFACES[t.family] }
    : {}),
  ...(TILING_NOTATIONS[t.key] !== undefined ? { notation: TILING_NOTATIONS[t.key] } : {}),
}));

// Every periodic tiling as the menu sees it: the three regular tilings first,
// then the uniform and dual-uniform families.
export const TILING_SPECS: TilingSpec[] = [...REGULAR_TILINGS, ...ARCH_TILING_SPECS];
export const TILINGS_BY_KEY = new Map(TILING_SPECS.map((t) => [t.key, t]));

// The picker families — exactly the ARCH_TILINGS rows of each family: the
// vertex-transitive uniform ones, their (face-transitive) Laves duals, the
// isogonal ones that are not edge to edge, and the bonds of congruent
// rectangles.
const familyKeys = (family: string): string[] =>
  ARCH_TILINGS.filter((t) => t.family === family).map((t) => t.key);
export const UNIFORM_ARCH = familyKeys("uniform");
export const DUAL_ARCH = familyKeys("dual");
export const TWO_UNIFORM_ARCH = familyKeys("2-uniform");
export const TWO_ISOHEDRAL_ARCH = familyKeys("2-isohedral");
export const PENTAGONAL_ARCH = familyKeys("pentagonal");
export const ISOGONAL_ARCH = familyKeys("isogonal");
export const RECTANGLE_ARCH = familyKeys("rectangle");
export const OTHER_ARCH = familyKeys("other");
export const FAMILY_LABELS = MENU.familyLabels as Record<string, string>;

/** The mode string for a (tiling, surface) pair — the one naming convention. */
export function modeFor(tilingKey: string, surfaceKey: string): string {
  const tiling = TILINGS_BY_KEY.get(tilingKey);
  const surface = SURFACES.get(surfaceKey);
  if (!tiling || !surface) throw new Error(`unknown ${tilingKey}/${surfaceKey}`);
  return tiling.modeOverrides[surfaceKey] ?? surface.prefix + tiling.key;
}

/** Whether a tiling can wrap a surface (port of TilingSpec.allows): a
 * mirror-needing surface (Möbius/Klein) rejects chiral tilings, a flip-needing
 * one (the cylinder) rejects a tiling that never reverses y, and a surface may
 * restrict itself to an explicit tiling allow-list. */
export function tilingAllows(tiling: TilingSpec, surface: SurfaceSpec): boolean {
  if (tiling.surfaces && !tiling.surfaces.includes(surface.key)) return false;
  if (surface.needsMirror && tiling.chiral) return false;
  if (surface.needsFlip && tiling.reversesY === false) return false;
  if (surface.tilings && !surface.tilings.includes(tiling.key)) return false;
  return true;
}

// mode -> the SurfaceSpec it wraps (regular + Archimedean/Laves tilings across
// every surface they allow). Mirrors catalog.py's _MODE_SURFACE.
const MODE_SURFACE = new Map<string, SurfaceSpec>();
// ...and the other half of the same product: mode -> the tiling key it is made
// of. `modeFor` is a concatenation, so this cannot be recovered by stripping a
// prefix (`torustri`, `torustriakis` and `torustrihex` are three tilings on one
// surface); inverting the product is the only honest way, and it is
// collision-free because `modeFor` is injective across the whole catalogue.
const MODE_TILING = new Map<string, string>();
for (const tiling of TILING_SPECS) {
  for (const surface of SURFACE_SPECS) {
    if (tilingAllows(tiling, surface)) {
      MODE_SURFACE.set(modeFor(tiling.key, surface.key), surface);
      MODE_TILING.set(modeFor(tiling.key, surface.key), tiling.key);
    }
  }
}

/** The SurfaceSpec a periodic (tiling × surface) mode lives on, or null for a
 * one-off solid/aperiodic/shaped mode. */
export function surfaceOf(mode: string): SurfaceSpec | null {
  return MODE_SURFACE.get(mode) ?? null;
}

/** The warning a board's surface carries, or `undefined`. Declared on the
 * surface rather than measured, and for every difficulty alike: Boy's surface
 * passes through itself, so some of its cells hide behind others whichever way
 * it is turned. The board stays in the menu, marked, with the same mark on its
 * caption and in its info window, and the random launchers never deal it — a
 * tap meant to produce a nice surprise should not land on a board that takes
 * some explaining. */
export function surfaceCaution(mode: string): string | undefined {
  return surfaceOf(mode)?.caution ?? undefined;
}

/** The tiling a periodic (tiling × surface) mode is made of, or null for a
 * one-off solid/aperiodic/shaped mode. The twin of `surfaceOf`: between them
 * they name the two halves a periodic mode is built from. */
export function tilingOf(mode: string): string | null {
  return MODE_TILING.get(mode) ?? null;
}

/** The initial x-rotation (tilt) for a wrapped mode, or null when the mode is
 * flat or a one-off solid (which set their own view). */
export function viewHint(mode: string): number | null {
  const surface = surfaceOf(mode);
  return surface ? surface.tilt : null;
}

// mode -> label for the ported modes. Regular periodic modes take the
// tiling's label; the flat triangle grid keeps its historical label; the
// one-off boards (shaped flats, solids) take their solo labels.
export const MODE_LABELS: Record<string, string> = (() => {
  const labels: Record<string, string> = { ...SOLO_LABELS };
  for (const t of TILING_SPECS) {
    for (const s of SURFACE_SPECS) {
      if (tilingAllows(t, s)) labels[modeFor(t.key, s.key)] = t.label;
    }
  }
  labels["trigrid"] = "Triangle grid";
  return labels;
})();

/** A mode's label with the surface it is wrapped on, for the places that name
 * a board outside the menu's hierarchy. `MODE_LABELS` alone is the tiling, and
 * that is all the menu needs — the surface is the page the board was reached
 * through. Anywhere boards from different surfaces sit in one list (the best
 * times page, the record dialog), the tiling alone names several boards. */
export function fullModeLabel(mode: string): string {
  const label = MODE_LABELS[mode] ?? mode;
  const surface = surfaceOf(mode);
  return surface && surface.key !== "flat" ? `${label} · ${surface.label}` : label;
}

// The solid pages -- Sphere, Platonic solids, Catalan solids and Polyhedra --
// each a flat list of boards. One table declares all four, so adding a solid is
// one row in data/catalog.json and no menu code at all. SOLID_MODES is every
// board they reach, flattened, for the places (fairness weighting, the
// background pattern, the icon gallery) that just need the whole set.
export interface SolidGroup {
  key: string;
  label: string;
  modes: string[];
}
export const SOLID_GROUPS = MENU.solidGroups as SolidGroup[];
export const SOLID_MODES: string[] = SOLID_GROUPS.flatMap((g) => g.modes);
// The shaped flat boards, by the regular tiling they are made of: the same
// tiling as the plain rectangular board, cut to a triangular or hexagonal
// outline. They exist on the plane only, so the flat picker's Regular page
// carries them under their tiling and no other picker shows them.
export const SHAPED_MODES = MENU.shapedModes as Record<string, string[]>;

/** The regular tilings the picker offers, in order (MENU.pickerRegular). */
export const PICKER_REGULAR = MENU.pickerRegular as string[];
/** The picker's family rows; the flat-only families are added on the plane
 * only — an aperiodic tiling has no periodic domain to glue a seam with, and a
 * fractal board is a self-similar shape rather than a window. Isogonal and
 * rectangle wrap every surface their member tilings' chirality allows, just
 * like uniform and dual. The 2-uniform tilings (the plane, the cylinder, the
 * Möbius strip and the donut), their 2-isohedral duals, the pentagonal
 * tilings, the rep-tiles and Dürer's tiling (the plane alone) are in this list too,
 * being tilings: `pickerFamilies` drops a family a surface has no row of
 * rather than naming it in two places. */
export const PICKER_FAMILIES = [
  "regular",
  "uniform",
  "dual",
  "2-uniform",
  "2-isohedral",
  "pentagonal",
  "isogonal",
  "rectangle",
  "other",
];
export const FLAT_ONLY_FAMILIES = [
  "aperiodic",
  "spiral",
  "reptile",
  "fractal",
  "heesch",
  "hyperbolic",
];
export const APERIODIC_MODES = MENU.aperiodic as string[];
// The spiral family: boards wound round a centre (the phyllotactic and Klaassen
// spirals, the pentagonal spirals, the brick rings). One-off, plane-only modes
// like the aperiodic ones, which they used to be filed under.
export const SPIRAL_MODES = MENU.spiral as string[];
// The rep-tile family: the sphinx, the chair, the L-tetromino, the P-pentomino,
// the trapezoid, the right and half trapezoids, the stretched chair, the
// rhombic L, the isosceles right and 30-60-90 triangles, the T-tetromino and
// the five-triangle, each a patch whose outline is the tile itself, scaled
// — n copies of the tile fill it grown by √n (four for most, two, three,
// sixteen and five for the last four). One-off modes like the aperiodic ones.
export const REPTILE_MODES = MENU.reptile as string[];
// The fractal family: the boards inflated the same way whose patch is *not* the
// tile again — the carpet and the pentaflake leave holes at every scale, the
// Gosper island's edge roughens. One-off modes again.
export const FRACTAL_MODES = MENU.fractal as string[];
// The Heesch family: a tile that cannot tile the plane, in as many full rings of
// its own copies as the difficulty asks (packages/geometry/src/heesch.ts).
export const HEESCH_MODES = MENU.heesch as string[];
// The hyperbolic family: regular {p,q} tilings of the hyperbolic plane in the
// Poincaré disc (boards/hyperbolic.ts). One-off modes again, on the plane only.
export const HYPERBOLIC_MODES = MENU.hyperbolic as string[];

const FAMILY_MEMBERS: Record<string, string[]> = {
  regular: PICKER_REGULAR,
  uniform: UNIFORM_ARCH,
  dual: DUAL_ARCH,
  "2-uniform": TWO_UNIFORM_ARCH,
  "2-isohedral": TWO_ISOHEDRAL_ARCH,
  pentagonal: PENTAGONAL_ARCH,
  isogonal: ISOGONAL_ARCH,
  rectangle: RECTANGLE_ARCH,
  other: OTHER_ARCH,
  aperiodic: APERIODIC_MODES,
  spiral: SPIRAL_MODES,
  reptile: REPTILE_MODES,
  fractal: FRACTAL_MODES,
  heesch: HEESCH_MODES,
  hyperbolic: HYPERBOLIC_MODES,
};

/** One row of a picker family: the mode it launches, its label, the
 * menu-icon key (the tiling key for a wrapped tiling, so e.g. hexagons look
 * the same on every surface, the mode itself otherwise), and for a 2-uniform
 * tiling the notation the row shows under its label. */
export interface FamilyRow {
  mode: string;
  label: string;
  icon: string;
  notation?: string;
}

/** The rows of one picker family on a surface (port of catalog.py
 * family_rows). Rows the surface cannot carry — a chiral tiling on a mirror
 * seam — are dropped rather than shown disabled, as elsewhere in this menu. */
export function familyRows(family: string, surfaceKey: string): FamilyRow[] {
  if (FLAT_ONLY_FAMILIES.includes(family)) {
    // a family of one-off boards: its members are modes, not tiling keys
    return (FAMILY_MEMBERS[family] ?? []).map((mode) => ({
      mode,
      label: MODE_LABELS[mode] ?? mode,
      icon: mode,
    }));
  }
  const surface = SURFACES.get(surfaceKey);
  if (!surface) return [];
  const rows: FamilyRow[] = [];
  for (const key of FAMILY_MEMBERS[family] ?? []) {
    const tiling = TILINGS_BY_KEY.get(key);
    if (!tiling || !tilingAllows(tiling, surface)) continue;
    rows.push({
      mode: modeFor(key, surfaceKey),
      label: tiling.label,
      icon: key,
      ...(tiling.notation !== undefined ? { notation: tiling.notation } : {}),
    });
    if (family === "regular" && surfaceKey === "flat") {
      // the same tiling on a triangular / hexagonal / diamond outline
      for (const mode of SHAPED_MODES[key] ?? []) {
        rows.push({ mode, label: MODE_LABELS[mode] ?? mode, icon: mode });
      }
    }
  }
  return rows;
}

/** The family rows a surface's picker offers, in order. What a surface drops
 * is decided row by row in `familyRows`, by the three things that can stop a
 * tiling reaching it — a chiral tiling has no mirror to close a Möbius or
 * Klein seam with, a tiling whose family is held to some surfaces
 * (ARCH_FAMILY_SURFACES: "Other", "2-isohedral" and "Pentagonal" to the plane, "2-uniform"
 * to the plane, the cylinder, the Möbius strip and the donut) has no windows
 * elsewhere yet,
 * and a surface restricted to an
 * allow-list of tilings (the
 * double torus) refuses the rest — and a family left with no row at all is
 * dropped with them rather than shown as a page of greyed-out rows. */
export function pickerFamilies(surfaceKey: string): string[] {
  const families =
    surfaceKey === "flat" ? [...PICKER_FAMILIES, ...FLAT_ONLY_FAMILIES] : [...PICKER_FAMILIES];
  return families.filter((family) => familyRows(family, surfaceKey).length > 0);
}

// -- the web menu -----------------------------------------------------------
// Everything above is the port of catalog.py, shared with the pygame menu.
// Below is the web menu's own shape, derived from it: the three regular
// tilings are promoted to the top of every picker page rather than sitting in
// a Regular submenu, which leaves that submenu holding the shaped boards
// alone (hence its own label), the Hyperbolic family moves off the plane's
// picker to a geometry group of its own (split into Regular and Uniform), and
// the Random entry moves off the pickers on to the home page, where it becomes
// a flat pool, a 3D pool and a hyperbolic pool. None of
// this is filtered by what is actually built -- callers pass their own
// `hasMode`, as the menu already does for family rows.

/** The modes that are a regular tiling cut to a triangular, hexagonal or
 * diamond outline rather than the default rectangle. They exist on the plane
 * only. */
const SHAPED_MODE_SET = new Set(Object.values(SHAPED_MODES).flat());

export function isShapedMode(mode: string): boolean {
  return SHAPED_MODE_SET.has(mode);
}

/** The rows promoted to the top of a surface's picker: the regular tilings it
 * carries (Triangles, Squares, Hexagons), without the shaped boards the
 * Regular family also holds on the plane. */
export function menuTilingRows(surfaceKey: string): FamilyRow[] {
  return familyRows("regular", surfaceKey).filter((r) => !isShapedMode(r.mode));
}

/** The shaped boards, the Regular family's remainder once its tilings are
 * promoted. Empty off the plane, which has none. */
export function menuShapedRows(surfaceKey: string): FamilyRow[] {
  return familyRows("regular", surfaceKey).filter((r) => isShapedMode(r.mode));
}

/** Boards the web menu files under another family on the same surface than
 * the one they belong to: the binary tiling is hyperbolic, but it is drawn in
 * a rectangle of the upper half-plane rather than in the Poincaré disc, and
 * what a player sees is a self-similar board — every row the one above it
 * halved — so the menu lists it with the Fractals and leaves the Hyperbolic
 * page to the disc tilings. Its family is still `hyperbolic` everywhere but
 * the menu — the info window and the achievements say so. */
const MENU_REFILED: Record<string, { from: string; to: string }> = {
  hyperbolicbinary: { from: "hyperbolic", to: "fractal" },
};

/** One family's rows as the web menu shows them: `regular` is the shaped
 * boards alone (its tilings are promoted), less the boards `MENU_REFILED` moves
 * out of a family and plus those it moves in. */
export function menuFamilyRows(family: string, surfaceKey: string): FamilyRow[] {
  const rows = family === "regular" ? menuShapedRows(surfaceKey) : familyRows(family, surfaceKey);
  const kept = rows.filter((r) => MENU_REFILED[r.mode]?.from !== family);
  for (const [mode, { from, to }] of Object.entries(MENU_REFILED)) {
    if (to !== family || !pickerFamilies(surfaceKey).includes(from)) continue;
    const row = familyRows(from, surfaceKey).find((r) => r.mode === mode);
    if (row) kept.push(row);
  }
  return kept;
}

/** The families lifted off a picker page to a geometry group of their own,
 * next to the surface's (`boardGroups` in ui/boardTree.ts). Hyperbolic is
 * drawn flat but is not the flat plane: a curved space of its own deserves a
 * group of its own rather than a row inside Flat. It sits after Flat
 * manifolds, the last of the plane's relatives, and has a home-page row and a
 * random pool of its own (`hyperbolicMenuModes`). Its boards still belong to
 * the plane everywhere but the menu — the achievements count them there
 * (`surfaceMenuModes`). */
export const MENU_GROUP_FAMILIES = ["hyperbolic"];

/** The family submenus a surface's picker offers, in order: `pickerFamilies`
 * minus `regular` wherever promoting its tilings leaves nothing behind (every
 * manifold -- the shaped boards are flat-only), and minus the families that
 * are groups of their own (`MENU_GROUP_FAMILIES`). */
export function menuFamilies(surfaceKey: string): string[] {
  return pickerFamilies(surfaceKey).filter(
    (f) =>
      !MENU_GROUP_FAMILIES.includes(f) &&
      (f !== "regular" || menuShapedRows(surfaceKey).length > 0),
  );
}

/** The `MENU_GROUP_FAMILIES` a surface carries, in picker order. */
export function menuGroupFamilies(surfaceKey: string): string[] {
  return pickerFamilies(surfaceKey).filter((f) => MENU_GROUP_FAMILIES.includes(f));
}

const PRESETS_BY_MODE = (
  presetsData as { presets: Record<string, { builder: string; args: Record<string, unknown[]> }> }
).presets;

/** A hyperbolic board's {p,q}: the first two args of either disc builder. */
function presetPQ(mode: string): [number, number] {
  const args = Object.values(PRESETS_BY_MODE[mode]?.args ?? {})[0] ?? [];
  return [Number(args[0]), Number(args[1])];
}

/** The sub-families a group family's page is split into, each the boards one
 * builder makes: the Hyperbolic page holds the regular {p,q} tilings, the
 * uniform tilings Wythoff's construction makes from them, and the closed
 * surfaces they glue up into (boards/hurwitz.ts). Keyed by builder so
 * a new board files itself; `tests/unit/menu.test.ts` checks every board of
 * the family lands in one. `byPQ` sorts a page by p, then q — triangles first,
 * as the flat picker lists Triangles, Squares, Hexagons — rather than in the
 * shared catalog's order, which the pygame menu keeps. */
const MENU_SUBFAMILIES: Record<string, { key: string; builder: string; byPQ?: boolean }[]> = {
  hyperbolic: [
    { key: "hyperbolic-regular", builder: "hyperbolic_board", byPQ: true },
    { key: "hyperbolic-uniform", builder: "hyperbolic_uniform_board" },
    { key: "hyperbolic-closed", builder: "hurwitz_board" },
  ],
};

/** The sub-family keys a group family's page is split into, or none for a
 * family shown as one list. */
export function menuSubfamilies(family: string): string[] {
  return (MENU_SUBFAMILIES[family] ?? []).map((s) => s.key);
}

/** One sub-family's rows, in the family's own order unless it sorts `byPQ`. */
export function menuSubfamilyRows(family: string, sub: string, surfaceKey: string): FamilyRow[] {
  const spec = MENU_SUBFAMILIES[family]?.find((s) => s.key === sub);
  const rows = menuFamilyRows(family, surfaceKey).filter(
    (r) => spec !== undefined && PRESETS_BY_MODE[r.mode]?.builder === spec.builder,
  );
  if (!spec?.byPQ) return rows;
  return rows.sort((a, b) => {
    const [pa, qa] = presetPQ(a.mode);
    const [pb, qb] = presetPQ(b.mode);
    return pa - pb || qa - qb;
  });
}

/** The web menu's family labels: `regular` no longer names the regular
 * tilings (they are promoted) but the shaped boards left behind. The shared
 * FAMILY_LABELS still says "Regular" -- that is the pygame menu's page.
 *
 * It read "Non-square boards" while every member was a triangle or a hexagon
 * board; `squarediamond` is the square tiling on a square outline, so the name
 * had to say what the family actually is -- the same tilings cut to a
 * different shape. */
export const MENU_FAMILY_LABELS: Record<string, string> = {
  ...FAMILY_LABELS,
  regular: "Shaped boards",
  "hyperbolic-regular": "Regular",
  "hyperbolic-uniform": "Uniform",
  "hyperbolic-closed": "Closed surfaces",
};

/** One line under each family row, saying what the name means.
 *
 * Every other row in the menu carries a hint; these were the only ones that did
 * not, and they are the ones that need it most -- "Laves" and "Isogonal" are
 * names from the literature, not descriptions, and a player deciding what to
 * play next has nothing to go on. Kept short enough for one line on a phone,
 * and phrased by what the *board* looks like rather than by the classification
 * it comes from. */
export const MENU_FAMILY_HINTS: Record<string, string> = {
  regular: "Triangles, squares and hexagons, cut to shape",
  uniform: "Two or three shapes, same at every corner",
  // Keyed `dual`; "Laves" is only its label (see `menu.familyLabels`).
  dual: "Their duals — one shape throughout",
  "2-uniform": "Regular shapes, two kinds of corner",
  "2-isohedral": "Their duals — two shapes throughout",
  pentagonal: "One pentagon each, found 1975 to 2015",
  isogonal: "A corner meets the middle of an edge",
  rectangle: "Brick bonds, one rectangle throughout",
  // A grab-bag rather than a symmetry class, so the hint names its members
  // instead of a property they share.
  other: "Two rep-tiles, and Dürer's pentagons",
  aperiodic: "Never repeats: Penrose, Ammann–Beenker, the Spectre, the hat",
  spiral: "Wound round a centre: sunflower, pentagons, brick rings",
  reptile: "One tile split into smaller copies of itself",
  fractal: "Holes, or a ragged edge, at every scale",
  heesch: "Full rings of a tile that cannot tile the plane",
  hyperbolic: "Curved space: more round a corner than fit flat",
  "hyperbolic-regular": "One shape throughout: {p,q} is p sides, q to a corner",
  "hyperbolic-uniform": "Two or three shapes, same at every corner",
  "hyperbolic-closed": "No rim: the plane glued up, every cell whole",
};

/** Every mode on a surface the menu reaches: its picker page, promoted rows
 * included, and the families lifted out of it into groups of their own. */
export function surfaceMenuModes(surfaceKey: string): string[] {
  const modes = menuTilingRows(surfaceKey).map((r) => r.mode);
  for (const family of [...menuFamilies(surfaceKey), ...menuGroupFamilies(surfaceKey)]) {
    for (const row of menuFamilyRows(family, surfaceKey)) modes.push(row.mode);
  }
  return modes;
}

/** The home page's Hyperbolic pool: every board on the Hyperbolic page. */
export function hyperbolicMenuModes(): string[] {
  return menuGroupFamilies("flat").flatMap((f) => menuFamilyRows(f, "flat").map((r) => r.mode));
}

/** The home page's Flat pool: every board the flat picker reaches — the plane
 * less the Hyperbolic page, which is a pool of its own. */
export function flatMenuModes(): string[] {
  const hyperbolic = new Set(hyperbolicMenuModes());
  return surfaceMenuModes("flat").filter((m) => !hyperbolic.has(m));
}

/** The home page's 3D pool: every board on a flat manifold, plus every solid --
 * everything Custom reaches that is not the plane. */
export function threeDMenuModes(): string[] {
  const modes: string[] = [];
  for (const surfaceKey of MENU.manifoldOrder as string[]) {
    modes.push(...surfaceMenuModes(surfaceKey));
  }
  modes.push(...SOLID_MODES);
  return modes;
}
