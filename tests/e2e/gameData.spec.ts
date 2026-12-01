import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const fixtures = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));
const gameDirFixture = path.join(fixtures, 'game-browser');

/** Builds a minimal .pak file in memory: PACK header, file data, directory. */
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

function wal(name: string): Buffer {
  return readFileSync(path.join(fixtures, 'game-browser/baseq2/textures/e2u1', name));
}

async function openShell(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
}

async function openDialog(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'File' }).click();
  await page.locator('[data-testid=menu-game-data]').click();
  await expect(page.locator('[data-testid=game-data-dialog]')).toBeVisible();
}

function pakFile(name: string, files: Record<string, Buffer>) {
  return { name, mimeType: 'application/octet-stream', buffer: buildPak(files) };
}

test('two separately picked paks are usable together, removable and reorderable', async ({
  page,
}) => {
  test.setTimeout(60000);
  await openShell(page);

  // pak-a carries one texture, pak-b another plus a conflicting name.
  const pakA = pakFile('aaa.pak', {
    'pics/colormap.pcx': readFileSync(path.join(fixtures, 'game-browser/baseq2/pics/colormap.pcx')),
    'textures/e2u1/conflict.wal': wal('mine10_1.wal'),
    'textures/e2u1/onlya.wal': wal('mine10_2.wal'),
  });
  const pakB = pakFile('bbb.pak', {
    'pics/colormap.pcx': readFileSync(path.join(fixtures, 'game-browser/baseq2/pics/colormap.pcx')),
    'textures/e2u1/conflict.wal': wal('mine10_3.wal'),
    'textures/e2u1/onlyb.wal': wal('mine10_3.wal'),
  });

  await openDialog(page);
  await page.locator('[data-testid=pak-input]').setInputFiles([pakA, pakB]);
  await expect(page.locator('[data-testid=game-source-list] li')).toHaveCount(2);

  // Both paks' textures appear in the browser.
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();
  const cell = (name: string) => page.locator(`[data-testid=texture-cell][title="${name}"]`);
  await expect(cell('e2u1/onlya')).toHaveCount(1);
  await expect(cell('e2u1/onlyb')).toHaveCount(1);

  // The newer pak (bbb) is on top and wins the conflict.
  await cell('e2u1/conflict').click();
  await expect(page.locator('[data-testid=texture-browser-footer]')).toContainText('bbb.pak');

  // Reorder: aaa moves up and wins instead.
  await openDialog(page);
  const rows = page.locator('[data-testid=game-source-list] li');
  await expect(rows.first()).toContainText('bbb.pak');
  await rows
    .nth(1)
    .getByRole('button', { name: /Move aaa.pak up/ })
    .click();
  await expect(rows.first()).toContainText('aaa.pak');
  await page.keyboard.press('Escape');
  await cell('e2u1/conflict').click();
  await expect(page.locator('[data-testid=texture-browser-footer]')).toContainText('aaa.pak');

  // Removing the winner falls back to the other pak.
  await openDialog(page);
  await rows
    .first()
    .getByRole('button', { name: /Remove aaa.pak/ })
    .click();
  await expect(page.locator('[data-testid=game-source-list] li')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(cell('e2u1/onlya')).toHaveCount(0);
  await cell('e2u1/conflict').click();
  await expect(page.locator('[data-testid=texture-browser-footer]')).toContainText('bbb.pak');
});

test('a loose textures tree added as a directory appears in the browser', async ({ page }) => {
  test.setTimeout(60000);
  await openShell(page);
  await openDialog(page);
  await page
    .locator('[data-testid=directory-input]')
    .setInputFiles(path.join(fixtures, 'game-browser/baseq2'));
  await expect(page.locator('[data-testid=game-source-list] li')).toHaveCount(1);
  await expect(page.locator('[data-testid=game-source-list] li').first()).toContainText('baseq2');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid=texture-cell][title="e2u1/mine10_1"]')).toHaveCount(1);
});

