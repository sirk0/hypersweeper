import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LEVELS } from "../../src/levels";

const css = readFileSync(new URL("../../src/styles.css", import.meta.url), "utf8");

// a tile no rule fills is drawn in SVG's default, solid black
describe("a tile's colour", () => {
  const sides = [
    ...new Set(LEVELS.flatMap((l) => l.colours.flatMap((c) => c.match(/^sides-\d+/) ?? []))),
  ];

  it("is in the stylesheet for every number of sides a level's tile has", () => {
    expect(sides.length).toBeGreaterThan(8);
    for (const name of sides) {
      const token = name.replace("sides", "--tile");
      expect(css, name).toContain(`.tile.${name} {\n  fill: var(${token});`);
      expect(css, name).toContain(`.tile-edge.${name} {`);
      // light, the system's dark and the dark scheme chosen by hand
      expect(css.split(`${token}: #`), token).toHaveLength(4);
      expect(css.split(`${token}-edge: #`), token).toHaveLength(4);
    }
  });
});
