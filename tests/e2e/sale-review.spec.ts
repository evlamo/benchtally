import { expect, test, type Page } from '@playwright/test';
import { call, guest, noSideScroll, recipes } from './help.ts';

async function read(page: Page, file: string) {
  await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill(file);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByLabel(/^Price each/)).toBeVisible();
}
const save = (page: Page) => page.locator('.savebar .btn');
async function finish(page: Page) {
  await save(page).click();
  await expect(page.getByRole('heading', { name: /sales? added/ }).first()).toBeVisible();
  return (await call(page, 'GET', '/sales')).body.sales;
}
for (const [value, asks] of [['Yes', 'does "Yes" on row 2'], ['2026-03-07', 'does the date on row 2']] as const) {
  test(`Payment status ${value} is asked about and a paid sale stays`, async ({ page }) => {
    await guest(page);
    await read(page, `Date,Order ID,Item,Price,Payment status\n2026-03-05,1,Fig,10,${value}\n2026-03-06,2,Pot,20,No`);
    const q = page.getByTestId('status-question'); await expect(q).toHaveCount(1); await expect(q).toContainText(asks);
    await expect(save(page)).toBeDisabled();
    await q.getByRole('button', { name: 'No, keep it' }).click();
    await expect(page.getByTestId('canceled')).toContainText('0 sales left out');
    await expect(save(page)).toBeEnabled();
  });
}
for (const manual of [false, true]) for (const value of ['Yes', 'Y', 'x', '2026-03-07']) {
  test(`${manual ? 'pick a flag' : 'read Cancelled Y/N'}: ${value} leaves only the $10 sale`, async ({ page }) => {
    await guest(page);
    await read(page, `Date,Order ID,Item,Price,${manual ? 'Flag' : 'Cancelled Y/N'}\n2026-03-05,1,Fig,10,No\n2026-03-06,2,Pot,20,${value}`);
    const field = page.getByLabel(/^Canceled or status/);
    if (manual) await field.selectOption('4', { timeout: 2000 });
    await expect(field).toHaveValue('4');
    if (value === 'x') {
      await expect(save(page)).toBeDisabled(); await page.getByText('Show me').click();
      const q = page.getByTestId('status-question'); await expect(q).toContainText('x');
      await expect(q.locator('button').first()).toBeFocused();
      await q.getByText('No, keep it').click(); await expect(page.getByTestId('sales-totals')).toContainText('$30.00');
      await q.getByText('Yes, leave it out').click();
    }
    await expect(page.getByTestId('canceled')).toContainText('1 sale left out');
    await expect(page.locator('#left-out')).toContainText('1 canceled order: 2 (rows: 3)');
    await expect(page.locator('.savebar')).toContainText('1 sale, $10.00');
    expect(await finish(page)).toMatchObject([{ orderNo: '1', total: 10e6 }]);
  });
}
const pair = 'Date,Order ID,Item,Amount paid\n2026-03-05,1,Fig,20\n2026-03-05,1,Pot,20';
test('a price picked by hand still needs the whole order check', async ({ page }) => {
  await guest(page); await read(page, pair); await page.getByLabel(/^Price each/).selectOption('3');
  await expect(page.getByTestId('scope')).toContainText('Each line: $40.00'); await expect(save(page)).toBeDisabled();
  await page.getByText('Whole order: $20.00').click(); expect((await finish(page))[0].total).toBe(20e6);
});
test('whole order changes the field, explanation and sum beside Save', async ({ page }) => {
  await guest(page); await read(page, pair.replace('Amount paid', 'Total'));
  await page.getByText('Whole order: $20.00').click();
  await expect(page.locator('.fields').first()).not.toContainText(/Total for the line|Price times how many/);
  await expect(page.locator('.savebar')).toContainText('1 sale, $20.00'); expect((await finish(page))[0].total).toBe(20e6);
});
test('a missing price points to the amount, and a long note expands without private values', async ({ page }) => {
  await guest(page); await read(page, pair.replace('Amount paid', 'Tip,Order Total').replaceAll(',20', ',2,20'));
  await expect(page.getByLabel(/^Price each/).locator('..').locator('.err')).toContainText('Order Total');
  await read(page, 'Date,Item,Price,Buyer,Color,Size,Notes,Card holder,Tax,Tip\n2026-03-05,Fig,20,ZZ123,Blue,M,XYZ,CC555,2,1');
  const note = page.getByTestId('unused'); await expect(note).toContainText('Not counted: Tax, Tip');
  await expect(note).not.toContainText('Card holder'); await note.getByText(/Show all/).click();
  await expect(note).toContainText('Card holder'); await expect(page.locator('main')).not.toContainText(/ZZ123|CC555/);
});
test('equal sales with no numbers: follow the advice and add only the new pair', async ({ page }) => {
  const file = 'Date,Item,Price\n2026-03-05,Pot,10\n2026-03-05,Pot,10';
  await guest(page); await read(page, file); expect(await finish(page)).toHaveLength(2);
  await read(page, file); await expect(save(page)).toBeDisabled();
  await expect(page.getByTestId('repeats')).toContainText('unique order number');
  await expect(page.locator('main')).not.toContainText(/already here/i);
  const numbered = 'Date,Item,Price,Order ID\n2026-03-05,Pot,10,N1\n2026-03-05,Pot,10,N2';
  await read(page, numbered); await page.getByText(/No, these are different/).click();
  expect(await finish(page)).toHaveLength(4); await read(page, numbered);
  await expect(page.getByTestId('repeats')).toContainText('2 orders are already here'); await expect(save(page)).toBeDisabled();
});
test('Bench rates keep the row padding at four widths and say the unit once', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench');
  const rate = page.locator('.payrow .pay').first(); await rate.waitFor(); await page.evaluate(() => document.fonts.ready);
  for (const width of [390, 820, 1366, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    for (const amount of ['$118.09', '$1,118.09']) {
      const gap = await rate.evaluate((e, amount) => {
        e.firstChild!.textContent = amount; const r = document.createRange(); r.selectNodeContents(e);
        return e.parentElement!.getBoundingClientRect().right - r.getBoundingClientRect().right;
      }, amount);
      expect.soft(gap, `${width} ${amount}`).toBeCloseTo(16, 0); await noSideScroll(page, 'Bench');
    }
  }
  await expect(page.getByTestId('best-pay')).toContainText('/hr');
  await expect(page.getByTestId('best-pay').locator('..')).not.toContainText('an hour');
});
