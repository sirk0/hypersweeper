import { describe, expect, it, vi } from "vitest";
import { handleTally, MAX_BODY, type AnalyticsDataset, type Collector } from "../src/index";

// The gates every game's collector shares, driven with a toy contract. What a
// game's rows hold is its own tests' business (`tally.test.ts`,
// `collector.test.ts` in each game).

interface Toy {
  n: number;
}

const toy: Collector<Toy> = {
  parse: (body) =>
    typeof body === "object" && body !== null && typeof (body as Toy).n === "number"
      ? { n: (body as Toy).n }
      : null,
  row: (event) => ({ indexes: ["toy"], blobs: ["x"], doubles: [event.n] }),
};

function dataset(): AnalyticsDataset & { writeDataPoint: ReturnType<typeof vi.fn> } {
  return { writeDataPoint: vi.fn() };
}

function post(body: string, headers: Record<string, string> = {}): Request {
  return new Request("https://tiling-games.pages.dev/toy/api/tally", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
}

describe("handleTally", () => {
  it("writes the game's row for a body its contract accepts", async () => {
    const ds = dataset();
    const res = await handleTally(post('{"n":3}'), ds, toy);
    expect(res.status).toBe(204);
    expect(ds.writeDataPoint).toHaveBeenCalledWith({
      indexes: ["toy"],
      blobs: ["x"],
      doubles: [3],
    });
  });

  it("answers 405 to anything but a POST", async () => {
    const res = await handleTally(new Request("https://x.dev/api/tally"), dataset(), toy);
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("declines a cross-site post, silently", async () => {
    const ds = dataset();
    const res = await handleTally(post('{"n":1}', { "sec-fetch-site": "cross-site" }), ds, toy);
    expect(res.status).toBe(204);
    expect(ds.writeDataPoint).not.toHaveBeenCalled();
  });

  it("drops an oversize body and junk, answering as it does for success", async () => {
    const ds = dataset();
    for (const body of ["x".repeat(MAX_BODY + 1), "not json", '{"m":1}', "[]"]) {
      const res = await handleTally(post(body), ds, toy);
      expect(res.status).toBe(204);
      expect(await res.text()).toBe("");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    expect(ds.writeDataPoint).not.toHaveBeenCalled();
  });

  it("survives a missing or throwing binding", async () => {
    expect((await handleTally(post('{"n":1}'), undefined, toy)).status).toBe(204);
    const broken: AnalyticsDataset = {
      writeDataPoint: () => {
        throw new Error("no binding");
      },
    };
    expect((await handleTally(post('{"n":1}'), broken, toy)).status).toBe(204);
  });
});
