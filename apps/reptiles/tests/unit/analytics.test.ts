import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import measured from "../../src/difficulty.json";
import levelIndex from "../../src/levelIndex.json";
import { BOARDS, LEVELS } from "../../src/levels";
import { tutorialSteps } from "../../src/tutorial";
import {
  levelInfo,
  parseEvent,
  payloadFor,
  TUTORIAL,
  type GameEvent,
  type PlayStats,
} from "../../src/analyticsEvent";

// The contract between the page and the collector (src/analyticsEvent.ts):
// what an event is, and that the collector only ever stores its own
// vocabulary. The round trip is the contract — what `payloadFor` sends,
// `parseEvent` reads back whole.

const STATS: PlayStats = {
  ms: 42_400,
  activeMs: 30_100,
  tiles: 16,
  coverage: 1,
  hints: 1,
  stars: 2,
  pilesOff: 0,
  moves: 18,
  turns: 3,
  flips: 1,
  firstMoveMs: 2_345,
};

const END: GameEvent = {
  kind: "end",
  level: "trihex.lines-2",
  band: "medium",
  trigger: "menu",
  resumed: true,
  device: "phone",
  shell: "standalone",
  version: "0.4.81",
  stats: STATS,
};

describe("the level vocabulary", () => {
  it("knows every level the game can open, and names each one's tiling", () => {
    const keys = Object.keys(measured);
    expect(keys.length).toBeGreaterThan(3000);
    for (const key of keys) {
      const info = levelInfo(key);
      expect(info, key).not.toBeNull();
      expect(info!.tiling, key).not.toBe("");
      expect(info!.family, key).not.toBe("");
    }
  });

  it("covers every board the game deals, past the first too", () => {
    for (const board of BOARDS) expect(levelInfo(board.key), board.key).not.toBeNull();
    for (const level of LEVELS) expect(levelInfo(level.key)?.board, level.key).toBe(1);
  });

  it("reads a key into its board, tiling, family and marking", () => {
    expect(levelInfo("squares")).toEqual({
      board: 1,
      tiling: "squares",
      family: "regular",
      marking: "plain",
      label: "Squares",
    });
    expect(levelInfo("trihex.lines-2")).toMatchObject({
      board: 2,
      tiling: "trihex",
      family: "uniform",
      marking: "rules",
    });
    expect(levelInfo("squares.2apart.jigsaw")?.marking).toBe("jigsaw");
    expect(levelInfo("trihex.vertex")?.marking).toBe("vertex");
    const coloured = (levelIndex as { key: string; group: string }[]).find(
      (e) => e.group === "colourings",
    )!;
    expect(levelInfo(coloured.key)?.marking).toBe("colourings");
  });

  it("knows the tutorial's boards, and only those", () => {
    expect([...TUTORIAL.keys()]).toEqual(tutorialSteps().map((s) => s.level.key));
    expect(levelInfo("tutorial-turn")).toMatchObject({ marking: "tutorial", tiling: "" });
  });

  it("refuses what is no level, however it is dressed", () => {
    for (const key of ["", "vaporwave", "constructor", "__proto__", "squares-1", "squares-99"])
      expect(levelInfo(key), key).toBeNull();
    expect(levelInfo("x".repeat(200))).toBeNull();
  });
});

describe("payloadFor and parseEvent", () => {
  it("round-trips an end, in whole seconds and percent", () => {
    const payload = payloadFor(END);
    expect(payload).toMatchObject({ v: 1, e: "end", l: "trihex.lines-2", s: 42, a: 30, cv: 100 });
    expect(parseEvent(JSON.parse(JSON.stringify(payload)))).toEqual({
      kind: "end",
      level: "trihex.lines-2",
      board: 2,
      tiling: "trihex",
      family: "uniform",
      marking: "rules",
      label: "Trihexagonal, lines",
      band: "medium",
      trigger: "menu",
      resumed: "resumed",
      device: "phone",
      shell: "standalone",
      version: "0.4.81",
      seconds: 42,
      activeSeconds: 30,
      tiles: 16,
      coverage: 100,
      hints: 1,
      stars: 2,
      pilesOff: 0,
      moves: 18,
      turns: 3,
      flips: 1,
      firstMoveMs: 2345,
    });
  });

  it("keeps a start to what a start knows", () => {
    const parsed = parseEvent(payloadFor({ ...END, kind: "start" }));
    expect(parsed).toMatchObject({ kind: "start", seconds: 42, activeSeconds: 0, moves: 0 });
    expect(parsed).toMatchObject({ stars: 0, pilesOff: 0, turns: 0, flips: 0, firstMoveMs: 0 });
  });

  it("sends stars and piles only on an end", () => {
    const leave = parseEvent(payloadFor({ ...END, kind: "leave" }));
    expect(leave).toMatchObject({ kind: "leave", stars: 0, pilesOff: 0, moves: 18 });
  });

  it("drops a tutorial step's band", () => {
    const payload = payloadFor({ ...END, level: "tutorial-drag", band: "hard" });
    expect(payload?.b).toBe("");
    expect(parseEvent({ ...payload, b: "hard" })?.band).toBe("");
  });

  it("sends nothing for a level this build does not know", () => {
    expect(payloadFor({ ...END, level: "vaporwave" })).toBeNull();
  });

  it("refuses junk, and blanks or zeroes any field it does not recognise", () => {
    const good = payloadFor(END)!;
    for (const body of [null, "x", [], { ...good, v: 2 }, { ...good, e: "won" }, { ...good, l: 7 }])
      expect(parseEvent(body)).toBeNull();
    expect(
      parseEvent({ ...good, b: "brutal", t: "ads", dv: "fridge", sh: "app", vr: "1.0", r: true }),
    ).toMatchObject({
      band: "",
      trigger: "",
      device: "",
      shell: "",
      version: "",
      resumed: "fresh",
    });
    expect(
      parseEvent({ ...good, s: 1e12, a: -5, cv: 400, st: 9, tl: "many", fm: Number.NaN }),
    ).toMatchObject({
      seconds: 36_000,
      activeSeconds: 0,
      coverage: 100,
      stars: 3,
      tiles: 0,
      firstMoveMs: 0,
    });
  });
});

describe("the reporter", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function load() {
    vi.resetModules();
    return import("../../src/analytics");
  }

  it("posts the event with the client's facts, to the game's own api/tally", async () => {
    const { trackPlay, ANALYTICS_BUILD } = await load();
    expect(ANALYTICS_BUILD).toBe(true);
    trackPlay(END);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toBe("/api/tally");
    expect(JSON.parse(init.body)).toMatchObject({
      e: "end",
      l: "trihex.lines-2",
      dv: "unknown",
      sh: "browser",
      vr: "0.0.0",
    });
  });

  it("sends nothing once Settings switch it off", async () => {
    const { trackPlay, setAnalyticsEnabled } = await load();
    setAnalyticsEnabled(false);
    trackPlay(END);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
