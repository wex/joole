import { expect, test, type Page } from '@playwright/test';

type Joole = {
  joole: {
    camera(name: string): { center: [number, number, number]; zoom: number };
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

async function drawBrush(page: Page) {
  await page.keyboard.press('b');
  const r = await page.evaluate(() => {
    const rect = (window as unknown as Joole).joole.viewRects().top!;
    const cv = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: cv.left + rect.x, y: cv.top + rect.y };
  });
  await page.mouse.move(r.x + 40, r.y + 40);
  await page.mouse.down();
  await page.mouse.move(r.x + 90, r.y + 90, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
}

test('View → Frame Selection frames the selection in the active view (T6.6c)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await drawBrush(page);
  const before = await page.evaluate(() => (window as unknown as Joole).joole.camera('top').zoom);
  await page.locator('[data-testid=menu-button-view]').click();
  await page.locator('[data-testid=menu-frame-selection]').click();
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => (window as unknown as Joole).joole.camera('top').zoom);
  expect(after).not.toBe(before);
});

test('the palette Frame Selection frames a selected group too (T16.2, T6.6c)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await drawBrush(page);
  await page.keyboard.press('Control+g');
  const before = await page.evaluate(() => (window as unknown as Joole).joole.camera('top').zoom);
  await page.keyboard.press('Control+p');
  await page.locator('[data-testid=command-palette-input]').fill('Frame Selection');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => (window as unknown as Joole).joole.camera('top').zoom);
  expect(after).not.toBe(before);
});
