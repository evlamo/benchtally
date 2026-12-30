import { expect, test, type Page } from '@playwright/test';
import { axe, call, guest, noSideScroll, put, recipes, settled } from './help.ts';

// Everything the eighth independent review found, in the browser, at both sizes.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.split('|').join('\t'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
const quiet = (page: Page) => expect(page.locator('.question')).toHaveCount(0);
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const checked = async (page: Page, where: string) => { await axe(page, where); await noSideScroll(page, where); const size = page.viewportSize()!; await page.setViewportSize({ width: 320, height: 700 }); await noSideScroll(page, `${where} at 320`); await page.setViewportSize(size); };
/** Keeps a picture in test-results for a person to look at. */
const shot = async (page: Page, name: string) => { await settled(page); await page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()!.width}.png`), fullPage: true }); };
/** The materials that were saved. */
const kept = (s: { items: { name: string }[] }) => s.items.map((m) => m.name).filter((n) => n !== 'Pen clip').sort();
const open = (page: Page) => found(page).getByRole('button', { expanded: false }).first().click();
const save = async (page: Page) => { await page.getByRole('button', { name: /Save 1 recipe/ }).click(); await expect(page.getByText('What was added')).toBeVisible(); };

const CLIP = 'Pen clip|makes 1||\nPart|Qty|Each|Total\nClip|1|$2.00|$2.00\nBead|2|$0.50|$1.00';

test('F1: a total under any everyday name is not one more material', async ({ page }) => {
  await guest(page); await paste(page, `${CLIP}\nCOGS|||$3.00\nEtsy price|||$12.00\nI keep|||$9.00`); await quiet(page);
  await expect(found(page)).toContainText('$3.00 a batch'); await expect(page.getByTestId('made-of')).toHaveText('Made up of Clip $2.00, Bead $1.00.'); await shot(page, 'cogs');
  await save(page); const s = await state(page); expect(s.recipes[0].lines).toHaveLength(2); expect(kept(s)).toEqual(['Bead', 'Clip']);
});

test('F1: a name nobody could know is asked about once, and either answer counts', async ({ page }) => {
  await guest(page); await paste(page, `${CLIP}\nLanded|||$3.00`); const ask = page.getByTestId('ask-sum');
  await expect(ask).toHaveCount(1); await expect(ask).toContainText('Is it one more material?'); await checked(page, 'the question about a sum'); await shot(page, 'sum-question');
  await ask.getByRole('button', { name: 'No, it is their total' }).click(); await quiet(page); await expect(found(page)).toContainText('$3.00 a batch');
  await paste(page, `${CLIP}\nLanded|||$3.00`); await ask.getByRole('button', { name: 'Yes, one more material' }).click(); await quiet(page); await expect(found(page)).toContainText('$6.00 a batch');
});

test('F1: any line can be left out in one tap and brought back, and stays out after a reload', async ({ page }) => {
  await guest(page); await paste(page, `${CLIP}\nJar|||$3.00`); await quiet(page); await expect(found(page)).toContainText('$6.00 a batch');
  await open(page); const out = found(page).getByRole('button', { name: 'Leave out Jar' }); const box = (await out.boundingBox())!; expect(box.height).toBeGreaterThanOrEqual(44); await checked(page, 'the lines of a recipe'); await shot(page, 'lines');
  await out.click(); await expect(found(page)).toContainText('$3.00 a batch'); await expect(page.getByTestId('left-out')).toContainText('Left out: Jar'); await shot(page, 'left-out');
  await page.getByRole('button', { name: 'Bring back Jar' }).click(); await expect(found(page)).toContainText('$6.00 a batch');
  await out.click(); await page.reload(); await expect(found(page)).toContainText('$3.00 a batch');
  await save(page); expect(kept(await state(page))).toEqual(['Bead', 'Clip']);
});

test('F1: a line that counts twice can be left out right where the total is asked about', async ({ page }) => {
  await guest(page); await paste(page, `${CLIP}\nGizmo|1|$3.00|$3.00\nTotal|||$3.00`); const ask = page.getByTestId('ask-total'); await expect(ask).toBeVisible(); await checked(page, 'the question about a total'); await shot(page, 'total-question');
  await ask.getByRole('button', { name: 'Leave out Gizmo' }).click(); await quiet(page); await expect(found(page)).toContainText('$3.00 a batch');
});

test('F2: the cost of one bar and the step beside a material are not products', async ({ page }) => {
  await guest(page); await paste(page, 'Heart soap|makes 12\nIngredient|Oz in batch|Cost/oz|Batch $|Bar $\nOil|20|$0.20|$4.00|$0.33\nClay|4|$0.50|$2.00|$0.17'); await quiet(page);
  await expect(found(page).locator('.name')).toHaveText(['Heart soap']); await expect(found(page)).toContainText('$6.00 a batch'); await expect(found(page)).toContainText('Makes 12'); await shot(page, 'bar');
  await paste(page, 'Mug wrap|makes 1\nStep|Material|Qty|Unit cost\nCut|Vinyl|1|$2.00\nPress|Mug|1|$4.00'); await quiet(page);
  await expect(found(page).locator('.name')).toHaveText(['Mug wrap']); await expect(found(page)).toContainText('$6.00 a batch');
});

test('F3: the single batch is the one that counts, and an unclear one is asked about', async ({ page }) => {
  const rows = 'Wax|2|4|6|$2.00\nOil|2|4|6|$1.00';
  await guest(page); await paste(page, `Tonka candle|makes 6\nMaterial|Single|Double|Triple|Unit cost\n${rows}`); await quiet(page);
  await expect(found(page)).toContainText('$6.00 a batch'); await expect(page.getByLabel('Column 2 means')).toHaveValue('amount'); await expect(page.getByLabel('Column 3 means')).toHaveValue('ignore'); await shot(page, 'scaled');
  await paste(page, `Tonka candle|makes 10\nMaterial|6 candles|12 candles|18 candles|Unit cost\n${rows}`); await expect(page.locator('.question')).toHaveCount(1); await expect(page.getByTestId('ask-reading')).toBeVisible(); await shot(page, 'scaled-question');
});

test('F4: with no time entered, what is kept can be read on the tape', async ({ page }) => {
  await guest(page);
  // Three dollars a pound, thirty dollars a piece.
  for (const [i, part] of [38, 50, 90].entries()) {
    const [id] = await recipes(page, [`Candle ${part}`], { makes: 1, minutes: null, price: 30_000_000, lines: [{ key: 'wax', amount: part * 100_000, unit: 'lb' }] });
    await page.goto(`/recipes/${id}`); const tape = page.getByTestId('tape').first(); await expect(tape).toBeVisible(); await settled(page);
    const seen = await tape.evaluate((el) => {
      const kept = el.querySelector('.t-kept')!; const box = el.querySelector('.tape-missing')!.getBoundingClientRect(); const text = kept.querySelector('span')?.getBoundingClientRect() ?? null;
      const rgb = (n: Element, k: 'color' | 'backgroundColor') => getComputedStyle(n)[k].match(/[\d.]+/g)!.map(Number); const ink = rgb(kept, 'color'); const band = rgb(el.querySelector('.c-kept')!, 'backgroundColor'); const over = rgb(el.querySelector('.tape-missing')!, 'backgroundColor');
      const light = (c: number[]) => { const [r, g, b] = c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
      const contrast = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
      const covered = band.slice(0, 3).map((v, n) => v * (1 - (over[3] ?? 1)) + over[n]! * (over[3] ?? 1));
      return { shown: text !== null, clear: text !== null && (text.left >= box.right || text.right <= box.left), inside: text !== null && text.right <= kept.getBoundingClientRect().right + 0.5, contrast: text && text.left < box.right ? contrast(ink, covered) : contrast(ink, band) };
    });
    // Three dollars of thirty leaves no room for a figure, which then stands in the table below.
    if (part < 90) { expect(seen.shown, `${part}%`).toBe(true); expect(seen.inside, `${part}%`).toBe(true); expect(seen.contrast, `${part}%`).toBeGreaterThanOrEqual(4.5); }
    else if (seen.shown) expect(seen.contrast).toBeGreaterThanOrEqual(4.5);
    await expect(tape.locator('.tape-key')).toContainText('Kept, before your time'); if (i === 0) await checked(page, 'the tape with no time');
    await tape.screenshot({ path: test.info().outputPath(`tape-${part}-${page.viewportSize()!.width}.png`) });
  }
});
