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

  // Editing the values applies them live per keystroke (T35.2) — there is
  // no Apply button any more.
  await expect(page.locator('[data-testid=apply-texture-properties]')).toHaveCount(0);
  await page.locator('[data-testid=texprop-offsetX]').fill('8');
  await page.locator('[data-testid=texprop-offsetY]').fill('-4');
  await page.locator('[data-testid=texprop-rotation]').fill('45');
  await page.locator('[data-testid=texprop-scaleX]').fill('0.5');
  await page.locator('[data-testid=texprop-scaleY]').fill('2');

  // Every face of the brush carries the full property set without any
  // further action.
  const faces = await faceTextures(page);
  expect(faces.length).toBe(6);
  for (const face of faces) {
    expect(face.offset).toEqual([8, -4]);
    expect(face.rotation).toBe(45);
    expect(face.scale).toEqual([0.5, 2]);
  }

  // Each field edit is its own undo step: five undos restore the defaults.
  // Focus must leave the inputs first so Ctrl+Z is the document undo.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Control+z');
  }
  const undone = await faceTextures(page);
  for (const face of undone) {
    expect(face.scale).toEqual([1, 1]);
    expect(face.rotation).toBe(0);
    expect(face.offset).toEqual([0, 0]);
  }
});

test('typing in one field coalesces into a single undo step and keeps focus (T35.2)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  // Type digit by digit: both keystrokes apply live, the input keeps focus
  // and its text is not clobbered by the document round-trip.
  const field = page.locator('[data-testid=texprop-offsetX]');
  await field.click();
  await field.selectText();
  await field.pressSequentially('12', { delay: 60 });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('12');
  let faces = await faceTextures(page);
  expect(faces[0]!.offset[0]).toBe(12);

  // One document undo step reverts the whole typing sequence. Focus must
  // leave the inputs first: while an input is focused, Ctrl+Z is the
  // browser's native text undo rather than the document undo.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+z');
  faces = await faceTextures(page);
  expect(faces[0]!.offset[0]).toBe(0);
});

test('an invalid intermediate does not apply or block later valid input (T35.2)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'Brush (B)' }).click();
  const a = await worldScreen(page, [0, 0, 0]);
  const b = await worldScreen(page, [64, 64, 0]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();

  // Typing 0.5 digit by digit passes through the invalid zero-scale states
  // "0" and "0." without applying them; only the final valid value lands.
  const field = page.locator('[data-testid=texprop-scaleX]');
  await field.click();
  await field.selectText();
  await field.pressSequentially('0.5', { delay: 60 });
  const faces = await faceTextures(page);
  expect(faces[0]!.scale[0]).toBeCloseTo(0.5, 6);
});
