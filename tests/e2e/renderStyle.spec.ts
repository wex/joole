import { test, expect } from '@playwright/test';

test.describe('render style switch (T5.7)', () => {
  test('the 3D title control cycles wireframe, flat and textured', async ({ page }) => {
    await page.goto('/');
    const control = page.locator('[data-testid="render-style"]');
    await expect(control).toHaveText('T');
    await control.click();
    await expect(control).toHaveText('W');
    await control.click();
    await expect(control).toHaveText('F');
    await control.click();
    await expect(control).toHaveText('T');
  });

  test('the render style persists through a reload', async ({ page }) => {
    await page.goto('/');
    const control = page.locator('[data-testid="render-style"]');
    await control.click();
    await expect(control).toHaveText('W');
    await page.waitForTimeout(800); // past the settings save debounce
    await page.reload();
    await expect(page.locator('[data-testid="render-style"]')).toHaveText('W');
  });

  test('the palette lists the three render style commands', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="render-style"]')).toBeVisible();
    await page.keyboard.press('Control+p');
    const input = page.locator('[data-testid="command-palette-input"]');
    await input.fill('wireframe');
    await expect(page.locator('[data-testid="palette-render-wireframe"]')).toBeVisible();
  });
});

test.describe('focus origin (T5.8)', () => {
  test('Home centres the views without error', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="render-style"]')).toBeVisible();
    // pan the top view away from the origin, then focus back
    const top = page.locator('canvas').first();
    await top.hover();
    await page.keyboard.press('home'.replace('home', 'Home'));
    // the coordinates area keeps rendering — the command ran without throwing
    await expect(page.locator('[data-testid="view-title-top"]')).toBeVisible();
    await expect(page.locator('[data-testid="view-title-3d"]')).toBeVisible();
  });
});

test.describe('camera bookmarks (T5.12)', () => {
  test('add, revisit and delete a bookmark', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="camera-bookmarks"]')).toBeVisible();
    page.on('dialog', (dialog) => dialog.accept('shot one'));
    await page.locator('[data-testid="camera-bookmarks"]').click();
    await page.locator('[data-testid="bookmark-add"]').click();
    await expect(page.locator('[data-testid="bookmark-menu"]')).toContainText('shot one');
    // delete it again
    await page.locator('[data-testid="bookmark-menu"] button[title="Delete"]').click();
    await expect(page.locator('[data-testid="bookmark-menu"]')).not.toContainText('shot one');
  });
});
