import { expect, test } from '@playwright/test';

type Joole = {
  joole: {
    measurePoints(): readonly (readonly number[])[] | null;
    selection(): string[];
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

test('the measure tool has a toolbar button, hint and usable clear (T6.6g)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // The toolbar button exists and presses down when the tool activates.
  await expect(page.locator('button[aria-label^=Measure]')).toBeVisible();
  await page.locator('[data-testid=menu-button-tools]').click();
  await page.locator('[data-testid=menu-tool-measure]').click();
  await expect(page.locator('[data-testid=tool-hint]')).toBeVisible();

  // Measure a distance by dragging in the top view.
  const r = await page.evaluate(() => {
    const rect = (window as unknown as Joole).joole.viewRects().top!;
    const cv = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: cv.left + rect.x, y: cv.top + rect.y };
  });
  await page.mouse.click(r.x + 60, r.y + 60);
  await page.mouse.click(r.x + 160, r.y + 60);
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Joole).joole.measurePoints() !== null))
    .toBe(true);

  // Clear Measurement works with nothing selected.
  expect(await page.evaluate(() => (window as unknown as Joole).joole.selection().length)).toBe(0);
  await page.locator('[data-testid=menu-button-edit]').click();
  const item = page.locator('[data-testid=menu-clear-measure]');
  await expect(item).toBeEnabled();
  await item.click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Joole).joole.measurePoints() === null))
    .toBe(true);
});
