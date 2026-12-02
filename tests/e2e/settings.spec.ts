import { expect, test } from '@playwright/test';

test('the settings dialog opens, applies immediately and persists (T1.15)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Ctrl+, opens the settings window (T6.9): a non-modal floating window.
  await page.keyboard.press('Control+,');
  await expect(page.locator('[data-testid=settings-dialog]')).toBeVisible();

  // The theme applies immediately; it lives in the General category.
  await page.locator('[data-testid=settings-theme]').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // The handle size number input (T15.3) persists with the rest.
  await page.locator('[data-testid=settings-category-button-views]').click();
  await page.locator('[data-testid=settings-handle-size]').fill('20');

  // The window is non-modal: the editor underneath stays usable.
  await expect(page.locator('[data-testid=viewport-area]')).toBeVisible();

  // Escape closes the window when the focus is inside it.
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid=settings-dialog]')).toHaveCount(0);

  // The theme survives a reload.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid=settings-category-button-views]').click();
  await expect(page.locator('[data-testid=settings-handle-size]')).toHaveValue('20');
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');

  // File → Settings… opens the dialog too, and Reset restores the defaults.
  await page.getByRole('button', { name: 'File' }).click();
  await page.getByRole('menuitem', { name: /Settings/ }).click();
  await expect(page.locator('[data-testid=settings-dialog]')).toBeVisible();
  await page.locator('[data-testid=reset-category-general]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
});

test('colour overrides apply at once, persist and reset (T15.10)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  // Open Settings and switch to the Colors category.
  await page.keyboard.press('Control+,');
  await expect(page.locator('[data-testid=settings-dialog]')).toBeVisible();
  await page.locator('[data-testid=settings-category-button-colors]').click();
  await expect(page.locator('[data-testid=settings-colors]')).toBeVisible();

  // Set vp-select to blue and close; the override is inline on the root.
  await page.locator('[data-testid=color-vp-select]').evaluate((el) => {
    const input = el as HTMLInputElement;
    input.value = '#0000ff';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
  const inline = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue('--vp-select'),
  );
  expect(inline).toBe('#0000ff');

  // It survives a reload.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  const inlineAfter = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue('--vp-select'),
  );
  expect(inlineAfter).toBe('#0000ff');

  // The dark override does not apply in the light theme.
  await page.keyboard.press('Control+,');
  await expect(page.locator('[data-testid=settings-dialog]')).toBeVisible();
  await page.locator('[data-testid=settings-theme]').selectOption('light');
  const inLight = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue('--vp-select'),
  );
  expect(inLight).toBe('');

  // Reset colours removes every override of both themes.
  await page.locator('[data-testid=settings-category-button-colors]').click();
  await page.locator('[data-testid=reset-colors]').click();
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  const cleared = await page.evaluate(() =>
    document.documentElement.style.getPropertyValue('--vp-select'),
  );
  expect(cleared).toBe('');
});

test('bounded panel and viewport arrangements apply and persist (T2.7)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();

  await page.keyboard.press('Control+,');
  await expect(page.locator('[data-testid=settings-dialog]')).toBeVisible();
  await page.locator('[data-testid=settings-category-button-layout]').click();
  await expect(page.locator('[data-testid=settings-layout]')).toBeVisible();

  // Swap the two right-dock sections, hide the Prefabs tab and maximize Front.
  await page.locator('[data-testid=layout-right-properties-down]').click();
  await page.locator('[data-testid=layout-bottom-prefabs-visible]').uncheck();
  await page.locator('[data-testid=layout-viewport]').selectOption('front');

  const ordered = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid$=-wrap]')].map((el) =>
      el.getAttribute('data-testid'),
    ),
  );
  expect(ordered.indexOf('dock-textures-wrap')).toBeLessThan(
    ordered.indexOf('dock-properties-wrap'),
  );
  await expect(page.locator('#bottom-tab-prefabs')).toHaveCount(0);
  await expect(page.locator('[data-testid=view-title-front]')).toBeVisible();
  await expect(page.locator('[data-testid=view-title-top]')).toBeHidden();
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');

  // The arrangement is persisted as settings, not only session state.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  const orderedAfter = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid$=-wrap]')].map((el) =>
      el.getAttribute('data-testid'),
    ),
  );
  expect(orderedAfter.indexOf('dock-textures-wrap')).toBeLessThan(
    orderedAfter.indexOf('dock-properties-wrap'),
  );
  await expect(page.locator('#bottom-tab-prefabs')).toHaveCount(0);
  await expect(page.locator('[data-testid=view-title-front]')).toBeVisible();
  await expect(page.locator('[data-testid=view-title-top]')).toBeHidden();

  // Entire docks can be hidden explicitly while the viewport remains usable.
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid=settings-category-button-layout]').click();
  await page.locator('[data-testid=layout-right-dock-visible]').uncheck();
  await page.locator('[data-testid=layout-bottom-dock-visible]').uncheck();
  await expect(page.locator('[data-testid=dock-textures]')).toHaveCount(0);
  await expect(page.locator('[role=tablist][aria-label="Bottom panel"]')).toHaveCount(0);
  await expect(page.locator('[data-testid=viewport-area]')).toBeVisible();
});

