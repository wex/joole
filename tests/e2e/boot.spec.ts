import { expect, test } from '@playwright/test';

// T6.1: the start-up screen. The static markup in index.html paints before
// any module loads, reports the start-up stages, is removed when the shell
// mounts, and shows an error with a reload button when the chain fails.

test('the loading screen shows while the start-up chain runs and is gone once the shell mounts', async ({
  page,
}) => {
  // Delay the entry module so the loader is up deterministically. In the
  // preview build it is the hashed index chunk.
  await page.route(/assets\/index-.*\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });

  await expect(page.locator('#boot')).toBeVisible();
  await expect(page.locator('[data-boot-status]')).toHaveText(/Loading/);

  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0);
});

test('a start-up failure shows the error and a reload button instead of a black page', async ({
  page,
}) => {
  // Without WebGL2 the renderer constructor throws inside the start-up chain.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string) {
      if (type === 'webgl2') return null;
      return original.call(this, type);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await page.goto('/');

  await expect(page.locator('#boot.failed')).toBeVisible();
  await expect(page.locator('[data-boot-error]')).toContainText('Joole failed to start');
  await expect(page.locator('[data-boot-reload]')).toBeVisible();
});
