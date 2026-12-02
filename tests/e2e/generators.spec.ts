import { expect, test } from '@playwright/test';

function brushCount(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate(() => {
    const project = JSON.parse(
      (window as unknown as { joole: { project(): string } }).joole.project(),
    ) as { document: { nodes: { kind: string }[] } };
    return project.document.nodes.filter((node) => node.kind === 'brush').length;
  });
}

test('the stairs generator dialog inserts brushes and undo restores (T5.50)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('[data-testid=editor-shell]')).toBeVisible();
  const before = await brushCount(page);

  // The generators live in the command palette (T5.1).
  await page.keyboard.press('Control+p');
  const input = page.locator('[data-testid="command-palette-input"]');
  await expect(input).toBeVisible();
  await input.fill('stairs');
  const item = page.locator('[data-testid="palette-generate-stairs"]');
  await expect(item).toBeVisible();
  await item.click();

  // The generator dialog opens with its parameter fields; the defaults are valid.
  const generate = page.locator('[data-testid="generator-generate"]');
  await expect(generate).toBeVisible();
  await generate.click();

  // The dialog closes and the stairs land in the document as one undo step.
  await expect(generate).not.toBeVisible();
  expect(await brushCount(page)).toBeGreaterThan(before);

  await page.keyboard.press('Control+z');
  expect(await brushCount(page)).toBe(before);
});
