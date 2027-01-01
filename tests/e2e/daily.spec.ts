import { expect, test, type Page } from '@playwright/test';
import { call, day, dialog, guest, phone, recipes, record } from './help.ts';

const itemId = async (page: Page, name: string): Promise<number> => (await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === name).id;
const save = async (page: Page, name: string) => { await dialog(page).getByRole('button', { name, exact: true }).click(); await expect(dialog(page)).toHaveCount(0); };

test('S11 to S20 and S27: the whole worked example, typed by hand', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/start');
  await page.getByRole('button', { name: /Type one recipe/ }).click();
  await page.waitForURL('**/recipes/new');
  await page.getByLabel('Product name').fill('Fig candle');
  await page.getByLabel('A batch makes').fill('6');
  await page.getByLabel('Minutes a batch takes').fill('45');
  await page.getByLabel('Selling price').fill('18');
  await page.getByLabel('Selling fees').selectOption({ label: 'Online shop (example, check your own)' });
  const lines: [string, string, string, string][] = [['Wax', '3', 'lb', 'lb'], ['Jars', '6', 'each', 'each'], ['Wicks', '6', 'each', 'each'], ['Fragrance', '3', 'oz', 'oz']];
  for (const [i, [name, amount, u, by]] of lines.entries()) {
    if (i) await page.getByRole('button', { name: 'Add a material' }).click();
    const g = page.getByRole('group', { name: `Material ${i + 1}` });
    await g.getByLabel('Material', { exact: true }).selectOption('new');
    await g.getByLabel('Name').fill(name);
    await g.getByLabel('Bought by').selectOption(by);
    await g.getByLabel('Unit').selectOption(u);
    await g.getByLabel('Amount').fill(amount);
  }
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await page.waitForURL(/recipes\/\d+$/);
  await expect(page.getByText('Needs a price').first()).toBeVisible();

  // Starting stock, 5 lb worth $15
  await page.goto(`/shelf/${await itemId(page, 'Wax')}`);
  await expect(page.getByTestId('on-hand')).toHaveText('Not counted yet');
  await page.getByRole('button', { name: 'Set starting stock' }).click();
  await dialog(page).getByLabel('Amount').fill('5');
  await dialog(page).getByLabel('What it cost in total').fill('15');
  await save(page, 'Save starting stock');
  await expect(page.getByTestId('on-hand')).toHaveText('5 lb');

  // Wax with delivery, on its own order
  await record(page, /Bought supplies/);
  let d = dialog(page);
  await d.getByLabel('What did you buy?').selectOption({ label: 'Wax' });
  await d.getByLabel('Total paid').fill('28');
  await d.getByLabel('In each pack').fill('10');
  await d.getByLabel('Delivery').fill('4');
  await expect(d.getByText('$3.20 a lb with delivery')).toBeVisible();
  await d.getByRole('button', { name: 'Save purchase' }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId('average')).toHaveText('$3.13');

  // Everything else, as three lines. S18: packs.
  await record(page, /Bought supplies/);
  d = dialog(page);
  const buys: [string, string, string, string][] = [['Jars', '2', '36', '12'], ['Wicks', '1', '12', '100'], ['Fragrance', '1', '24', '16']];
  for (const [i, [name, packs, cost, size]] of buys.entries()) {
    if (i) await d.getByRole('button', { name: 'Add another line' }).click();
    const g = d.getByRole('group', { name: `Line ${i + 1}` });
    await g.getByLabel('What did you buy?').selectOption({ label: name });
    await g.getByLabel('Packs', { exact: true }).fill(packs);
    await g.getByLabel('Total paid').fill(cost);
    await g.getByLabel('In each pack').fill(size);
  }
  await d.getByRole('button', { name: 'Save purchase' }).click();
  await expect(d).toHaveCount(0);

  // S16: a batch says what it will use first
  await record(page, /Made a batch/);
  await expect(dialog(page).getByRole('row', { name: /Wax/ })).toContainText('12 lb');
  await save(page, 'Save batch');
  await expect(page.getByRole('status').filter({ hasText: 'Fig candle made' })).toBeVisible();
  let shop = (await call(page, 'GET', '/state')).body;
  const candle = shop.items.find((i: { name: string }) => i.name === 'Fig candle');
  expect(candle.value / 1e6).toBeCloseTo(23.62, 4);

  // S17: sell 4, then 5 with 2 in stock
  await record(page, /Sold something/);
  await dialog(page).getByLabel('How many').fill('4');
  await expect(page.getByTestId('sale-sum')).toContainText('-$7.89');
  await save(page, 'Save sale');
  await expect(page.getByText('Kept $48.36.')).toBeVisible();
  await record(page, /Sold something/);
  await dialog(page).getByLabel('How many').fill('5');
  await expect(page.getByTestId('sale-sum')).toContainText('3 will be made for this sale');
  await save(page, 'Save sale');
  await expect(page.getByText('3 made for this sale, materials taken off.')).toBeVisible();
  const sales = (await call(page, 'GET', '/sales')).body.sales;
  expect(sales[0].cost / 1e6).toBe(19.68);
  expect(sales[0].lines[0].made).toBe(3);
  expect(sales[1].cost / 1e6).toBe(15.75);
  await page.goto('/sales');
  await page.getByTestId('sales-list').getByRole('button', { name: /5 Fig candle/ }).click();
  await expect(page.getByTestId('sale-detail')).toContainText('3 made for this sale. Used 1.5 lb Wax');

  // S19: count the wax. The typed amount survives a reload and nothing changes before it is applied.
  await page.goto('/count');
  await page.getByLabel(/Wax found/).fill('10');
  await page.reload();
  await expect(page.getByLabel(/Wax found/)).toHaveValue('10');
  await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(page.getByTestId('count-review')).toContainText('10.5 lb');
  await expect(page.getByTestId('count-review')).toContainText('-0.5 lb');
  await expect(page.getByTestId('count-review')).toContainText('$1.57 used up');
  expect((await call(page, 'GET', '/state')).body.counts.moves).toBe(shop.counts.moves);
  await page.getByRole('button', { name: 'Apply this count' }).click();
  await page.waitForURL('**/shelf');

  // S27: both sums
  await page.goto(`/records?year=${await page.evaluate(() => new Date().getFullYear())}`); // the page's year: around New Year this computer can be in another one
  await expect(page.getByTestId('cogs')).toHaveText('$37.00');
  await expect(page.getByTestId('cogs-2')).toHaveText('$37.00');
  await expect(page.getByTestId('sum')).toContainText('$15.00');
  await expect(page.getByTestId('sum')).toContainText('$104.00');
  await expect(page.getByTestId('sum')).toContainText('-$82.00');
  await expect(page.getByTestId('year-status')).not.toContainText('Ready');
  shop = (await call(page, 'GET', '/state')).body;
  expect(shop.items.every((i: { onHand: number }) => i.onHand >= 0)).toBe(true);
});

