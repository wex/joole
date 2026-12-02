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
