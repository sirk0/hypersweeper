import { afterEach, describe, expect, it, vi } from "vitest";
import {
  animationsEnabled,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  SCHEMA_VERSION,
  subscribeSettings,
  type Settings,
} from "../../src/settings";
import { DEFAULT_SOUND } from "@tiling/sound";
import { DEFAULT_HOLD_MS, HOLD_MS_MAX, HOLD_MS_MIN } from "../../src/input/hold";
import { DEFAULT_THEME } from "../../src/ui/theme";

// The unit environment is node, with no `window` and no `localStorage` — the
// same conditions haptics.ts is written for. That makes "storage is not
// available" the default here, and a fake store is installed where a round-trip
// is what's under test.

const KEY = "ms:settings";
const LEGACY = "ms:settings:v1";

function fakeStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    setItem: (k: string, v: string) => void map.set(k, v),
  } as Storage;
}

function withStorage(storage: Storage): Storage {
  vi.stubGlobal("localStorage", storage);
  return storage;
}

function stored(store: Storage, key = KEY): Record<string, unknown> {
  return JSON.parse(store.getItem(key) ?? "{}") as Record<string, unknown>;
}

const SETTINGS: Settings = {
  theme: "classic",
  shape: "realistic",
  scheme: "dark",
  difficulty: "hard",
  custom: true,
  animations: false,
  sound: "arcade",
  soundScale: "hijaz",
  volume: 0.5,
  haptics: false,
  holdToFlagMs: 500,
  backgrounds: true,
  gloss: true,
  pins: false,
  extraControls: true,
  analytics: false,
  seenHint: true,
  quality: "low",
  appIcon: "octagon",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("settings persistence", () => {
  it("returns the defaults when nothing is stored", () => {
    withStorage(fakeStorage());
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.theme).toBe(DEFAULT_THEME);
    expect(DEFAULT_SETTINGS.animations).toBeNull();
  });

  it("survives having no storage at all (node, private mode)", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(SETTINGS)).not.toThrow();
  });

  it("round-trips every field", () => {
    withStorage(fakeStorage());
    saveSettings(SETTINGS);
    expect(loadSettings()).toEqual(SETTINGS);
  });

  it("stamps the record with the schema version", () => {
    const store = withStorage(fakeStorage());
    saveSettings(SETTINGS);
    expect(stored(store)["version"]).toBe(SCHEMA_VERSION);
  });

  it("does not throw when the browser refuses to write", () => {
    const store = fakeStorage();
    store.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    withStorage(store);
    expect(() => saveSettings(SETTINGS)).not.toThrow();
  });
});

describe("custom backgrounds", () => {
  it("is off out of the box, on a fresh record and on an old one", () => {
    // The page pattern is opt-in: a player who has never seen the switch, and
    // one whose record was written before it existed, both get the plain page.
    expect(DEFAULT_SETTINGS.backgrounds).toBe(false);
    const store = withStorage(fakeStorage());
    expect(loadSettings().backgrounds).toBe(false);
    store.setItem(KEY, JSON.stringify({ version: 3, theme: "realistic" }));
    expect(loadSettings().backgrounds).toBe(false);
    // ...and a stored `true` survives, since it is a real choice.
    store.setItem(KEY, JSON.stringify({ version: 3, backgrounds: true }));
    expect(loadSettings().backgrounds).toBe(true);
    // A non-boolean is not a choice.
    store.setItem(KEY, JSON.stringify({ version: 3, backgrounds: "yes" }));
    expect(loadSettings().backgrounds).toBe(false);
  });
});

