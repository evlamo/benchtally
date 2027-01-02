import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { workbook } from '../xlsx.ts';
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

test('F10: numbers from an Excel file keep their value, from the start page and after a reload', async ({ page }, info) => {
  const path = info.outputPath('oils.xlsx');
  writeFileSync(path, workbook([{ name: 'Sheet1', rows: [['Olive soap (makes 10)'], ['Ingredient', 'Amount (kg)', 'Cost per kg'], ['Olive oil', 1.125, '8,50'], ['Coconut oil', 0.625, '6,20'], ['Shea butter', 1.375, '12,40']] }]));
  await page.goto('/'); await page.getByLabel('CSV or Excel file').setInputFiles(path);
  await expect(page.getByTestId('found')).toContainText('$30.49 a batch');
  await page.reload(); await expect(page.getByTestId('found')).toContainText('$30.49 a batch');
  await page.getByRole('button', { name: 'Start over' }).click(); await page.getByLabel('CSV or Excel file').setInputFiles(path);
  await expect(page.getByTestId('found')).toContainText('$30.49 a batch');
  await page.reload(); await expect(page.getByTestId('found')).toContainText('$30.49 a batch');
});

test('F10: numbers from an Excel file of sales keep their value', async ({ page }, info) => {
  const path = info.outputPath('sales.xlsx');
  writeFileSync(path, workbook([{ name: 'Sheet1', rows: [['Date', 'Item', 'Qty', 'Price', 'Shipping'], ['2026-03-01', 'Fig candle', 8, 12.125, '4,50'], ['2026-03-02', 'Pine candle', 1, '10,50', '5,50']] }]));
  await guest(page); await page.goto('/sales/import'); await page.getByLabel('CSV or Excel file').setInputFiles(path);
  await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $117.50');
});
