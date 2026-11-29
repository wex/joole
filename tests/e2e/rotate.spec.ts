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

function brushPointBounds(page: Page): Promise<{ x: number[]; y: number[] }> {
  return page.evaluate(() => {
    const project = JSON.parse(
      (window as unknown as { joole: { project(): string } }).joole.project(),
    ) as {
      document: {
        nodes: { kind: string; faces?: { points?: number[][] }[] }[];
      };
    };
    const brush = project.document.nodes.find((node) => node.kind === 'brush')!;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const face of brush.faces ?? []) {
      for (const point of face.points ?? []) {
        xs.push(point[0]!);
        ys.push(point[1]!);
      }
    }
    return {
      x: [Math.min(...xs), Math.max(...xs)],
      y: [Math.min(...ys), Math.max(...ys)],
    };
  });
}

test('the rotate tool rotates a brush in snapped steps and undo restores it (T3.3)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Paint a 128x64 brush in the top view.
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [128, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  const before = await brushPointBounds(page);
  expect(before.x[1]! - before.x[0]!).toBeCloseTo(128, 0);
  expect(before.y[1]! - before.y[0]!).toBeCloseTo(64, 0);
  const originalText = await page.evaluate(() =>
    (window as unknown as { joole: { project(): string } }).joole.project(),
  );

  // Activate the rotate tool with the R hotkey.
  await page.keyboard.press('r');
  await expect(page.getByRole('button', { name: 'Rotate (R)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Drag from angle 0 to angle 90 around the selection centre (64, 32):
  // the rotation snaps to exactly 90 degrees.
  const start = await worldScreen(page, [96, 32, 0]);
  const end = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();

  const after = await brushPointBounds(page);
  // Rotated 90 degrees about the centre: x extent 64 (32..96), y extent 128
  // (-32..96).
  expect(after.x[1]! - after.x[0]!).toBeCloseTo(64, 0);
  expect(after.y[1]! - after.y[0]!).toBeCloseTo(128, 0);
  expect(after.x[0]!).toBeCloseTo(32, 0);
  expect(after.x[1]!).toBeCloseTo(96, 0);
  expect(after.y[0]!).toBeCloseTo(-32, 0);
  expect(after.y[1]!).toBeCloseTo(96, 0);

  // The centre did not move: rotation is around the selection centre.
  expect((after.x[0]! + after.x[1]!) / 2).toBeCloseTo(64, 0);
  expect((after.y[0]! + after.y[1]!) / 2).toBeCloseTo(32, 0);

  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() =>
    (window as unknown as { joole: { project(): string } }).joole.project(),
  );
  expect(undone).toBe(originalText);
});