test('S11: cost follows typing, and a line that cannot convert says what to enter', async ({ page }) => {
  await guest(page);
  await call(page, 'POST', '/materials', { name: 'Beeswax', unit: 'lb', price: { cost: 11_200_000, qty: 453_592_370 }, date: await day(page) });
  await call(page, 'POST', '/materials', { name: 'Olive oil', unit: 'l', price: { cost: 10_000_000, qty: 1_000_000_000 }, date: await day(page) });
  await page.goto('/recipes/new');
  await page.getByLabel('Product name').fill('Balm');
  await page.getByLabel('A batch makes').fill('10');
  const g = page.getByRole('group', { name: 'Material 1' });
  await g.getByLabel('Material', { exact: true }).selectOption({ label: 'Beeswax' });
  await g.getByLabel('Amount').fill('8');
  await expect(page.getByTestId('live-cost')).toHaveText('$0.56');
  await page.getByLabel('Waste').fill('10');
  await expect(page.getByTestId('live-cost')).toHaveText('$0.62');
  await page.getByLabel('Waste').fill('');
  await g.getByLabel('Unit').selectOption('tbsp');
  await g.getByLabel('Amount').fill('5');
  await g.getByRole('button', { name: 'Say how much 1 tbsp weighs' }).click();
  await dialog(page).getByLabel('weighs', { exact: true }).fill('9');
  await save(page, 'Save weight');
  await expect(page.getByTestId('live-cost')).toHaveText('$0.11');
  await page.getByRole('button', { name: 'Add a material' }).click();
  const h = page.getByRole('group', { name: 'Material 2' });
  await h.getByLabel('Material', { exact: true }).selectOption({ label: 'Olive oil' });
  await h.getByLabel('Unit').selectOption('oz');
  await h.getByLabel('Amount').fill('2');
  await expect(h.getByText('"oz" means weight')).toBeVisible();
  await h.getByRole('button', { name: 'switch to fl oz' }).click();
  await expect(page.getByTestId('live-cost')).toHaveText('$0.17');
  await page.getByLabel('A batch makes').fill('0');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByLabel('A batch makes')).toBeFocused();
  await expect(page.getByLabel('A batch makes')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('A batch makes').fill('10');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await page.waitForURL(/recipes\/\d+$/);
  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await page.getByLabel('Minutes a batch takes').fill('30');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page.getByText('Recipe saved.')).toBeVisible();
});

