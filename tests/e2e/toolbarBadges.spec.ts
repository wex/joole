import { expect, test } from '@playwright/test';

test('tool buttons show their hotkey badges (T3.8)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect(page.locator('[data-testid=hotkey-select]')).toHaveText('S');
  await expect(page.locator('[data-testid=hotkey-brush]')).toHaveText('B');
  await expect(page.locator('[data-testid=hotkey-rotate]')).toHaveText('R');
  await expect(page.locator('[data-testid=hotkey-scale]')).toHaveText('X');
  await expect(page.locator('[data-testid=hotkey-clip]')).toHaveText('C');
});
