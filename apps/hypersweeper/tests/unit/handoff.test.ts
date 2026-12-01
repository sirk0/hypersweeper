import { afterEach, describe, expect, it, vi } from "vitest";
import { payloadFrom, RECORD_KEYS, targetFor, tokenFor } from "../../moved/handoff.js";
import { decodeMigration, migrationIn, parseMigration, takeMigration } from "../../src/migration";

// The old address's page (moved/handoff.js, published at hypersweeper.pages.dev
// by `scripts/build-site.mjs moved`) and the game's side of the move
// (src/migration.ts) are written apart — the page carries none of the game's
// code — so this holds them to one format: what the page writes from a
// player's storage, the game reads back as that player's record.

afterEach(() => vi.unstubAllGlobals());

/** A player's storage at the old address, as the game wrote it there. */
const STORED: Record<string, string> = {
  "ms:scores": JSON.stringify({
    version: 1,
    boards: { "square|easy": [{ ms: 41000, at: 1700000000000 }] },
  }),
  "ms:achievements": JSON.stringify({
    version: 1,
    wins: { square: { easy: 1 } },
    flagless: 0,
    shapes: [4],
    unlocked: { "first-win": 1700000000000 },
  }),
  "ms:favourites": JSON.stringify({
    version: 1,
    modes: { hexhex: { on: true, at: 1700000000000 } },
  }),
  "ms:settings": JSON.stringify({ theme: "sand" }),
  "ms:review": "3", // not part of the record
};

function storageOf(seed: Record<string, string>): Storage & { map: Map<string, string> } {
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

describe("the old address's handoff", () => {
  it("reads the four keys the game keeps its record under", () => {
    expect(Object.values(RECORD_KEYS).sort()).toEqual([
      "ms:achievements",
      "ms:favourites",
      "ms:scores",
      "ms:settings",
    ]);
  });

  it("sends nothing when nothing is stored, and leaves out what does not parse", () => {
    expect(payloadFrom(null)).toBeNull();
    expect(payloadFrom(storageOf({}))).toBeNull();
    expect(payloadFrom(storageOf({ "ms:review": "3" }))).toBeNull();
    const partial = payloadFrom(storageOf({ "ms:scores": "{", "ms:settings": "{}" }));
    expect(partial).toEqual({ v: 1, settings: {} });
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(payloadFrom(throwing)).toBeNull();
  });

  it("writes a token the game decodes to the same record, deflated or not", async () => {
    const payload = payloadFrom(storageOf(STORED));
    const expected = parseMigration({
      v: 1,
      scores: JSON.parse(STORED["ms:scores"]!),
      achievements: JSON.parse(STORED["ms:achievements"]!),
      favourites: JSON.parse(STORED["ms:favourites"]!),
      settings: JSON.parse(STORED["ms:settings"]!),
    });
    expect(expected).not.toBeNull();

    const deflated = await tokenFor(payload);
    expect(deflated[0]).toBe("z");
    expect(parseMigration(await decodeMigration(deflated))).toEqual(expected);

    // A browser with no CompressionStream sends the JSON as it is.
    vi.stubGlobal("CompressionStream", undefined);
    const plain = await tokenFor(payload);
    expect(plain[0]).toBe("j");
    expect(parseMigration(await decodeMigration(plain))).toEqual(expected);
  });

  it("keeps the shared board link's query, and puts the token where the game looks", async () => {
    const to = "https://tiling-games.pages.dev/hypersweeper/";
    const token = await tokenFor({ v: 1 });
    const target = new URL(targetFor(to, "?mode=hexhex&seed=7", token));
    expect(target.origin + target.pathname).toBe(to);
    expect(target.search).toBe("?mode=hexhex&seed=7");
    expect(migrationIn(target.hash)).toBe(token);
    expect(migrationIn(new URL(targetFor(to, "", "")).hash)).toBe("");
  });

  it("moves a record end to end: old storage in, the game's storage out", async () => {
    const token = await tokenFor(payloadFrom(storageOf(STORED)));
    const target = new URL(targetFor("https://tiling-games.pages.dev/hypersweeper/", "", token));

    const here = storageOf({});
    vi.stubGlobal("localStorage", here);
    const replaced: string[] = [];
    const location = { hash: target.hash, pathname: target.pathname, search: target.search };
    vi.stubGlobal("window", {
      location,
      history: {
        state: null,
        replaceState: (_s: unknown, _t: string, url: string) => void replaced.push(url),
      },
      localStorage: here,
    });

    expect(await takeMigration()).toBe("moved");
    expect(replaced).toEqual(["/hypersweeper/"]);
    expect(JSON.parse(here.map.get("ms:scores")!).boards["square|easy"][0].ms).toBe(41000);
    expect(JSON.parse(here.map.get("ms:favourites")!).modes.hexhex).toEqual({
      on: true,
      at: 1700000000000,
    });
  });
});