test('a bare texture directory mounts at textures/', async ({ page }) => {
  test.setTimeout(60000);
  // Palette first so the browser can open, then the bare wal tree.
  await openShell(page);
  await openDialog(page);
  const pak = pakFile('pak0.pak', {
    'pics/colormap.pcx': readFileSync(path.join(fixtures, 'game-browser/baseq2/pics/colormap.pcx')),
  });
  await page.locator('[data-testid=pak-input]').setInputFiles([pak]);
  await page
    .locator('[data-testid=directory-input]')
    .setInputFiles(path.join(fixtures, 'game-browser/baseq2/textures'));
  await page.keyboard.press('Escape');
  // Picking the textures folder strips its name; the e2u1 tree lands under textures/.
  await expect(page.locator('[data-testid=texture-cell][title="e2u1/mine10_1"]')).toHaveCount(1);
});

test('a cached pak comes back after a reload with no file input', async ({ page }) => {
  test.setTimeout(90000);
  page.on('dialog', (dialog) => void dialog.accept());
  await openShell(page);
  await openDialog(page);
  const pak = pakFile('cached.pak', {
    'pics/colormap.pcx': readFileSync(path.join(fixtures, 'game-browser/baseq2/pics/colormap.pcx')),
    'textures/e2u1/cachedtex.wal': wal('mine10_1.wal'),
  });
  await page.locator('[data-testid=pak-input]').setInputFiles([pak]);
  // The copy runs in the background after the confirm; the fixture pak is
  // tiny, so a short settle is enough before the reload.
  await page.waitForTimeout(2000);
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  // No file input this time: the cached copy opens by itself.
  await expect(page.locator('[data-testid=texture-cell][title="e2u1/cachedtex"]')).toHaveCount(1, {
    timeout: 15000,
  });
});

test('a start with a missing source still opens the editor and names the ghost', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.addInitScript(() => {
    localStorage.setItem(
      'joole.game-data-sources',
      JSON.stringify({
        version: 1,
        sources: [
          {
            id: 'ghostpack',
            kind: 'pack',
            name: 'missing.pak',
            mode: 'cached',
            enabled: true,
            mount: '',
            fingerprint: '',
          },
        ],
      }),
    );
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  await page.goto('/');
  // The editor starts normally despite the missing source.
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Brush (B)' })).toBeEnabled();
  await openDialog(page);
  await expect(page.locator('[data-testid=game-source-ghosts] li')).toHaveCount(1);
  await expect(page.locator('[data-testid=game-source-ghosts]')).toContainText('missing.pak');
  await expect(page.locator('[data-testid=game-source-ghosts]')).toContainText('not cached');
  // Forgetting the ghost clears it.
  await page.getByRole('button', { name: 'Forget missing.pak' }).click();
  await expect(page.locator('[data-testid=game-source-ghosts] li')).toHaveCount(0);
});

test('export resources writes a readable zip with the used textures', async ({ page }) => {
  test.setTimeout(90000);
  page.on('dialog', (dialog) => void dialog.accept());
  await openShell(page);
  await page.locator('[data-testid=game-directory-input]').setInputFiles(gameDirFixture);
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();

  // Paint a brush so a texture is in use: open the room fixture map.
  await page.locator('[data-testid=map-input]').setInputFiles(path.join(fixtures, 'room.map'));
  await page.waitForTimeout(1000);

  const downloadPromise = page.waitForEvent('download', { timeout: 20000 });
  await page.getByRole('button', { name: 'File' }).click();
  await page.locator('[data-testid=menu-export-resources]').click();
  await expect(page.locator('[data-testid=export-resources-dialog]')).toBeVisible();
  await page.locator('[data-testid=export-include-stock]').check();
  await page.locator('[data-testid=export-resources-go]').click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) {
    chunks.push(chunk as Buffer);
  }
  const zip = Buffer.concat(chunks);
  // The archive is a zip: PK signature, and the central directory names
  // the resources at game-relative paths.
  expect(zip[0]).toBe(0x50); // P
  expect(zip[1]).toBe(0x4b); // K
  const text = zip.toString('latin1');
  expect(text).toContain('textures/');
  expect(text).toContain('.wal');
});
