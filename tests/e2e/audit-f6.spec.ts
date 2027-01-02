import { expect, test, type Page } from '@playwright/test';
import { call, guest } from './help.ts';

const M = 1_000_000;
const form = (page: Page) => page.locator('#catch-up');
const field = (page: Page, name: string) => form(page).getByLabel(name);
const save = (page: Page) => form(page).getByRole('button', { name: 'Save these totals' }).click();
const sum = async (page: Page) => (await call(page, 'GET', '/records/2026')).body.sum;

test('F6: totals saved in another tab show up and survive a save here', async ({ page, context }) => {
  await guest(page); await page.goto('/records?year=2026'); await expect(field(page, 'Stock at the end')).toBeVisible();
  const other = await context.newPage(); await other.goto('/records?year=2026');
  await field(other, 'Stock at the start').fill('500'); await field(other, 'Everything bought').fill('2000'); await save(other);
  await expect(page.getByTestId('cogs')).toHaveText('$2,500.00');
  await field(page, 'Stock at the end').fill('300'); await save(page);
  await expect(page.getByText(/Totals for 2026 saved/)).toBeVisible();
  expect(await sum(page)).toMatchObject({ start: 500 * M, purchases: 2000 * M, end: 300 * M, cost: 2200 * M });
  await expect(page.getByTestId('cogs')).toHaveText('$2,200.00');
  await expect(field(page, 'Stock at the start')).toHaveValue(/^500/);
});

test('F6: a tab that heard nothing keeps the other totals, and asks about one changed twice', async ({ page }) => {
  await guest(page); await page.goto('/records?year=2026'); await expect(field(page, 'Stock at the end')).toBeVisible();
  // Written from this same tab, so the page is not told.
  await call(page, 'POST', '/records/2026/lump', { kind: 'opening', value: 500 * M });
  await field(page, 'Everything bought').fill('2000'); await save(page);
  await expect(page.getByTestId('cogs')).toHaveText('$2,500.00'); await expect(field(page, 'Stock at the start')).toHaveValue(/^500/);

  await field(page, 'Stock at the start').fill('700');
  await call(page, 'POST', '/records/2026/lump', { kind: 'opening', value: 600 * M });
  await save(page);
  await expect(form(page)).toContainText('This was also changed somewhere else.');
  expect((await sum(page)).start).toBe(600 * M);
  await form(page).getByRole('button', { name: 'Use mine' }).click();
  await expect(field(page, 'Stock at the start')).toHaveValue(/^700/); await save(page);
  await expect(page.getByTestId('cogs')).toHaveText('$2,700.00');
});
