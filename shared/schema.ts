import { z } from 'zod';
import { cents, CURRENCIES, type Currency } from './money.ts';
import { isUnit } from './units.ts';

// Zod would otherwise try to build code from text, which the page's security policy blocks and Firefox reports as an error.
z.config({ jitless: true });

// One set of rules for what can be saved. Messages are plain sentences because people see them.

const MAX = 9_000_000_000_000; // nine million units of money, or nine tonnes
const text = (max: number, what: string) => z.string().transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()).pipe(z.string().max(max, `${what} is too long. It can have ${max} characters.`));
const name = (what: string) => text(120, what).pipe(z.string().min(1, `${what} needs a name.`));
const int = (what: string) => z.number(`${what} needs a number.`).int(`${what} needs a number.`);
export const moneyIn = (what: string) => int(what).min(0, `${what} can't be negative.`).max(MAX, `${what} is too large.`);
const amount = (what: string) => int(what).positive(`${what} needs to be more than 0.`).max(MAX, `${what} is too large.`);
const id = z.number().int().positive();
const unitId = z.string().refine(isUnit, 'Pick a unit.');

export const day = z.string().superRefine((s, ctx) => {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00Z`) : null;
  if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== s) ctx.addIssue({ code: 'custom', message: 'Enter a real date.' });
  else if (s < '2000-01-01') ctx.addIssue({ code: 'custom', message: 'That date is too long ago. Use 2000 or later.' });
  else if (t.getTime() > Date.now() + 36 * 3_600_000) ctx.addIssue({ code: 'custom', message: 'That date is in the future. Use today or earlier.' });
});

/** Several selling prices at once. Null takes a price away, which undoing a first price needs. */
/** What changes hands on a sale is always whole cents. A material's price may be finer, such as 0.0125 a label. */
export const cashIn = (what: string) => moneyIn(what).transform(cents);

export const pricesIn = z.object({ prices: z.array(z.object({ id, price: cashIn('The price').nullable() })).min(1).max(5000) });

const rate = z.object({ cost: moneyIn('The price'), qty: amount('The pack size') });
const density = z.object({ weight: amount('The weight'), volume: amount('The volume') });

export const shopIn = z.object({
  name: name('Your shop'), currency: z.enum(Object.keys(CURRENCIES) as [Currency, ...Currency[]]), units: z.enum(['us', 'metric']),
  hourly: moneyIn('Your hourly rate'), autoMake: z.boolean(), recordsStart: day,
}).partial();

export const materialIn = z.object({
  name: name('The material'), unit: unitId, lowAt: amount('The low mark').nullable().optional(), density: density.nullable().optional(),
  price: rate.nullable().optional(), date: day.optional(),
});
export const materialEdit = z.object({
  name: name('The material'), unit: unitId, lowAt: amount('The low mark').nullable(), density: density.nullable(),
  price: rate.extend({ fix: z.boolean() }).nullable(), date: day,
}).partial();

/** `add` is a material that is not on the shelf yet. It is added with the recipe or not at all, and its `itemId` is 0. */
const recipeLine = z.object({ itemId: id.or(z.literal(0)), add: materialIn.optional(), amount: amount('The amount'), unit: unitId });
export const recipeIn = z.object({
  name: name('The product'),
  makes: int('Batch size').min(1, 'A batch has to make at least 1.').max(1_000_000, 'That batch size is too large.'),
  waste: int('Waste').min(0, "Waste can't be negative.").max(900_000, 'Waste has to be 90% or less.'),
  minutes: moneyIn('Minutes').nullable(), price: cashIn('The price').nullable(), postage: cashIn('Postage'),
  feeId: id.nullable(), note: text(2000, 'The note'), lines: z.array(recipeLine).max(400, 'That is over 400 materials.'),
  /** The recipe as it was when it was opened for changing. A save over a newer one is refused. */
  was: z.string().max(40_000).optional(),
});

export const feeIn = z.object({
  name: name('The fee set'), pct: int('The percent').min(0, "The percent can't be negative.").max(900_000, 'The percent has to be 90% or less.'),
  perOrder: cashIn('The order fee'), perItem: moneyIn('The item fee'), isDefault: z.boolean().optional(),
});

export const purchaseIn = z.object({
  date: day, supplier: text(120, 'The shop name'), delivery: cashIn('Delivery'), note: text(500, 'The note'),
  /** `newName` is a material that is not on the shelf yet. It is added with the purchase or not at all, and its `itemId` is 0. */
  lines: z.array(z.object({ itemId: id.or(z.literal(0)), newName: name('The material').optional(), packs: amount('Packs'), size: amount('The pack size'), unit: unitId, cost: moneyIn('The cost') })).min(1, 'Add at least one thing you bought.').max(100),
});
export const batchIn = z.object({
  date: day, recipeId: id, planned: int('The amount').min(1, 'Make at least 1.').max(1_000_000), made: int('The number made').min(0, "The number made can't be negative.").max(1_000_000), note: text(500, 'The note'),
});
export const saleIn = z.object({
  date: day, orderNo: text(80, 'The order number'), channel: text(80, 'Where it sold'), note: text(500, 'The note'),
  postageCharged: cashIn('Postage charged'), postagePaid: cashIn('Postage paid'), discount: cashIn('The discount'), refund: cashIn('The refund'),
  feeId: id.nullable(), fee: cashIn('The fee').nullable(),
  lines: z.array(z.object({ id: id.optional(), itemId: id.nullable(), label: text(300, 'The product'), qty: int('How many').min(1, 'Sell at least 1.').max(100_000), price: moneyIn('The price') })).min(1, 'Add at least one thing you sold.').max(200),
});
export const countIn = z.object({
  date: day, lines: z.array(z.object({ itemId: id, qty: int('The count').min(0, "A count can't be negative.").max(MAX), rate: rate.nullable().optional() })).min(1, 'Count at least one thing.').max(2000),
});
export const moveIn = z.object({ type: z.enum(['waste', 'gift', 'personal']), date: day, itemId: id, qty: amount('The amount'), note: text(500, 'The note') });
export const openingIn = z.object({ itemId: id, qty: amount('The amount'), value: moneyIn('The value') });
export const lumpIn = z.object({ kind: z.enum(['opening', 'purchases', 'personal', 'closing']), value: cashIn('The total').nullable(), extraOk: z.boolean().optional() });

/**
 * An edit can also carry the entry as it was when it was opened, so a tab left open for a day never undoes what was saved since.
 * Without one it is written as it is.
 */
export const purchaseEdit = purchaseIn.extend({ was: purchaseIn.optional().catch(undefined) });
export const batchEdit = batchIn.extend({ was: batchIn.optional().catch(undefined) });
export const saleEdit = saleIn.extend({ was: saleIn.optional().catch(undefined) });
const moveFields = z.object({ date: day, qty: int('The amount').min(0).max(MAX), note: text(500, 'The note'), value: moneyIn('The value') }).partial();
export const moveEdit = moveFields.extend({ was: moveFields.optional().catch(undefined) });

const lumpFields = z.object({ opening: cashIn('The total').nullable(), purchases: cashIn('The total').nullable(), personal: cashIn('The total').nullable(), closing: cashIn('The total').nullable(), extraOk: z.boolean() }).partial();
/** The four totals of a year in one go. Only what was changed needs to be sent. */
export const lumpsEdit = lumpFields.extend({ was: lumpFields });

/** Deleting a set of fees names how many recipes the maker was told use it. */
export const feeGone = z.object({ recipes: z.number().int().min(0).optional() });

const figure = z.number().finite();
/** The figures a year was locked with, as a file carries them. Its links stay inside Benchtally. */
export const storedYear = z.object({
  year: z.number().int(), locked: z.null(), reworked: z.literal(true).optional(), inconsistent: z.literal(true).optional(), status: z.enum(['empty', 'missing', 'sofar', 'ready']), extraOk: z.boolean(), detailedPurchases: figure, salesTotal: figure,
  sum: z.object({
    year: z.number().int(), start: figure, purchases: figure, personal: figure, end: figure, unrecorded: figure, cost: figure, matches: z.boolean(),
    other: z.object({ sold: figure, waste: figure, gift: figure, countDiff: figure, late: figure, lumps: figure, cost: figure, rounding: figure.optional() }),
    lumps: z.object({ opening: figure, purchases: figure, personal: figure, closing: figure }).partial(),
  }),
  checks: z.array(z.object({ id: z.string(), blocking: z.boolean(), text: z.string(), detail: z.string().optional(), to: z.string().regex(/^$|^#|^\/(?!\/)/), action: z.string() })),
  lumps: z.array(z.object({ year: z.number().int(), kind: z.enum(['opening', 'purchases', 'personal', 'closing']), value: figure, extraOk: z.boolean().optional() })),
  soldBy: z.array(z.object({ name: z.string(), qty: figure, sales: figure, cost: figure, missing: figure })),
  stock: z.array(z.object({ name: z.string(), kind: z.string(), amount: z.string(), value: figure })),
}).refine(({ sum: s, year, salesTotal, soldBy }) => {
  const o = s.other;
  return year === s.year && s.matches && s.cost === o.cost
    && s.cost === s.start + s.purchases + s.unrecorded - s.personal - s.end
    && o.cost === o.sold + o.waste + o.gift + o.countDiff + o.late + o.lumps + (o.rounding ?? 0)
    && salesTotal === soldBy.reduce((total, item) => total + item.sales, 0);
});

/** Starting stock held by a locked year, as a file carries it. */
export const heldIn = z.array(z.object({ item: id, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), qty: z.number().int().positive(), value: z.number().int().min(0).nullable() }));

export const importIn = z.object({
  date: day,
  /** A material the shop already has keeps its price unless `replace` asks for the one in the sheet. */
  materials: z.array(z.object({ key: z.string().max(200), name: name('The material'), unit: unitId, price: rate.nullable(), density: density.nullable(), replace: z.boolean().optional() })).max(2000),
  recipes: z.array(z.object({
    name: name('The product'), makes: int('Batch size').min(1).max(1_000_000), minutes: moneyIn('Minutes').nullable(), price: cashIn('The price').nullable(),
    waste: int('Waste').min(0).max(900_000).optional(), postage: cashIn('Postage').optional(), fee: feeIn.nullable().optional(),
    lines: z.array(z.object({ key: z.string().max(200), amount: amount('The amount'), unit: unitId })).max(400),
  })).min(1, 'There are no recipes to save.').max(1000),
  /** What the maker confirmed the columns mean, by a fingerprint of the headings. None of the sheet's text is kept. */
  columns: z.record(z.string().regex(/^r-[0-9a-z]{4,40}$/), z.object({
    kind: z.enum(['recipes', 'grid', 'gridRows', 'prices']), roles: z.array(z.string().max(20)).max(500), units: z.array(z.string().max(20).nullable()).max(500),
    lots: z.record(z.string().regex(/^\d{1,3}$/), z.number().int().positive()).optional(), sets: z.array(z.number().int().nullable()).max(500).optional(), packs: z.literal(true).optional(), out: z.array(z.number().int().min(0).max(500)).max(500).optional(),
  })).optional(),
  /** What the sheet says is on the shelf, sent only when the user asked for it. */
  stock: z.array(z.object({ key: z.string().max(200), qty: int('The count').min(0, "A count can't be negative.").max(MAX) })).max(2000).optional(),
});
export const salesImportIn = z.object({
  version: z.number().int().nonnegative().optional(), different: z.boolean().optional(),
  fingerprint: z.string().max(80), columns: z.record(z.string().max(20), z.number().int().min(0).max(500)), channel: text(80, 'Where it sold'), feeId: id.nullable(),
  match: z.array(z.object({ label: text(300, 'The product'), itemId: id.nullable() })).max(3000),
  orders: z.array(z.object({
    key: z.string().min(1).max(120), order: text(80, 'The order number'), date: day,
    numbers: z.array(z.string().max(80)).optional(),
    lines: z.array(z.object({ label: text(300, 'The product'), qty: int('How many').min(1).max(100_000), price: moneyIn('The price') })).min(1).max(200),
    postage: cashIn('Postage'), discount: cashIn('The discount'), refund: cashIn('The refund'), fee: cashIn('The fee').nullable(),
    /** Fees and postage for this order alone. Without them it uses the fee set above and no postage. */
    feeId: id.nullable().optional(), postagePaid: cashIn('Postage paid').optional(),
  })).max(5000),
});

export type RecipeIn = z.infer<typeof recipeIn>;
export type PurchaseIn = z.infer<typeof purchaseIn>;
export type BatchIn = z.infer<typeof batchIn>;
export type SaleIn = z.infer<typeof saleIn>;
export type ImportIn = z.infer<typeof importIn>;
export type SalesImportIn = z.infer<typeof salesImportIn>;
export type MaterialIn = z.infer<typeof materialIn>;
export type FeeIn = z.infer<typeof feeIn>;
