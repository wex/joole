import { expect, test, type Page } from '@playwright/test';

type Vec3 = [number, number, number];

async function worldScreen(page: Page, point: Vec3) {
  return page.evaluate(
    ({ point }) => {
      const joole = (
        window as unknown as {
          joole: {
            camera(view: string): { axis: 'xy' | 'xz' | 'yz'; center: Vec3; zoom: number };
            viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
          };
        }
      ).joole;
      const camera = joole.camera('top');
      const rect = joole.viewRects().top!;
      const canvas = document.querySelector('canvas')!.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      return {
        x:
          canvas.left +
          rect.x +
          (point[0] - camera.center[0]) * (camera.zoom / ratio) +
          rect.width / 2,
        y:
          canvas.top +
          rect.y -
          (point[1] - camera.center[1]) * (camera.zoom / ratio) +
          rect.height / 2,
      };
    },
    { point },
  );
}

async function paintBrush(page: Page) {
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

test('the texture preview is small, togglable and the toggle persists (T35.4)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await paintBrush(page);

  // Visible by default and small: fixed 64 CSS px instead of full panel width.
  const preview = page.locator('[data-testid=object-preview]');
  await expect(preview).toBeVisible();
  const box = await preview.boundingBox();
  expect(box!.width).toBeCloseTo(64, 0);
  expect(box!.height).toBeCloseTo(64, 0);

  // The toggle hides it.
  await page.locator('[data-testid=texture-preview-toggle]').click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('[data-testid=texture-preview-toggle]')).toContainText('Show preview');

  // The hidden state survives a reload: even with a fresh selection the
  // preview stays hidden. (The reload starts an empty document, so a brush
  // is needed before the preview could show at all.)
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect(page.locator('[data-testid=texture-preview-toggle]')).toContainText('Show preview');
  await paintBrush(page);
  await expect(page.locator('[data-testid=object-preview]')).toHaveCount(0);

  // Toggling again brings it back.
  await page.locator('[data-testid=texture-preview-toggle]').click();
  await expect(page.locator('[data-testid=object-preview]')).toBeVisible();
});
