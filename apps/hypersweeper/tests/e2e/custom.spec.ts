import { expect, test } from "@playwright/test";
import type { MsHook } from "../../src/testHook";

// Custom boards: the difficulty row's fourth pill, the window it puts in front
// of a board, and what a win on one leaves alone.

type Win = Window & { __ms: MsHook };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("ms:settings")) {
      localStorage.setItem(
        "ms:settings",
        JSON.stringify({ version: 5, seenHint: true, animations: false, difficulty: "easy" }),
      );
    }
  });
});

const ready = "window.__ms && window.__ms.ready()";

test("a board opens with the size and mines chosen, and remembers them", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(ready);
  await page.locator('.difficulty-btn[data-key="custom"]').click();
  await page.locator('.menu-body [data-mode="square"]').first().click();

  const dialog = page.locator('[data-dialog="custom"]');
  await expect(dialog).toContainText("81 tiles");
  await expect(dialog).toContainText("standard Easy board");
  await dialog.locator('[data-custom="width"]').fill("20");
  await dialog.locator('[data-custom="height"]').fill("12");
  await expect(dialog).toContainText("12 · 240 tiles");
  await dialog.locator('[data-custom="mines"]').fill("60");
  await dialog.locator('[data-step="mines1"]').click();
  await expect(dialog).toContainText("61 · 25%");
  await dialog.locator('[data-action="play"]').click();

  await expect(dialog).toHaveCount(0);
  const state = () => page.evaluate(() => (window as unknown as Win).__ms.state());
  expect(await state()).toMatchObject({ difficulty: "medium", cellCount: 240, minesRemaining: 61 });
  expect(page.url()).toContain("difficulty=medium");
  expect(page.url()).toContain("size=20x12");
  expect(page.url()).toContain("mines=61");

  // The smiley re-deals the same setup, and a reload reopens the link's board.
  await page.locator(".hud-smiley").click();
  expect((await state()).minesRemaining).toBe(61);
  await page.reload();
  await page.waitForFunction(ready);
  expect((await state()).minesRemaining).toBe(61);

  await page.goto("/");
  await page.waitForFunction(ready);
  await expect(page.locator(".difficulty-btn.active")).toHaveAttribute("data-key", "custom");
  await page.locator('.menu-body [data-mode="square"]').first().click();
  await expect(dialog).toContainText("61 · 25%");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("a tiling's size steps through the ones measured for it", async ({ page }) => {
  await page.goto("/?mode=basketweave&difficulty=easy&size=338&mines=50");
  await page.waitForFunction(ready);
  const state = () => page.evaluate(() => (window as unknown as Win).__ms.state());
  expect(await state()).toMatchObject({ cellCount: 338, minesRemaining: 50, difficulty: "hard" });

  // The smiley keeps the size too.
  await page.locator(".hud-smiley").click();
  expect((await state()).cellCount).toBe(338);
});

test("a custom win files no time and unlocks nothing", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(ready);
  const win = (mineCount?: number) =>
    page.evaluate((mineCount) => {
      const ms = (window as unknown as Win).__ms;
      ms.startBoard("square", "easy", { seed: 3, ...(mineCount ? { mineCount } : {}) });
      // One mine: opening every other cell in turn wins or loses, so try deals
      // until one is won.
      for (let seed = 1; seed < 50 && ms.state().status !== "won"; seed++) {
        ms.startBoard("square", "easy", { seed, ...(mineCount ? { mineCount } : {}) });
        ms.reveal(ms.cells()[0]!);
      }
      return {
        status: ms.state().status,
        times: ms.bestTimes("square", "easy").length,
        unlocked: ms.achievements().filter((a) => a.unlockedAt !== null).length,
      };
    }, mineCount);
  expect(await win(1)).toEqual({ status: "won", times: 0, unlocked: 0 });
  await expect(page.locator('[data-dialog="score"]')).toHaveCount(0);
});

test("a mine count the board cannot take opens the preset", async ({ page }) => {
  await page.goto("/?mode=square&difficulty=easy&mines=80");
  await page.waitForFunction(ready);
  const state = await page.evaluate(() => (window as unknown as Win).__ms.state());
  expect(state.minesRemaining).toBe(10);
  expect(page.url()).not.toContain("mines=");
});
