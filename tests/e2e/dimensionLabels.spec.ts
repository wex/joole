import { expect, test, type Page } from '@playwright/test';

// T6.12: with the toggle on, the selection's extents show in the 2D
// views while no drag is measuring; a drag's own measure box wins.

type Vec3 = [number, number, number];

async function worldScreen(page: Page, view: 'top', point: Vec3) {
  return page.evaluate(
    ({ view, point }) => {
      const joole = (
        window as unknown as {
          joole: {
            camera(view: string): { axis: string; center: Vec3; zoom: number };
            viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
          };
        }
      ).joole;
      const camera = joole.camera(view);
      const rect = joole.viewRects()[view]!;
      const canvas = document.querySelector('canvas')!.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      return {
        x:
          canvas.left +
          rect.x +
          (point[0]! - camera.center[0]!) * (camera.zoom / ratio) +
          rect.width / 2,
        y:
          canvas.top +
          rect.y -
          (point[1]! - camera.center[1]!) * (camera.zoom / ratio) +
          rect.height / 2,
      };
    },
    { view, point },
  );
}

test('the selection shows dimension labels when the toggle is on (T6.12)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // No selection, toggle on: no overlay.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Dimension Labels' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid=measure-overlay]')).toHaveCount(0);

  // Draw a 128 × 64 brush in the top view; the new brush stays selected.
  await page.keyboard.press('b');
  const a = await worldScreen(page, 'top', [-64, -32, 0]);
  const b = await worldScreen(page, 'top', [64, 32, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  // The overlay labels the extents: 128 wide, 64 tall in the top view.
  const overlay = page.locator('[data-testid=measure-overlay]');
  await expect(overlay).toBeVisible();
  await expect(overlay.getByText('128').first()).toBeVisible();
  await expect(overlay.getByText('64').first()).toBeVisible();

  // Deleting the selected brush empties the selection and hides the overlay.
  await page.keyboard.press('Delete');
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { joole: { selection(): string[] } }).joole.selection().length,
      ),
    )
    .toBe(0);
  await expect(page.locator('[data-testid=measure-overlay]')).toHaveCount(0);

  // Turn the toggle back off for the next run.
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Dimension Labels' }).click();
  await page.keyboard.press('Escape');
});
