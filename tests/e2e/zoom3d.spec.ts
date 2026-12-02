import { expect, test } from '@playwright/test';

type Joole = {
  joole: {
    camera(name: string): {
      center: [number, number, number];
      zoom: number;
      position?: [number, number, number];
    };
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

test('View → Zoom In moves the 3D camera forward (T6.6f)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  // Hover the 3D view so it is the zoom target.
  const r = await page.evaluate(() => {
    const rect = (window as unknown as Joole).joole.viewRects()['3d']!;
    const cv = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: cv.left + rect.x + rect.width / 2, y: cv.top + rect.y + rect.height / 2 };
  });
  await page.mouse.move(r.x, r.y);
  const before = await page.evaluate(
    () => (window as unknown as Joole).joole.camera('3d').position,
  );
  await page.locator('[data-testid=menu-button-view]').click();
  await page.locator('[data-testid=menu-zoom-in]').click();
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => (window as unknown as Joole).joole.camera('3d').position);
  expect(after).not.toEqual(before);
});