describe("the board's finish, and the extra controls", () => {
  it("default the way the look shipped, and take a stored choice", () => {
    // Three purely additive fields, so a record from a build that predates them
    // simply lacks them. Gloss is on — the polished tiles are the look the game
    // is meant to be met in — the control row is quiet, and the pins are on
    // because a board you can turn is exactly the case a billboard fails at.
    expect(DEFAULT_SETTINGS.gloss).toBe(true);
    expect(DEFAULT_SETTINGS.pins).toBe(true);
    expect(DEFAULT_SETTINGS.extraControls).toBe(false);
    const store = withStorage(fakeStorage());
    store.setItem(KEY, JSON.stringify({ version: 4, theme: "realistic" }));
    expect(loadSettings().gloss).toBe(true);
    expect(loadSettings().pins).toBe(true);
    expect(loadSettings().extraControls).toBe(false);

    store.setItem(
      KEY,
      JSON.stringify({ version: 4, gloss: false, pins: false, extraControls: true }),
    );
    expect(loadSettings().gloss).toBe(false);
    expect(loadSettings().pins).toBe(false);
    expect(loadSettings().extraControls).toBe(true);

    // ...and anything that is not a boolean is not a choice.
    store.setItem(KEY, JSON.stringify({ version: 4, gloss: "no", pins: 0, extraControls: null }));
    expect(loadSettings().gloss).toBe(true);
    expect(loadSettings().pins).toBe(true);
    expect(loadSettings().extraControls).toBe(false);
  });
});

