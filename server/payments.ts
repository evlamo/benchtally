import { randomBytes } from 'node:crypto';
import type { Db, Row } from './db.ts';
import { FREE_RECIPES } from '../shared/types.ts';

export type Interval = 'month' | 'year';
export const PRICES: Record<Interval, number> = { month: 19, year: 149 };
const DAY = 86_400_000;
export const TRIAL_DAYS = 14;

export interface Payments {
  start(shopId: number, interval: Interval): { id: string };
  complete(shopId: number, id: string, result: 'paid' | 'declined'): 'paid' | 'declined' | 'gone';
  cancel(shopId: number): void;
  resume(shopId: number): void;
  refund(shopId: number): boolean;
}

const later = (from: number, interval: Interval): number => {
  const d = new Date(from);
  if (interval === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1); else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.getTime();
};

/** The only payment part in this build. It moves no money and never asks for a card number. */
export class LocalPayments implements Payments {
  private readonly db: Db;
  constructor(db: Db) { this.db = db; }
  start(shopId: number, interval: Interval) {
    const id = randomBytes(12).toString('hex');
    this.db.insert('checkouts', { id, shop_id: shopId, interval, state: 'open', created: Date.now() });
    return { id };
  }
  complete(shopId: number, id: string, result: 'paid' | 'declined') {
    const c = this.db.get('SELECT * FROM checkouts WHERE id = ? AND shop_id = ?', id, shopId);
    if (!c) return 'gone';
    if (c.state === 'paid') return 'paid';
    this.db.run('UPDATE checkouts SET state = ? WHERE id = ?', result, id);
    if (result === 'paid') {
      const now = Date.now();
      this.db.run('UPDATE shops SET interval = ?, paid_until = ?, first_paid = COALESCE(first_paid, ?), cancel_at_end = 0, trial_ends = NULL, ended = NULL WHERE id = ?', c.interval, later(now, c.interval), now, shopId);
    }
    return result;
  }
  cancel(shopId: number) { this.db.run('UPDATE shops SET cancel_at_end = 1 WHERE id = ? AND paid_until IS NOT NULL', shopId); }
  resume(shopId: number) { this.db.run('UPDATE shops SET cancel_at_end = 0 WHERE id = ?', shopId); }
  refund(shopId: number): boolean {
    const s = this.db.get('SELECT first_paid, paid_until FROM shops WHERE id = ?', shopId)!;
    if (!s.paid_until || !s.first_paid || Date.now() > s.first_paid + 30 * DAY) return false;
    this.db.run('UPDATE shops SET paid_until = ?, cancel_at_end = 1 WHERE id = ?', Date.now() - 1, shopId);
    return true;
  }
}

/** Moves a shop back to Free when its trial or cancelled plan has run out. Extra recipes pause. Nothing is deleted. */
export function settlePlan(db: Db, shop: Row, now = Date.now()): boolean {
  if (shop.paid_until !== null && shop.paid_until <= now && !shop.cancel_at_end) {
    let until = shop.paid_until as number;
    while (until <= now) until = later(until, shop.interval);
    db.run('UPDATE shops SET paid_until = ? WHERE id = ?', until, shop.id);
    return true;
  }
  const paidOver = shop.paid_until !== null && shop.paid_until <= now;
  const trialOver = shop.trial_ends !== null && shop.trial_ends <= now;
  if (!paidOver && !trialOver) return false;
  const stillOn = (shop.paid_until ?? 0) > now || (shop.trial_ends ?? 0) > now;
  db.run('UPDATE shops SET paid_until = ?, trial_ends = ?, cancel_at_end = 0, ended = ? WHERE id = ?', paidOver ? null : shop.paid_until, trialOver ? null : shop.trial_ends, stillOn ? null : paidOver ? 'paid' : 'trial', shop.id);
  if (stillOn) return true;
  // Keep the ones that sell most until the person chooses.
  const keep = db.all(`SELECT r.id FROM recipes r WHERE r.shop_id = ? AND r.deleted = 0 AND r.status = 'working'
    ORDER BY (SELECT COUNT(*) FROM sale_lines l WHERE l.item_id = r.product_id) DESC, r.id LIMIT ?`, shop.id, FREE_RECIPES).map((r) => r.id as number);
  db.run("UPDATE recipes SET status = 'paused' WHERE shop_id = ? AND deleted = 0", shop.id);
  for (const id of keep) db.run("UPDATE recipes SET status = 'working' WHERE id = ?", id);
  db.run('UPDATE shops SET version = version + 1 WHERE id = ?', shop.id);
  return true;
}
