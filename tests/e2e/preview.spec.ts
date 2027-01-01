import { expect, test, type Page } from '@playwright/test';
import { call, guest, noSideScroll, recipes } from './help.ts';

const save = (p: Page) => p.locator('.savebar .btn');
const paste = async (p: Page, file: string) => {
  await p.getByLabel('Paste your sales').fill(file);
  await p.getByRole('button', { name: 'Read my sales' }).click();
};
const open = async (p: Page, file: string) => { await p.goto('/sales/import'); await paste(p, file); };
const finish = async (p: Page) => {
  await save(p).click(); await expect(p.getByRole('heading', { name: /sales? added/ }).first()).toBeVisible();
  return (await call(p, 'GET', '/sales')).body.sales;
};
const interrupt = (page: Page, key: string, fail = false) => page.evaluate(({ key, fail }) => {
  const json = Response.prototype.json;
  Response.prototype.json = async function () {
    const data = await json.call(this);
    if (data && key in data) {
      Response.prototype.json = json;
      if (fail) throw Error('Lost reply');
      await new Promise(r => setTimeout(r, 1500));
    }
    return data;
  };
}, { key, fail });
const first = 'Date,Item,Price,Other price\n2026-04-10,Fig,10,11';
for (const order of [false, true]) test(`1500 ms late: keep the chosen ${order ? 'order number' : 'price'} through saving`, async ({ page }) => {
  await guest(page);
  const file = order ? 'Date,Web Ref,Order ID,Item,Price\n2026-04-10,A1,I1,Fig,10' : first;
  await open(page, file);
  if (order) await page.getByRole('button', { name: /Web Ref/ }).click();
  await finish(page);
  await page.goto('/sales/import'); await interrupt(page, 'columns');
  await paste(page, order ? 'Date,Web Ref,Order ID,Item,Price\n2026-05-01,C3,I3,Tin,8\n2026-05-01,C3,I3,Jar,9' : first.replace('04-', '05-').replace(',10,11', ',20,21'));
  await expect.soft(page.getByText(/Reading saved choices/)).toBeVisible({ timeout: 800 });
  await expect.soft(save(page)).toHaveCount(0, { timeout: 100 });
  if (order) {
    await expect(page.getByTestId('choose-order')).toContainText(/join.*rows.*Row 2/i);
    await page.getByRole('button', { name: /Order ID/ }).click();
  } else await page.getByLabel(/^Price each/).selectOption('3');
  await page.waitForTimeout(1650);
  await expect(save(page)).toBeEnabled();
  expect((await finish(page))[0]).toMatchObject(order ? { total: 17e6, orderNo: 'I3' } : { total: 21e6 });
});

test('wait for listings before date, price meaning or recipe choices, and ignore the abandoned file', async ({ page }) => {
  await guest(page); await recipes(page, ['Pot']); await page.goto('/sales/import'); await interrupt(page, 'known');
  await paste(page, 'Date,Item,Qty,Amount\n02/03/26,Fig,2,30');
  await expect(page.getByText(/Reading saved choices/)).toBeVisible({ timeout: 1000 });
  await expect(page.locator('main select, main input, .savebar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Use another file' }).click(); await paste(page, first);
  await page.getByLabel(/^Price each/).selectOption('3'); await page.getByLabel(/^Fig/).selectOption({ label: 'Pot' });
  await page.waitForTimeout(1700); await expect(page.getByLabel(/^Fig/).locator('option:checked')).toHaveText('Pot');
  expect((await finish(page))[0].total).toBe(11e6);
});

