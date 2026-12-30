import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { account, call, day, dialog, guest, PASSWORD, phone, recipes } from './help.ts';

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

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: `Summary for ${YEAR}` }).click()]);
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toContain('1632.55'); expect(text).toContain('Records, not tax advice'); expect(text.toLowerCase()).toContain('average');
  for (const f of ['purchases', 'stock', 'sales']) {
    const r = await page.evaluate((u) => fetch(u).then(async (x) => ({ s: x.status, t: await x.text() })), `/api/export/year/${YEAR}/${f}.csv`);
    expect(r.s).toBe(200); expect(r.t).toContain('Records, not tax advice');
  }

  await page.getByRole('button', { name: `Lock ${YEAR}` }).click();
  await expect(page.getByTestId('year-status')).toContainText('Locked.');
  await page.locator('#catch-up').getByLabel('Stock at the end').fill('1');
  await page.locator('#catch-up').getByRole('button', { name: 'Save these totals' }).click();
  await expect(page.locator('#catch-up').getByRole('alert')).toContainText(/lock/i);
  await page.getByRole('button', { name: `Unlock ${YEAR}` }).click();
  await expect(page.getByTestId('year-status')).not.toContainText('Locked.');
});

test('S28: recorded purchases plus a typed total warns about counting twice', async ({ page }) => {
  await guest(page);
  const { body } = await call(page, 'POST', '/materials', { name: 'Wax', unit: 'lb' });
  await page.goto(`/records?year=${YEAR}`);
  await catchUp(page, { 'Stock at the start': '0', 'Everything bought': '100', 'Stock at the end': '20' });
  await call(page, 'POST', '/purchases', { date: `${YEAR}-06-01`, supplier: '', delivery: 0, note: '', lines: [{ itemId: body.id, packs: 1_000_000, size: 1_000_000, unit: 'lb', cost: 9_000_000 }] });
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

test('S30: upgrade, decline, go back, pay, and every recipe wakes', async ({ page }) => {
  await account(page);
  const ids = await recipes(page, ['A', 'B', 'C', 'D', 'E']);
  await page.goto(`/recipes/${ids[4]}`);
  await expect(page.getByText('Paused on Free')).toBeVisible();
  await page.getByRole('link', { name: 'Wake all recipes' }).click();
  await expect(page.getByTestId('test-mode')).toHaveText('Local test mode. No card is charged.');
  await expect(page.getByText('$149 a year', { exact: true })).toBeVisible();
  await expect(page.getByLabel(/\$149 a year/)).toBeChecked();
  await expect(page.getByText('$19 a month', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Choose $149 a year' }).click();
  await page.waitForURL('**/checkout?id=*');
  await expect(page.getByTestId('test-mode')).toBeVisible();
  await page.getByLabel('Test card that is declined').check();
  await page.getByRole('button', { name: 'Finish test payment' }).click();
  await expect(page.getByTestId('declined')).toContainText('Nothing was charged');
  await expect(page.getByTestId('test-mode')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.plan.tier).toBe('free');
  await page.getByRole('link', { name: 'Go back' }).click();
  await page.getByLabel('$19 a month').check();
  await page.getByRole('button', { name: 'Choose $19 a month' }).click();
  await page.getByRole('button', { name: 'Finish test payment' }).click();
  await expect(page.getByTestId('paid')).toContainText('$19 a month');
  await expect(page.getByTestId('test-mode')).toBeVisible();
  const { body } = await call(page, 'GET', '/state');
  expect(body.plan.tier).toBe('paid'); expect(body.recipes.every((r: { status: string }) => r.status === 'working')).toBe(true);
  await page.getByRole('link', { name: 'Back to where I was' }).click();
  await expect(page).toHaveURL(new RegExp(`/recipes/${ids[4]}$`));

  // Cancel in two taps, change of mind, refund
  await page.goto('/settings#plan');
  await expect(page.getByTestId('plan-text')).toContainText('$19 a month');
  await page.getByRole('button', { name: 'Cancel plan' }).click();
  await dialog(page).getByRole('button', { name: 'Cancel plan' }).click();
  await expect(page.getByTestId('plan-text')).toContainText('Cancelled. Everything works until');
  await page.getByRole('button', { name: 'Keep my plan' }).click();
  await expect(page.getByTestId('plan-text')).toContainText('Renews on');
  await page.getByRole('button', { name: 'Get a full refund' }).click();
  await dialog(page).getByRole('button', { name: 'Refund and go to Free' }).click();
  await expect(page.getByTestId('plan-text')).toContainText('Free.');
});

test('S31: trial works once, ends in a choice of 3, and nothing is lost', async ({ page }) => {
  await account(page);
  await recipes(page, ['A', 'B', 'C', 'D', 'E']);
  await page.goto('/upgrade');
  await page.getByRole('button', { name: 'Try it free for 14 days' }).click();
  await page.waitForURL('**/bench');
  await expect(page.getByText(/Free trial until \w+ \d+, \d{4}\. No card on file/)).toBeVisible();
  await page.goto('/settings#plan');
  await page.getByRole('button', { name: 'End it now' }).click();
  await expect(page.getByText('Your free trial has ended.')).toBeVisible();
  await page.getByRole('link', { name: 'Choose which 3 keep working' }).click();
  for (const n of ['A', 'B', 'C']) await page.getByRole('checkbox', { name: new RegExp(`^${n} `) }).uncheck();
  for (const n of ['C', 'D', 'E']) await page.getByRole('checkbox', { name: new RegExp(`^${n} `) }).check();
  await page.getByRole('button', { name: 'Keep these working' }).click();
  await page.waitForURL('**/recipes');
  const { body } = await call(page, 'GET', '/state');
  expect(body.recipes).toHaveLength(5);
  expect(body.recipes.filter((r: { status: string }) => r.status === 'working').map((r: { name: string }) => r.name).sort()).toEqual(['C', 'D', 'E']);
  await page.goto('/upgrade');
  await expect(page.getByRole('button', { name: 'Try it free for 14 days' })).toHaveCount(0);
  expect((await call(page, 'POST', '/trial')).status).toBe(409);
});

test('S10: adding a fourth recipe by hand offers the trial, a plan, or saving it paused', async ({ page }) => {
  await guest(page);
  await recipes(page, ['A', 'B', 'C']);
  await page.goto('/recipes/new');
  await page.getByLabel('Product name').fill('Number four');
  await page.getByLabel('A batch makes').fill('1');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(dialog(page)).toContainText('Free keeps 3 recipes working');
  await dialog(page).getByRole('button', { name: 'Save it paused' }).click();
  await page.waitForURL(/recipes\/\d+$/);
  await expect(page.getByText('Paused on Free')).toBeVisible();
});

test('S32: export everything, then delete the account for good', async ({ page }) => {
  const email = await account(page);
  await recipes(page, ['=HYPERLINK("x")', 'Plain candle']);
  await page.goto('/settings');
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Recipes (CSV)' }).click()]);
  const text = readFileSync(await csv.path(), 'utf8');
  expect(text).toContain('Plain candle'); expect(text).not.toMatch(/(^|,|")=HYPERLINK/m);
  const [all] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Everything (JSON)' }).click()]);
  expect(JSON.stringify(JSON.parse(readFileSync(await all.path(), 'utf8')))).toContain('Plain candle');
  await page.getByRole('button', { name: 'Delete account' }).click();
  await dialog(page).getByLabel('Shop name').fill('wrong');
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await expect(dialog(page)).toContainText('exactly as shown');
  await dialog(page).getByLabel('Shop name').fill('My shop');
  await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  expect((await call(page, 'GET', '/state')).body.none).toBe(true);
  expect((await call(page, 'POST', '/login', { email, password: PASSWORD })).status).toBe(401);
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
