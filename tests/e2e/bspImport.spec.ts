import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { runQbsp3Oracle } from '../compiler/runQbsp3';

async function openEmptyEditor(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
}

test('a Quake 2 BSP opens as a recovered editable document', async ({ page }) => {
  const mapText = readFileSync('tests/fixtures/uvparity.map', 'utf8');
  const qbsp = await runQbsp3Oracle(mapText, 'e2e-bsp-import', ['e2u1/mine10_1']);
  await openEmptyEditor(page);
  await page.locator('[data-testid=map-input]').setInputFiles({
    name: 'recovered.bsp',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(qbsp.bsp),
  });

  const project = await page.evaluate(() =>
    JSON.parse((window as never as { joole: { project(): string } }).joole.project()),
  );
  const nodes = project.document.nodes as { kind: string; faces?: unknown[] }[];
  const brushes = nodes.filter((node) => node.kind === 'brush');
  expect(brushes.length).toBe(5);
  expect(brushes.every((brush) => (brush.faces?.length ?? 0) >= 4)).toBe(true);

  await page.locator('#bottom-tab-log').click();
  await expect(page.locator('[data-testid=log-panel]')).toContainText('Opened BSP recovered.bsp');
  await expect(page.locator('[data-testid=log-panel]')).toContainText('BSP recovery is lossy');
});

test('a malformed BSP reports an error and keeps the document', async ({ page }) => {
  await openEmptyEditor(page);
  await page.locator('[data-testid=map-input]').setInputFiles({
    name: 'bad.bsp',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a bsp'),
  });
  await page.locator('#bottom-tab-log').click();
  await expect(page.locator('[data-testid=log-panel]')).toContainText('failed to open');
});
