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

function handleCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as unknown as { joole: { handles(): { point: number[] }[] } }).joole.handles().length,
  );
}

function handlePositions(page: Page): Promise<{ x: number; y: number }[]> {
  return page.evaluate(() =>
    (window as unknown as { joole: { handles(): { point: number[] }[] } }).joole
      .handles()
      .map((h) => ({ x: h.point[0]!, y: h.point[1]! })),
  );
}

test('scale handles track the drag state mid-drag and after undo (T35.1)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('x');
  await expect.poll(() => handleCount(page)).toBe(20);

  // Drag the (64,64) corner towards (32,32) and hold the button down:
  // mid-drag the handles must already sit at the drag-preview bounds, not
  // at the original box — the T15.3-class lag.
  const corner = await worldScreen(page, [64, 64, 0]);
  const target = await worldScreen(page, [32, 32, 0]);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });

  await expect
    .poll(async () => Math.max(...(await handlePositions(page)).map((h) => h.x)))
    .toBeCloseTo(32, 0);
  const mid = await handlePositions(page);
  expect(Math.max(...mid.map((h) => h.y))).toBeCloseTo(32, 0);
  expect(mid.some((h) => h.x > 33)).toBe(false);

  await page.mouse.up();
  await page.keyboard.press('Control+z');
  // After undo the handles match the restored original box exactly.
  await expect
    .poll(async () => Math.max(...(await handlePositions(page)).map((h) => h.x)))
    .toBeCloseTo(64, 0);
});

test('the scale tool scales a brush by its bounding-box handles (T3.4)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Paint a 64x64 brush in the top view; it stays selected.
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  const originalText = await page.evaluate(() =>
    (window as unknown as { joole: { project(): string } }).joole.project(),
  );

  // Activate the scale tool with the X hotkey; the bounding-box handles appear.
  await page.keyboard.press('x');
  await expect(page.getByRole('button', { name: 'Scale (X)' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect.poll(() => handleCount(page)).toBe(20);

  // Drag the (64,64) corner handle to (32,32): the brush halves in x and y
  // around the opposite corner at the origin.
  const corner = await worldScreen(page, [64, 64, 0]);
  const target = await worldScreen(page, [32, 32, 0]);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();

  const after = await brushPointBounds(page);
  expect(after.x[0]!).toBeCloseTo(0, 0);
  expect(after.y[0]!).toBeCloseTo(0, 0);
  expect(after.x[1]!).toBeCloseTo(32, 0);
  expect(after.y[1]!).toBeCloseTo(32, 0);

  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() =>
    (window as unknown as { joole: { project(): string } }).joole.project(),
  );
  expect(undone).toBe(originalText);
});

test('the scale tool edge handle scales one axis only (T3.4)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  await page.keyboard.press('x');
  // The right edge centre in the top view is at (64, 32); dragging it to
  // x = 32 halves x while y stays 64.
  const edge = await worldScreen(page, [64, 32, 0]);
  const target = await worldScreen(page, [32, 32, 0]);
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
  await page.mouse.up();

  const after = await brushPointBounds(page);
  expect(after.x[1]!).toBeCloseTo(32, 0);
  expect(after.y[1]!).toBeCloseTo(64, 0);
});
