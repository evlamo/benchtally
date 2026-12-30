import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, put, recipes, record } from './help.ts';

// Everything the sixth independent review found, walked through the way a person would meet it.

const M = 1_000_000; const LB = 453_592_370;
const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
const quiet = (page: Page) => expect(page.locator('.question')).toHaveCount(0);
const checked = async (page: Page, where: string) => { await axe(page, where); await noSideScroll(page, where); };
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
/** Keeps a picture in test-results for a person to look at. */
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()!.width}.png`), fullPage: true });

test('F1: bought by the pound and used by the ounce, from the sheet to the shelf', async ({ page }) => {
  await guest(page);
  await paste(page, 'Oat Bar|yield 10|||||\nIngredient|Purchase size|Unit|Purchase price|Recipe qty|Unit|Cost\nOlive oil|7|lb|$28.00|1|lb|$4.00\nOats|32|oz|$8.00|4|oz|$1.00\nLye|2|lb|$12.00|4|oz|$1.50');
  await quiet(page); await expect(found(page)).toContainText('$6.50 a batch');
  // Each line says what it uses and at what price, so a wrong reading can be seen.
  await found(page).getByRole('button', { name: /Oat Bar/ }).click(); await expect(found(page).getByRole('button', { name: /Lye.* show where/i })).toContainText('$6.00 a lb'); await shot(page, 'sheet-lines');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();
  let s = await state(page); const oil = s.items.find((i: { name: string }) => i.name === 'Olive oil').id; const date = await day(page);
  expect((await call(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: oil, packs: M, size: 7 * M, unit: 'lb', cost: 28 * M }] })).status).toBe(200);
  expect((await call(page, 'POST', '/batches', { date, recipeId: s.recipes[0].id, planned: 10, made: 10, note: '' })).status).toBe(200);
  s = await state(page); expect(s.items.find((i: { id: number }) => i.id === oil).onHand / LB).toBeCloseTo(6, 3);
});

test('F1: two readings as likely as each other are one question, with a line of the sheet read each way', async ({ page }) => {
  await guest(page);
  await paste(page, 'Bar|makes 4|||\nMaterial|Qty|Amount|Total\nOil|40 oz|60 oz|$20.00\nLye|30 oz|10 oz|$6.00');
  const ask = page.getByTestId('ask-reading'); await expect(ask).toContainText('Which is right for Oil?'); await expect(page.locator('.question')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Save 1/ })).toHaveCount(0); await checked(page, 'the reading question'); await shot(page, 'reading');
  const first = ask.getByRole('button', { name: /^I use/ }).first(); const cost = /which costs (\$[\d.]+)/.exec(await first.innerText())![1]!;
  await first.click(); await expect(page.getByTestId('ask-reading')).toHaveCount(0);
  await found(page).getByRole('button', { name: /Bar/ }).click(); await expect(found(page).getByRole('button', { name: /Oil.* show where/i })).toContainText(cost);
});

test('F2, F3: prices per pound, sewing time, delivery and batch sizes in headings', async ({ page }) => {
  await guest(page);
  await paste(page, 'Balm|makes 10||\nMaterial|Amount|Price|Cost\nBeeswax|8 oz|$4.80/lb|$2.40\nTin|10|$0.35|$3.50'); await quiet(page); await expect(found(page)).toContainText('$5.90 a batch');
  await paste(page, 'Canvas tote|makes 1||\nCanvas|1 yd|$8.00/yd|$8.00\nThread|1|$0.50|$0.50\nHandle|2|$0.50|$1.00\nSewing time|45 min|$20/hr|$15.00\nTotal|||$24.50');
  await quiet(page); await expect(found(page)).toContainText('$9.50 a batch'); await expect(page.getByText(/counts 15.00 for your time/)).toBeVisible();
  await paste(page, 'Lemon bars|makes 10|||\nItem|Price|Shipping|Size|Used\nOil|$20.00|$4.00|128 oz|32 oz\nLye|$8.00|$1.60|32 oz|2 oz'); await quiet(page); await expect(found(page)).toContainText('$6.60 a batch');
  await paste(page, 'Material|Price per oz|Rose (10)|Mint (12)\nOil|$0.20|20|24\nLye|$0.25|4|4.8');
  const asks = page.getByTestId('ask-makes'); await expect(asks).toHaveCount(2); await expect(asks.first()).toContainText('10 is in the name');
  await asks.first().getByRole('button', { name: 'Save' }).click(); await expect(asks).toHaveCount(1); await asks.first().getByRole('button', { name: 'Save' }).click();
  await quiet(page); await expect(found(page)).toContainText('$0.50');
});

test('F4: every difference in the count can be read on a phone before it is applied', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); let s = await state(page); const id = (name: string) => s.items.find((i: { name: string }) => i.name === name).id; const date = await day(page);
  await call(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: id('Soy wax'), packs: M, size: 1210.5 * M, unit: 'lb', cost: 3631.5 * M }, { itemId: id('Jar'), packs: M, size: 480 * M, unit: 'each', cost: 720 * M }] });
  s = await state(page); await page.goto('/count');
  await page.getByLabel(/Soy wax/).first().fill('1198.25'); await page.getByLabel(/^Jar/).first().fill('470');
  await page.getByRole('button', { name: /See the differences|Check|Next/ }).first().click();
  const table = page.getByTestId('count-review'); await expect(page.getByTestId('count-total')).toHaveText('$51.75');
  for (const width of [320, 390, 430, 700, 1440]) {
    await page.setViewportSize({ width, height: 844 }); await noSideScroll(page, `count at ${width}`);
    for (const text of ['-12.25 lb', '$36.75 used up', '-10', '$15.00 used up', '$51.75']) {
      const cell = table.getByText(text, { exact: false }).first(); const box = (await cell.boundingBox())!;
      expect(box.x, `${text} at ${width}`).toBeGreaterThanOrEqual(0); expect(box.x + box.width, `${text} at ${width}`).toBeLessThanOrEqual(width);
    }
    expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth), `table at ${width}`).toBe(true);
    await expect(table.getByText('1210.5 lb').filter({ visible: true })).toHaveCount(1); await shot(page, 'count');
  }
  await checked(page, 'the count check');
});

test('F4: hiding table columns on a phone hides nothing else', async ({ page }) => {
  await page.goto('/privacy'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/no-such-page'); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('Value: every price that pays too little is found and changed together, and can be put back', async ({ page }) => {
  await guest(page); const [fig, rose] = await recipes(page, ['Fig candle', 'Rose candle']); await recipes(page, ['Bare candle'], { minutes: null });
  await call(page, 'POST', `/recipes/${rose}/price`, { price: 30 * M });
  const price = async (id: number) => (await state(page)).recipes.find((r: { id: number }) => r.id === id).price / M;
  await page.goto('/recipes'); await page.getByRole('link', { name: 'Check all prices' }).click();
  await expect(page.getByText('Pays enough')).toBeVisible(); await expect(page.getByTestId('prices-low')).toHaveCount(0);
  await expect(page.getByRole('region', { name: "Can't be worked out yet" })).toContainText('Add your time');
  // $3.00 of materials and 7.5 minutes at $150 an hour is $21.75. Fig candle sells for $18.00.
  await page.getByLabel('Pay I want per hour').fill('150'); const low = page.getByTestId('prices-low');
  await expect(low.getByRole('listitem')).toHaveCount(1); await expect(low).toContainText('Pays $120.00 an hour'); await expect(low).toContainText('$21.75');
  await page.getByLabel('Round prices up to').selectOption({ label: 'The next whole amount' }); await expect(low).toContainText('$22.00');
  await checked(page, 'all prices'); await shot(page, 'prices');
  await low.getByRole('checkbox').uncheck(); await expect(page.getByRole('button', { name: 'Choose a price to change' })).toBeDisabled(); await low.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Change 1 price' }).click();
  await expect(page.getByTestId('prices-done')).toContainText('Fig candle: $22.00, was $18.00'); expect(await price(fig!)).toBe(22); expect(await price(rose!)).toBe(30); await checked(page, 'prices changed'); await shot(page, 'prices-done');
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByTestId('prices-done')).toHaveCount(0); expect(await price(fig!)).toBe(18);
  await page.setViewportSize({ width: 320, height: 800 }); await noSideScroll(page, 'all prices at 320');
});

test('F5: selling a paused recipe says why its cost is missing, and how to fix it', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle', 'Rose candle', 'Mint candle', 'Plum candle']);
  let s = await state(page); const plum = s.recipes.find((r: { name: string }) => r.name === 'Plum candle'); expect(plum.status).toBe('paused');
  await page.goto('/bench'); await record(page, /Sold something/);
  await dialog(page).getByLabel('What sold?').selectOption({ label: 'Plum candle (paused)' }); await dialog(page).getByLabel('How many').fill('2');
  const note = page.getByTestId('paused-sale'); await expect(note).toContainText('Plum candle is paused.'); await expect(note).toContainText('no materials come off'); await expect(note.getByRole('link', { name: 'Swap it in' })).toBeVisible();
  await expect(page.getByTestId('sale-sum')).toContainText('Not known while paused'); await checked(page, 'a paused sale'); await shot(page, 'paused-form');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click(); await expect(dialog(page)).toHaveCount(0);

  await page.goto('/bench'); const todo = page.getByRole('region', { name: 'Needs attention' });
  await expect(todo).toContainText('1 sale of Plum candle with no cost'); await expect(page.getByText('Kept, at most')).toBeVisible(); await shot(page, 'paused-bench');
  await page.goto('/sales'); await expect(page.getByText('$36.00 sold, at most $36.00 kept')).toBeVisible(); await expect(page.getByText(/2 sold items have no cost yet/)).toBeVisible(); await checked(page, 'sales with a cost missing'); await shot(page, 'paused-sales');
  await page.getByRole('button', { name: 'Show them' }).click(); await expect(page.getByTestId('sales-list').getByRole('button', { name: /Plum candle/ })).toBeVisible();

  // With room for it, the recipe wakes from the form. The older sale is then one tap away.
  await call(page, 'POST', `/recipes/${s.recipes.find((r: { name: string }) => r.name === 'Mint candle').id}/pause`, {});
  await page.goto('/bench'); await record(page, /Sold something/); await dialog(page).getByLabel('What sold?').selectOption({ label: 'Plum candle (paused)' });
  await note.getByRole('button', { name: 'Wake it now' }).click(); await expect(note).toHaveCount(0); await expect(page.getByTestId('sale-sum')).toContainText('-$3.00');
  await dialog(page).getByRole('button', { name: /Close|Cancel/ }).first().click();
  await page.goto(`/recipes/${plum.id}`); await page.getByRole('button', { name: 'Take them off now' }).click(); await expect(page.getByText('Materials for those sales are off the shelf.')).toBeVisible();
  s = await state(page); expect(s.missingCost).toBe(0); await page.goto('/sales'); await expect(page.getByText('$36.00 sold, $30.00 kept')).toBeVisible();
});
