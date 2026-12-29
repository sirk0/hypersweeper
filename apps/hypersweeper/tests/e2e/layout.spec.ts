import { expect, test } from "@playwright/test";

// The app lays out in the *visible* viewport, not in `100vh`. A mobile browser
// keeps its toolbars over the bottom of the layout viewport: iOS Safari's
// `100vh` is the large viewport (toolbars retracted), so sizing the canvas by
// it hides its bottom strip behind the toolbar and pushes a board centred in
// that canvas down — all the slack ends up above the board.
//
// Headless Chromium has no toolbar, so the mobile case is reproduced by
// stubbing `visualViewport` to report a shorter height than the window, which
// is exactly what a mobile browser does with its toolbar shown.

/** CSS px of browser chrome overlapping the bottom of the layout viewport, in
 * the two sizes seen on an iPhone: Safari's floating bottom bar and Chrome
 * iOS's taller toolbar. The bug scaled with this — the board sat half the
 * hidden strip too low — so both are pinned. */
const TOOLBARS = [45, 90];

async function stubToolbar(
  page: import("@playwright/test").Page,
  height: number,
  top = 0,
): Promise<void> {
  await page.addInitScript(
    ({ toolbar, top }: { toolbar: number; top: number }) => {
      const real = window.visualViewport;
      const fake = {
        get width() {
          return window.innerWidth;
        },
        get height() {
          return window.innerHeight - toolbar - top;
        },
        offsetLeft: 0,
        // Chrome the browser draws over the *top* of the layout viewport: the
        // visible viewport starts that far down it, which is what an address bar
        // at the top of an iPhone does (`viewport-fit=cover` spans the layout
        // viewport across the whole screen and Safari covers it).
        offsetTop: top,
        scale: 1,
        addEventListener: (...args: unknown[]) =>
          (real as unknown as HTMLElement | null)?.addEventListener?.(
            ...(args as Parameters<HTMLElement["addEventListener"]>),
          ),
        removeEventListener: (...args: unknown[]) =>
          (real as unknown as HTMLElement | null)?.removeEventListener?.(
            ...(args as Parameters<HTMLElement["removeEventListener"]>),
          ),
      };
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        get: () => fake,
      });
    },
    { toolbar: height, top },
  );
}

/** Reproduce an iOS home-screen launch that draws under the status bar — an
 * install made while the app still shipped `black-translucent`, whose cached
 * launch config outlives the change: `navigator.standalone` is set, the top
 * safe-area inset is `inset` CSS px (stubbed through `--safe-top`, which is why
 * main.ts reads the inset from there), and the screen is `screenHeight` tall
 * while the window — what every viewport API reports — is the Playwright
 * viewport. WebKit's bug is the case
 * where the window is short of the screen by exactly the inset. */
async function stubStandalone(
  page: import("@playwright/test").Page,
  { inset, screenHeight }: { inset: number; screenHeight: number },
): Promise<void> {
  await page.addInitScript(
    ({ inset, screenHeight }: { inset: number; screenHeight: number }) => {
      Object.defineProperty(navigator, "standalone", {
        configurable: true,
        get: () => true,
      });
      const real = window.screen;
      Object.defineProperty(window, "screen", {
        configurable: true,
        get: () => ({ ...real, width: window.innerWidth, height: screenHeight }),
      });
      // An inline custom property outranks the `env()` one styles.css declares.
      // The document element may not exist this early; retry once parsing has
      // built it, still before the deferred module script runs.
      const apply = (): boolean => {
        document.documentElement?.style.setProperty("--safe-top", `${inset}px`);
        return document.documentElement != null;
      };
      if (!apply()) document.addEventListener("readystatechange", apply);
    },
    { inset, screenHeight },
  );
}

/** Vertical span of the board on screen, from the cell centres the seam
 * reports (a flat board is symmetric, so their midpoint is its centre). */
