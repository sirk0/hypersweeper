import { describe, expect, it, vi } from "vitest";
import { handleTally, type AnalyticsDataset } from "../../functions/api/_tally";

// Rep-tiles' collector, driven end to end without Cloudflare: which value
// lands in which column of `reptiles_game_events`, since every dashboard reads
// them by number. The gates every game shares are packages/tally's tests.

function dataset(): AnalyticsDataset & { writeDataPoint: ReturnType<typeof vi.fn> } {
  return { writeDataPoint: vi.fn() };
}

function post(body: unknown): Request {
  return new Request("https://tiling-games.pages.dev/rep-tiles/api/tally", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
    body: JSON.stringify(body),
  });
}

const END = {
  v: 1,
  e: "end",
  l: "trihex.lines-2",
  b: "medium",
  t: "next",
  r: 1,
  dv: "tablet",
  sh: "browser",
  vr: "0.4.81",
  s: 125,
  a: 61,
  tl: 30,
  cv: 100,
  h: 2,
  st: 1,
  po: 1,
  mv: 40,
  tn: 7,
  fp: 0,
  fm: 3100,
};

describe("the collector", () => {
  it("writes an end to the agreed columns, the level as its index", async () => {
    const ds = dataset();
    const res = await handleTally(post(END), ds);
    expect(res.status).toBe(204);
    expect(ds.writeDataPoint).toHaveBeenCalledWith({
      indexes: ["trihex.lines-2"],
      blobs: [
        "end",
        "medium",
        "trihex",
        "uniform",
        "rules",
        "Trihexagonal, lines",
        "next",
        "resumed",
        "tablet",
        "browser",
        "0.4.81",
      ],
      doubles: [125, 61, 2, 30, 100, 2, 1, 1, 40, 7, 0, 3100],
    });
  });

  it("writes a tutorial step with no band or tiling", async () => {
    const ds = dataset();
    await handleTally(post({ ...END, e: "start", l: "tutorial-drag", t: "tutorial", r: 0 }), ds);
    const point = ds.writeDataPoint.mock.calls[0]![0] as { blobs: string[]; doubles: number[] };
    expect(point.blobs.slice(0, 8)).toEqual([
      "start",
      "",
      "",
      "",
      "tutorial",
      "Tutorial · Drag",
      "tutorial",
      "fresh",
    ]);
    expect(point.doubles).toEqual([125, 0, 1, 30, 100, 2, 0, 0, 0, 0, 0, 0]);
  });

  it("writes nothing for a level it does not know", async () => {
    const ds = dataset();
    expect((await handleTally(post({ ...END, l: "vaporwave" }), ds)).status).toBe(204);
    expect(ds.writeDataPoint).not.toHaveBeenCalled();
  });
});