/** The example candle from the spec, at its exact cost of $23.62 a batch. */
async function candle(page: Page): Promise<number> {
  // The worked example sells with fees. The calculator chooses none for the maker, so they are typed.
  await page.goto('/calculator/candles'); await page.getByRole('button', { name: 'Change these' }).click();
  await page.getByLabel('Percent of the price').fill('9.5'); await page.getByLabel('For each order').fill('0.25'); await page.getByLabel('For each item').fill('0.20');
  await page.getByRole('button', { name: 'Save as a recipe' }).click();
  await page.waitForURL(/recipes\/\d+$/);
  return Number(page.url().split('/').pop());
}

test('S12, S13, S14: tape, math and price finder match the example', async ({ page }) => {
  const id = await candle(page);
  const tape = page.getByTestId('tape').first();
  for (const t of ['$3.94', '$2.16', '$2.50', '$9.40']) await expect(tape.getByRole('cell', { name: t })).toBeVisible();
  await page.getByRole('button', { name: /Show the math: What one/ }).click();
  await expect(dialog(page)).toContainText('$95.23');
  await expect(dialog(page)).toContainText('7.5');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Show the math: What a batch/ }).click();
  await expect(dialog(page)).toContainText('$23.62 / 6 made');
  await page.keyboard.press('Escape');
  await page.getByLabel('Pay I want per hour').fill('60');
  await expect(page.getByTestId('found-price')).toHaveText('$13.14');
  await page.getByRole('button', { name: 'Try it' }).click();
  expect((await call(page, 'GET', '/state')).body.recipes.find((r: { id: number }) => r.id === id).price).toBe(18_000_000);
  await page.getByRole('button', { name: 'Use this price' }).click();
  await expect(page.getByText('One sold at $13.14')).toBeVisible();
  await page.getByLabel('Try a price').fill('3');
  await expect(page.getByTestId('tape-loss')).toContainText('Sells for $3.00, costs');
  await expect(page.getByTestId('tape-loss')).toContainText('You lose');
});

test('S15: a dearer purchase lists each recipe with old and new cost and pay', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle', 'Pine candle']);
  await page.goto('/bench');
  await record(page, /Bought supplies/);
  const d = dialog(page);
  await d.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' });
  await d.getByLabel('In each pack').fill('10');
  await d.getByLabel('Total paid').fill('50');
  await d.getByRole('button', { name: 'Save purchase' }).click();
  await expect(page.getByTestId('ripple').getByRole('row')).toHaveCount(3);
  await expect(page.getByTestId('ripple')).toContainText('$3.00 to $4.00');
});

test('S16: a poor batch raises the cost of each good one', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Made a batch/);
  await dialog(page).getByLabel('How many came out').fill('5');
  await save(page, 'Save batch');
  const { body } = await call(page, 'GET', '/state');
  const c = body.items.find((i: { name: string }) => i.name === 'Fig candle');
  expect(c.onHand).toBe(5_000_000); expect(c.value).toBe(18_000_000);
});

test('S20: waste and gifts stay in cost of goods, personal use comes out on its own line', async ({ page }) => {
  await guest(page);
  const [id] = await recipes(page, ['Fig candle']);
  const d0 = await day(page);
  const state = (await call(page, 'GET', '/state')).body;
  const wax = state.items.find((i: { name: string }) => i.name === 'Soy wax').id; const jar = state.items.find((i: { name: string }) => i.name === 'Jar').id;
  await call(page, 'POST', '/purchases', { date: d0, supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: 1_000_000, size: 10_000_000, unit: 'lb', cost: 30_000_000 }, { itemId: jar, packs: 1_000_000, size: 24_000_000, unit: 'each', cost: 36_000_000 }] });
  await call(page, 'POST', '/batches', { date: d0, recipeId: id, planned: 6, made: 6, note: '' });
  await page.goto('/shelf');
  for (const why of ['Thrown away or broken', 'Given away', 'Kept for myself']) {
    await record(page, /Threw away or took home/);
    await dialog(page).getByLabel(why).check();
    await dialog(page).getByLabel('What was it?').selectOption({ label: 'Fig candle' });
    await dialog(page).getByLabel('Amount').fill('1');
    await save(page, 'Save');
  }
  await page.goto(`/records?year=${d0.slice(0, 4)}`);
  await expect(page.getByTestId('cogs')).toHaveText('$6.00');
  await expect(page.getByTestId('sum').getByRole('row', { name: /personal use/ })).toContainText('-$3.00');
  await expect(page.getByRole('row', { name: /Thrown away/ })).toContainText('$3.00');
  await expect(page.getByRole('row', { name: /Given away/ })).toContainText('$3.00');
});

