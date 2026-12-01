import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const fixtureDir = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));
const gameDir = path.join(fixtureDir, 'game-browser');

async function openGameAndMap(page: Page): Promise<void> {
  await page.locator('[data-testid=game-directory-input]').setInputFiles(gameDir);
  await expect(page.locator('[data-testid=texture-browser]')).toBeVisible();
  await page
    .locator('[data-testid=map-input]')
    .setInputFiles(path.join(fixtureDir, 'maps', 'sp-sample.map'));
}

/** The production smoke test for P5.7 and the v2.0 release gate: the
    deployed shell must boot, be cross-origin isolated (threaded compiles
    depend on it), and its strict CSP must produce no violations. */
test('production deployment boots isolated and clean', async ({ page, baseURL }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));

  const response = await page.goto(baseURL!);
  expect(response?.status()).toBe(200);
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);

  const cspViolations = consoleErrors.filter((message) =>
    message.includes('Content Security Policy'),
  );
  expect(cspViolations).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('production serves the security headers', async ({ request, baseURL }) => {
  const response = await request.get(baseURL!);
  const headers = response.headers();
  expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  expect(headers['cross-origin-embedder-policy']).toBe('require-corp');
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['content-security-policy']).toContain("worker-src 'self'");
});

test('production compiles a map through the wasm workers', async ({ page, baseURL }) => {
  test.setTimeout(120000);
  // Chromium would otherwise open the interactive File System Access save
  // picker instead of producing the download event the smoke test asserts.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  });
  const response = await page.goto(baseURL!);
  expect(response?.status()).toBe(200);
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await openGameAndMap(page);

  await page.locator('[data-testid=compile-button]').click();
  const download = page.waitForEvent('download', { timeout: 90000 });
  await page.locator('[data-testid=compile-start]').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.bsp$/);
  const filePath = await file.path();
  const { statSync } = await import('node:fs');
  expect(statSync(filePath!).size).toBeGreaterThan(5000);
});
