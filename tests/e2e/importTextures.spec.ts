import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixtures = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));

function buildPak(files: Record<string, Buffer>): Buffer {
  const chunks: Buffer[] = [];
  const directory: { name: string; offset: number; length: number }[] = [];
  let offset = 12;
  for (const [name, data] of Object.entries(files)) {
    chunks.push(data);
    directory.push({ name, offset, length: data.byteLength });
    offset += data.byteLength;
  }
  const dirOffset = offset;
  const dir = Buffer.alloc(directory.length * 64);
  directory.forEach((entry, i) => {
    dir.write(entry.name.slice(0, 55), i * 64, 'ascii');
    dir.writeInt32LE(entry.offset, i * 64 + 56);
    dir.writeInt32LE(entry.length, i * 64 + 60);
  });
  const header = Buffer.alloc(12);
  header.write('PACK', 0, 'ascii');
  header.writeInt32LE(dirOffset, 4);
  header.writeInt32LE(directory.length * 64, 8);
  return Buffer.concat([header, ...chunks, dir]);
}

/** Builds a minimal uncompressed bottom-up 24-bit tga of one colour. */
function buildTga(width: number, height: number, r: number, g: number, b: number): Buffer {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(width, 12);
  header.writeUInt16LE(height, 14);
  header[16] = 24;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    pixels[i * 3] = b;
    pixels[i * 3 + 1] = g;
    pixels[i * 3 + 2] = r;
  }
  return Buffer.concat([header, pixels]);
}

async function openShellWithPak(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  const pak = {
    name: 'game.pak',
    mimeType: 'application/octet-stream',
    buffer: buildPak({
      'pics/colormap.pcx': readFileSync(
        path.join(fixtures, 'game-browser/baseq2/pics/colormap.pcx'),
      ),
    }),
  };
  await page.getByRole('button', { name: 'File' }).click();
  await page.locator('[data-testid=menu-game-data]').click();
  await page.locator('[data-testid=pak-input]').setInputFiles([pak]);
  await page.keyboard.press('Escape');
}

test('importing a tga creates the texture in the browser (T6.17)', async ({ page }) => {
  test.setTimeout(60000);
  await openShellWithPak(page);

  await page.getByRole('button', { name: 'File' }).click();
  await page.locator('[data-testid=menu-import-textures]').click();
  await expect(page.locator('[data-testid=import-textures-window]')).toBeVisible();

  const tga = buildTga(64, 64, 255, 0, 0);
  await page
    .locator('[data-testid=import-files]')
    .setInputFiles([{ name: 'redwall.tga', mimeType: 'image/x-tga', buffer: tga }]);
  await expect(page.locator('[data-testid=import-entry]')).toHaveCount(1);
  await expect(page.locator('[data-testid=import-entry]')).toContainText('e1u1/redwall.wal');
  await page.locator('[data-testid=import-run]').click();

  // The window closes and the texture appears in the browser.
  await expect(page.locator('[data-testid=import-textures-window]')).toHaveCount(0);
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();
  await expect(page.locator('[data-testid=texture-cell][title="e1u1/redwall"]')).toHaveCount(1);
});

test('a malformed file is reported and not imported (T6.17)', async ({ page }) => {
  test.setTimeout(60000);
  await openShellWithPak(page);
  await page.getByRole('button', { name: 'File' }).click();
  await page.locator('[data-testid=menu-import-textures]').click();
  await page
    .locator('[data-testid=import-files]')
    .setInputFiles([{ name: 'junk.tga', mimeType: 'image/x-tga', buffer: Buffer.alloc(4) }]);
  await expect(page.locator('[data-testid=import-entry]')).toContainText('tga');
  await expect(page.locator('[data-testid=import-run]')).toBeDisabled();
});

test('the command is disabled without game data (T6.17)', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.getByRole('button', { name: 'File' }).click();
  await expect(page.locator('[data-testid=menu-import-textures]')).toBeDisabled();
});