async function boardBand(
  page: import("@playwright/test").Page,
): Promise<{ top: number; bottom: number; center: number }> {
  return page.evaluate(() => {
    const ys = window
      .__ms!.cells()
      .map((c) => window.__ms!.cellScreenXY(c)?.y)
      .filter((y): y is number => y != null);
    const top = Math.min(...ys);
    const bottom = Math.max(...ys);
    return { top, bottom, center: (top + bottom) / 2 };
  });
}

async function chrome(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const canvas = document.getElementById("board")!.getBoundingClientRect();
    const vv = window.visualViewport;
    return {
      canvasLeft: canvas.left,
      canvasTop: canvas.top,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      uiTop: document.getElementById("ui")!.getBoundingClientRect().top,
      uiHeight: document.getElementById("ui")!.getBoundingClientRect().height,
      // Where the visible viewport sits inside the layout one, and where it
      // ends — the two lines the whole app has to land between.
      visibleTop: vv?.offsetTop ?? 0,
      visibleBottom: (vv?.offsetTop ?? 0) + (vv?.height ?? window.innerHeight),
      // The whole header block the board is framed below: the header row *and*
      // the caption under it naming the board (`App.onResize` reserves both).
      headerBottom: (
        document.querySelector(".board-caption:not([hidden])") ?? document.querySelector(".hud")!
      ).getBoundingClientRect().bottom,
      visibleHeight: window.visualViewport?.height ?? window.innerHeight,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
    };
  });
}

