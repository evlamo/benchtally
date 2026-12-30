import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, recipes, record, sheet } from './help.ts';

// What a figure on the screen says: sums that agree with their rows, a loss in words, a bar as long as its number, a unit that can be read.

const M = 1_000_000;
const toCents = (text: string) => Math.round(Number(text.replace(/[$,]/g, '')) * 100);
const priced = async (page: Page, name: string, cost: number, price: number | null, minutes: number | null = null) => {
  const item = (await call(page, 'POST', '/materials', { name: `Blank for ${name}`, unit: 'each' })).body.id;
  await call(page, 'POST', '/purchases', { date: await day(page, 1), supplier: '', delivery: 0, note: '', lines: [{ itemId: item, packs: M, size: 10 * M, unit: 'each', cost: cost * 10 }] });
  return (await call(page, 'POST', '/recipes', { name, makes: 1, minutes, price, waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId: item, amount: M, unit: 'each' }] })).body.id as number;
};

test('the shelf: each heading is the sum of its rows, and low stock still shows what it is worth', async ({ page }) => {
  await guest(page);
  for (const name of ['Clasp', 'Hook', 'Ring']) {
    const id = (await call(page, 'POST', '/materials', { name, unit: 'each', lowAt: name === 'Ring' ? 5 * M : null })).body.id;
    await call(page, 'POST', '/purchases', { date: await day(page, 1), supplier: '', delivery: 0, note: '', lines: [{ itemId: id, packs: M, size: 3 * M, unit: 'each', cost: 10 * M }] });
    // One thrown away leaves two of three, worth 6.666667.
    await call(page, 'POST', '/moves', { date: await day(page), type: 'waste', itemId: id, qty: M, note: '' });
  }
  await page.goto('/shelf');
  const group = page.locator('section.sheet').filter({ has: page.getByRole('heading', { name: 'Materials' }) });
  const low = group.getByRole('link', { name: /Ring/ }); await expect(low).toContainText('Low'); await expect(low).toContainText('$6.67');
  const rows = await group.getByRole('listitem').allInnerTexts(); expect(rows).toHaveLength(3);
  const sum = rows.reduce((a, t) => a + toCents(t.match(/\$[\d,]+\.\d\d(?!\d| an? )/g)!.at(-1)!), 0);
  await expect(group.locator('.sheet-head')).toContainText('$20.01'); expect(sum).toBe(2001);
  await expect(page.getByTestId('stock-value')).toHaveText('$20.01');
  // The price beside a name is the latest one, and the worth is at the average paid. It says which.
  await expect(low).toContainText('latest price $3.33 each');
  await axe(page, 'the shelf with low stock'); await noSideScroll(page, 'the shelf with low stock');
});

test('half a price that only covers the cost is not called a loss of a cent', async ({ page }) => {
  await guest(page); const id = await priced(page, 'Tin', 3.64 * M, 7.27 * M);
  await page.goto(`/recipes/${id}`);
  const trade = page.getByTestId('wholesale'); await expect(trade).toContainText('At half that price, $3.64, you only get the cost back.'); await expect(trade).not.toContainText('lose');
  await page.getByLabel('Try a price').fill('7.25'); await expect(trade).toContainText('At half that price, $3.63, you lose $0.01 on each one.');
});

test('a loss says Lost and how much, never kept with a minus', async ({ page }) => {
  await guest(page); await priced(page, 'Tin', 5 * M, 3.07 * M);
  await page.goto('/recipes/' + (await call(page, 'GET', '/state')).body.recipes[0].id);
  await expect(page.locator('dl > div').filter({ hasText: 'Lost, before your time' })).toContainText('$1.93');
  await page.goto('/bench'); await record(page, /Sold something/);
  const form = page.getByTestId('sale-sum'); await expect(form).toContainText(/Lost\s+before your time\s*\$1\.93/);
  await dialog(page).getByRole('button', { name: 'Save sale' }).click(); await expect(page.getByText('Sale saved. Lost $1.93.')).toBeVisible();
  await expect(page.locator('dl > div').filter({ hasText: 'Lost, before your time' })).toContainText('$1.93');
  await page.goto('/sales'); await expect(page.getByText('$3.07 sold, $1.93 lost')).toBeVisible();
  await page.getByRole('button', { name: /Lost \$1\.93/ }).click(); const more = page.getByTestId('sale-detail');
  await expect(more.locator('dl > div').filter({ hasText: 'Lost' })).toContainText('$1.93');
  await more.getByRole('button', { name: /Show the math/ }).click(); await expect(dialog(page)).toContainText('Lost, before your time');
  for (const at of ['/bench', '/sales']) { await page.goto(at); await expect(page.locator('main')).toContainText('$3.07'); expect((await page.locator('main').innerText()).replace(/\s+/g, ' ')).not.toMatch(/[Kk]ept[^$]{0,24}-\$|-\$[\d.,]+ kept/); }
});

