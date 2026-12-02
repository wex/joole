import { expect, test } from '@playwright/test';

type Joole = {
  joole: {
    project(): string;
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

test('Ctrl+V over a 2D view pastes a copied entity subtree (T6.6d)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Place a light entity, select and copy it.
  await page.keyboard.press('e');
  const r = await page.evaluate(() => {
    const rect = (window as unknown as Joole).joole.viewRects().top!;
    const cv = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: cv.left + rect.x, y: cv.top + rect.y, width: rect.width, height: rect.height };
  });
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await page.keyboard.press('s');
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  const before = await page.evaluate(
    () => (window as unknown as Joole).joole.project().split('classname').length,
  );
  await page.keyboard.press('Control+c');

  // Ctrl+V with the pointer over the view must not throw — the paste centres there.
  await page.mouse.move(r.x + r.width / 4, r.y + r.height / 4);
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(400);
  expect(errors, errors.join('; ')).toEqual([]);
  const after = await page.evaluate(
    () => (window as unknown as Joole).joole.project().split('classname').length,
  );
  expect(after).toBeGreaterThan(before);
});
