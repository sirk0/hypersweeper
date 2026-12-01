import { deflateRawSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyProgress, type Stored } from "../../src/achievements";
import { DEFAULT_SETTINGS, loadSettings, SCHEMA_VERSION } from "../../src/settings";
import {
  alreadyMigrated,
  decodeMigration,
  importRecord,
  maxProgress,
  mergeMigration,
  migrationIn,
  parseMigration,
  takeMigration,
  type LocalRecord,
  type MovedRecord,
} from "../../src/migration";

// Arriving from the game's old address (src/migration.ts): the token reads in
// both forms, a payload is validated part by part, an import merges, and a
// record moves into a browser once — the second is reported, not read.

function fakeStorage(seed: Record<string, string> = {}): Storage & { map: Map<string, string> } {
  const map = new Map(Object.entries(seed));
  return {
    map,
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  } as Storage & { map: Map<string, string> };
}

/** A token as the old address's page writes one. */
function token(payload: unknown, deflate = false): string {
  const json = Buffer.from(JSON.stringify(payload));
  return deflate
    ? `z${deflateRawSync(json).toString("base64url")}`
    : `j${json.toString("base64url")}`;
}

/** A page at `/` with `hash`, for `takeMigration`. */
function page(hash: string): { location: { hash: string }; replaced: string[] } {
  const replaced: string[] = [];
  const location = { hash, pathname: "/hypersweeper/", search: "?mode=square" };
  vi.stubGlobal("window", {
    location,
    history: {
      replaceState: (_s: unknown, _t: string, url: string) => {
        replaced.push(url);
        location.hash = "";
      },
    },
  });
  return { location, replaced };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const emptyRecord = (): Stored => ({ progress: emptyProgress(), unlocked: {} });

function local(over: Partial<LocalRecord> = {}): LocalRecord {
  return { boards: {}, record: emptyRecord(), stars: {}, hasSettings: true, ...over };
}

function incoming(over: Partial<MovedRecord> = {}): MovedRecord {
  return { boards: {}, record: emptyRecord(), stars: {}, settings: null, ...over };
}

const PAYLOAD = {
  v: 1,
  scores: { version: 1, boards: { "square|easy": [{ ms: 3000, at: 4 }] } },
  favourites: { version: 1, modes: { hexagon: { on: true, at: 2 } } },
  settings: { ...DEFAULT_SETTINGS, version: SCHEMA_VERSION, haptics: false },
};

describe("the token", () => {
  it("reads in both forms", async () => {
    expect(await decodeMigration(token(PAYLOAD))).toEqual(PAYLOAD);
    expect(await decodeMigration(token(PAYLOAD, true))).toEqual(PAYLOAD);
  });

  it("reads nothing from a token that is not one", async () => {
    for (const bad of ["", "z", "x123", "z!!!", "zAAAA", `j${btoa("not json")}`]) {
      expect(await decodeMigration(bad)).toBeNull();
    }
  });

  it("is found only in a redirect's fragment", () => {
    expect(migrationIn("#migrate")).toBe("");
    expect(migrationIn("#migrate=jAbC_-1")).toBe("jAbC_-1");
    expect(migrationIn("")).toBeNull();
    expect(migrationIn("#migrated")).toBeNull();
    expect(migrationIn("#transfer=jAbC")).toBeNull();
  });
});

describe("parseMigration", () => {
  it("refuses anything that is not a version-1 payload", () => {
    expect(parseMigration(null)).toBeNull();
    expect(parseMigration([])).toBeNull();
    expect(parseMigration({ v: 2 })).toBeNull();
  });

  it("validates each part on its own", () => {
    const rec = parseMigration({
      v: 1,
      scores: { boards: { "square|easy": [{ ms: 900, at: 1 }, { ms: "fast" }], bad: "x" } },
      achievements: "nonsense",
      favourites: { modes: { hexagon: { on: true, at: 5 }, junk: 3 } },
      settings: { version: SCHEMA_VERSION, theme: "no-such-theme", haptics: false },
    });
    expect(rec).not.toBeNull();
    expect(rec!.boards).toEqual({ "square|easy": [{ ms: 900, at: 1 }] });
    expect(rec!.record).toBeNull();
    expect(rec!.stars).toEqual({ hexagon: { on: true, at: 5 } });
    expect(rec!.settings?.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(rec!.settings?.haptics).toBe(false);
  });

  it("migrates a settings record from an older version", () => {
    const rec = parseMigration({ v: 1, settings: { theme: "classic" } });
    expect(rec!.settings).not.toBeNull();
    expect(rec!.settings!.shape).toBeTypeOf("string");
  });
});

describe("maxProgress", () => {
  it("takes the larger count, so merging twice is merging once", () => {
    const a = { wins: { square: { easy: 3 } }, flagless: 1, shapes: [4] };
    const b = { wins: { square: { easy: 2, hard: 1 } }, flagless: 4, shapes: [6, 4] };
    const once = maxProgress(a, b);
    expect(once).toEqual({ wins: { square: { easy: 3, hard: 1 } }, flagless: 4, shapes: [4, 6] });
    expect(maxProgress(once, b)).toEqual(once);
  });
});

describe("mergeMigration", () => {
  it("keeps the fastest three of both", () => {
    const merged = mergeMigration(
      local({ boards: { "square|easy": [{ ms: 5000, at: 1 }] } }),
      incoming({
        boards: {
          "square|easy": [{ ms: 4000, at: 2 }],
          "hexagon|easy": [{ ms: 9000, at: 3 }],
        },
      }),
    );
    expect(merged.boards["square|easy"]).toEqual([
      { ms: 4000, at: 2 },
      { ms: 5000, at: 1 },
    ]);
    expect(merged.boards["hexagon|easy"]).toEqual([{ ms: 9000, at: 3 }]);
    expect(merged.changed.boards).toBe(true);
  });

  it("changes nothing when merged into what it already produced", () => {
    const moved = incoming({
      boards: { "square|easy": [{ ms: 4000, at: 2 }] },
      record: {
        progress: { wins: { square: { easy: 1 } }, flagless: 0, shapes: [4] },
        unlocked: { "first-win": 10 },
      },
      stars: { hexagon: { on: true, at: 3 } },
    });
    const first = mergeMigration(local(), moved, 100);
    const second = mergeMigration(
      local({ boards: first.boards, record: first.record, stars: first.stars }),
      moved,
      200,
    );
    expect(second.changed).toEqual({ boards: false, record: false, stars: false });
  });

  it("keeps the earliest unlock date", () => {
    const merged = mergeMigration(
      local({ record: { progress: emptyProgress(), unlocked: { "first-win": 50 } } }),
      incoming({
        record: {
          progress: { wins: { square: { easy: 1 } }, flagless: 0, shapes: [] },
          unlocked: { "first-win": 20 },
        },
      }),
      999,
    );
    expect(merged.record.unlocked["first-win"]).toBe(20);
  });

  it("seeds achievements from the moved times when no record came", () => {
    const merged = mergeMigration(
      local(),
      incoming({ boards: { "square|easy": [{ ms: 4000, at: 2 }] }, record: null }),
      500,
    );
    expect(merged.record.progress.wins).toEqual({ square: { easy: 1 } });
    expect(merged.record.unlocked["first-win"]).toBe(500);
  });

  it("adopts settings only where this browser has none", () => {
    const settings = { ...DEFAULT_SETTINGS, haptics: false };
    expect(
      mergeMigration(local({ hasSettings: true }), incoming({ settings })).settings,
    ).toBeNull();
    expect(mergeMigration(local({ hasSettings: false }), incoming({ settings })).settings).toEqual(
      settings,
    );
  });

  it("lets the later change to a star win", () => {
    const merged = mergeMigration(
      local({ stars: { hexagon: { on: false, at: 9 }, square: { on: true, at: 1 } } }),
      incoming({ stars: { hexagon: { on: true, at: 5 }, triangle: { on: true, at: 2 } } }),
    );
    expect(merged.stars).toEqual({
      hexagon: { on: false, at: 9 },
      square: { on: true, at: 1 },
      triangle: { on: true, at: 2 },
    });
  });
});

describe("importRecord", () => {
  it("merges a moved record into this browser's storage", () => {
    const here = fakeStorage({
      "ms:scores": JSON.stringify({ version: 1, boards: { "square|easy": [{ ms: 8000, at: 9 }] } }),
    });
    vi.stubGlobal("localStorage", here);
    importRecord(parseMigration(PAYLOAD)!, 1000);
    expect(JSON.parse(here.map.get("ms:scores")!).boards["square|easy"]).toEqual([
      { ms: 3000, at: 4 },
      { ms: 8000, at: 9 },
    ]);
    expect(JSON.parse(here.map.get("ms:favourites")!).modes.hexagon.on).toBe(true);
    expect(loadSettings().haptics).toBe(false);
    // One win on this board on each side: the larger count, not the sum.
    expect(JSON.parse(here.map.get("ms:achievements")!).wins).toEqual({ square: { easy: 1 } });
    expect(here.map.get("ms:migrated")).toBe("1000");
  });
});

describe("takeMigration", () => {
  it("is nothing on an ordinary address", async () => {
    vi.stubGlobal("localStorage", fakeStorage());
    const { replaced } = page("");
    expect(await takeMigration()).toBeNull();
    expect(replaced).toEqual([]);
  });

  it("reports a redirect that carried nothing, and moves nothing", async () => {
    const here = fakeStorage();
    vi.stubGlobal("localStorage", here);
    const { replaced } = page("#migrate");
    expect(await takeMigration()).toBe("redirect");
    // The fragment goes; the board link in the query stays.
    expect(replaced).toEqual(["/hypersweeper/?mode=square"]);
    expect(here.map.size).toBe(0);
  });

  it("moves a record once, and leaves the next one unread", async () => {
    const here = fakeStorage();
    vi.stubGlobal("localStorage", here);
    page(`#migrate=${token(PAYLOAD, true)}`);
    expect(await takeMigration()).toBe("moved");
    expect(alreadyMigrated()).toBe(true);
    const after = new Map(here.map);

    // A second record — say the old address handed one over again, with a
    // faster time in it: reported, not read.
    const faster = {
      ...PAYLOAD,
      scores: { version: 1, boards: { "square|easy": [{ ms: 1000, at: 50 }] } },
    };
    page(`#migrate=${token(faster)}`);
    expect(await takeMigration()).toBe("repeat");
    expect(here.map).toEqual(after);

    // And a bare redirect after it is still just a redirect.
    page("#migrate");
    expect(await takeMigration()).toBe("redirect");
  });

  it("reports a record it cannot read, and moves nothing", async () => {
    const here = fakeStorage();
    vi.stubGlobal("localStorage", here);
    const { replaced } = page("#migrate=zNotARealToken");
    expect(await takeMigration()).toBe("failed");
    expect(replaced).toHaveLength(1);
    expect(here.map.size).toBe(0);
    expect(alreadyMigrated()).toBe(false);
  });
});