test('on the Bench a bar is as long as the pay per hour beside it', async ({ page }) => {
  await guest(page);
  // The dear one pays 20 an hour, the cheap one 40. By price the dear one would have the long bar.
  await priced(page, 'Dear bowl', 60 * M, 80 * M, 60 * M); await priced(page, 'Cheap pin', M, 11 * M, 15 * M); await priced(page, 'Sad cup', 9 * M, 4 * M, 30 * M);
  await page.goto('/bench');
  const row = (name: string): Locator => page.locator('.payrow').filter({ hasText: name });
  await expect(row('Cheap pin')).toContainText('$40.00'); await expect(row('Dear bowl')).toContainText('$20.00'); await expect(row('Sad cup')).toContainText('-$10.00');
  const share = (name: string) => row(name).locator('.minitape').evaluate((bar) => [...bar.children].reduce((a, i) => a + i.getBoundingClientRect().width, 0) / bar.getBoundingClientRect().width);
  expect(await share('Cheap pin')).toBeCloseTo(1, 1); expect(await share('Dear bowl')).toBeCloseTo(0.5, 1); expect(await share('Sad cup')).toBe(0);
  await expect(row('Cheap pin')).toContainText('$40.00 an hour');
});

test('in the recipe list every bar is one whole price, the key comes first, and it explains the stripes of a loss', async ({ page }) => {
  await guest(page);
  await priced(page, 'Dear bowl', 60 * M, 80 * M, 60 * M); await priced(page, 'Cheap pin', M, 11 * M, 15 * M);
  await page.goto('/recipes');
  const list = page.getByTestId('recipe-list'); const key = page.getByTestId('bar-key'); await expect(key).toContainText('Where each price goes');
  expect((await key.boundingBox())!.y).toBeLessThan((await list.boundingBox())!.y); await expect(key).not.toContainText('above the price');
  // The bars of a dear and a cheap product are equally long, so no length argues with the order of the list.
  const parts = (name: string) => list.getByRole('listitem').filter({ hasText: name }).locator('.minitape').evaluate((bar) => { const all = bar.getBoundingClientRect(); return Object.fromEntries([...bar.children].map((i) => { const r = i.getBoundingClientRect(); return [i.className, [(r.left - all.left) / all.width, r.width / all.width]]; })); });
  const near = async (name: string, id: string, from: number, size: number) => { const [a, b] = (await parts(name))[id]!; expect(a, `${name} ${id} starts`).toBeCloseTo(from, 1); expect(b, `${name} ${id} is`).toBeCloseTo(size, 1); };
  await near('Dear bowl', 'c-materials', 0, 0.75); await near('Cheap pin', 'c-materials', 0, 1 / 11);
  for (const name of ['Dear bowl', 'Cheap pin']) expect(Object.values(await parts(name)).reduce((a, [, w]) => a + w!, 0), name).toBeCloseTo(1, 1);
  // 9 of cost and no minutes, sold at 4: the stripes start where the price ends.
  await priced(page, 'Sad cup', 9 * M, 4 * M); await page.goto('/recipes');
  await expect(key).toContainText('costs above the price'); await near('Sad cup', 'c-loss', 4 / 9, 5 / 9);
  await axe(page, 'the recipe list with a loss'); await noSideScroll(page, 'the recipe list with a loss');
});

test('a product without a price has no bar to misread, on the Bench or in the recipe list', async ({ page }) => {
  await guest(page); await priced(page, 'New mug', 5 * M, null, 30 * M); await priced(page, 'Old mug', 5 * M, 20 * M, 30 * M);
  await page.goto('/bench'); const row = page.locator('.payrow').filter({ hasText: 'New mug' }); await expect(row).toContainText('Add a selling price'); await expect(row.locator('.minitape')).toHaveCount(0);
  await page.goto('/recipes'); const line = page.getByTestId('recipe-list').getByRole('listitem').filter({ hasText: 'New mug' }); await expect(line).toBeVisible(); await expect(line.locator('.minitape')).toHaveCount(0);
});

test('on the ruler of a loss the marker of the price covers no number', async ({ page }) => {
  await guest(page); const id = await priced(page, 'Balm', 0.44 * M, M, 3 * M);
  for (const price of [1, 1.02, 0.98, 1.25, 0.76]) {
    await call(page, 'POST', `/recipes/${id}/price`, { price: Math.round(price * M) }); await page.goto(`/recipes/${id}`);
    const flag = page.locator('.tape-flag').first(); await expect(flag).toBeAttached();
    const hit = await page.locator('.tape').first().evaluate((tape) => { const f = tape.querySelector('.tape-flag')!.getBoundingClientRect(); return [...tape.querySelectorAll('text')].filter((t) => { const r = t.getBoundingClientRect(); return r.right > f.left && r.left < f.left + 3; }).map((t) => t.textContent); });
    expect(hit, `at ${price}`).toEqual([]);
  }
});

