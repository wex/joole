import { expect, test } from '@playwright/test';

test('the Lit style is selectable from the View menu and the title cycles to it (T6.20)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.locator('[data-testid=menu-render-lit]').click();
  await expect(page.locator('[data-testid=render-style]').first()).toContainText('L');

  // Cycling the title control goes wireframe → flat → textured → lit → wireframe.
  await page.locator('[data-testid=render-style]').first().click();
  await expect(page.locator('[data-testid=render-style]').first()).toContainText('W');
  expect(errors).toEqual([]);
});
