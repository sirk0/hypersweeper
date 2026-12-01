import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { describe, expect, it } from "vitest";
import levelIndex from "../../src/levelIndex.json";
import { DATASET_BLOBS, DATASET_DOUBLES } from "../../src/analyticsEvent";

// Rep-tiles' dashboards (grafana/reptiles-*.json) are the third description of
// `reptiles_game_events`' positional schema — after DATASET_BLOBS /
// DATASET_DOUBLES and the table in docs/agents/metrics-reptiles.md — and the
// only one nothing in the repo executes. As Hypersweeper's dashboards.test.ts
// does for its own, this checks the descriptions agree;
// scripts/check_dashboards.mjs asks Analytics Engine whether the SQL runs.

const DIR = fileURLToPath(new URL("../../../../grafana", import.meta.url));

type Panel = {
  id: number;
  type: string;
  title?: string;
  panels?: Panel[];
  targets?: { refId: string; query?: string; datasource?: { uid?: string } }[];
  datasource?: { uid?: string };
  fieldConfig?: {
    overrides?: {
      matcher: { id: string; options?: string };
      properties: { id: string; value?: unknown }[];
    }[];
  };
};

type Dashboard = {
  uid: string;
  title: string;
  schemaVersion: number;
  time?: { from?: string; to?: string };
  panels: Panel[];
  templating: {
    list: { name: string; type: string; query?: string; options?: { value: string }[] }[];
  };
};

const files = readdirSync(DIR)
  .filter((name) => name.startsWith("reptiles-") && name.endsWith(".json"))
  .sort();
const dashboards = files.map((file) => ({
  file,
  doc: JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as Dashboard,
}));

const flatten = (panels: Panel[]): Panel[] =>
  panels.flatMap((p) => (p.type === "row" ? [p, ...flatten(p.panels ?? [])] : [p]));

function queriesOf(doc: Dashboard): { where: string; sql: string }[] {
  return flatten(doc.panels).flatMap((panel) =>
    (panel.targets ?? []).flatMap((t) =>
      t.query ? [{ where: `${panel.title} [${t.refId}]`, sql: t.query }] : [],
    ),
  );
}

/** A query of this game's dataset — the overview's both-games panel reads
 * Hypersweeper's too, whose columns are not these. */
const ours = (sql: string): boolean => /\bFROM\s+reptiles_game_events\b/.test(sql);

const snake = (name: string): string => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** The values the collector can write to each filtered column. */
const FAMILIES = new Set(
  (levelIndex as { group: string; decor?: unknown }[]).filter((e) => !e.decor).map((e) => e.group),
);
const TAXONOMIES: readonly (readonly [string, ReadonlySet<string>])[] = [
  ["band", new Set(["easy", "medium", "hard"])],
  ["family", FAMILIES],
  ["marking", new Set(["plain", "rules", "colourings", "jigsaw", "vertex", "tutorial"])],
  ["device", new Set(["phone", "tablet", "desktop", "unknown"])],
  ["shell", new Set(["browser", "standalone"])],
];

it("has a raw-events dashboard and an overview", () => {
  expect(files).toEqual(["reptiles-events.json", "reptiles-overview.json"]);
});

describe("the raw-events dashboard reads the whole schema", () => {
  const raw = dashboards.find((d) => d.file === "reptiles-events.json")!;
  const sql = queriesOf(raw.doc)
    .map((q) => q.sql)
    .join("\n");

  it.each(DATASET_BLOBS.map((c, i) => [i + 1, c.name] as const))(
    "selects blob%i as %s",
    (index, name) => {
      expect(sql).toMatch(new RegExp(`\\bblob${index}\\s+AS\\s+${snake(name)}\\b`));
    },
  );

  it.each(DATASET_DOUBLES.map((c, i) => [i + 1, c.name] as const))(
    "selects double%i as %s",
    (index, name) => {
      expect(sql).toMatch(new RegExp(`\\bdouble${index}\\s+AS\\s+${snake(name)}\\b`));
    },
  );

  it("selects the index, the timestamp and the sample interval", () => {
    expect(sql).toMatch(/\bindex1\s+AS\s+level\b/);
    expect(sql).toMatch(/\bAS\s+t\b/);
    expect(sql).toMatch(/\b_sample_interval\s+AS\s+sample_interval\b/);
  });

  it("gives the timestamp a date unit, so it survives a CSV export", () => {
    const table = flatten(raw.doc.panels).find((p) => p.type === "table")!;
    const unit = (table.fieldConfig?.overrides ?? [])
      .filter((o) => o.matcher.options === "t")
      .flatMap((o) => o.properties)
      .find((p) => p.id === "unit")?.value;
    expect(unit).toMatch(/^(dateTime|time:)/);
  });
});