test.describe("viewport layout", () => {
  for (const toolbar of TOOLBARS) {
    test(`a flat board centres in the visible viewport under ${toolbar}px of browser chrome`, async ({
      page,
    }) => {
      await stubToolbar(page, toolbar);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/?mode=square&difficulty=hard&seed=1");
      await expect(page.locator("body[data-ready]")).toBeVisible();

      const c = await chrome(page);
      const { headerBottom, visibleHeight } = c;
      expect(visibleHeight).toBe(c.innerHeight - toolbar);
      // The canvas stops where the browser chrome starts, not at 100vh — and
      // still spans the window edge to edge (a canvas is a replaced element: an
      // auto width would silently fall back to its drawing-buffer size).
      expect(c.canvasHeight).toBeCloseTo(visibleHeight, 0);
      expect(c.canvasLeft).toBe(0);
      expect(c.canvasWidth).toBeCloseTo(c.innerWidth, 0);

      // Equal air above and below: the board is centred between the header and
      // the bottom of what the user can see.
      const band = await boardBand(page);
      expect(band.center).toBeCloseTo((headerBottom + visibleHeight) / 2, 0);
      expect(band.bottom).toBeLessThanOrEqual(visibleHeight);
      expect(band.top).toBeGreaterThanOrEqual(headerBottom);
    });
  }

  test("with no browser chrome the board centres in the whole window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?mode=square&difficulty=hard&seed=1");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const c = await chrome(page);
    expect(c.canvasHeight).toBeCloseTo(c.innerHeight, 0);
    expect(c.canvasWidth).toBeCloseTo(c.innerWidth, 0);
    const band = await boardBand(page);
    expect(band.center).toBeCloseTo((c.headerBottom + c.innerHeight) / 2, 0);
  });

  // A home-screen launch whose cached config still draws under the status bar
  // (`black-translucent`, dropped in index.html but kept by every install made
  // before) is measured by WebKit as if it started below it: every height API
  // comes back short by exactly the top safe-area inset, so the app used to
  // stop that far above the bottom of the screen and WebKit painted the strip
  // below it white — in every theme, since the WebGL canvas is transparent.
  // 62px of an iPhone 16 Pro's 874 (the reported bug).
  test("a standalone launch fills the screen the status bar is measured out of", async ({
    page,
  }) => {
    await stubStandalone(page, { inset: 62, screenHeight: 874 });
    await page.setViewportSize({ width: 402, height: 874 - 62 });
    await page.goto("/?mode=square&difficulty=hard&seed=1");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const c = await chrome(page);
    expect(c.innerHeight).toBe(812); // what WebKit reports, short of the screen
    expect(c.canvasHeight).toBeCloseTo(874, 0); // what the app lays out in
    const band = await boardBand(page);
    expect(band.center).toBeCloseTo((c.headerBottom + 874) / 2, 0);
  });

  // Only that exact signature is corrected. An iPad PWA in Split View is
  // standalone and far shorter than the screen too, and there the window really
  // is all the app has.
  test("a standalone window that is short for another reason is left alone", async ({ page }) => {
    await stubStandalone(page, { inset: 62, screenHeight: 1180 });
    await page.setViewportSize({ width: 402, height: 812 });
    await page.goto("/?mode=square&difficulty=hard&seed=1");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const c = await chrome(page);
    expect(c.canvasHeight).toBeCloseTo(812, 0);
  });

  // Nothing in this app is in flow — the board canvas and the `#ui` column are
  // both fixed layers — so the page has no business scrolling. It used to all
  // the same: `html { height: 100% }` is the *large* viewport on iOS Safari
  // (the toolbars retracted), so with the toolbars out, as they are on the
  // first open, the document stood one toolbar taller than the visible
  // viewport. A flick then dragged every fixed layer up — the menu title off
  // the top of the screen, the app's bottom edge clear of the toolbar with a
  // band of bare white web view under it — and Safari, which re-expands its
  // toolbars at the end of a scroll, left the page sitting there.
  for (const toolbar of TOOLBARS) {
    for (const [where, url] of [
      ["menu", "/"],
      ["game", "/?mode=square&difficulty=hard&seed=1"],
    ] as const) {
      test(`the ${where} has nothing to scroll under ${toolbar}px of browser chrome`, async ({
        page,
      }) => {
        await stubToolbar(page, toolbar);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(url);
        await expect(page.locator("body[data-ready]")).toBeVisible();

        // The document itself, not `scrollHeight`: headless Chromium's layout
        // viewport really is the whole window (the stub only lies about the
        // visual one), and `scrollHeight` never reports less than that. What
        // iOS measures its scroll slack against is the visible viewport, so
        // the invariant is that the root box — and everything in flow inside
        // it — stops there.
        const doc = await page.evaluate(() => ({
          rootHeight: document.documentElement.getBoundingClientRect().height,
          bodyBottom: document.body.getBoundingClientRect().bottom,
          visible: window.visualViewport!.height,
        }));
        expect(doc.rootHeight).toBeCloseTo(doc.visible, 0);
        expect(doc.bodyBottom).toBeLessThanOrEqual(Math.ceil(doc.visible));
      });
    }
  }

  // Every layer is `--app-h` tall or lives inside one that is. Two used to be
  // measured off the window instead: the first-run hint, fixed to the bottom of
  // the layout viewport, sat behind the browser's own toolbar — the one thing a
  // first-time player is meant to read — and the dialog scrim, `inset: 0`,
  // covered ground the player could not see with its dialog centred half a
  // toolbar low.
  test("the first-run hint and the dialogs stay inside the visible viewport", async ({ page }) => {
    const toolbar = TOOLBARS.at(-1)!;
    await stubToolbar(page, toolbar);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();
    await page.locator('.menu-entry[data-mode="square"]').click();

    const hint = page.locator(".board-hint");
    await expect(hint).toBeVisible();
    const seen = await hint.evaluate((el) => ({
      bottom: el.getBoundingClientRect().bottom,
      // …and the pill is not a target: the taps it is telling the player about
      // land on the board underneath it. `#ui > *` makes the chrome tappable,
      // so this only holds if the hint's own rule outranks that id.
      pointerEvents: getComputedStyle(el).pointerEvents,
      visible: window.visualViewport!.height,
    }));
    expect(seen.bottom).toBeLessThanOrEqual(Math.ceil(seen.visible));
    expect(seen.pointerEvents).toBe("none");

    await page.locator('.hud-btn[data-slot="info"]').click();
    const dialog = page.locator('.dialog-backdrop[data-dialog="info"]');
    await expect(dialog).toBeVisible();
    const box = await dialog.evaluate((el) => {
      const card = el.querySelector(".dialog")!.getBoundingClientRect();
      return {
        scrimBottom: el.getBoundingClientRect().bottom,
        cardCenter: (card.top + card.bottom) / 2,
        visible: window.visualViewport!.height,
      };
    });
    expect(box.scrimBottom).toBeCloseTo(box.visible, 0);
    // Centred in what the player can see, not in the window behind the toolbar.
    expect(box.cardCenter).toBeCloseTo(box.visible / 2, 0);
  });

  // The reported iPhone 16 Pro, address bar at the top: 402x874 CSS px of
  // screen, 112 of Safari over the top of it and 78 over the bottom. The app
  // was the right *size* — `visualViewport.height`, 684 — and in the wrong
  // *place*: `viewport-fit=cover` spans the layout viewport across the whole
  // screen and Safari draws its chrome over that, so a layer at `top: 0` began
  // behind the address bar. The menu's title sat under it and the app stopped
  // 112px short of the bottom of the screen, showing a band of bare page.
  const IPHONE = { width: 402, height: 874, top: 112, bottom: 78 };

  test("the app starts where the visible viewport does, not where the layout one does", async ({
    page,
  }) => {
    await stubToolbar(page, IPHONE.bottom, IPHONE.top);
    await page.setViewportSize({ width: IPHONE.width, height: IPHONE.height });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const c = await chrome(page);
    expect(c.visibleTop).toBe(IPHONE.top);
    expect(c.visibleBottom).toBe(IPHONE.height - IPHONE.bottom);
    // Both fixed layers — the canvas and the chrome column — fill exactly the
    // box between the two, top edge included.
    expect(c.canvasTop).toBeCloseTo(c.visibleTop, 0);
    expect(c.canvasTop + c.canvasHeight).toBeCloseTo(c.visibleBottom, 0);
    expect(c.uiTop).toBeCloseTo(c.visibleTop, 0);
    expect(c.uiTop + c.uiHeight).toBeCloseTo(c.visibleBottom, 0);

    // …so the menu reads whole: its title below the address bar, its difficulty
    // row above the toolbar. Scoped to the phone header specifically — the
    // desktop sidebar carries its own (offscreen at this width) `.menu-title`.
    const title = await page
      .locator(".menu-header .menu-title")
      .evaluate((el) => el.getBoundingClientRect().top);
    expect(title).toBeGreaterThanOrEqual(c.visibleTop);
    const rowBottom = await page
      .locator(".menu-difficulty")
      .evaluate((el) => el.getBoundingClientRect().bottom);
    expect(rowBottom).toBeLessThanOrEqual(c.visibleBottom);
  });

  test("a board is framed in the visible viewport when the chrome overlays the top", async ({
    page,
  }) => {
    await stubToolbar(page, IPHONE.bottom, IPHONE.top);
    await page.setViewportSize({ width: IPHONE.width, height: IPHONE.height });
    await page.goto("/?mode=square&difficulty=hard&seed=1");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const c = await chrome(page);
    expect(c.canvasTop).toBeCloseTo(c.visibleTop, 0);
    // The header is on screen, and the board centres between it and the bottom
    // of what the user can see — the top inset the board is framed below is
    // measured down the canvas, so the offset must not count twice.
    expect(c.headerBottom).toBeGreaterThan(c.visibleTop);
    const band = await boardBand(page);
    expect(band.center).toBeCloseTo((c.headerBottom + c.visibleBottom) / 2, 0);
    expect(band.top).toBeGreaterThanOrEqual(c.headerBottom);
    expect(band.bottom).toBeLessThanOrEqual(c.visibleBottom);
  });

  test("the menu keeps its difficulty row above the browser chrome", async ({ page }) => {
    await stubToolbar(page, TOOLBARS.at(-1)!);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();

    const bottom = await page
      .locator(".menu-difficulty")
      .evaluate((el) => el.getBoundingClientRect().bottom);
    const { visibleHeight } = await chrome(page);
    expect(bottom).toBeLessThanOrEqual(visibleHeight);
  });
});