test('named layouts can be saved, applied, renamed, updated and deleted (T2.8)', async ({
  page,
}) => {
  const rightOrder = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid$=-wrap]')].map((el) =>
        el.getAttribute('data-testid'),
      ),
    );

  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid=settings-category-button-layout]').click();

  // Save a texture-first arrangement as the first named layout.
  await page.locator('[data-testid=layout-right-properties-down]').click();
  await page.locator('[data-testid=layout-name-input]').fill('Texture first');
  await page.locator('[data-testid=layout-save]').click();
  await expect(page.locator('[data-testid=layout-preset-select] option')).toHaveCount(2);
  await expect(page.locator('[data-testid=layout-error]')).toHaveCount(0);

  // Reset, then save a second arrangement: hidden Prefabs tab and maximized Front.
  await page.locator('[data-testid=layout-reset]').click();
  await page.locator('[data-testid=layout-bottom-prefabs-visible]').uncheck();
  await page.locator('[data-testid=layout-viewport]').selectOption('front');
  await page.locator('[data-testid=layout-name-input]').fill('Front review');
  await page.locator('[data-testid=layout-save]').click();
  await expect(page.locator('[data-testid=layout-preset-select] option')).toHaveCount(3);

  // Applying the first layout restores its arrangement exactly enough for the
  // bounded model: texture-first sections, all bottom tabs and the quad grid.
  await page.locator('[data-testid=layout-preset-select]').selectOption({ label: 'Texture first' });
  await page.locator('[data-testid=layout-apply]').click();
  let order = await rightOrder();
  expect(order.indexOf('dock-textures-wrap')).toBeLessThan(order.indexOf('dock-properties-wrap'));
  await expect(page.locator('#bottom-tab-prefabs')).toHaveCount(1);
  await expect(page.locator('[data-testid=view-title-top]')).toBeVisible();
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');

  // The preset collection and active arrangement survive reload.
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  order = await rightOrder();
  expect(order.indexOf('dock-textures-wrap')).toBeLessThan(order.indexOf('dock-properties-wrap'));
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid=settings-category-button-layout]').click();
  await expect(page.locator('[data-testid=layout-preset-select] option')).toHaveCount(3);

  // Rename the second layout, update it with the current arrangement and delete it.
  await page.locator('[data-testid=layout-preset-select]').selectOption({ label: 'Front review' });
  await page.locator('[data-testid=layout-name-input]').fill('Inspection');
  await page.locator('[data-testid=layout-rename]').click();
  await expect(
    page.locator('[data-testid=layout-preset-select] option', { hasText: 'Inspection' }),
  ).toHaveCount(1);
  await page.locator('[data-testid=layout-update]').click();
  await expect(page.locator('[data-testid=layout-error]')).toHaveCount(0);
  await page.locator('[data-testid=layout-delete]').click();
  await expect(page.locator('[data-testid=layout-preset-select] option')).toHaveCount(2);
  await expect(
    page.locator('[data-testid=layout-preset-select] option', { hasText: 'Inspection' }),
  ).toHaveCount(0);

  // Duplicate names are rejected without destroying the existing preset.
  await page.locator('[data-testid=layout-name-input]').fill('Texture first');
  await page.locator('[data-testid=layout-save]').click();
  await expect(page.locator('[data-testid=layout-error]')).toContainText('already exists');
});

test('the settings window drags, resizes and reopens at the remembered geometry (T6.7, T6.9)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.keyboard.press('Control+,');
  const win = page.locator('[data-testid=settings-dialog]');
  await expect(win).toBeVisible();

  // Drag the window by its title bar.
  const before = await win.boundingBox();
  const bar = page.locator('[data-testid=floating-window-titlebar]');
  const barBox = await bar.boundingBox();
  await page.mouse.move(barBox!.x + 100, barBox!.y + 10);
  await page.mouse.down();
  await page.mouse.move(barBox!.x + 160, barBox!.y + 90, { steps: 4 });
  await page.mouse.up();
  const afterDrag = await win.boundingBox();
  expect(afterDrag!.x).toBeCloseTo(before!.x + 60, 0);
  expect(afterDrag!.y).toBeCloseTo(before!.y + 80, 0);

  // Resize from the south-east corner.
  const se = page.locator('[data-testid=floating-window-resize-se]');
  const seBox = await se.boundingBox();
  await page.mouse.move(seBox!.x + 3, seBox!.y + 3);
  await page.mouse.down();
  await page.mouse.move(seBox!.x + 83, seBox!.y + 43, { steps: 4 });
  await page.mouse.up();
  const afterResize = await win.boundingBox();
  expect(afterResize!.width).toBeCloseTo(afterDrag!.width + 80, 0);
  expect(afterResize!.height).toBeCloseTo(afterDrag!.height + 40, 0);

  // Close and reload: the geometry is remembered.
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.keyboard.press('Control+,');
  const reopened = await page.locator('[data-testid=settings-dialog]').boundingBox();
  expect(reopened!.x).toBeCloseTo(afterResize!.x, 0);
  expect(reopened!.y).toBeCloseTo(afterResize!.y, 0);
  expect(reopened!.width).toBeCloseTo(afterResize!.width, 0);
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
});

test('the settings search filters across categories (T6.9)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  await page.keyboard.press('Control+,');
  await page.locator('[data-testid=settings-search]').fill('snap');
  const results = page.locator('[data-testid=settings-search-results]');
  await expect(results).toBeVisible();
  await expect(page.locator('[data-testid=settings-snap-enabled]')).toBeVisible();
  await expect(page.locator('[data-testid=settings-rotation-snap]')).toBeVisible();
  // Hits are grouped under their category headings.
  await expect(results.getByText('Grid and Snap')).toBeVisible();
  await expect(results.getByText('Tools')).toBeVisible();

  // A miss says so; clearing the search returns to the category.
  await page.locator('[data-testid=settings-search]').fill('zzz-no-match');
  await expect(results.getByText(/No settings match/)).toBeVisible();
  await page.locator('[data-testid=settings-search]').fill('');
  await expect(page.locator('[data-testid=settings-category-general]')).toBeVisible();
  await page.locator('[data-testid=settings-search]').click();
  await page.keyboard.press('Escape');
});
