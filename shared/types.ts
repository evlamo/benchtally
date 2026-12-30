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
  /** What one pack held the last time it was bought, in base units. */
  pack: number | null;
  onHand: number;
  value: number;
  tracked: boolean;
  lastCount: string | null;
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
  status: 'working' | 'paused';
  note: string;
  lines: RecipeLine[];
  /** Sales recorded while paused, which did not take materials. */
  waiting: number;
}

export type Tier = 'free' | 'trial' | 'paid';
export interface Plan {
  tier: Tier;
  interval: 'month' | 'year' | null;
  paidUntil: string | null;
  cancelAtEnd: boolean;
  refundUntil: string | null;
  trialEnds: string | null;
  trialUsed: boolean;
  ended: 'trial' | 'paid' | null;
}
export const FREE_RECIPES = 3;

export interface Shop {
  id: number;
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
  local: boolean;
  user: { email: string } | null;
  shop: Shop;
  plan: Plan;
  items: Item[];
  recipes: Recipe[];
  fees: FeeSet[];
  months: MonthSum[];
  unmatched: number;
  missingCost: number;
  sold: Record<number, number>;
  counts: { sales: number; purchases: number; batches: number; moves: number };
  lastImport: { id: number; recipes: number; materials: number; date: string } | null;
}

export interface SaleLineOut { id: number; itemId: number | null; label: string; qty: number; price: number; cost: number; missing: boolean; made: number; uses: { name: string; qty: number; unit: string; cost: number }[]; paused: boolean }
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
  type?: string;
}

/** What a count will change. `start` is stock that must have been there before anything was recorded, so it is not a loss. */
export interface CountCheck { lines: { itemId: number; expected: number; start: number; gap: number; cost: number; missing: boolean }[]; total: number }
export interface TraceOut { date: string; type: string; key: string; qty: number; value: number; onHand: number; valueAfter: number; ref: { kind: string; id: number } | null; label: string }

export interface RecordsOut {
  year: number;
  sum: YearSum;
  checks: CheckItem[];
  status: YearStatus;
  lumps: Lump[];
  extraOk: boolean;
  locked: string | null;
  soldBy: { name: string; qty: number; sales: number; cost: number; missing: number }[];
  stock: { name: string; kind: string; amount: string; value: number }[];
  detailedPurchases: number;
  years: number[];
  salesTotal: number;
}

export interface Effect {
  salesChanged: number;
  costBefore: number;
  costAfter: number;
  years: { year: number; before: number; after: number }[];
  below: string[];
}

export interface ApiError { error: { code: string; message: string; field?: string } }
