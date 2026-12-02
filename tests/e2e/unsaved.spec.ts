import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const fixtureDir = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));
const gameDir = path.join(fixtureDir, 'game');
const roomMap = path.join(fixtureDir, 'room.map');

async function openEditor(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
}

async function openFixtureMap(page: Page): Promise<void> {
  await page.locator('[data-testid=game-directory-input]').setInputFiles(gameDir);
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();
  await page.locator('[data-testid=map-input]').setInputFiles(roomMap);
  await expect(page.locator('[data-testid=properties-panel]')).toContainText('room.map');
}

function fileMenu(page: Page) {
  return page.getByRole('button', { name: 'File', exact: true });
}

test('File → New discards nothing when the document is clean (T5.2)', async ({ page }) => {
  await openEditor(page);
  await fileMenu(page).click();
  await page.locator('[data-testid=menu-new-map]').click();
  // A clean document asks nothing.
  await expect(page.locator('[data-testid=unsaved-dialog]')).toHaveCount(0);
});

test('the unsaved guard offers cancel and discard (T5.2)', async ({ page }) => {
  await openEditor(page);
  await openFixtureMap(page);
  // Dirty the document: select all and delete.
  const viewport = page.locator('[data-testid=viewport-area]');
  const box = await viewport.boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.25, box!.y + box!.height * 0.25);
  await page.keyboard.press('Delete');

  // Cancel keeps the document.
  await fileMenu(page).click();
  await page.locator('[data-testid=menu-new-map]').click();
  await expect(page.locator('[data-testid=unsaved-dialog]')).toBeVisible();
  await page.locator('[data-testid=unsaved-cancel]').click();
  await expect(page.locator('[data-testid=unsaved-dialog]')).toHaveCount(0);
  await expect(page.locator('[data-testid=properties-panel]')).toContainText('room.map');

  // Discard replaces the document.
  await fileMenu(page).click();
  await page.locator('[data-testid=menu-new-map]').click();
  await expect(page.locator('[data-testid=unsaved-dialog]')).toBeVisible();
  await page.locator('[data-testid=unsaved-discard]').click();
  await expect(page.locator('[data-testid=properties-panel]')).not.toContainText('room.map');

  // Closing the empty document asks nothing.
  await fileMenu(page).click();
  await page.locator('[data-testid=menu-close-map]').click();
  await expect(page.locator('[data-testid=unsaved-dialog]')).toHaveCount(0);
});

test('Save As writes the project under a new name (T5.3)', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await openEditor(page);
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
  await fileMenu(page).click();
  await page.locator('[data-testid=menu-save-as]').click();
  await expect(page.locator('[data-testid=save-as-dialog]')).toBeVisible();
  await page.locator('[data-testid=save-as-name]').fill('my castle');
  await page.locator('[data-testid=save-as-go]').click();
  await expect(page.locator('[data-testid=save-as-dialog]')).toHaveCount(0);
  const download = await downloadPromise;
  // WebKit sanitizes spaces to underscores in download filenames; the
  // suggested name is the app's either way.
  expect(download.suggestedFilename()).toMatch(/^my[ _]castle\.joole\.json$/);
});

test('the File menu lists recent files after reopening (T5.4)', async ({ page }) => {
  await openEditor(page);
  await openFixtureMap(page);
  await fileMenu(page).click();
  await expect(page.locator('[data-testid="menu-recent-room.map"]')).toBeVisible();
  await page.keyboard.press('Escape');
  // The write to browser storage is fire-and-forget; give it time to land
  // before the reload discards in-flight IO (the settings tests use the
  // same 700 ms convention).
  await page.waitForTimeout(700);
  // The list survives a reload.
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await fileMenu(page).click();
  await expect(page.locator('[data-testid="menu-recent-room.map"]')).toBeVisible();
});
