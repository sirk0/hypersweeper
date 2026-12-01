import { deflateRawSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";

// Arriving from the game's old address (src/migration.ts): the record in the
// fragment lands in storage before the app reads it, the fragment leaves the
// address, nothing is shown, and one `migrate` event says what happened — a
// record moved at most once into a browser, every later one reported and left
// unread. Each test's page is a fresh context, which is exactly a fresh
// origin's storage.
//
// Posts are read off the keepalive fetch rather than the beacon, whose body
// Playwright cannot see (see analytics.spec.ts).

const SCORES = {
  version: 1,
  boards: { "square|easy": [{ ms: 4100, at: 1_700_000_000_000 }] },
};
const PAYLOAD = {
  v: 1,
  scores: SCORES,
  favourites: { version: 1, modes: { square: { on: true, at: 1_700_000_000_000 } } },
};

function token(payload: unknown): string {
  return `z${deflateRawSync(Buffer.from(JSON.stringify(payload))).toString("base64url")}`;
}

interface Posted {
  e: string;
  g?: string;
}

async function withoutBeacon(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "sendBeacon", {
      value: undefined,
      configurable: true,
    });
  });
}

function collect(page: Page): Posted[] {
  const posted: Posted[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().includes("/api/tally")) return;
    const raw = request.postData();
    if (raw !== null) posted.push(JSON.parse(raw) as Posted);
  });
  return posted;
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator("body[data-ready]")).toBeVisible();
}

async function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null") as unknown, key);
}

const migrations = (posted: Posted[]) => posted.filter((p) => p.e === "migrate").map((p) => p.g);

test.describe("arriving from the old address", () => {
  test.beforeEach(async ({ page }) => {
    await withoutBeacon(page);
  });

  test("a record moves in once, silently, and is reported", async ({ page }) => {
    const posted = collect(page);
    await open(page, `/?mode=square&difficulty=easy#migrate=${token(PAYLOAD)}`);

    expect(await stored(page, "ms:scores")).toMatchObject({ boards: SCORES.boards });
    expect(await stored(page, "ms:favourites")).toMatchObject(PAYLOAD.favourites);
    // Out of the address, and the board link beside it left as it was.
    expect(new URL(page.url()).hash).toBe("");
    expect(new URL(page.url()).searchParams.get("mode")).toBe("square");
    await expect(page.locator(".dialog-backdrop")).toHaveCount(0);
    await expect.poll(() => migrations(posted)).toEqual(["moved"]);

    // A second record, as if the old address handed one over again with a
    // faster time: reported, and not read.
    const faster = {
      ...PAYLOAD,
      scores: { version: 1, boards: { "square|easy": [{ ms: 900, at: 1_700_000_100_000 }] } },
    };
    await open(page, `/#migrate=${token(faster)}`);
    await expect.poll(() => migrations(posted)).toEqual(["moved", "repeat"]);
    expect(await stored(page, "ms:scores")).toMatchObject({ boards: SCORES.boards });
  });

  test("a redirect with nothing to move is reported as one", async ({ page }) => {
    const posted = collect(page);
    await open(page, "/#migrate");
    expect(new URL(page.url()).hash).toBe("");
    await expect.poll(() => migrations(posted)).toEqual(["redirect"]);
    expect(await stored(page, "ms:migrated")).toBeNull();
  });

  test("a record that cannot be read changes nothing and is reported", async ({ page }) => {
    const posted = collect(page);
    await open(page, "/#migrate=zNotARealToken");
    expect(new URL(page.url()).hash).toBe("");
    await expect.poll(() => migrations(posted)).toEqual(["failed"]);
    expect(await stored(page, "ms:scores")).toBeNull();
  });

  test("the moved Privacy choice is honoured at once", async ({ page }) => {
    const posted = collect(page);
    const off = { ...PAYLOAD, settings: { version: 5, analytics: false } };
    await open(page, `/#migrate=${token(off)}`);
    expect(await stored(page, "ms:migrated")).not.toBeNull();
    // Give a post the time it would take, then check none went.
    await page.waitForTimeout(300);
    expect(posted).toEqual([]);
  });

  test("an ordinary visit reports nothing about moving", async ({ page }) => {
    const posted = collect(page);
    await open(page, "/");
    await page.waitForTimeout(300);
    expect(migrations(posted)).toEqual([]);
  });
});
