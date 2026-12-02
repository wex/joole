import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const fixtureDir = path.dirname(fileURLToPath(new URL('../fixtures/room.map', import.meta.url)));
const gameDir = path.join(fixtureDir, 'game-browser');

async function setToolbarScale(page: Page, value: string) {
  await page.keyboard.press('Control+,');
  const input = page.locator('[data-testid=settings-toolbar-scale]');
  await expect(input).toBeVisible();
  await input.fill(value);
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
}

async function toolbarMetrics(page: Page) {
  return page.evaluate(() => {
    const el = document
      .querySelector('[data-testid=hotkey-select]')!
      .closest('div[class*=toolbar]') as HTMLElement;
    const viewport = document.querySelector('[data-testid=viewport-area]') as HTMLElement;
    const toolbar = el.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    return {
      zoom: el.style.zoom,
      toolbarBottom: toolbar.bottom,
      toolbarHeight: toolbar.height,
      toolbarLeft: toolbar.left,
      toolbarRight: toolbar.right,
      viewportTop: view.top,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      scrollLeft: el.scrollLeft,
    };
  });
}

test('the toolbar size setting scales the whole toolbar (T3.9)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  expect((await toolbarMetrics(page)).zoom).toBe('1');

  await setToolbarScale(page, '2');
  await expect.poll(async () => (await toolbarMetrics(page)).zoom).toBe('2');

  // The setting persists across reloads.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect.poll(async () => (await toolbarMetrics(page)).zoom).toBe('2');
});

test('the scaled toolbar does not overlap the views (T39.1)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  for (const scale of ['1', '2', '3']) {
    await setToolbarScale(page, scale);
    await expect.poll(async () => (await toolbarMetrics(page)).zoom).toBe(scale);
    const metrics = await toolbarMetrics(page);
    expect(metrics.viewportTop).toBeGreaterThanOrEqual(metrics.toolbarBottom - 0.5);
  }
});

test('the compile menu follows the viewport below a scaled toolbar (T39.1)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.locator('[data-testid=game-directory-input]').setInputFiles(gameDir);
  await expect(page.locator('[data-testid=compile-button]')).toBeEnabled();

  await setToolbarScale(page, '2');
  await page.locator('[data-testid=compile-button]').click();
  const metrics = await page.evaluate(() => {
    const menu = document.querySelector('[aria-label="Compile options"]')!;
    const viewport = document.querySelector('[data-testid=viewport-area]')!;
    return {
      menuTop: menu.getBoundingClientRect().top,
      viewportTop: viewport.getBoundingClientRect().top,
    };
  });
  expect(metrics.menuTop).toBeGreaterThanOrEqual(metrics.viewportTop);
  expect(metrics.menuTop - metrics.viewportTop).toBeLessThan(20);
});

test('toolbar overflow scrolls and menus remain clickable at 3x (T39.1)', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 600 });
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await setToolbarScale(page, '3');

  const scrolled = await page.evaluate(() => {
    const toolbar = document
      .querySelector('[data-testid=hotkey-select]')!
      .closest('div[class*=toolbar]') as HTMLElement;
    toolbar.scrollLeft = toolbar.scrollWidth;
    const compile = document.querySelector('[data-testid=compile-button]') as HTMLElement;
    const bar = toolbar.getBoundingClientRect();
    const button = compile.getBoundingClientRect();
    return {
      scrollWidth: toolbar.scrollWidth,
      clientWidth: toolbar.clientWidth,
      scrollLeft: toolbar.scrollLeft,
      visible: button.right <= bar.right + 2 && button.left >= bar.left - 2 && button.width > 4,
    };
  });
  expect(scrolled.scrollWidth).toBeGreaterThan(scrolled.clientWidth);
  expect(scrolled.scrollLeft).toBeGreaterThan(0);
  expect(scrolled.visible).toBe(true);

  await page.evaluate(() => {
    const toolbar = document
      .querySelector('[data-testid=hotkey-select]')!
      .closest('div[class*=toolbar]') as HTMLElement;
    toolbar.scrollLeft = 0;
  });
  await page.getByRole('button', { name: /^File/ }).click();
  const openMap = page.getByRole('menuitem', { name: 'Open Map…' });
  await expect(openMap).toBeVisible();
  const clickable = await openMap.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit === el || el.contains(hit);
  });
  expect(clickable).toBe(true);
});
