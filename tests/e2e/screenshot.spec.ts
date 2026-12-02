import { expect, test } from '@playwright/test';

// T6.11: a view screenshot is the GL content of one view as a PNG, saved
// through the binary save path as <map>-<view>-<timestamp>.png.

test('the view title screenshot button downloads a png of the view (T6.11)', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.evaluate(() =>
    (window as never as { joole: { whenIdle(): Promise<void> } }).joole.whenIdle(),
  );

  const download = page.waitForEvent('download', { timeout: 15000 });
  await page.locator('[data-testid=screenshot-top]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(
    /^untitled-top-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.png$/,
  );
  const path = await file.path();
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(path!);
  // The PNG magic bytes.
  expect([...bytes.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  expect(bytes.length).toBeGreaterThan(500);
});

test('the screenshot-view command is in the view menu (T6.11)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Screenshot View' })).toBeVisible();
  await page.keyboard.press('Escape');
});