test('S21: a late purchase shows its effect first, delete can be undone', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Sold something/);
  await dialog(page).getByLabel('How many').fill('6');
  await save(page, 'Save sale');
  const before = (await call(page, 'GET', '/sales')).body.sales[0].cost;
  await record(page, /Bought supplies/);
  const d = dialog(page);
  await d.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' });
  await d.getByLabel('In each pack').fill('10');
  await d.getByLabel('Total paid').fill('60');
  await d.getByLabel('Date').fill(await day(page, 1));
  await d.getByRole('button', { name: 'Save purchase' }).click();
  await expect(d.getByText('This changes numbers from before.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.counts.purchases).toBe(0);
  await d.getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(async () => (await call(page, 'GET', '/state')).body.counts.purchases).toBe(1);
  const after = (await call(page, 'GET', '/sales')).body.sales[0].cost;
  expect(after).toBeGreaterThan(before);

  await page.goto('/history?type=purchase');
  await page.getByRole('button', { name: /Delete Bought Soy wax/ }).click();
  await expect(dialog(page)).toContainText('This changes numbers from before.');
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Purchase deleted.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('history-list')).toContainText('Soy wax');
  expect((await call(page, 'GET', '/sales')).body.sales[0].cost).toBe(after);

  await page.getByRole('button', { name: /Edit Bought Soy wax/ }).click();
  await expect(dialog(page).getByLabel('Total paid')).toHaveValue('60');
  await dialog(page).getByLabel('Total paid').fill('30');
  await dialog(page).getByRole('button', { name: 'Save purchase' }).click();
  await dialog(page).getByRole('button', { name: 'Save anyway' }).click();
  await expect.poll(async () => (await call(page, 'GET', '/sales')).body.sales[0].cost).toBeLessThan(after);
});

test('S26: Bench ranks by pay, points at what needs doing, and starts empty with one step', async ({ page }) => {
  await guest(page);
  await page.goto('/bench');
  await expect(page.locator('main').getByRole('link', { name: 'Paste my spreadsheet' })).toBeVisible();
  await recipes(page, ['Fig candle']);
  await recipes(page, ['Slow candle'], { minutes: 400_000_000 });
  await recipes(page, ['No time yet'], { minutes: null });
  await page.reload();
  const rows = page.locator('.payrow');
  await expect(rows.nth(0)).toContainText('Fig candle');
  await expect(rows.nth(1)).toContainText('Slow candle');
  await expect(rows.nth(2)).toContainText('Add your time');
  await page.getByRole('region', { name: 'Needs attention' }).getByRole('link', { name: /No time yet/ }).click();
  await expect(page.getByRole('heading', { name: 'No time yet', level: 1 }).locator('visible=true')).toBeVisible();
  void phone;
});

test('someone who never counted stock gets costs and no alarms, and stock value shows its math', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Sold something/);
  await save(page, 'Save sale');
  await expect(page.getByText('Kept $15.00.')).toBeVisible();
  await page.goto('/bench');
  await expect(page.getByTestId('best-pay')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/below zero|short|stock is fine/i);
  await expect(page.locator('main')).toContainText('No selling fees are counted for it');
  await expect(page.getByRole('link', { name: 'Count your shelf' })).toBeVisible();
  await page.goto('/shelf');
  await expect(page.locator('main')).toContainText('Not counted yet');
  await expect(page.locator('main .loss')).toHaveCount(0);
  await call(page, 'POST', '/openings', { itemId: await itemId(page, 'Soy wax'), qty: 4_535_923_700, value: 30_000_000 });
  await page.reload();
  await page.getByRole('button', { name: /Show the math: What the shelf is worth/ }).click();
  await expect(dialog(page)).toContainText('Soy wax');
  await expect(dialog(page)).toContainText('$');
});