test('nothing shows between the bar that saves and the edge under it', async ({ page }) => {
  await guest(page); await page.goto('/import');
  await page.getByLabel('Paste cells').fill(sheet('2-candle-long.csv')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await page.getByTestId('found').waitFor();
  const gap = await page.evaluate(() => { const bar = document.querySelector('.savebar')!.getBoundingClientRect(); const tabs = document.querySelector('.bottom')!.getBoundingClientRect(); return (tabs.height ? tabs.top : innerHeight) - bar.bottom; });
  expect(gap).toBeLessThanOrEqual(0.5);
  const save = page.locator('.savebar button').last(); const b = (await save.boundingBox())!;
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.savebar button'), [b.x + b.width / 2, b.y + b.height - 2])).toBe(true);
});

test('in an import, what a column means and its unit can be read in full', async ({ page }) => {
  await guest(page); await page.goto('/import');
  await page.getByLabel('Paste cells').fill('Product\tMaterial\tAmount\tUnit cost\nRose candle\tSoy wax\t200\t0.02\nRose candle\tRose oil\t12\t0.11\n');
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  const units = page.getByLabel(/^Column \d+ unit$/); await expect(units.first()).toBeVisible();
  const cut = await page.locator('.cols select').evaluateAll((all) => all.flatMap((el) => {
    const s = el as HTMLSelectElement; const st = getComputedStyle(s); const pen = document.createElement('canvas').getContext('2d')!; pen.font = st.font;
    const text = s.selectedOptions[0]!.text; const room = s.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - 20;
    return pen.measureText(text).width > room ? [text] : [];
  }));
  expect(cut).toEqual([]); await noSideScroll(page, 'the columns of an import');
});

test('printed year-end records run over pages without one block landing on another', async ({ page }, info) => {
  await guest(page); const names = Array.from({ length: 34 }, (_, i) => `Candle ${String.fromCharCode(65 + (i % 26))}${i < 26 ? '' : ' large'}`); await recipes(page, names, { price: 12 * M });
  const s = (await call(page, 'GET', '/state')).body; const date = await day(page);
  const lines = s.recipes.map((r: { productId: number }) => ({ itemId: r.productId, label: '', qty: 4, price: 12 * M }));
  await call(page, 'POST', '/sales', { date, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines });
  await page.goto(`/records?year=${date.slice(0, 4)}`); const row = page.locator('tr').filter({ hasText: 'Candle H large' }); await expect(row).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  if (info.project.name === 'desk') await page.pdf({ path: 'shots/records-long.pdf', format: 'Letter' });
  // A grid that is cut by the end of a page draws its next part over the rows it did not count. Plain blocks do not.
  const boxes = await page.getByRole('heading', { name: 'How this is worked out' }).evaluate((h) => { const all: string[] = []; for (let el = h.parentElement; el && el !== document.body; el = el.parentElement) all.push(getComputedStyle(el).display); return all; });
  expect(boxes.filter((d) => d !== 'block')).toEqual([]);
  await expect(row).toHaveCSS('break-inside', 'avoid');
});

test('a tape of a loss has no minus either', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle'], { price: 2 * M });
  await page.goto('/recipes/' + (await call(page, 'GET', '/state')).body.recipes[0].id);
  const last = page.locator('.tape-key tbody tr').last(); await expect(last).toContainText('Lost'); await expect(last).not.toContainText('-$'); await expect(last.locator('.swatch')).toHaveClass(/c-loss/);
});

test('year-end records say so when the sold products or the files do not add up to the cent', async ({ page }) => {
  await guest(page);
  const lines: { itemId: number; label: string; qty: number; price: number }[] = [];
  for (const name of ['Clasp', 'Hook', 'Ring']) {
    const id = await priced(page, name, 0.333 * M, 2 * M);
    const { recipes: all } = (await call(page, 'GET', '/state')).body; const productId = all.find((r: { id: number }) => r.id === id).productId;
    lines.push({ itemId: productId, label: '', qty: 1, price: 2 * M });
  }
  const sell = async (some: typeof lines) => call(page, 'POST', '/sales', { date: await day(page), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: some });
  await sell(lines.slice(0, 1));
  // By name, since in January the page opens on the year before.
  await page.goto(`/records?year=${(await day(page)).slice(0, 4)}`);
  const sold = page.locator('section').filter({ has: page.getByRole('heading', { name: /^Sold in/ }) }).last(); const says = sold.getByText('Added by hand, the lines can be a cent or two off.');
  await expect(sold).toContainText('$0.33'); await expect(says).toHaveCount(0);
  await expect(page.getByText('Each line in a file is rounded to the cent, so adding them up yourself can come out a few cents different.')).toBeVisible();
  await sell(lines.slice(1)); await page.reload();
  await expect(sold.locator('tbody tr td:last-child')).toHaveText(['$0.33', '$0.33', '$0.33']);
  await expect(page.getByRole('row', { name: /Used in goods sold/ })).toContainText('$1.00'); await expect(says).toBeVisible();
  await axe(page, 'year-end records with rounded lines'); await noSideScroll(page, 'year-end records with rounded lines');
});