for (const sales of [true, false]) test(`${sales ? 'sales' : 'recipes'}: a missing reply must not look like empty choices`, async ({ page }) => {
  await guest(page); await page.goto(sales ? '/sales/import' : '/import'); await interrupt(page, 'columns', true);
  if (sales) await paste(page, first);
  else {
    await page.getByLabel('Paste cells').fill('Product,Material,Amount,Unit,Price\nPot,Clay,1,each,3');
    await page.getByRole('button', { name: 'Read my sheet' }).click();
  }
  await expect(page.getByText(/could not read saved choices/i)).toBeVisible(); await expect(save(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByText(sales ? 'Which column is which?' : /Found 1 recipe/).first()).toBeVisible();
});

test('opening a local file also waits before accepting pasted cells', async ({ page }) => {
  await guest(page); await page.goto('/sales/import');
  await page.evaluate(() => { const old = File.prototype.arrayBuffer; File.prototype.arrayBuffer = async function () { await new Promise(r => setTimeout(r, 1500)); return old.call(this); }; });
  await page.getByLabel('CSV or Excel file').setInputFiles({ name: 'file.csv', mimeType: 'text/csv', buffer: Buffer.from(first) });
  await expect(page.getByLabel('Paste your sales')).toBeDisabled({ timeout: 800 });
  await expect(page.getByRole('button', { name: 'Read my sales' })).toBeDisabled();
  await expect(save(page)).toBeEnabled();
});

const repeated = 'Date,Sale #,Item,Total\n2026-03-05,1,Fig,30\n2026-03-05,1,Pot,30\n2026-03-08,2,Fig,10';
for (const whole of [true, false]) test(`repeated totals: ${whole ? 'whole order' : 'each line'}`, async ({ page }) => {
  await guest(page); await open(page, repeated.replace('Sale #', 'Order ID'));
  await expect(save(page)).toBeDisabled(); await page.locator('.savebar').getByText('Show me').click();
  const q = page.getByTestId('scope'); await expect(q.locator('button').first()).toBeFocused();
  await expect(q).toContainText('$70.00'); await expect(q).toContainText('$40.00'); await noSideScroll(page, 'totals');
  await q.getByRole('button', { name: whole ? /whole order/i : /each line/i }).click();
  const rows = await finish(page); expect(rows).toHaveLength(2); expect(rows[1].total).toBe(whole ? 30e6 : 60e6);
});

test('order totals need a pick and unused amounts come first without revealing hidden values', async ({ page }) => {
  await guest(page); await open(page, repeated.replace('Total', 'Order Total'));
  await expect(page.locator('.savebar')).toContainText('Pick the price column'); await expect(save(page)).toBeDisabled();
  await open(page, 'Date,Item,Price,Buyer,Tip,Gift wrap,Discount %,Other\n2026-04-01,Fig,40,ZZ123,2,3,10,BLUE');
  await expect(page.getByTestId('unused')).toContainText('Not counted: Tip, Gift wrap, Discount %');
  await expect(page.locator('main')).not.toContainText('ZZ123'); await expect(page.locator('main')).not.toContainText('Not in this file');
  await expect(page.getByLabel(/^Order number/).locator('option:checked')).toHaveText('None found');
  await page.getByLabel(/^Postage charged/).selectOption('4'); await expect(page.getByTestId('unused')).not.toContainText('Tip');
  await page.getByLabel(/^Postage charged/).selectOption(''); expect((await finish(page))[0].total).toBe(40e6);
});

test('compare the saved and changed items and show the risk of skipping sales', async ({ page }) => {
  await guest(page); const file = 'Date,Order,Item,Price\n2026-04-01,A1,Fig,10';
  await open(page, file); await finish(page); await open(page, file.replace('Fig,10', 'Tin,8'));
  const note = page.getByTestId('again'); await expect(note).toContainText('Is this order already recorded?');
  await page.locator('.savebar').getByText('Show me').click(); await expect(note.locator('button').first()).toBeFocused();
  await expect(note).toContainText(/Saved:.*2026-04-01.*A1.*Fig.*10.00.*Row 2.*Tin.*8.00/);
  await expect(note).toContainText('Skip 1 sale worth $8.00'); await expect(note).toContainText('Different: items, amount');
  await note.getByRole('button', { name: "Yes, it's the same sale. Skip it." }).click(); await expect(save(page)).toBeDisabled();
  await note.getByRole('button', { name: "No, it's a different sale. Add it." }).click(); expect(await finish(page)).toHaveLength(2);
});

test('a lost reply after a write does not promise nothing was saved', async ({ page }) => {
  await guest(page); await open(page, first); await expect(save(page)).toBeEnabled(); await interrupt(page, 'added', true); await save(page).click();
  await expect(page.locator('.savebar')).toContainText('Check Sales'); await expect(page.locator('main')).not.toContainText(/nothing (?:is |was )?saved|didn.t save/i);
  await page.getByRole('button', { name: 'Try again', exact: true }).click(); await expect(page.getByTestId('repeats')).toBeVisible();
  expect((await call(page, 'GET', '/sales')).body.sales).toHaveLength(1);
});
