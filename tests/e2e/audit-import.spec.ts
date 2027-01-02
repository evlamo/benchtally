import { expect, test, type Page } from '@playwright/test';
import { axe, guest, noSideScroll } from './help.ts';

const paste = async (page: Page, text: string) => { await page.getByLabel('Paste cells').fill(text.replaceAll('|', '\t')); await page.getByRole('button', { name: 'Read my sheet' }).click(); };

test('F7: a price heading that cannot be read is asked about once', async ({ page }) => {
  await guest(page); await page.goto('/import');
  await paste(page, 'Rose candle (makes 10)\nIngredient|Amount used|Cost per 10-20 g\nSoy wax|500 g|8.00\nShea butter|200 g|12.00\nBeeswax|100 g|20.00');
  const ask = page.getByTestId('ask-priceFor');
  await expect(ask).toContainText('Cost per 10-20 g'); await expect(page.locator('.question')).toHaveCount(1);
  await noSideScroll(page, 'price question'); await axe(page, 'price question');
  await ask.getByRole('button', { name: 'Save' }).click(); await expect(ask).toContainText('Enter how much that buys.');
  await ask.getByLabel('Each price is for').fill('200'); await ask.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(page.getByTestId('found')).toContainText('$42.00 a batch');
  await page.reload(); await expect(page.getByTestId('found')).toContainText('$42.00 a batch');
});
