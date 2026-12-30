import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import { account, call, recipes, sheet as fixture } from './help.ts';

// Takes pictures of every screen at phone and desk size into shots/. It checks nothing.

const SIZES = { phone: { width: 390, height: 844 }, desk: { width: 1440, height: 900 } };
async function shoot(page: Page, name: string, full = true) {
  for (const [k, v] of Object.entries(SIZES)) {
    await page.setViewportSize(v);
    await page.waitForTimeout(650);
    await page.screenshot({ path: `shots/${name}-${k}.png`, fullPage: full });
  }
}

test('public pages', async ({ page }) => {
  for (const [name, path] of [['landing', '/'], ['calc-candles', '/calculator/candles'], ['calc-jewelry', '/calculator/jewelry'], ['compare', '/compare'], ['pricing', '/pricing'], ['start', '/start'], ['signup', '/signup'], ['login', '/login'], ['reset', '/reset'], ['mail', '/local-mail'], ['privacy', '/privacy'], ['missing', '/nope']] as const) {
    await page.goto(path);
    await shoot(page, name);
  }
});

test('empty shop', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => fetch('/api/guest', { method: 'POST' }));
  for (const [name, path] of [['empty-bench', '/bench'], ['empty-recipes', '/recipes'], ['empty-shelf', '/shelf'], ['empty-sales', '/sales'], ['empty-records', '/records'], ['empty-history', '/history'], ['new-recipe', '/recipes/new'], ['import-1', '/import'], ['sales-import-1', '/sales/import']] as const) {
    await page.goto(path);
    await shoot(page, name);
  }
});

