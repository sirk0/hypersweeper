// Dev-only: dump every menu icon into one HTML sheet for visual review.
// Run: npx vite-node scripts/icon-gallery.mts -- <out.html>
import { writeFileSync } from "node:fs";
import { menuIcon } from "../src/ui/icons";
import {
  DUAL_ARCH,
  FLAT_ONLY_FAMILIES,
  ISOGONAL_ARCH,
  MENU,
  MODE_LABELS,
  PICKER_FAMILIES,
  menuSubfamilies,
  OTHER_ARCH,
  RECTANGLE_ARCH,
  SHAPED_MODES,
  SOLID_GROUPS,
  TWO_UNIFORM_ARCH,
  TWO_ISOHEDRAL_ARCH,
  PENTAGONAL_ARCH,
  TILINGS_BY_KEY,
  UNIFORM_ARCH,
} from "../src/modes/catalog";

// The solid pages come off the one shared table, so a new group (or a new
// board in one) shows up here without an edit -- which is how the Catalan
// solids arrived after the two fixed lists this used to carry went stale.
const groups: [string, string[]][] = [
  ["Home page", [...(MENU.root as string[])]],
  // derived too: a hand list here had already lost the double torus
  ["Surfaces", ["flat", ...(MENU.manifoldOrder as string[])]],
  ["Regular tilings", MENU.pickerRegular as string[]],
  // derived, so a new family row cannot go stale here either
  [
    "Families / random",
    [
      ...PICKER_FAMILIES,
      ...FLAT_ONLY_FAMILIES,
      ...FLAT_ONLY_FAMILIES.flatMap(menuSubfamilies),
      "random",
    ],
  ],
  ["Uniform tilings", UNIFORM_ARCH],
  ["Dual-uniform tilings", DUAL_ARCH],
  ["2-uniform tilings", TWO_UNIFORM_ARCH],
  ["2-isohedral tilings", TWO_ISOHEDRAL_ARCH],
  ["Pentagonal tilings", PENTAGONAL_ARCH],
  ["Isogonal tilings", ISOGONAL_ARCH],
  ["Congruent rectangles", RECTANGLE_ARCH],
  ["Other", OTHER_ARCH],
  ["Aperiodic", MENU.aperiodic as string[]],
  ["Spirals", MENU.spiral as string[]],
  ["Rep-tiles", MENU.reptile as string[]],
  ["Fractal", MENU.fractal as string[]],
  ["Heesch", MENU.heesch as string[]],
  ["Hyperbolic", MENU.hyperbolic as string[]],
  ...SOLID_GROUPS.map((group) => [group.label, [...group.modes]] as [string, string[]]),
  ["Shaped boards", Object.values(SHAPED_MODES).flat()],
];

const only = process.argv[3];
const shown = only ? groups.filter(([t]) => t.toLowerCase().includes(only)) : groups;

const label = (k: string): string => TILINGS_BY_KEY.get(k)?.label ?? MODE_LABELS[k] ?? k;

const sections = shown
  .map(
    ([title, keys]) =>
      `<h2>${title}</h2><div class="row">${keys
        .map(
          (k) =>
            `<figure><div class="icon">${menuIcon(k)}</div><figcaption>${label(
              k,
            )}<br><code>${k}</code></figcaption></figure>`,
        )
        .join("")}</div>`,
  )
  .join("\n");

const out = process.argv[2] ?? "icon-gallery.html";
writeFileSync(
  out,
  `<!doctype html><meta charset="utf-8"><title>Menu icons</title>
<style>
  body { font: 13px/1.4 system-ui, sans-serif; background:#f6f6fa; color:#222; margin:24px; }
  h2 { margin:28px 0 8px; font-size:15px; color:#555; }
  .row { display:flex; flex-wrap:wrap; gap:12px; }
  figure { margin:0; width:104px; text-align:center; background:#fff;
           border:1px solid #e2e2ee; border-radius:10px; padding:8px 4px; }
  .icon { width:72px; height:72px; margin:0 auto 6px; }
  .icon svg { width:100%; height:100%; display:block; }
  figcaption { font-size:10px; color:#666; }
  code { color:#999; font-size:9px; }
</style>
${sections}
`,
);
console.log(`wrote ${out}`);
