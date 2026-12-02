import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

type Joole = {
  joole: {
    camera(name: string): { center: [number, number, number]; zoom: number };
    selection(): string[];
    texture(name?: string): string;
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
};

const fixtures = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));

async function worldScreen(page: Page, point: [number, number, number]) {
  return page.evaluate((p) => {
    const joole = (window as unknown as Joole).joole;
    const c = joole.camera('top');
    const r = joole.viewRects().top!;
    const cv = document.querySelector('canvas')!.getBoundingClientRect();
    return {
      x: cv.left + r.x + (p[0] - c.center[0]) * c.zoom + r.width / 2,
      y: cv.top + r.y - (p[1] - c.center[1]) * c.zoom + r.height / 2,
    };
  }, point);
}

test('the Problems tab lists problems and clicking one selects and frames it (T6.6a)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page
    .locator('[data-testid=game-directory-input]')
    .setInputFiles(path.join(fixtures, 'game-browser'));
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();

  // The tab renders next to the others — this is the regression the fix covers.
  await page.getByRole('tab', { name: 'Problems', exact: true }).click();
  await expect(page.locator('[data-testid=problems-panel]')).toBeVisible();
  // An empty map has no player start.
  await expect(page.locator('[data-testid=problems-panel]')).toContainText('info_player_start');

  // Draw a brush and give it a texture the game data does not have.
  await page.getByRole('tab', { name: 'Tree', exact: true }).click();
  await page.evaluate(() => (window as unknown as Joole).joole.texture('e1u1/nope_missing'));
  await page.keyboard.press('b');
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Control+a');
  await page.locator('[data-testid=menu-button-texture]').click();
  await page.locator('[data-testid=menu-apply-texture]').click();

  await page.getByRole('tab', { name: 'Problems', exact: true }).click();
  const missing = page.locator('[data-testid=problems-panel] div', {
    hasText: 'nope_missing',
  });
  await expect(missing.first()).toBeVisible();

  // Clicking the problem selects the brush and centres the 2D cameras on it.
  await page.keyboard.press('Escape');
  const cameraBefore = await page.evaluate(() =>
    JSON.stringify((window as unknown as Joole).joole.camera('top')),
  );
  await missing.first().click();
  expect(await page.evaluate(() => (window as unknown as Joole).joole.selection().length)).toBe(1);
  const cameraAfter = await page.evaluate(() =>
    JSON.stringify((window as unknown as Joole).joole.camera('top')),
  );
  expect(cameraAfter).not.toBe(cameraBefore);
});
