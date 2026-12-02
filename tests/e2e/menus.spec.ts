import { expect, test } from '@playwright/test';

// T6.4: every menu renders from the command registry, and one item per menu
// runs its command.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
});

test('all six menus open with their groups and commands', async ({ page }) => {
  for (const menu of ['File', 'Edit', 'Select', 'Tools', 'Texture', 'View']) {
    await page.getByRole('button', { name: menu, exact: true }).click();
    const list = page.locator('ul[role=menu]');
    await expect(list).toBeVisible();
    expect(await list.locator('button').count()).toBeGreaterThan(3);
    await page.keyboard.press('Escape');
  }
  // Disabled commands are marked, not missing: with an empty document the
  // selection-dependent items of the Edit menu are disabled.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Undo' })).toBeDisabled();
  await expect(page.getByRole('menuitem', { name: 'Cut' })).toBeDisabled();
  await page.keyboard.press('Escape');
});

test('Select → Select All selects the brushes of the document', async ({ page }) => {
  await page.keyboard.press('b');
  const topLeft = await page.evaluate(() => {
    const joole = (
      window as unknown as {
        joole: {
          camera(view: string): { center: number[]; zoom: number };
          viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
        };
      }
    ).joole;
    const camera = joole.camera('top');
    const rect = joole.viewRects().top!;
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const project = (x: number, y: number) => ({
      x: canvas.left + rect.x + (x - camera.center[0]!) * (camera.zoom / ratio) + rect.width / 2,
      y: canvas.top + rect.y - (y - camera.center[1]!) * (camera.zoom / ratio) + rect.height / 2,
    });
    return { a: project(-64, -64), b: project(64, 64) };
  });
  await page.mouse.move(topLeft.a.x, topLeft.a.y);
  await page.mouse.down();
  await page.mouse.move(topLeft.b.x, topLeft.b.y);
  await page.mouse.up();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Select All' }).click();
  const count = await page.evaluate(
    () => (window as unknown as { joole: { selection(): string[] } }).joole.selection().length,
  );
  expect(count).toBeGreaterThan(0);
});

test('View menu zooms the view and toggle items render as checkboxes', async ({ page }) => {
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: /Portal Viewer/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Zoom In' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Zoom In' }).click();
  await expect(page.locator('ul[role=menu]')).toHaveCount(0);
});

test('Tools menu lists the tools and the generators', async ({ page }) => {
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Select Tool' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'CSG Subtract' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Generate Arch…' })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('File → Settings opens the settings dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'File', exact: true }).click();
  await page.getByRole('menuitem', { name: /Settings/ }).click();
  await expect(page.locator('[role=dialog]')).toBeVisible();
  await page.keyboard.press('Escape');
});

test('select and view menus list the T6.5 commands', async ({ page }) => {
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: /Select by Classname/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Snap to Grid' })).toBeVisible();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Show Entities' })).toBeVisible();
});
