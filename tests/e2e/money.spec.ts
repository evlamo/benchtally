import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { call, day, dialog, file, guest, phone, recipes } from './help.ts';

const YEAR = new Date().getFullYear() - 1;
const catchUp = async (page: Page, v: Record<string, string>) => { const f = page.locator('#catch-up'); for (const [k, x] of Object.entries(v)) await f.getByLabel(k).fill(x); await f.getByRole('button', { name: 'Save these totals' }).click(); await expect(page.getByText(/Totals for \d+ saved/)).toBeVisible(); };

test('S28, S29: four totals give the year, it can be printed, downloaded and locked', async ({ page }) => {
  await guest(page);
  await page.goto(`/records?year=${YEAR}`);
  await expect(page.getByTestId('year-status')).toContainText('Nothing recorded');
  await catchUp(page, { 'Stock at the start': '210', 'Everything bought': '1,846.30', 'Taken for yourself': '35' });
  await expect(page.getByTestId('year-status')).toContainText('Not finished');
  await catchUp(page, { 'Stock at the end': '388.75' });
  await expect(page.getByTestId('cogs')).toHaveText('$1,632.55');
  await expect(page.getByTestId('cogs-2')).toHaveText('$1,632.55');
  await expect(page.getByTestId('year-status')).toContainText('Ready');
  await page.getByRole('button', { name: /Show the math: Cost of goods/ }).click();
  await expect(dialog(page)).toContainText('$1,632.55');
  await page.keyboard.press('Escape');

  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: `Summary for ${YEAR}` }).click()]);
  const text = readFileSync(await saved.path(), 'utf8');
  expect(text).toContain('1632.55'); expect(text).toContain('Records, not tax advice'); expect(text.toLowerCase()).toContain('average');
  for (const f of ['purchases', 'stock', 'sales']) {
    const r = await file(page, `/export/year/${YEAR}/${f}.csv`);
    expect(r.status).toBe(200); expect(r.text).toContain('Records, not tax advice');
  }

  await page.getByRole('button', { name: `Lock ${YEAR}` }).click();
  await expect(page.getByTestId('year-status')).toContainText('Locked.');
  await expect(page.locator('#catch-up')).toHaveCount(0);
  const refused = await call(page, 'POST', `/records/${YEAR}/lump`, { kind: 'closing', value: 1_000_000 });
  expect(refused.status).toBe(409); expect(refused.body.error.message).toMatch(/locked/i);
  await page.reload(); await expect(page.getByTestId('cogs')).toHaveText('$1,632.55');
  await page.getByRole('button', { name: `Unlock ${YEAR}` }).click(); await page.getByRole('dialog').getByRole('button', { name: `Unlock ${YEAR}` }).click();
  await expect(page.getByTestId('year-status')).not.toContainText('Locked.');
});

test('S28: recorded purchases plus a typed total warns about counting twice', async ({ page }) => {
  await guest(page); expect((await call(page, 'PATCH', '/shop', { recordsStart: `${YEAR}-01-01` })).status).toBe(200); // an older purchase would be asked about
  const { body } = await call(page, 'POST', '/materials', { name: 'Wax', unit: 'lb' });
  await page.goto(`/records?year=${YEAR}`);
  await catchUp(page, { 'Stock at the start': '0', 'Everything bought': '100', 'Stock at the end': '20' });
  expect((await call(page, 'POST', '/purchases', { date: `${YEAR}-06-01`, supplier: '', delivery: 0, note: '', lines: [{ itemId: body.id, packs: 1_000_000, size: 1_000_000, unit: 'lb', cost: 9_000_000 }] })).status).toBeLessThan(300);
  await page.reload();
  await expect(page.getByTestId('checklist')).toContainText('They may be counted twice.');
  await expect(page.locator('#catch-up')).toContainText('the same purchase may be counted twice');
});

test('S29: the records page prints on one page without the app around it', async ({ page }) => {
  test.skip(phone(page), 'printing is checked once');
  await guest(page);
  await page.goto(`/records?year=${YEAR}`);
  await catchUp(page, { 'Stock at the start': '210', 'Everything bought': '1846.30', 'Taken for yourself': '35', 'Stock at the end': '388.75' });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.rail')).toBeHidden();
  await expect(page.locator('#catch-up')).toBeHidden();
  await page.setViewportSize({ width: 700, height: 960 });
  await expect(page.getByRole('heading', { level: 1, name: `Year-end records ${YEAR}` })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print' }).locator('visible=true')).toHaveCount(0);
  const pdf = await page.pdf({ path: 'shots/records-print.pdf', format: 'Letter' });
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length).toBe(1);
});

test('S32: export everything, then delete the shop for good', async ({ page }) => {
  await guest(page);
  await recipes(page, ['=HYPERLINK("x")', 'Plain candle']);
  await page.goto('/settings');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('main').getByRole('button', { name: 'Recipes' }).click()]);
  const text = readFileSync(await csv.path(), 'utf8');
  expect(text).toContain('Plain candle'); expect(text).not.toMatch(/(^|,|")=HYPERLINK/m);
  const [all] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Everything (JSON)' }).click()]);
  expect(JSON.stringify(JSON.parse(readFileSync(await all.path(), 'utf8')))).toContain('Plain candle');
  await page.getByRole('button', { name: 'Delete shop' }).click();
  await dialog(page).getByLabel('Shop name').fill('wrong');
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await expect(dialog(page)).toContainText('exactly as shown');
  await dialog(page).getByLabel('Shop name').fill('My shop');
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await page.waitForURL('**/start');
  expect((await call(page, 'GET', '/state')).body.none).toBe(true);
});

test('settings are saved and change the numbers', async ({ page }) => {
  await guest(page);
  await recipes(page, ['A']);
  await page.goto('/settings');
  await page.getByLabel('Shop name').fill('Juniper & Co');
  await page.getByLabel('Your time is worth, per hour').fill('40');
  await page.getByLabel('Currency').selectOption('GBP');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Add a fee set' }).click();
  await dialog(page).getByLabel('Name').fill('Saturday market');
  await dialog(page).getByLabel('Percent of the order').fill('2.6');
  await dialog(page).getByRole('button', { name: 'Save fees' }).click();
  await expect(page.getByText('2.6% of the order')).toBeVisible();
  await page.goto('/recipes');
  await page.getByTestId('recipe-list').getByRole('link').first().click();
  await expect(page.getByText('One sold at £18.00')).toBeVisible();
  await expect(page.getByTestId('tape').first().getByRole('cell', { name: '£5.00' })).toBeVisible();
  void day;
});
