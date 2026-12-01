import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { describe, expect, it } from "vitest";
import { DATASET_BLOBS, DATASET_DOUBLES } from "../../src/analyticsEvent";

// A column that moves is the one change nothing else in the repo notices: the
// data just quietly changes meaning from the day of the deploy. The doc is what
// a dashboard is built from, so the doc is what this pins against the code.

const DOC = fileURLToPath(new URL("../../../../docs/agents/metrics-reptiles.md", import.meta.url));

/** The `| \`blob4\` | family | … |` rows of the doc's schema table, in order. */
function docColumns(prefix: "blob" | "double"): { index: number; name: string }[] {
  const pattern = new RegExp(`^\\|\\s*\`${prefix}(\\d+)\`\\s*\\|\\s*([^|]+?)\\s*\\|`);
  return readFileSync(DOC, "utf8")
    .split("\n")
    .flatMap((row) => {
      const hit = pattern.exec(row);
      return hit ? [{ index: Number(hit[1]), name: hit[2]! }] : [];
    });
}

describe("docs/agents/metrics-reptiles.md", () => {
  it("lists every blob, in order, under the name the code gives it", () => {
    const documented = docColumns("blob");
    expect(documented.map((c) => c.index)).toEqual(DATASET_BLOBS.map((_, i) => i + 1));
    expect(documented.map((c) => c.name)).toEqual(DATASET_BLOBS.map((c) => c.name));
  });

  it("lists every double, in order, under the name the code gives it", () => {
    const documented = docColumns("double");
    expect(documented.map((c) => c.index)).toEqual(DATASET_DOUBLES.map((_, i) => i + 1));
    expect(documented.map((c) => c.name)).toEqual(DATASET_DOUBLES.map((c) => c.name));
  });

  it("documents the index column too", () => {
    expect(readFileSync(DOC, "utf8")).toContain("`index1`");
  });
});
