import { expect, test, type Page } from '@playwright/test';

// T6.10: Lock 2D Views shares centre and zoom across the 2D views, and
// Lock 3D View repositions the 3D camera onto the shared focus.

type Vec3 = [number, number, number];

async function camera(page: Page, view: string) {
  return page.evaluate((v) => {
    const joole = (
      window as unknown as {
        joole: {
          camera(view: string): {
            kind: string;
            center?: Vec3;
            zoom?: number;
            position?: Vec3;
            yaw?: number;
            pitch?: number;
          };
        };
      }
    ).joole;
    return joole.camera(v);
  }, view);
}

async function viewCenter(page: Page, view: string) {
  return page.evaluate((v) => {
    const joole = (
      window as unknown as {
        joole: {
          viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
        };
      }
    ).joole;
    const rect = joole.viewRects()[v]!;
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    return { x: canvas.left + rect.x + rect.width / 2, y: canvas.top + rect.y + rect.height / 2 };
  }, view);
}

test('lock 2d views shares centre and zoom across the 2d views (T6.10)', async ({ page }) => {
  await page.goto('/');
  // The first test in a cold worker pays the vite transform cost.
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible({ timeout: 20000 });

  // Baseline: unlocked, a wheel-zoom over the top view leaves the others alone.
  const top = await viewCenter(page, 'top');
  const frontBefore = await camera(page, 'front');
  await page.mouse.move(top.x, top.y);
  await page.mouse.wheel(0, -240);
  await expect
    .poll(async () => (await camera(page, 'top')).zoom)
    .not.toBe((await camera(page, 'front')).zoom);
  const frontAfter = await camera(page, 'front');
  expect(frontAfter.zoom).toBe(frontBefore.zoom);

  // Turn on Lock 2D Views from the View menu.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Lock 2D Views' }).click();
  await page.keyboard.press('Escape');

  // A wheel-zoom over the top view now propagates zoom to front and side.
  await page.mouse.move(top.x, top.y);
  await page.mouse.wheel(0, -240);
  await expect
    .poll(async () => {
      const t = (await camera(page, 'top')).zoom;
      const f = (await camera(page, 'front')).zoom;
      const s = (await camera(page, 'side')).zoom;
      return t === f && f === s;
    })
    .toBe(true);

  // The centres match exactly — one shared point, depth included.
  const centres = await Promise.all([
    camera(page, 'top'),
    camera(page, 'front'),
    camera(page, 'side'),
  ]);
  expect(centres[0]!.center).toEqual(centres[1]!.center);
  expect(centres[1]!.center).toEqual(centres[2]!.center);

  // The lock persists across a reload.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('menuitemcheckbox', { name: 'Lock 2D Views' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  // Turn it back off for the next test run.
  await page.getByRole('menuitemcheckbox', { name: 'Lock 2D Views' }).click();
  await page.keyboard.press('Escape');
});

test('lock 3d view repositions the 3d camera onto the focus keeping orientation (T6.10)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  const cam3dBefore = await camera(page, '3d');
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Lock 3D View' }).click();
  await page.keyboard.press('Escape');

  // Zoom a 2D view: the focus stays the shared centre, and the 3D camera is
  // repositioned to look at it with unchanged yaw and pitch.
  const top = await viewCenter(page, 'top');
  await page.mouse.move(top.x, top.y);
  await page.mouse.wheel(0, -240);
  await expect
    .poll(async () => {
      const cam = await camera(page, '3d');
      return cam.position?.join(',') !== cam3dBefore.position?.join(',');
    })
    .toBe(true);
  const cam3d = await camera(page, '3d');
  expect(cam3d.yaw).toBeCloseTo(cam3dBefore.yaw!, 5);
  expect(cam3d.pitch).toBeCloseTo(cam3dBefore.pitch!, 5);

  // Reset the lock.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Lock 3D View' }).click();
  await page.keyboard.press('Escape');
});