describe.each(dashboards)("$file", ({ doc }) => {
  it("opens on a week, as Hypersweeper's do", () => {
    expect(doc.time).toEqual({ from: "now-7d", to: "now" });
  });

  it("filters every query by the time range", () => {
    for (const { where, sql } of queriesOf(doc)) {
      expect(sql, where).toContain("${__from:date:seconds}");
      expect(sql, where).toContain("${__to:date:seconds}");
    }
  });

  it("counts with _sample_interval, never COUNT(*)", () => {
    for (const { where, sql } of queriesOf(doc)) {
      expect(sql, where).not.toMatch(/count\s*\(\s*\*\s*\)/i);
      if (/\bsum\s*\(/i.test(sql)) expect(sql, where).toMatch(/_sample_interval/);
    }
  });

  it("addresses no column past the end of its layout", () => {
    for (const { where, sql } of queriesOf(doc).filter((q) => ours(q.sql))) {
      for (const [, i] of sql.matchAll(/\bblob(\d+)\b/g))
        expect(Number(i), `${where}: blob${i}`).toBeLessThanOrEqual(DATASET_BLOBS.length);
      for (const [, i] of sql.matchAll(/\bdouble(\d+)\b/g))
        expect(Number(i), `${where}: double${i}`).toBeLessThanOrEqual(DATASET_DOUBLES.length);
    }
  });

  it("reads only the two games' datasets", () => {
    for (const { where, sql } of queriesOf(doc))
      expect(sql, where).toMatch(/\bFROM\s+(reptiles|hypersweeper)_game_events\b/);
  });

  it("uses only the datasource variable, and declares every variable it reads", () => {
    const declared = new Set(doc.templating.list.map((v) => v.name));
    expect(declared.has("ds")).toBe(true);
    for (const panel of flatten(doc.panels).filter((p) => p.type !== "row")) {
      expect(panel.datasource?.uid, `panel ${panel.id}`).toBe("${ds}");
      for (const t of panel.targets ?? []) expect(t.datasource?.uid).toBe("${ds}");
    }
    for (const { where, sql } of queriesOf(doc)) {
      for (const [, name] of sql.replaceAll(/\$\{[^}]*\}/g, "").matchAll(/\$([a-zA-Z_]\w*)/g))
        expect(declared, `${where} references $${name}`).toContain(name);
    }
  });

  it.each(TAXONOMIES)("offers exactly the %s values the collector writes", (name, values) => {
    const variable = doc.templating.list.find((v) => v.name === name);
    expect(variable, `no $${name}`).toBeDefined();
    const offered = (variable?.options ?? []).map((o) => o.value).filter((v) => v !== "all");
    expect(offered.sort()).toEqual([...values].sort());
    const declared = (variable?.query ?? "").split(",").filter((v) => v !== "all");
    expect(declared.sort()).toEqual([...values].sort());
  });

  it("is importable: v1 schema, a uid, a title and unique panel ids", () => {
    expect(doc.schemaVersion).toBe(42);
    expect(doc.uid).toMatch(/^[a-z0-9-]+$/);
    expect(doc.title).toBeTruthy();
    const ids = flatten(doc.panels).map((p) => p.id);
    expect(ids).toHaveLength(new Set(ids).size);
  });
});
