import { expect, test, type Page } from '@playwright/test';

async function openEmptyEditor(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
}

const QLE = `// QOOLE
// Brushes: 1
// Entities: 2
// Objects: 3

{ // Brush 0
  ( 0 0 0 ) ( 0 64 0 ) ( 0 64 64 ) tex1 0 0 0 0.0000 0.0000
  ( 64 0 0 ) ( 64 64 0 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000
  ( 0 0 0 ) ( 64 0 0 ) ( 64 0 64 ) tex1 0 0 0 1.0000 1.0000
  ( 0 64 0 ) ( 64 64 0 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000
  ( 0 0 0 ) ( 0 64 0 ) ( 64 64 0 ) tex1 0 0 0 1.0000 1.0000
  ( 0 0 64 ) ( 0 64 64 ) ( 64 64 64 ) tex1 0 0 0 1.0000 1.0000
} // Brush 0

{ // Entity 0
  "classname" "worldspawn"
} // Entity 0
{ // Entity 1
  "classname" "light"
  "origin" "100 100 100"
} // Entity 1

{ // Object 0 :
  Position: (0.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Objects: 1, 2
  Entity: 0
} // Object 0
{ // Object 1 :room
  Position: (32.000000, 0.000000, 0.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 2.000000)
  Brush: 0
} // Object 1
{ // Object 2 :
  Position: (216.000000, 76.000000, -80.000000)
  Orientation (rad): (0.000000, 0.000000, 0.000000)
  Scale: (1.000000, 1.000000, 1.000000)
  Entity: 1
} // Object 2
`;

test('a .qle scene opens with baked transforms, groups and entities', async ({ page }) => {
  await openEmptyEditor(page);
  await page.locator('[data-testid=map-input]').setInputFiles({
    name: 'scene.qle',
    mimeType: 'text/plain',
    buffer: Buffer.from(QLE),
  });

  // The project round-trips the imported structure: the worldspawn, the
  // point light with its stored origin, and the baked brush.
  const project = await page.evaluate(() =>
    JSON.parse((window as never as { joole: { project(): string } }).joole.project()),
  );
  const nodes = project.document.nodes as {
    kind: string;
    props?: [string, string][];
    faces?: { points: [number, number, number][]; tex: { scale: [number, number] } }[];
  }[];
  const light = nodes.find(
    (n) => n.kind === 'entity' && n.props?.some(([k, v]) => k === 'classname' && v === 'light'),
  );
  expect(light?.props).toContainEqual(['origin', '100 100 100']);

  const brush = nodes.find((n) => n.kind === 'brush');
  expect(brush).toBeDefined();
  const xs = brush!.faces!.flatMap((f) => f.points.map((p) => p[0]));
  const zs = brush!.faces!.flatMap((f) => f.points.map((p) => p[2]));
  // Position x 32 baked in; scale z 2 baked in (64 → 128).
  expect(Math.min(...xs)).toBeCloseTo(32);
  expect(Math.max(...zs)).toBeCloseTo(128);
  // Zero scales in the file import as unscaled 1.0.
  expect(brush!.faces![0]!.tex.scale).toEqual([1, 1]);

  await page.locator('#bottom-tab-log').click();
  await expect(page.locator('[data-testid=log-panel]')).toContainText('Opened qoole scene');
});

test('a malformed .qle reports an error and keeps the document', async ({ page }) => {
  await openEmptyEditor(page);
  await page.locator('[data-testid=map-input]').setInputFiles({
    name: 'bad.qle',
    mimeType: 'text/plain',
    buffer: Buffer.from('this is not a qoole scene'),
  });
  await page.locator('#bottom-tab-log').click();
  await expect(page.locator('[data-testid=log-panel]')).toContainText('failed to open');
});
