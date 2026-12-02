import { expect, test, type Page } from '@playwright/test';

type Vec3 = [number, number, number];

interface JooleWindow {
  joole?: {
    whenIdle(): Promise<void>;
    project(): string;
    camera(view: string): unknown;
    viewRects(): Record<string, { x: number; y: number; width: number; height: number }>;
  };
}

async function openEmptyEditor(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
}

async function worldScreen(page: Page, view: string, point: Vec3) {
  return page.evaluate(
    ({ view, point }) => {
      const joole = (window as unknown as JooleWindow).joole!;
      const camera = joole.camera(view) as { axis: string; center: Vec3; zoom: number };
      const rect = joole.viewRects()[view]!;
      const canvas = document
        .querySelector('[data-testid=viewport-area] canvas')!
        .getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      const axes: Record<string, [number, number]> = { xy: [0, 1], xz: [0, 2], yz: [1, 2] };
      const [h, v] = axes[camera.axis]!;
      return {
        x:
          canvas.left +
          rect.x +
          (point[h]! - camera.center[h]!) * (camera.zoom / ratio) +
          rect.width / 2,
        y:
          canvas.top +
          rect.y -
          (point[v]! - camera.center[v]!) * (camera.zoom / ratio) +
          rect.height / 2,
      };
    },
    { view, point },
  );
}

async function drawBrush(page: Page): Promise<void> {
  await page.keyboard.press('b');
  const a = await worldScreen(page, 'front', [-64, 0, 0]);
  const b = await worldScreen(page, 'front', [0, 0, 64]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.evaluate(() => (window as unknown as JooleWindow).joole!.whenIdle());
}

function brushCount(project: string): number {
  return (project.match(/"kind": ?"brush"/g) ?? []).length;
}

async function savePrefab(page: Page, name: string): Promise<void> {
  await page.locator('#bottom-tab-prefabs').click();
  await page.locator('[data-testid=prefab-name]').fill(name);
  await page.locator('[data-testid=prefab-save]').click();
  await expect(page.locator(`[data-testid="prefab-${name}"]`)).toBeVisible();
}

test('the library window lists, previews, renames and deletes (T6.21)', async ({ page }) => {
  await openEmptyEditor(page);
  await drawBrush(page);
  await savePrefab(page, 'pillar');

  // Open through the tab's button.
  await page.locator('[data-testid=prefab-open-library]').click();
  await expect(page.locator('[data-testid=prefab-library-window]')).toBeVisible();

  // The entry is listed; clicking it shows the preview meta.
  await page.locator('[data-testid=library-row-pillar]').click();
  await expect(page.locator('[data-testid=library-meta]')).toContainText('pillar');
  await expect(page.locator('[data-testid=library-meta]')).toContainText('brushes');

  // Search filters the list.
  await page.locator('[data-testid=library-search]').fill('zzz');
  await expect(page.locator('[data-testid=library-row-pillar]')).toHaveCount(0);
  await page.locator('[data-testid=library-search]').fill('');
  await expect(page.locator('[data-testid=library-row-pillar]')).toHaveCount(1);

  // Rename through the prompt.
  page.once('dialog', (dialog) => void dialog.accept('renamed'));
  await page.locator('[data-testid=library-rename]').click();
  await expect(page.locator('[data-testid=library-row-renamed]')).toHaveCount(1);

  // Delete removes it.
  await page.locator('[data-testid=library-row-renamed]').click();
  await page.locator('[data-testid=library-delete]').click();
  await expect(page.locator('[data-testid=library-row-renamed]')).toHaveCount(0);
});

test('the library opens from the Tools menu and insert places the prefab (T6.21)', async ({
  page,
}) => {
  await openEmptyEditor(page);
  await drawBrush(page);
  await savePrefab(page, 'bits/wall');

  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await page.locator('[data-testid=menu-prefab-library]').click();
  await expect(page.locator('[data-testid=prefab-library-window]')).toBeVisible();

  // The folder row appears and can collapse.
  await expect(page.locator('[data-testid=library-folder-bits]')).toBeVisible();
  await expect(page.locator('[data-testid="library-row-bits/wall"]')).toBeVisible();

  await page.locator('[data-testid="library-row-bits/wall"]').click();
  const before = brushCount(
    await page.evaluate(() => (window as unknown as JooleWindow).joole!.project()),
  );
  await page.locator('[data-testid=library-insert]').click();
  await expect
    .poll(async () =>
      brushCount(await page.evaluate(() => (window as unknown as JooleWindow).joole!.project())),
    )
    .toBe(before + 1);
});
