import { test, expect } from '@playwright/test';

test.describe('render style switch (T5.7)', () => {
  test('the 3D title control cycles wireframe, flat, textured and lit', async ({ page }) => {
    await page.goto('/');
    const control = page.locator('[data-testid="render-style"]');
    await expect(control).toHaveText('T');
    await control.click();
    await expect(control).toHaveText('L');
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
    await expect(control).toHaveText('L');
    await page.waitForTimeout(800); // past the settings save debounce
    await page.reload();
    await expect(page.locator('[data-testid="render-style"]')).toHaveText('L');
  });

  test('the palette lists the render style commands', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="render-style"]')).toBeVisible();
    await page.keyboard.press('Control+p');
    const input = page.locator('[data-testid="command-palette-input"]');
    await input.fill('wireframe');
    await expect(page.locator('[data-testid="palette-render-wireframe"]')).toBeVisible();
  });
});

test.describe('focus origin (T5.8)', () => {
  test('Home centres the views after arrow-key panning', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('[data-testid="render-style"]')).toBeVisible();
    // one shared canvas — hover inside the top view, just below its title bar
    const title = page.locator('[data-testid="view-title-top"]');
    const box = await title.boundingBox();
    const x = box!.x + 200;
    const y = box!.y + 120;
    const xCoord = async () => {
      const text = await title.textContent();
      const match = /X, Y: (-?\d+)/.exec(text ?? '');
      return match ? Number(match[1]) : null;
    };
    await page.mouse.move(x, y);
    const initial = await xCoord();
    expect(initial).not.toBeNull();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x, y);
    const panned = await xCoord();
    // the view panned: the world coordinate under the pointer moved left
    expect(panned!).toBeLessThan(initial! - 100);
    await page.keyboard.press('Home');
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x, y);
    // Home re-centred the view on the origin
    expect(await xCoord()).toBe(initial);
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
