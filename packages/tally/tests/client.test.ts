import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReporter, deviceClass, shellKind } from "../src/index";

// The unit environment is node: no window, no navigator, no fetch by default,
// which is exactly the shape the client has to survive being imported into.
// Each game's own tests drive it through its contract as well.

describe("the reporter", () => {
  let beacon: ReturnType<typeof vi.fn>;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    beacon = vi.fn(() => true);
    fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("navigator", { sendBeacon: beacon });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("posts one beacon per payload, as JSON, to its endpoint", async () => {
    const reporter = createReporter("/rep-tiles/api/tally");
    reporter.send({ e: "start" });
    expect(beacon).toHaveBeenCalledTimes(1);
    const [url, blob] = beacon.mock.calls[0] as [string, Blob];
    expect(url).toBe("/rep-tiles/api/tally");
    expect(JSON.parse(await blob.text())).toEqual({ e: "start" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never posts without an endpoint — the build with no collector", () => {
    const reporter = createReporter(null);
    expect(reporter.enabled()).toBe(false);
    reporter.send({ e: "start" });
    expect(beacon).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops at once when switched off, and starts again when switched on", () => {
    const reporter = createReporter("/api/tally");
    reporter.setEnabled(false);
    expect(reporter.enabled()).toBe(false);
    reporter.send({ e: "end" });
    expect(beacon).not.toHaveBeenCalled();
    reporter.setEnabled(true);
    reporter.send({ e: "end" });
    expect(beacon).toHaveBeenCalledTimes(1);
  });

  it("sends nothing for a payload the contract refused to shape", () => {
    createReporter("/api/tally").send(null);
    expect(beacon).not.toHaveBeenCalled();
  });

  it("falls back to a keepalive fetch when the beacon is missing or refuses", () => {
    vi.stubGlobal("navigator", { sendBeacon: vi.fn(() => false) });
    createReporter("/api/tally").send({ e: "start" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "POST", keepalive: true });
  });

  it("never lets a failing transport reach the caller", () => {
    vi.stubGlobal("navigator", {
      sendBeacon: () => {
        throw new Error("blocked by an extension");
      },
    });
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    expect(() => createReporter("/api/tally").send({ e: "start" })).not.toThrow();
    vi.unstubAllGlobals();
    expect(() => createReporter("/api/tally").send({ e: "start" })).not.toThrow();
  });

  it("names the client coarsely, and only from what is there to ask", () => {
    expect(createReporter("/api/tally").facts()).toEqual({ device: "unknown", shell: "browser" });
  });
});

describe("the client facts", () => {
  afterEach(() => vi.unstubAllGlobals());

  function browser(opts: { touch: number; width: number; height: number; standalone?: boolean }) {
    vi.stubGlobal("window", {});
    vi.stubGlobal("navigator", { maxTouchPoints: opts.touch });
    vi.stubGlobal("screen", { width: opts.width, height: opts.height });
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(display-mode: standalone)" && opts.standalone === true,
    }));
  }

  it("tells a phone, a tablet and a desktop apart by pointer and short edge", () => {
    browser({ touch: 5, width: 390, height: 844 });
    expect(deviceClass()).toBe("phone");
    browser({ touch: 5, width: 1024, height: 1366 });
    expect(deviceClass()).toBe("tablet");
    browser({ touch: 0, width: 1920, height: 1080 });
    expect(deviceClass()).toBe("desktop");
  });

  it("knows a home-screen launch from a tab", () => {
    browser({ touch: 5, width: 390, height: 844, standalone: true });
    expect(shellKind()).toBe("standalone");
    browser({ touch: 5, width: 390, height: 844 });
    expect(shellKind()).toBe("browser");
  });
});
