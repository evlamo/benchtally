import { expect, test } from '@playwright/test';
import { call, guest, recipes } from './help.ts';

test('a late year cannot take away the totals being typed for another year', async ({ page }) => {
  await guest(page);
  await page.addInitScript(() => {
    const json = Response.prototype.json;
    Response.prototype.json = async function () {
      const data = await json.call(this);
      if (data?.year === 2026 && data.sum) {
        document.body.dataset.waiting = 'yes';
        await new Promise(r => setTimeout(r, 1800));
      }
      return data;
    };
  });
  await page.goto('/records?year=2026');
  await expect(page.locator('body')).toHaveAttribute('data-waiting', 'yes');
  await page.getByLabel('Year', { exact: true }).selectOption('2025');
  const cost = page.getByLabel('Everything bought'); await cost.fill('125');
  await page.waitForTimeout(2000); await expect(cost).toHaveValue('125');
  await page.getByRole('button', { name: 'Save these totals' }).click();
  await expect(page.getByText(/Totals for 2025 saved/)).toBeVisible();
  expect((await call(page, 'GET', '/records/2025')).body.sum.lumps.purchases).toBe(125e6);
});

test('remembered date, price meaning and listing wait for both replies', async ({ page }) => {
  await guest(page); await recipes(page, ['Stone', 'Clay']);
  const paste = async (date: string) => {
    await page.getByLabel('Paste your sales').fill(`Date,Item,Qty,Amount\n${date},Pot,2,30`);
    await page.getByRole('button', { name: 'Read my sales' }).click();
  };
  const save = async () => {
    await page.locator('.savebar .btn').click();
    await expect(page.getByRole('heading', { name: '1 sale added' }).first()).toBeVisible();
  };
  const recipe = page.getByLabel(/^Pot/);
  await page.goto('/sales/import'); await paste('02/03/2026');
  await page.getByLabel('Month first').check(); await page.getByRole('button', { name: /^Price of one:/ }).click();
  await recipe.selectOption({ label: 'Stone' }); await save();
  await page.goto('/sales/import');
  await page.evaluate(() => {
    const json = Response.prototype.json;
    Response.prototype.json = async function () {
      const data = await json.call(this);
      if (data && 'known' in data && 'unmatched' in data) await new Promise(r => setTimeout(r, 1500));
      return data;
    };
  });
  await paste('04/05/2026');
  await expect(page.getByText(/Reading saved choices/)).toBeVisible({ timeout: 900 });
  await expect(page.locator('main input, main select, .savebar')).toHaveCount(0);
  await expect(page.getByLabel('Month first')).toBeChecked(); await expect(recipe.locator('option:checked')).toHaveText('Stone');
  await expect(page.getByLabel(/^Price each/)).toHaveValue('3');
  await page.getByLabel('Day first').check(); await page.getByLabel('Total for the line').selectOption('3');
  await recipe.selectOption({ label: 'Clay' }); const chosen = Number(await recipe.inputValue());
  await page.locator('.savebar .btn').click();
  await expect(page.getByText('Cost of goods for 2026 goes from $6.00 to $12.00.')).toBeVisible();
  await expect(page.locator('.savebar .btn')).toContainText('Save anyway'); await save();
  const { sales } = (await call(page, 'GET', '/sales')).body;
  expect(sales[0]).toMatchObject({ date: '2026-05-04', total: 30e6, lines: [{ itemId: chosen }] });
});

test('a clear line amount wins over an identical ambiguous column in either order', async ({ page }) => {
  await guest(page);
  for (const fields of ['Amount,Line total', 'Line total,Amount']) {
    await page.goto('/sales/import');
    await page.getByLabel('Paste your sales').fill(`Date,Order ID,Item,Qty,${fields}\n2026-02-02,A1,Ink,2,12,12\n2026-02-02,A1,Pen,1,12,12`);
    await page.getByRole('button', { name: 'Read my sales' }).click();
    await expect(page.locator('.savebar .btn')).toBeEnabled();
    await expect(page.getByTestId('sales-totals')).toContainText('$24.00');
  }
});

test('a price column does not take an order total or a percentage', async ({ page }) => {
  await guest(page); await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill('Date,Order,Item,Order Total,Discount\n2026-03-01,A1,Cup,20,10%');
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByLabel(/^Price each/)).not.toContainText(/Order Total|Discount/);
  await expect(page.getByTestId('unused')).toContainText('Order Total, Discount');
  await expect(page.getByTestId('unused')).toContainText('percentages');
  await expect(page.locator('.savebar .btn')).toBeDisabled();
});