describe("settings validation", () => {
  it("drops a theme that no longer exists", () => {
    withStorage(
      fakeStorage({ [KEY]: JSON.stringify({ theme: "vaporwave", version: SCHEMA_VERSION }) }),
    );
    expect(loadSettings().theme).toBe(DEFAULT_THEME);
  });

  it("drops a difficulty that no longer exists", () => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ difficulty: "nightmare" }) }));
    expect(loadSettings().difficulty).toBe(DEFAULT_SETTINGS.difficulty);
  });

  it("keeps the valid fields of a partly invalid record", () => {
    // One bad field must not cost the user the others.
    withStorage(
      fakeStorage({
        [KEY]: JSON.stringify({
          theme: "classic",
          difficulty: 7,
          animations: "yes",
          version: SCHEMA_VERSION,
        }),
      }),
    );
    expect(loadSettings()).toEqual({
      theme: "classic",
      shape: DEFAULT_SETTINGS.shape,
      scheme: DEFAULT_SETTINGS.scheme,
      difficulty: DEFAULT_SETTINGS.difficulty,
      custom: false,
      animations: null,
      sound: DEFAULT_SETTINGS.sound,
      soundScale: DEFAULT_SETTINGS.soundScale,
      volume: DEFAULT_SETTINGS.volume,
      haptics: DEFAULT_SETTINGS.haptics,
      holdToFlagMs: DEFAULT_SETTINGS.holdToFlagMs,
      backgrounds: DEFAULT_SETTINGS.backgrounds,
      gloss: DEFAULT_SETTINGS.gloss,
      pins: DEFAULT_SETTINGS.pins,
      extraControls: DEFAULT_SETTINGS.extraControls,
      analytics: DEFAULT_SETTINGS.analytics,
      seenHint: DEFAULT_SETTINGS.seenHint,
      quality: DEFAULT_SETTINGS.quality,
      appIcon: DEFAULT_SETTINGS.appIcon,
    });
  });

  it("defaults the additive booleans a record written before them lacks", () => {
    // A record from a build with no haptics and no analytics must pick both up
    // at their defaults rather than reading as off — this is what "additive
    // fields need no SCHEMA_VERSION bump" has to mean in practice.
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ version: 2, theme: "classic" }) }));
    const loaded = loadSettings();
    expect(loaded.haptics).toBe(true);
    expect(loaded.analytics).toBe(true);
    // And a stored `false` is a choice, so it survives.
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ analytics: false }) }));
    expect(loadSettings().analytics).toBe(false);
  });

  it("keeps a stored scale, and plays the original notes for an unknown one", () => {
    for (const [raw, scale] of [
      ["rast", "rast"],
      ["polka", "original"],
      ["toString", "original"],
      [7, "original"],
    ] as const) {
      withStorage(fakeStorage({ [KEY]: JSON.stringify({ soundScale: raw }) }));
      expect(loadSettings().soundScale, String(raw)).toBe(scale);
    }
  });

  it("clamps a stored volume, and falls back on one that is not a number", () => {
    for (const [raw, level] of [
      [0.4, 0.4],
      [2, 1],
      [-1, 0],
      [0, 0],
      ["loud", DEFAULT_SETTINGS.volume],
      [null, DEFAULT_SETTINGS.volume],
    ] as const) {
      withStorage(fakeStorage({ [KEY]: JSON.stringify({ volume: raw }) }));
      expect(loadSettings().volume, String(raw)).toBe(level);
    }
  });

  it("snaps a stored hold-to-flag duration onto the slider's grid", () => {
    for (const [raw, ms] of [
      [200, 200],
      [430, 450], // off the step, snapped rather than dropped
      [10, HOLD_MS_MIN], // faster than the slider's hair-trigger
      [5000, HOLD_MS_MAX],
      [0, HOLD_MS_MIN],
      ["slow", DEFAULT_HOLD_MS],
      [null, DEFAULT_HOLD_MS],
    ] as const) {
      withStorage(fakeStorage({ [KEY]: JSON.stringify({ holdToFlagMs: raw }) }));
      expect(loadSettings().holdToFlagMs, String(raw)).toBe(ms);
    }
  });

  it("gives a record written before the setting today's brisker hold", () => {
    // The hold was fixed at 450 ms before it was a setting, so a record from
    // such a build must pick up the new default rather than the old constant.
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ version: 4, theme: "classic" }) }));
    expect(loadSettings().holdToFlagMs).toBe(DEFAULT_HOLD_MS);
    expect(DEFAULT_HOLD_MS).toBeLessThan(450);
  });

  it("drops a sound preset this build does not have, but keeps Off", () => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ sound: "orchestral" }) }));
    expect(loadSettings().sound).toBe(DEFAULT_SOUND);
    // Silence is a choice, not a missing value — it has to survive a reload.
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ sound: "off" }) }));
    expect(loadSettings().sound).toBe("off");
  });

  it("drops an app icon this build does not have, and keeps a known one", () => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ appIcon: "heptagon" }) }));
    expect(loadSettings().appIcon).toBe(DEFAULT_SETTINGS.appIcon);
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ appIcon: "hexagon" }) }));
    expect(loadSettings().appIcon).toBe("hexagon");
  });

  it("falls back on corrupt, non-object or array JSON", () => {
    for (const raw of ["{not json", "42", '"a string"', "null", '["dark"]']) {
      withStorage(fakeStorage({ [KEY]: raw }));
      expect(loadSettings(), raw).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("survives a storage that throws on read", () => {
    const store = fakeStorage();
    store.getItem = () => {
      throw new Error("SecurityError");
    };
    withStorage(store);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("settings upgrades", () => {
  it("reads a v1 record from the legacy key and keeps its values", () => {
    // v1 had no `difficulty`; the missing field takes the default and the rest
    // must survive the move. `paper` was a chrome palette, and v3 had no theme
    // named after it, so it migrates through the v3 default (Light), out of v4
    // as Flat, and out of v5 as Bright cut flat — the migrations run in series
    // (see below).
    const store = withStorage(
      fakeStorage({ [LEGACY]: JSON.stringify({ theme: "paper", animations: true }) }),
    );
    expect(loadSettings()).toEqual({
      theme: "bright",
      shape: "flat",
      scheme: DEFAULT_SETTINGS.scheme,
      difficulty: DEFAULT_SETTINGS.difficulty,
      custom: false,
      animations: true,
      sound: DEFAULT_SETTINGS.sound,
      soundScale: DEFAULT_SETTINGS.soundScale,
      volume: DEFAULT_SETTINGS.volume,
      haptics: DEFAULT_SETTINGS.haptics,
      holdToFlagMs: DEFAULT_SETTINGS.holdToFlagMs,
      backgrounds: DEFAULT_SETTINGS.backgrounds,
      gloss: DEFAULT_SETTINGS.gloss,
      pins: DEFAULT_SETTINGS.pins,
      extraControls: DEFAULT_SETTINGS.extraControls,
      analytics: DEFAULT_SETTINGS.analytics,
      seenHint: DEFAULT_SETTINGS.seenHint,
      quality: DEFAULT_SETTINGS.quality,
      appIcon: DEFAULT_SETTINGS.appIcon,
    });
    // Migration completes on the next write, and only then is the old key
    // dropped — an interrupted migration must not lose the record.
    expect(store.getItem(LEGACY)).not.toBeNull();
    saveSettings(loadSettings());
    expect(store.getItem(LEGACY)).toBeNull();
    expect(stored(store)["theme"]).toBe("bright");
    expect(stored(store)["shape"]).toBe("flat");
  });

  // v2 kept a chrome palette in `theme` and a separate `cellStyle` beside it;
  // v3 merged the two into one theme. The pair is read together, so a player's
  // old *look* is carried over rather than each field being reset on its own.
  //
  // All three migrations run in **series**, so these expectations are what a v2
  // record comes out as at the far end: the v3 answer through V3_THEMES and then
  // through V4_THEMES, as a (theme, shape) pair. Which is why a v2 `glass`
  // player must still pass through `light` rather than landing on the current
  // default — the chain is what carries a player's old look, not each branch's
  // idea of a sensible default.
  it.each([
    // A palette whose name a v3 theme kept means what it always did.
    [{ theme: "classic", cellStyle: "flat" }, ["classic", "classic"]],
    [{ theme: "dark", cellStyle: "classic" }, ["bright", "flat"]],
    // Otherwise the cell style is the better evidence of what was wanted.
    [{ theme: "ios", cellStyle: "gloss" }, ["bright", "realistic"]],
    [{ theme: "paper", cellStyle: "gloss" }, ["bright", "realistic"]],
    // ...and a palette with no theme of its own and no glossy cells lands on
    // Flat by way of the v3 default, as does a record naming nothing this build
    // knows.
    [{ theme: "neumorph", cellStyle: "soft" }, ["bright", "flat"]],
    [{ theme: "glass" }, ["bright", "flat"]],
    [{ cellStyle: "classic" }, ["bright", "flat"]],
  ])("migrates the v2 palette/cell-style pair %o to %s", (rec, expected) => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ ...rec, version: 2 }) }));
    const loaded = loadSettings();
    expect([loaded.theme, loaded.shape]).toEqual(expected);
  });

  // v3 kept the colour scheme inside the theme: Light and Dark were the same
  // look (the `flat` cell style) on two palettes. v4 splits them, so the look
  // survives and the scheme does not — a v3 record simply has no `scheme` key
  // and takes whatever the current default is.
  it.each([
    [{ theme: "light" }, ["bright", "flat"]],
    [{ theme: "dark" }, ["bright", "flat"]],
    [{ theme: "classic" }, ["classic", "classic"]],
    [{ theme: "realistic" }, ["bright", "realistic"]],
    // A theme this build has never had, and a record with no theme at all: both
    // go through the *v4* default, which is written out in settings.ts so it
    // cannot drift with today's.
    [{ theme: "vaporwave" }, ["bright", "realistic"]],
    [{}, ["bright", "realistic"]],
  ])("migrates the v3 theme %o to %s", (rec, expected) => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ ...rec, version: 3 }) }));
    const loaded = loadSettings();
    expect([loaded.theme, loaded.shape]).toEqual(expected);
    expect(loaded.scheme).toBe(DEFAULT_SETTINGS.scheme);
  });

  // v4 -> v5 splits the theme the other way: the palette stays in `theme` and
  // the cut becomes `shape`. Every v4 look is still reachable, so nobody's board
  // changes — which is the claim this pins, key by key.
  it.each([
    [{ theme: "realistic" }, ["bright", "realistic"]],
    [{ theme: "flat" }, ["bright", "flat"]],
    [{ theme: "classic" }, ["classic", "classic"]],
    [{ theme: "sand" }, ["sand", "realistic"]],
    [{ theme: "flatSand" }, ["sand", "flat"]],
    // A theme this build has never had, and a record with no theme at all.
    [{ theme: "vaporwave" }, [DEFAULT_THEME, DEFAULT_SETTINGS.shape]],
    [{}, [DEFAULT_THEME, DEFAULT_SETTINGS.shape]],
  ])("migrates the v4 theme %o to the pair %s", (rec, expected) => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ ...rec, version: 4 }) }));
    const loaded = loadSettings();
    expect([loaded.theme, loaded.shape]).toEqual(expected);
  });

  it("leaves a v4 record's scheme alone, though the default has moved", () => {
    // Every v4 record carries a `scheme` (it was in DEFAULT_SETTINGS, so
    // saveSettings always wrote one), so there is no telling "chose auto" from
    // "never chose" — and switching a player on a dark device to a light page is
    // the worse of the two mistakes. The new default reaches new records only.
    // Equally, a stored `light` stays light now the default is `auto` again.
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ scheme: "auto", version: 4 }) }));
    expect(loadSettings().scheme).toBe("auto");
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ scheme: "light", version: 4 }) }));
    expect(loadSettings().scheme).toBe("light");
    expect(DEFAULT_SETTINGS.scheme).toBe("auto");
  });

  it("keeps a v4 record's scheme, and defaults an unreadable one", () => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ scheme: "dark", version: 4 }) }));
    expect(loadSettings().scheme).toBe("dark");
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ scheme: "sepia", version: 4 }) }));
    expect(loadSettings().scheme).toBe(DEFAULT_SETTINGS.scheme);
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ scheme: 3, version: 4 }) }));
    expect(loadSettings().scheme).toBe(DEFAULT_SETTINGS.scheme);
  });

  it("leaves a v2 record's cellStyle in the store for a downgrade", () => {
    const store = withStorage(
      fakeStorage({ [KEY]: JSON.stringify({ theme: "ios", cellStyle: "gloss", version: 2 }) }),
    );
    saveSettings(loadSettings());
    expect(stored(store)["theme"]).toBe("bright");
    expect(stored(store)["shape"]).toBe("realistic");
    expect(stored(store)["cellStyle"]).toBe("gloss");
  });

  it("prefers the current key over a stale legacy one", () => {
    withStorage(
      fakeStorage({
        [KEY]: JSON.stringify({ theme: "classic", version: SCHEMA_VERSION }),
        [LEGACY]: JSON.stringify({ theme: "realistic" }),
      }),
    );
    expect(loadSettings().theme).toBe("classic");
  });

  it("reads what it understands from a record written by a newer build", () => {
    withStorage(
      fakeStorage({
        [KEY]: JSON.stringify({
          version: 99,
          theme: "classic",
          difficulty: "easy",
          reverb: "cathedral",
        }),
      }),
    );
    expect(loadSettings()).toEqual({
      theme: "classic",
      shape: DEFAULT_SETTINGS.shape,
      scheme: DEFAULT_SETTINGS.scheme,
      difficulty: "easy",
      custom: false,
      animations: null,
      sound: DEFAULT_SETTINGS.sound,
      soundScale: DEFAULT_SETTINGS.soundScale,
      volume: DEFAULT_SETTINGS.volume,
      haptics: DEFAULT_SETTINGS.haptics,
      holdToFlagMs: DEFAULT_SETTINGS.holdToFlagMs,
      backgrounds: DEFAULT_SETTINGS.backgrounds,
      gloss: DEFAULT_SETTINGS.gloss,
      pins: DEFAULT_SETTINGS.pins,
      extraControls: DEFAULT_SETTINGS.extraControls,
      analytics: DEFAULT_SETTINGS.analytics,
      seenHint: DEFAULT_SETTINGS.seenHint,
      quality: DEFAULT_SETTINGS.quality,
      appIcon: DEFAULT_SETTINGS.appIcon,
    });
  });

  it("preserves fields it does not recognise when writing", () => {
    // Downgrading (an older tab, a rolled-back deploy) must not throw away a
    // newer build's preferences.
    const store = withStorage(
      fakeStorage({ [KEY]: JSON.stringify({ version: 99, reverb: "cathedral" }) }),
    );
    saveSettings(SETTINGS);
    expect(stored(store)["reverb"]).toBe("cathedral");
    expect(stored(store)["theme"]).toBe("classic");
    expect(stored(store)["scheme"]).toBe("dark");
    expect(stored(store)["version"]).toBe(SCHEMA_VERSION);
  });
});

