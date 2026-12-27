import { expect, test } from '@playwright/test';

// What someone opening Plan maison for the first time gets. The other specs start with every tool shown and
// openPlan3D's settings (playwright.config.ts); these start with nothing stored.
test.use({ storageState: { cookies: [], origins: [] } });

test('a first visit shows the simple editor, and "Show all tools" is remembered', async ({ page }) => {
  await page.goto('/editor');
  const start = page.locator('[data-start-panel]');
  await expect(start.getByRole('button')).toHaveCount(3);
  // The everyday tools are there, the expert ones are not.
  for (const name of [/^Draw Wall/, /Import a plan PDF or image/, /Show all tools/]) await expect(page.getByRole('button', { name }).first()).toBeVisible();
  const expert = [page.getByRole('button', { name: 'Snap to Grid', exact: true }), page.getByRole('button', { name: 'Toggle Element List', exact: true })];
  for (const tool of expert) await expect(tool).toBeHidden();
  const file = page.getByRole('button', { name: 'File', exact: true }), svg = page.getByRole('button', { name: 'Export as SVG', exact: true });
  await file.click();
  await expect(page.getByRole('button', { name: 'Export as PDF', exact: true })).toBeVisible();
  await expect(svg).toBeHidden();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Show all tools', exact: true }).click();
  await page.reload();
  for (const tool of expert) await expect(tool).toBeVisible();
  await file.click();
  await expect(svg).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Hide expert tools', exact: true }).click();
  for (const tool of expert) await expect(tool).toBeHidden();
});

test('a first visit draws to the centimetre and measures between the walls', async ({ page }) => {
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Show all tools', exact: true }).click();
  await expect(page.getByTitle('Switch snap step: 1 cm grid or 10 cm (S)', { exact: true })).toHaveText('1 cm');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'Dimensions', exact: true }).click();
  await expect(settings.getByRole('button', { name: /^Edge to edge/i })).toHaveClass(/bg-slate-700/);
});
