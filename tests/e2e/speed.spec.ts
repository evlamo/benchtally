import { expect, test } from '@playwright/test';
import { call, day, guest, recipes } from './help.ts';

test('S22: 5,000 sales with every page under 2 seconds', async ({ page }) => {
  test.setTimeout(180_000);
  await guest(page);
  await recipes(page, ['Fig candle', 'Pine candle', 'Oat bar']);
  const state = (await call(page, 'GET', '/state')).body;
  const names = ['Fig candle', 'Pine candle', 'Oat bar'];
  const load = async (from: number, n: number, date: string) => {
    const r = await call(page, 'POST', '/imports/sales', {
      fingerprint: 'speed', columns: {}, channel: '', feeId: null, match: names.map((label, i) => ({ label, itemId: state.recipes[i].productId })),
      orders: Array.from({ length: n }, (_, i) => ({ key: `o:${from + i}`, order: String(from + i), date, lines: [{ label: names[i % 3], qty: 1 + (i % 2), price: 18_000_000 }], postage: 0, discount: 0, refund: 0, fee: null })),
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.added).toBe(n);
  };
  const month = (await day(page)).slice(0, 7); // the page's own month: on the last evening of a month it is already the next one in UTC
  await load(1, 1001, `${month}-01`);
  await page.goto('/bench');
  await expect(page.getByText('1,001').first()).toBeVisible();
  await load(5000, 3999, '2026-10-15');
  for (const [path, ready] of [['/bench', '[data-testid=best-pay]'], ['/sales', '[data-testid=sales-list] li'], ['/records?year=2026', '[data-testid=cogs]'], ['/recipes', '[data-testid=recipe-list] li'], ['/shelf', '.rowlink']] as const) {
    const t = Date.now();
    await page.goto(path);
    await page.locator(ready).first().waitFor();
    const took = Date.now() - t;
    console.log(`  ${path} with 5,000 sales: ${took} ms`);
    expect(took, path).toBeLessThan(2000);
  }
});
