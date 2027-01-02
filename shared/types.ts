import type { Rate } from './engine.ts';
import type { Currency } from './money.ts';
import type { Density, Dim } from './units.ts';
import type { FeeRule } from './recipe.ts';
import type { CheckItem, Lump, YearStatus, YearSum } from './yearend.ts';

export interface FeeSet extends FeeRule { id: number; name: string; isDefault: boolean }

export interface Item {
  id: number;
  kind: 'material' | 'product';
  name: string;
  dim: Dim;
  unit: string;
  lowAt: number | null;
  density: Density | null;
  /** Latest price paid. */
  price: Rate | null;
  priceDate: string | null;
  /** The purchase or the starting stock the latest price came from. Null for a price that was typed. */
  priceFrom: { kind: 'purchase' | 'move'; id: number } | null;
  /** What one pack held the last time it was bought, in base units. */
  pack: number | null;
  onHand: number;
  value: number;
  tracked: boolean;
  lastCount: string | null;
  /** Whether it was ever counted or given as starting stock. */
  known: boolean;
  archived: boolean;
}

export interface RecipeLine { id: number; itemId: number; amount: number; unit: string }
export interface Recipe {
  id: number;
  productId: number;
  name: string;
  makes: number;
  waste: number;
  minutes: number | null;
  price: number | null;
  postage: number;
  feeId: number | null;
  note: string;
  lines: RecipeLine[];
  /** Sales an old version recorded without taking materials. */
  waiting: number;
  /** Batches and sales an old version recorded before this recipe was finished, that can be worked out now. */
  unfinished: number;
}

export interface Shop {
  id: number;
  /** Which shop this is. A shop brought back from a backup has a new one, though its rows have the same numbers. */
  mark: string;
  name: string;
  currency: Currency;
  units: 'us' | 'metric';
  hourly: number;
  autoMake: boolean;
  sample: boolean;
  recordsStart: string;
  lockedThrough: number | null;
}

/** `missing` is how many of the items have no cost, so `kept` is the most it can be. */
export interface MonthSum { month: string; orders: number; items: number; sales: number; kept: number; missing: number }

export interface State {
  shop: Shop;
  /** True when the maker has a shop of their own, also while the sample is open. */
  mine: boolean;
  items: Item[];
  recipes: Recipe[];
  fees: FeeSet[];
  months: MonthSum[];
  unmatched: number;
  missingCost: number;
  sold: Record<number, number>;
  counts: { sales: number; purchases: number; batches: number; moves: number };
  /** `recipes` are the ones still there. `changed` is how many of those were changed since, or null when an earlier version did not write that down. */
  lastImport: { id: number; recipes: number; changed: number | null; materials: number; date: string } | null;
  /** Entries from before the first day of records that leave the starting stock out, and the earliest of them. */
  early: { entries: number; first: string } | null;
  /** The last file of sales. It can be undone until the next one. */
  lastSales: { id: number; sales: number; date: string } | null;
}

export interface SaleLineOut { id: number; itemId: number | null; label: string; qty: number; price: number; cost: number; missing: boolean; made: number; uses: { name: string; qty: number; unit: string; cost: number }[]; waiting: boolean }
export interface SaleOut {
  id: number; date: string; orderNo: string; channel: string; note: string;
  postageCharged: number; postagePaid: number; discount: number; refund: number;
  fee: number; feeId: number | null; feeManual: boolean;
  lines: SaleLineOut[]; total: number; cost: number; kept: number; missing: boolean;
}

export interface HistoryRow {
  kind: 'purchase' | 'batch' | 'sale' | 'move' | 'price';
  id: number;
  date: string;
  title: string;
  detail: string;
  amount: number | null;
  /** The amount is only part of what it cost. */
  missing?: boolean;
  type?: string;
}

/** What a count will change. `start` is stock that must have been there before anything was recorded, so it is not a loss. */
export interface CountCheck { lines: { itemId: number; expected: number; start: number; gap: number; cost: number; missing: boolean }[]; total: number; /** Entries already recorded on that day for the same items. */ sameDay?: number; /** The version of the records this was worked out from. */ version?: number }
export interface TraceOut { date: string; type: string; key: string; qty: number; value: number; onHand: number; valueAfter: number; ref: { kind: string; id: number } | null; label: string }

export interface RecordsOut {
  year: number;
  sum: YearSum;
  checks: CheckItem[];
  status: YearStatus;
  lumps: Lump[];
  extraOk: boolean;
  locked: string | null;
  /** Locked, but opened from a file without the locked figures, so these were worked out again. */
  reworked?: true;
  inconsistent?: true;
  /** Every year that is locked. Unlocking one opens the ones after it too. */
  locks: number[];
  soldBy: { name: string; qty: number; sales: number; cost: number; missing: number }[];
  stock: { name: string; kind: string; amount: string; value: number }[];
  detailedPurchases: number;
  years: number[];
  salesTotal: number;
}

export interface Effect {
  salesChanged: number;
  changes?: { id: number; date: string; order: string; before: number; after: number; keptBefore: number; keptAfter: number; missing: boolean }[];
  costBefore: number;
  costAfter: number;
  years: { year: number; before: number; after: number }[];
  below: string[];
}

export interface ApiError { error: { code: string; message: string; field?: string } }
