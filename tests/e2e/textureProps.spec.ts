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

function faceTextures(
  page: Page,
): Promise<{ offset: number[]; rotation: number; scale: number[] }[]> {
  return page.evaluate(() => {
    const project = JSON.parse(
      (window as unknown as { joole: { project(): string } }).joole.project(),
    ) as {
      document: {
        nodes: {
          kind: string;
          faces?: { tex?: { offset?: number[]; rotation?: number; scale?: number[] } }[];
        }[];
      };
    };
    const brush = project.document.nodes.find((node) => node.kind === 'brush')!;
    return (brush.faces ?? []).map((face) => ({
      offset: face.tex?.offset ?? [0, 0],
      rotation: face.tex?.rotation ?? 0,
      scale: face.tex?.scale ?? [1, 1],
    }));
  });
}

test('numeric texture properties apply to every face of a selected brush (T3.5)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Paint a brush; it stays selected.
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  // The numeric editor appears in Properties with the target face's values.
  const panel = page.locator('[data-testid=texture-properties]');
  await expect(panel).toBeVisible();
  await expect(page.locator('[data-testid=texprop-scaleX]')).toHaveValue('1');

  // Edit the values and apply.
  await page.locator('[data-testid=texprop-offsetX]').fill('8');
  await page.locator('[data-testid=texprop-offsetY]').fill('-4');
  await page.locator('[data-testid=texprop-rotation]').fill('45');
  await page.locator('[data-testid=texprop-scaleX]').fill('0.5');
  await page.locator('[data-testid=texprop-scaleY]').fill('2');
  await page.locator('[data-testid=apply-texture-properties]').click();

  // Every face of the brush carries the full property set.
  const faces = await faceTextures(page);
  expect(faces.length).toBe(6);
  for (const face of faces) {
    expect(face.offset).toEqual([8, -4]);
    expect(face.rotation).toBe(45);
    expect(face.scale).toEqual([0.5, 2]);
  }

  // Undo restores the defaults.
  await page.keyboard.press('Control+z');
  const undone = await faceTextures(page);
  for (const face of undone) {
    expect(face.scale).toEqual([1, 1]);
    expect(face.rotation).toBe(0);
  }
});
