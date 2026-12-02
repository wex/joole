import { expect, test } from '@playwright/test';
test('tablist', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  console.log('TABS', (await page.locator('[role=tablist]').ariaSnapshot({ timeout: 3000 }).catch((e) => 'none ' + e.message.slice(0, 80))).replace(/\n/g, ' '));
  console.log('collapsed?', await page.evaluate(() => document.querySelectorAll('[data-testid]').length));
});
