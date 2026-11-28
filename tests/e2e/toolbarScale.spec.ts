import { expect, test } from '@playwright/test';

test('the toolbar size setting scales the whole toolbar (T3.9)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // The zoom factor lands on the toolbar root element; CSS scales every
  // control, icon and badge inside it.
  const zoom = async () =>
    page.evaluate(() => {
      const el = document
        .querySelector('[data-testid=hotkey-select]')!
        .closest('div[class*=toolbar]') as HTMLElement;
      return el.style.zoom;
    });
  expect(await zoom()).toBe('1');

  // Open Settings with Ctrl+, and drag the toolbar-size slider to 2×.
  await page.keyboard.press('Control+,');
  const slider = page.locator('[data-testid=toolbar-scale-slider]');
  await expect(slider).toBeVisible();
  await slider.fill('2');
  await expect.poll(zoom).toBe('2');

  // The setting persists across reloads.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect.poll(zoom).toBe('2');
});
