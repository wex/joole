import { expect, test } from '@playwright/test';
import { MENUS } from '../../src/app/menuLayout';

test('every menu fits a 720 px window and its last item is clickable (T6.6b)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  for (const menu of MENUS) {
    await page.locator(`[data-testid=menu-button-${menu.id}]`).click();
    const list = page.locator('[role=menu]');
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect(box, `${menu.id} menu must fit the window`).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(720);
    // The last item of the last group — previously off the bottom for Tools.
    // It becomes visible by scrolling the menu with the wheel.
    const lastId = menu.groups.at(-1)!.at(-1)!;
    const item = page.locator(`[data-testid=menu-${lastId}]`);
    const centre = { x: box!.x + box!.width / 2, y: Math.min(box!.y + 100, 700) };
    await page.mouse.move(centre.x, centre.y);
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 200);
    await page.waitForTimeout(150);
    const itemBox = await item.boundingBox();
    expect(itemBox!.y + itemBox!.height).toBeLessThanOrEqual(720);
    // Scrolling must not have closed the menu.
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
  }
});
