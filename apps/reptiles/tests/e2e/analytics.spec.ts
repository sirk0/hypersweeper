import { expect, test, type Page } from "@playwright/test";

// Anonymous play counts, from the drag to the wire: a real board, played by
// real drags, posts exactly the events it should — a `start` as it opens, an
// `end` as it is finished, a `leave` as play stops short of that — and none
// once Settings › Privacy turns it off. What an event *is* is
// tests/unit/analytics.test.ts's.
//
// As in Hypersweeper's spec: posts are watched with `page.on("request")`, and
// a beacon's body is not readable through CDP, so the page's
// `navigator.sendBeacon` is taken away first, which drops the client onto its
// keepalive-fetch fallback — real production code — whose body comes through.
// Nothing is stubbed by the test: `vite preview` answers the posts 204
// (`tallyStub`), as the deployed Function does.

interface Posted {
  v: number;
  e: "start" | "end" | "leave";
  l: string;
  b: string;
  t: string;
  r: number;
  s: number;
  a: number;
  tl: number;
  cv: number;
  h: number;
  st: number;
  po: number;
  mv: number;
}

const PHONE = { width: 390, height: 844 };

async function watchPosts(page: Page): Promise<Posted[]> {
  const posted: Posted[] = [];
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "sendBeacon", { value: undefined });
  });
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/tally")) {
      posted.push(JSON.parse(req.postData() ?? "{}") as Posted);
    }
  });
  return posted;
}

/** Drop one tray square into the board's bottom-left corner. */
async function dropOneSquare(page: Page): Promise<void> {
  const t = (await page.locator("svg.board .tile.in-tray").first().boundingBox())!;
  const r = (await page.locator("svg.board path.region").boundingBox())!;
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + t.width / 2, r.y + r.height - t.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("svg.board [data-tile]")).toHaveCount(1);
}

/** Finish the 4×4 squares, row by row from the bottom-left. */
async function finishSquares(page: Page): Promise<void> {
  const tray = page.locator("svg.board .tile.in-tray").first();
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const t = (await tray.boundingBox())!;
      const r = (await page.locator("svg.board path.region").boundingBox())!;
      await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        r.x + ((col + 0.5) * r.width) / 4,
        r.y + r.height - ((row + 0.5) * r.height) / 4,
        { steps: 4 },
      );
      await page.mouse.up();
    }
  }
  await expect(page.locator("#won")).toBeVisible();
}

test("a board opened and finished posts a start, then an end with its stars", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const posted = await watchPosts(page);
  await page.goto("/?level=squares");
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toMatchObject({ v: 1, e: "start", l: "squares", b: "easy", t: "link", r: 0 });

  await finishSquares(page);
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[1]).toMatchObject({
    e: "end",
    l: "squares",
    tl: 16,
    cv: 100,
    h: 0,
    st: 3,
    po: 0,
    mv: 16,
  });
  expect(posted[1]!.a).toBe(posted[1]!.s);

  // a finished board left is no `leave`; Play again is a fresh start
  await page.locator("#again").click();
  await expect.poll(() => posted.length).toBe(3);
  expect(posted[2]).toMatchObject({ e: "start", t: "restart", r: 0 });
});

test("a board left half-covered posts a leave, and opens again resumed", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const posted = await watchPosts(page);
  await page.goto("/?level=squares");
  await dropOneSquare(page);
  await page.locator("#back").click();
  await expect.poll(() => posted.map((p) => p.e)).toEqual(["start", "leave"]);
  expect(posted[1]).toMatchObject({ l: "squares", tl: 1, cv: 6, mv: 1, st: 0 });

  // going on through the menus posts nothing more for it
  await page.goto("/?tilings");
  await page.goto("/?level=squares");
  await expect.poll(() => posted.map((p) => p.e)).toEqual(["start", "leave", "start"]);
  expect(posted[2]).toMatchObject({ e: "start", r: 1, tl: 1 });
});

test("the die and Next level say so", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const posted = await watchPosts(page);
  await page.goto("/?level=squares");
  await expect.poll(() => posted.length).toBe(1);
  await page.locator("#random").click();
  // nothing was laid, but a board opened and left is still a leave
  await expect
    .poll(() => posted.map((p) => [p.e, p.t]))
    .toEqual([
      ["start", "link"],
      ["leave", "link"],
      ["start", "random"],
    ]);
  expect(posted[2]!.b).toBe("easy");

  await page.goto("/?level=squares");
  await finishSquares(page);
  await page.locator("#next").click();
  await expect.poll(() => posted.at(-1)?.t).toBe("next");
  expect(posted.at(-2)?.e).toBe("end");
});

test("Settings › Privacy turns it off, and it stays off", async ({ page }) => {
  await page.setViewportSize(PHONE);
  const posted = await watchPosts(page);
  await page.goto("/?settings");
  const toggle = page.locator('[data-setting="analytics"]');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await page.goto("/?level=squares");
  await dropOneSquare(page);
  await page.locator("#back").click();
  await page.goto("/?level=squares");
  await expect(page.locator("svg.board [data-tile]")).toHaveCount(1);
  expect(posted).toEqual([]);
});
