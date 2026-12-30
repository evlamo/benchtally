import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const sheet = (name: string): string => readFileSync(`tests/fixtures/${name}`, 'utf8');
export const answers = JSON.parse(sheet('expected.json')) as { sheets: Record<string, { name: string; makes: number; batch_cost: string; unit_cost: string }[]> };

/** The same rounding the app shows: two decimals, or four under ten cents. */
export const cash = (n: number): string => `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/** Asks the shop in this page's browser, the same way the page does. */
export async function call<T = any>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  if (!page.url().startsWith('http')) await page.goto('/start');
  return page.evaluate(async ([m, p, b]) => {
    const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const { ask } = (window as unknown as { benchtally: { ask: (path: string, init: RequestInit) => Promise<Response> } }).benchtally;
    const r = await ask(p as string, { method: m as string, headers: { 'content-type': 'application/json', 'x-today': day }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, [method, path, body] as const);
}
export const day = (page: Page, back = 0): Promise<string> => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, back);

/**
 * An empty shop of their own. Its records start on a fixed day, before every date these tests use: a shop made in January
 * starts on January 1, and would ask about each older entry. early.spec.ts holds that question.
 */
export async function guest(page: Page) { await page.goto('/start'); await call(page, 'POST', '/shop'); await call(page, 'PATCH', '/shop', { recordsStart: '2026-01-01' }); }
/** Empties this browser, as if the app had never been opened. */
export const forget = (page: Page) => page.evaluate(() => new Promise<void>((done, fail) => {
  const open = indexedDB.open('benchtally');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => { const t = open.result.transaction('shop', 'readwrite'); t.objectStore('shop').clear(); t.oncomplete = () => { open.result.close(); sessionStorage.clear(); done(); }; };
}));
/** The text of a file the app hands out. */
export const file = (page: Page, path: string): Promise<{ status: number; text: string }> => page.evaluate(async (p) => { const r = await (window as unknown as { benchtally: { ask: (path: string) => Promise<Response> } }).benchtally.ask(p); return { status: r.status, text: await r.text() }; }, path);
/** Makes this browser's storage refuse to read, or only to write, the way a full disk or a private window does. */
export async function storage(page: Page, state: 'works' | 'full' | 'off') {
  const rig = (): void => {
    const w = window as unknown as { rigged?: boolean }; if (w.rigged) return; w.rigged = true;
    const is = (x: string) => sessionStorage.getItem('storage-is') === x;
    const open = IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a) { if (is('off')) throw new DOMException('off', 'InvalidStateError'); return open.apply(this, a); };
    const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (is('full')) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); };
  };
  if (state !== 'works') { await page.addInitScript(rig); await page.evaluate(rig); }
  await page.evaluate((x) => sessionStorage.setItem('storage-is', x), state);
}

const G = 453.59237 * 1e6; // one pound
/** Saves recipes straight through the API, for tests that start further in. */
export async function recipes(page: Page, names: string[], extra: Record<string, unknown> = {}): Promise<number[]> {
  const r = await call(page, 'POST', '/imports/recipes', {
    date: await day(page),
    materials: [{ key: 'wax', name: 'Soy wax', unit: 'lb', price: { cost: 30_000_000, qty: Math.round(10 * G) }, density: null }, { key: 'jar', name: 'Jar', unit: 'each', price: { cost: 36_000_000, qty: 24_000_000 }, density: null }],
    recipes: names.map((name) => ({ name, makes: 6, minutes: 45_000_000, price: 18_000_000, lines: [{ key: 'wax', amount: 3_000_000, unit: 'lb' }, { key: 'jar', amount: 6_000_000, unit: 'each' }], ...extra })),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.recipes;
}

export const phone = (page: Page): boolean => page.viewportSize()!.width < 1024;
export async function record(page: Page, what: RegExp) {
  await (phone(page) ? page.locator('.bottom') : page.locator('.pagehead')).getByRole('button', { name: 'Record' }).click();
  await page.getByRole('dialog').getByRole('button', { name: what }).click();
}
export const dialog = (page: Page): Locator => page.getByRole('dialog');

export async function noSideScroll(page: Page, where: string) {
  // The tape measures itself after a resize, so give it a moment to settle.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${where} scrolls sideways`, timeout: 3000 }).toBeLessThanOrEqual(0);
}
/** Waits for anything still sliding or fading in, so checks and taps meet the finished page. */
export const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
export async function axe(page: Page, where: string) {
  await settled(page);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const bad = r.violations.filter((v) => ['serious', 'critical', 'moderate'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.failureSummary?.split('\n')[1] ?? ''}`).join(' | ')}`);
  expect(bad, where).toEqual([]);
}

/** Puts text in as one change, the way a paste does. Typing thousands of rows through the test tool takes 20 seconds or more. */
export const put = (box: Locator, text: string) => box.evaluate((b, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(b, v); b.dispatchEvent(new Event('input', { bubbles: true })); }, text);