describe("cross-tab sync", () => {
  function withWindow(): { fire: (e: Partial<StorageEvent>) => void } {
    const listeners: ((e: StorageEvent) => void)[] = [];
    vi.stubGlobal("window", {
      addEventListener: (type: string, fn: (e: StorageEvent) => void) => {
        if (type === "storage") listeners.push(fn);
      },
      removeEventListener: (_type: string, fn: (e: StorageEvent) => void) => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      },
    });
    return { fire: (e) => listeners.forEach((fn) => fn(e as StorageEvent)) };
  }

  it("reports settings another tab wrote", () => {
    const store = withStorage(fakeStorage());
    const { fire } = withWindow();
    const seen: Settings[] = [];
    subscribeSettings((s) => seen.push(s));

    store.setItem(
      KEY,
      JSON.stringify({ theme: "classic", difficulty: "easy", version: SCHEMA_VERSION }),
    );
    fire({ key: KEY });
    expect(seen).toEqual([
      {
        theme: "classic",
        shape: DEFAULT_SETTINGS.shape,
        scheme: DEFAULT_SETTINGS.scheme,
        difficulty: "easy",
        custom: false,
        animations: null,
        sound: DEFAULT_SETTINGS.sound,
        soundScale: DEFAULT_SETTINGS.soundScale,
        volume: DEFAULT_SETTINGS.volume,
        haptics: DEFAULT_SETTINGS.haptics,
        holdToFlagMs: DEFAULT_SETTINGS.holdToFlagMs,
        backgrounds: DEFAULT_SETTINGS.backgrounds,
        gloss: DEFAULT_SETTINGS.gloss,
        pins: DEFAULT_SETTINGS.pins,
        extraControls: DEFAULT_SETTINGS.extraControls,
        analytics: DEFAULT_SETTINGS.analytics,
        seenHint: DEFAULT_SETTINGS.seenHint,
        quality: DEFAULT_SETTINGS.quality,
        appIcon: DEFAULT_SETTINGS.appIcon,
      },
    ]);
  });

  it("ignores other keys but honours a whole-store clear", () => {
    withStorage(fakeStorage({ [KEY]: JSON.stringify({ theme: "classic" }) }));
    const { fire } = withWindow();
    const seen: Settings[] = [];
    subscribeSettings((s) => seen.push(s));

    fire({ key: "unrelated-app-key" });
    expect(seen).toHaveLength(0);
    fire({ key: null }); // localStorage.clear() elsewhere
    expect(seen).toHaveLength(1);
  });

  it("unsubscribes", () => {
    withStorage(fakeStorage());
    const { fire } = withWindow();
    let calls = 0;
    const off = subscribeSettings(() => calls++);
    off();
    fire({ key: KEY });
    expect(calls).toBe(0);
  });

  it("is a no-op where there is no window", () => {
    expect(() => subscribeSettings(() => {})()).not.toThrow();
  });
});

describe("animationsEnabled", () => {
  it("honours an explicit override either way", () => {
    expect(animationsEnabled(true)).toBe(true);
    expect(animationsEnabled(false)).toBe(false);
  });

  it("follows the OS reduced-motion setting when unset", () => {
    vi.stubGlobal("window", {
      matchMedia: (q: string) => ({ matches: q.includes("reduce") }),
    });
    expect(animationsEnabled(null)).toBe(false);
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(animationsEnabled(null)).toBe(true);
  });

  it("defaults to on where there is no window to ask", () => {
    expect(animationsEnabled(null)).toBe(true);
  });
});