// The 900px breakpoint between the phone column and the two-pane desktop menu
// (styles.css `@media (min-width: 900px), …`, `Menu.wideQuery`). Every other
// menu spec sits at exactly 900x700, i.e. on the desktop side of it; these are
// about the narrow side, and about crossing the line with a page open — a
// rotate on a big phone is enough (a Pro Max is 932pt in landscape and 430 in
// portrait), as is a split view or a dragged window.
test.describe("the desktop menu breakpoint", () => {
  test("a tablet held upright gets the two panes, a phone on its side does not", async ({
    page,
  }) => {
    // An iPad Air in portrait: under 900 wide, but the height of a desktop. It
    // used to get the 520px phone column with a third of the screen empty on
    // either side of it.
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();
    await expect(page.locator(".menu-sidebar")).toBeVisible();
    await expect(page.locator(".menu-pane-title")).toHaveText("Quick start");
    await expect(page.locator(".menu-header")).toBeHidden();

    // Two card columns, not the one the desktop's 276px sidebar would leave.
    await page.locator('.menu-sidebar .menu-entry[data-group="flat"]').click();
    const lefts = await page
      .locator(".menu-card-grid > li")
      .evaluateAll((els) => new Set(els.map((el) => el.getBoundingClientRect().left)).size);
    expect(lefts).toBe(2);
    // The pane's title stays whole beside the narrower sidebar.
    for (const sel of [".menu-sidebar-title", ".menu-pane-title"]) {
      const lines = await page.locator(sel).evaluate((el) => {
        const lh = parseFloat(getComputedStyle(el).lineHeight);
        return Math.round(el.getBoundingClientRect().height / lh);
      });
      expect(lines, sel).toBe(1);
    }

    // A phone on its side is as wide but nowhere near as tall: phone column.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator(".menu-sidebar")).toBeHidden();
    await expect(page.locator(".menu-header .menu-title")).toBeVisible();
  });

  // A phone on its side — every one, a 932-wide Pro Max included, which the
  // width alone would hand the desktop panes and their half-screen cards — gets
  // the phone's navigation laid out as a rail: the title row and the
  // difficulty pills at the left, the list taking the whole height beside them.
  // In the phone column the two of them left 844x390 three and a half rows.
  for (const size of [
    { width: 844, height: 390 },
    { width: 932, height: 430 },
  ]) {
    test(`a phone on its side puts the chrome in a rail (${size.width}x${size.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.goto("/");
      await expect(page.locator("body[data-ready]")).toBeVisible();
      await expect(page.locator(".menu-sidebar")).toBeHidden();
      await expect(page.locator('.menu-entry[data-group="custom"]')).toBeVisible();

      const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
      const title = await box(".menu-header .menu-title");
      const difficulty = await box(".menu-difficulty-block");
      const body = await box(".menu-body");
      // Both in the rail, to the left of the list...
      expect(title.x + title.width).toBeLessThanOrEqual(body.x);
      expect(difficulty.x + difficulty.width).toBeLessThanOrEqual(body.x);
      // ...which runs the full height beside them rather than between them.
      expect(body.y).toBeLessThanOrEqual(title.y);
      expect(body.y + body.height).toBeGreaterThanOrEqual(difficulty.y + difficulty.height);
      // The title is one line in the rail (its line-height is `normal`, so
      // measured against its font size: a second line would double it).
      const ratio = await page
        .locator(".menu-header .menu-title")
        .evaluate(
          (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).fontSize),
        );
      expect(ratio).toBeLessThan(1.8);

      // A board list goes two-up, and a page opens at its top: the All boards row
      // is the last on the home page, and the body used to keep the scroll it
      // was tapped at, opening the next page past its own back row.
      await page.locator(".menu-body").evaluate((el) => (el.scrollTop = el.scrollHeight));
      await page.locator('.menu-entry[data-group="custom"]').click();
      await expect(page.locator(".menu-back")).toHaveText("‹ All boards");
      expect(await page.locator(".menu-body").evaluate((el) => el.scrollTop)).toBe(0);
      const lefts = await page
        .locator(".menu-body > .menu-list > li")
        .evaluateAll((els) => new Set(els.map((el) => el.getBoundingClientRect().left)).size);
      expect(lefts).toBe(2);
    });
  }

  test("narrowing off the desktop lands on the phone's home page", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();
    // The desktop landing page: the sidebar, and Quick start in the pane.
    await expect(page.locator(".menu-sidebar")).toBeVisible();
    await expect(page.locator(".menu-pane-title")).toHaveText("Quick start");

    await page.setViewportSize({ width: 402, height: 874 });

    // Quick start is a page the phone has no way to navigate to and no way out
    // of: the sidebar is `display: none` and the page carries no back row. It
    // used to be left on screen all the same, stranding the player on the four
    // quick-play cards with the whole geometry tree unreachable.
    await expect(page.locator(".menu-sidebar")).toBeHidden();
    await expect(page.locator('.menu-entry[data-group="custom"]')).toBeVisible();
    await expect(page.locator(".menu-pane-header")).toHaveCount(0);
    // ...and the phone's own header and difficulty row are back around it.
    await expect(page.locator(".menu-header .menu-title")).toBeVisible();
    await expect(page.locator(".menu-difficulty .difficulty-btn.active")).toBeVisible();
  });

  test("a board's card shows its level, and follows the difficulty", async ({ page }) => {
    // The card is the board it opens — every cell of the dealt level, one
    // path each — drawn in the background, and redrawn when the pills move:
    // Squares is 9x9 on Easy and 22x22 on Hard (data/presets.json).
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();
    await page.locator('.menu-sidebar .menu-entry[data-group="flat"]').click();
    const cells = page.locator(
      '.menu-board-card[data-mode="square"] .menu-board-card-preview path',
    );
    await page.locator('.difficulty-btn[data-key="easy"]').click();
    await expect(cells).toHaveCount(81);
    await page.locator('.difficulty-btn[data-key="hard"]').click();
    await expect(cells).toHaveCount(484);
    // A family's card is a level too: the board its icon is drawn from, the
    // Uniform family's rhombitrihexagonal, drawn whole rather than as the
    // tiling's wallpaper.
    const uniform = page.locator(
      '.menu-board-card[data-submenu="uniform"] .menu-board-card-preview',
    );
    await expect(uniform).toHaveAttribute("data-preview-mode", "rhombitrihex");
    await expect(uniform).not.toHaveClass(/is-tiled/);
  });

  test("a pane page keeps its header while the cards scroll", async ({ page }) => {
    // Short enough that the Flat page's card grid overflows several rows.
    await page.setViewportSize({ width: 1000, height: 560 });
    await page.goto("/");
    await expect(page.locator("body[data-ready]")).toBeVisible();
    await page.locator('.menu-sidebar .menu-entry[data-group="flat"]').click();
    await expect(page.locator(".menu-pane-title")).toHaveText("Flat");

    const grid = page.locator(".menu-body > .menu-list");
    const scrolled = await grid.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
    });
    // The grid is what scrolls — the pane itself has nothing to give.
    expect(scrolled.max).toBeGreaterThan(0);
    expect(scrolled.top).toBe(scrolled.max);
    expect(await page.locator(".menu-body").evaluate((el) => el.scrollTop)).toBe(0);

    // So the page's own chrome — its title, its breadcrumb and the difficulty
    // pills — is still whole on screen at the bottom of the catalogue. The
    // title used to be clipped off the top of the pane on the first scroll.
    for (const sel of [".menu-pane-title", ".menu-pane-hint", ".difficulty-btn.active"]) {
      const box = (await page.locator(sel).boundingBox())!;
      expect(box.y, sel).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, sel).toBeLessThanOrEqual(560);
    }
  });
});
