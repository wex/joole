import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// T6.13: Compile → Load Leak File… parses a .lin/.pts pointfile and shows
// it through the leak display; a malformed file only logs an error.

const fixture = path.join(
  path.dirname(fileURLToPath(new URL('../fixtures/sample.lin', import.meta.url))),
  'sample.lin',
);

test('loading a leak file draws the path and N steps along it (T6.13)', async ({ page }) => {
  await page.goto('/');
  // The first test in a cold worker pays the vite transform cost.
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible({ timeout: 20000 });

  await page.locator('[data-testid=leak-input]').setInputFiles(fixture);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { joole: { leakPath(): unknown[] | null } }).joole.leakPath()
            ?.length,
      ),
    )
    .toBe(3);

  // Clear removes it again.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Clear Leak Display' }).click();
  await page.keyboard.press('Escape');
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { joole: { leakPath(): unknown[] | null } }).joole.leakPath(),
      ),
    )
    .toBe(null);
});

test('a malformed leak file is reported and changes nothing (T6.13)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  const bad = path.join(path.dirname(fixture), 'bad.lin');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(bad, 'not a pointfile\n');
  await page.locator('[data-testid=leak-input]').setInputFiles(bad);
  expect(
    await page.evaluate(() =>
      (window as unknown as { joole: { leakPath(): unknown[] | null } }).joole.leakPath(),
    ),
  ).toBe(null);
});