test('import', async ({ page }) => {
  await page.goto('/start');
  await page.getByLabel('Paste cells').fill(readFileSync('tests/fixtures/5-body-butter-two-tables.csv', 'utf8'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  await page.getByTestId('found').waitFor();
  await shoot(page, 'import-2');
});

test('sample shop', async ({ page }) => {
  await page.goto('/start');
  await page.getByRole('button', { name: 'Look around a sample shop' }).click();
  await page.waitForURL('**/bench');
  for (const [name, path] of [['bench', '/bench'], ['recipes', '/recipes'], ['recipe', '/recipes/1'], ['shelf', '/shelf'], ['count', '/count'], ['sales', '/sales'], ['history', '/history'], ['records', '/records'], ['settings', '/settings']] as const) {
    if (name === 'recipe') { await page.goto('/recipes'); await page.getByTestId('recipe-list').getByRole('link').first().click(); } else await page.goto(path);
    await page.waitForTimeout(300);
    await shoot(page, name);
  }
  await page.goto('/shelf'); await page.locator('.rows a').first().click(); await shoot(page, 'shelf-item');
  await page.goto('/bench'); await page.setViewportSize(SIZES.desk);
  await page.locator('.pagehead').getByRole('button', { name: 'Record' }).click(); await shoot(page, 'record-menu', false);
  await page.getByRole('button', { name: /Made a batch/ }).click(); await shoot(page, 'form-batch', false);
  await page.keyboard.press('Escape');
  await page.setViewportSize(SIZES.desk);
  await page.locator('.pagehead').getByRole('button', { name: 'Record' }).click(); await page.getByRole('button', { name: /Sold something/ }).click(); await page.getByRole('button', { name: 'Postage, discount, fees' }).click(); await shoot(page, 'form-sale', false);
  await page.keyboard.press('Escape');
  await page.setViewportSize(SIZES.desk);
  await page.locator('.pagehead').getByRole('button', { name: 'Record' }).click(); await page.getByRole('button', { name: /Bought supplies/ }).click(); await shoot(page, 'form-purchase', false);
});

test('plans, checkout, edges', async ({ page }) => {
  test.setTimeout(120_000);
  await account(page);
  const ids = await recipes(page, ['Fig candle', 'Wild Mountain Honey and Toasted Oat Goat Milk Bar with Calendula, extra large gift size', 'C', 'D', 'E']);
  await recipes(page, ['Tiny tin'], { price: 4_000_000, minutes: 60_000_000 });
  await recipes(page, ['Silver collar'], { price: 240_000_000, minutes: 900_000_000 });
  await page.goto('/recipes'); await shoot(page, 'edge-recipes');
  const all = (await call(page, 'GET', '/state')).body.recipes as { id: number; name: string }[];
  for (const [n, name] of [['Tiny tin', 'edge-loss'], ['Silver collar', 'edge-240']]) { await page.goto(`/recipes/${all.find((r) => r.name === n)!.id}`); await shoot(page, name!); }
  await page.goto(`/recipes/${ids[1]}`); await shoot(page, 'edge-long');
  await page.getByRole('button', { name: /Show the math/ }).first().click(); await shoot(page, 'math', false);
  await page.goto('/upgrade'); await shoot(page, 'upgrade');
  await page.getByRole('button', { name: /^Choose .149/ }).click(); await page.waitForURL('**/checkout*'); await shoot(page, 'checkout');
  await page.getByLabel('Test card that is declined').check(); await page.getByRole('button', { name: 'Finish test payment' }).click(); await page.getByTestId('declined').waitFor(); await shoot(page, 'declined');
  await page.goto('/upgrade'); await page.getByRole('button', { name: 'Try it free for 14 days' }).click(); await page.waitForURL((u) => u.pathname !== '/upgrade'); await page.goto('/bench'); await shoot(page, 'trial-bench');
  await page.goto('/settings#plan'); await page.getByRole('button', { name: 'End it now' }).click(); await page.goto('/choose'); await shoot(page, 'choose');
  await page.goto('/upgrade'); await page.getByRole('button', { name: /^Choose .149/ }).click(); await page.getByRole('button', { name: 'Finish test payment' }).click(); await page.getByTestId('paid').waitFor(); await shoot(page, 'paid');
  await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill('Date,Order,Item,Quantity,Price\n12/03/2026,1,Fig candle,2,18.00\n12/14/2026,2,Mystery tin,1,9.00'); await page.getByRole('button', { name: 'Read my sales' }).click(); await shoot(page, 'sales-import-2');
  await page.goto('/import'); await page.getByLabel('Paste cells').fill(fixture('1-soap-blocks.csv')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await page.getByRole('button', { name: /Save \d/ }).click(); await page.getByText('What was added').waitFor(); await shoot(page, 'import-3');
});

test('review round 1', async ({ page }) => {
  test.setTimeout(120_000);
  const sizes = { phone: SIZES.phone, small: { width: 320, height: 700 }, desk: SIZES.desk };
  const all = async (name: string, full = false) => { for (const [k, v] of Object.entries(sizes)) { await page.setViewportSize(v); await page.waitForTimeout(500); await page.screenshot({ path: `shots/r1-${name}-${k}.png`, fullPage: full }); } };
  const read = async (name: string, rows: string[]) => {
    await page.goto('/import'); await page.getByLabel('Paste cells').fill(rows.map((r) => r.split('|').join('\t')).join('\n')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await page.waitForTimeout(500);
    await all(name, true);
    await page.setViewportSize(SIZES.phone); await page.getByRole('tab', { name: 'My sheet' }).click(); await page.screenshot({ path: `shots/r1-${name}-sheet-phone.png`, fullPage: true });
    await page.getByRole('button', { name: /Row 2, column 2/ }).click(); await page.waitForTimeout(400); await page.screenshot({ path: `shots/r1-${name}-cell-phone.png` }); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Start over' }).click();
  };
  await page.goto('/start'); await call(page, 'POST', '/guest');
  await read('side', ['Lavender Bomb (makes 12)||||Citrus Bomb (makes 12)||', 'Baking soda|2 lb|$1.20/lb||Baking soda|2 lb|$1.20/lb', 'Citric acid|1 lb|$2.80/lb||Citric acid|1 lb|$2.80/lb']);
  await read('unread', ['Mint Balm - 6 jars||', 'Wax|2 oz|$0.50/oz||Clay|3 oz', 'Mint oil|1 oz|$2.00/oz||Dye|1 oz']);
  await read('why', ['Item|Materials cost|Labor (hrs)|Price', 'Moonstone studs|$4.20|0.5|$28', 'Twist ring|$6.10|1|$45']);
  await recipes(page, ['Fig candle']); await recipes(page, ['Best candle'], { working: false, price: 40_000_000 }); await recipes(page, ['Pine candle']);
  const pine = (await call(page, 'GET', '/state')).body.recipes.find((r: { name: string }) => r.name === 'Pine candle');
  await call(page, 'PATCH', `/recipes/${pine.id}`, { name: pine.name, makes: 6, waste: 0, minutes: pine.minutes, price: pine.price, note: '', postage: 6_500_000, feeId: null, lines: pine.lines.map((l: { itemId: number; amount: number; unit: string }) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) });
  await page.goto('/bench'); await all('bench', true);
  const open = async (what: RegExp) => { await page.setViewportSize(SIZES.desk); await page.goto('/bench'); await page.locator('.pagehead').getByRole('button', { name: 'Record' }).click(); await page.getByRole('dialog').getByRole('button', { name: what }).click(); };
  await open(/Sold something/); await page.getByRole('button', { name: 'Add another item' }).click(); await all('sale');
  await page.getByTestId('sale-sum').scrollIntoViewIfNeeded(); await all('sale-sum');
  await open(/Made a batch/); await page.getByLabel('How many came out').fill('0'); await all('batch');
  await open(/Bought supplies/); await all('purchase');
  await open(/Threw away/); await all('waste');
  await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill('Date,Order,Item,Price\n2026-03-04,1,Fig candle,18.00\n2026-03-05,2,Pine candle,18.00'); await page.getByRole('button', { name: 'Read my sales' }).click(); await all('sales-import', true);
});

test('middle width', async ({ page }) => {
  await page.goto('/start'); await call(page, 'POST', '/sample');
  await page.setViewportSize({ width: 768, height: 1024 });
  for (const [name, path] of [['landing', '/'], ['bench', '/bench'], ['records', '/records']] as const) { await page.goto(path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(700); await page.screenshot({ path: `shots/${name}-tablet.png` }); }
  await page.goto('/recipes'); await page.getByTestId('recipe-list').getByRole('link').first().click(); await page.waitForTimeout(700); await page.screenshot({ path: 'shots/recipe-tablet.png' });
});

test('review round 5', async ({ page }) => {
  test.setTimeout(120_000);
  const sizes = { phone: SIZES.phone, small: { width: 320, height: 700 }, desk: SIZES.desk };
  const all = async (name: string, full = true) => { for (const [k, v] of Object.entries(sizes)) { await page.setViewportSize(v); await page.waitForTimeout(500); await page.screenshot({ path: `shots/r5-${name}-${k}.png`, fullPage: full }); } };
  const read = async (name: string, rows: string[]) => {
    await page.goto('/import'); await page.getByLabel('Paste cells').fill(rows.map((r) => r.split('|').join('\t')).join('\n')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await page.waitForTimeout(400);
    await all(name); await page.getByRole('button', { name: 'Start over' }).click();
  };
  await page.goto('/start'); await call(page, 'POST', '/guest'); await recipes(page, ['Fig candle']);
  await read('prices', ['Pine candle|makes 4|', 'Material|Amount|Price', 'Soy wax|2 lb|$5.00/lb', 'Wick|4|$0.25 each', 'Jar|4|']);
  await read('total', ['Rose soap|makes 10|', 'Material|Amount|Price', 'Oil|16 oz|$0.20/oz', 'Lye|4 oz|$0.50/oz', 'Total||$9.00']);
  await read('differs', ['Rose Bar|makes 4|||', 'Item|Qty|Unit|Price per lb|Cost', 'Oil|16|lb|$4.00|$4.00', 'Clay|1|lb|$2.00|$2.00']);
  await read('unused', ['Bar|makes 4|||', 'Material|Amount|Qty|Price per oz', 'Oil|16 oz|21|$0.20', 'Lye|4 oz|7|$0.50']);
  const form = async (what: RegExp) => { await page.setViewportSize(SIZES.desk); await page.goto('/bench'); await page.locator('.pagehead').getByRole('button', { name: 'Record' }).click(); await page.getByRole('dialog').getByRole('button', { name: what }).click(); };
  await form(/Sold something/); await page.getByLabel('Price each').fill(''); await page.getByTestId('sale-sum').scrollIntoViewIfNeeded(); await all('sale', false);
  await form(/Bought supplies/); const box = page.getByRole('dialog'); await box.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' }); await box.getByLabel('Total paid').fill('50'); await box.getByLabel('In each pack').fill('10'); await box.getByRole('button', { name: 'Save purchase' }).click(); await page.getByTestId('ripple').waitFor(); await all('ripple', false);
  await page.goto('/records'); await all('records'); await page.goto('/'); await all('landing');
});
