import { parseNumber } from '../money.ts';
import { findUnit } from '../units.ts';
import { inDigits } from './grid.ts';

// What a column heading says about the column under it. Nothing here looks at the cells.

export type Role =
  | 'product' | 'variant' | 'makes' | 'material' | 'amount' | 'unit' | 'packSize' | 'packUnit' | 'packPrice' | 'perUnit'
  | 'unitPrice' | 'packs' | 'delivery' | 'more' | 'waste' | 'lineCost' | 'oneCost' | 'yield' | 'salePrice' | 'minutes' | 'stock' | 'note' | 'grid' | 'group' | 'ignore';

export const ROLE_NAMES: Record<Role, string> = {
  product: 'Product', variant: 'Size or scent of the product', makes: 'How many it makes', material: 'Material', amount: 'Amount used', unit: 'Unit used',
  packSize: 'Pack size', packUnit: 'Pack unit', packPrice: 'Pack price', perUnit: 'Price is per', unitPrice: 'Price of one unit',
  packs: 'Packs bought', delivery: 'Delivery or tax for the pack', more: 'Added to the amount', waste: 'Waste, in percent',
  lineCost: 'Cost of the amount used', oneCost: 'Cost in one product', yield: 'Products from one pack', salePrice: 'Selling price', minutes: 'Minutes', stock: 'On hand now', note: 'Note', grid: 'Amounts (grid)',
  group: 'A group, not a product', ignore: 'Ignore',
};

export const PERCENT = '%';
export const PERCENT_HEADING = /^(%|percent(age)?|pct|% (of|in|by) .*|percent(age)? (of|in|by) .*|.* %)$/i;
/** Extra that is used up and never ends in a product. "Water loss" or "Cure loss" is about the product's weight instead. */
export const WASTE = /^(?:%|percent(?:age)?|pct)? ?(?:of )?(?:waste|wastage|wasted|loss|scrap|spoil(?:age)?|extra|over(?:age)?|shrink(?:age)?)(?: (?:%|percent(?:age)?|pct|allowance|factor|rate))?$/i;
export const NOT_SHARE = /waste|scrap|wastage|\bloss\b|\bextra\b|margin|mark ?up|fees?|tax|discount|profit|super ?fat/i;
/** "Per candle" or "Qty for one jar": the amount in one product, not in a batch. */
const PER_ONE = /^(?:(?:qty|quantity|amount|amt|used?|weight|needed|oz|ounces|lbs?|g|grams|ml) )?(?:per|each|(?:for|in) (?:one|1|each)) (?!batch|pour|run|recipe|loaf|mou?ld|slab|lot|pack|package|box|case|order|month|year|day|hour)(\p{L}+)$/iu;
export function isPerOne(heading: string): boolean {
  const text = tidy(heading); const m = PER_ONE.exec(text); const u = m && findUnit(m[1]!);
  // "Per piece" alone is more often a price. "Qty per piece" is an amount.
  return !!m && (!u || (u.dim === 'count' && !/^(per|each)\b/.test(text)));
}
/** What people sell. "Cost per bar" is what goes into one of them, while "Cost per bottle" is more often a pack. */
export const PRODUCT_NOUN = String.raw`(?:finished )?(?:products?|candles?|soaps?|bars?|melts?|bombs?|balms?|scrubs?|lotions?|creams?|totes?|earrings?|bracelets?|necklaces?|rings?|mugs?|bowls?|cookies?|cakes?|cards?|prints?|shirts?|ornaments?|keychains?|scrunchies?|wreaths?|diffusers?)`;
const ONE_COST = new RegExp(String.raw`^(?:materials? |ingredients? |supply )?(?:costs?|[$€£])\s*(?:\/|(?:per|for|in|for one|in one|for each|in each|each) )\s*${PRODUCT_NOUN}$|^costs? (?:for|of) (?:1|one)$`, 'i');
/** Any "Cost per something". The columns around it say what that something is. */
export const COST_PER = /^(?:materials? |ingredients? )?(?:costs?|[$€£])\s*(?:\/|(?:per|for one|in one|for each|in each) )\s*(?!batch|pack|package|pkg|box|case|order|bag|bottle|roll|sheet|spool|skein|month|year|day|hour)(\p{L}+)$/iu;
const CONTAINER = 'pack|package|pkg|bag|bottle|box|jug|tub|roll|sheet|spool|skein|kit|purchase';
const YIELD = new RegExp(String.raw`^(?:${CONTAINER}) (?:makes|yields?)$|^(?:how many )?(?:makes?|yields?|uses|${PRODUCT_NOUN})(?: made)? (?:per|from|in|out of) (?:an? |one |1 |each )?(?:${CONTAINER})$|^how many (?:i|we|you) (?:get|make)\b.*`, 'i');
export const PER_BATCH = /^((per|each|for one|for a|one|a|whole|full) )?(batch|pour|run)$/i;
export const tidy = (raw: string): string => raw.toLowerCase().replace(/[:*]+/g, ' ').replace(/#/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

/** "Qty made" or "Made this year": one batch, or all that was made so far. Only the maker knows, so it is offered as the batch size and never taken as it. */
export const MADE = /(?<!\bbatch(?:es)? )\b(?:made|produced)\b(?! (?:from|of|in|by|with|on|for|to|at|using)\b)/i;

const RULES: [RegExp, Role][] = [
  [/^(where|when)\b/, 'note'],
  [YIELD, 'yield'],
  [ONE_COST, 'oneCost'],
  [/\bdate\b|^(batch|lot|pour) (no\.?|number|id|code)$/, 'note'],
  [MADE, 'makes'],
  [/^needs?$|^(the )?(recipe )?calls for$|^measurements?$|^(qty |quantity |amount )?required$|^dos(e|age)$/, 'amount'],
  [/^(materials?|ingredients?|components?|supplies) costs?$|^costs? of( the)?( materials?| ingredients?)?$|^(stuff|things?|findings|notions|fabrics)$/, 'material'],
  [/\b(bar|net|gross|finished|product|unit|item|cured|final|shipping|parcel) (weight|wt)\b/, 'note'],
  [/^(ea|each|apiece|ppu|per (piece|pc|item))\.?$/, 'unitPrice'],
  [/^(got|received|comes (in|with)|contains|contents|holds|volume)$/, 'packSize'],
  [/^(packs|packages|boxes|sheets|pieces|units|pcs) (used|needed)$/, 'amount'],
  [/\b(stock|on hand|inventory)\b.*\b(value|worth|cost)\b|\b(value|worth|cost) (of |on |in )?(stock|hand|inventory)\b|\bre-?order|^min(imum)?( stock| level| qty)?$|^par( level)?$/, 'note'],
  [/\bon hand\b|\bin stock\b|^(current )?stock( level| qty| quantity| count| left)?$|^((qty|quantity|amount|how much) )?(left|remaining|in hand)( over)?$|^inventory( qty| count| level)?$|^(i )?have$/, 'stock'],
  [/^(delivery|ship|shipping|postage|post|freight|courier)\b(?!.*\b(weight|wt|box(es)?|labels?|materials?|supplies|units?|qty|quantity|size|date|method)\b)|^s ?& ?h$|^inbound (shipping|delivery|freight)$/, 'delivery'],
  [/^(price|cost|paid) (each|per|for|of)( an?| one| each)? (pack|package|pkg|case|box|bag|container|jar|tub|bottle|jug|roll)$/, 'packPrice'],
  [/^(bulk|pack|package|purchase|buy|bag|case|store|supplier) [$€£]$|^(was|got) charged$/, 'packPrice'],
  [/^(price|cost) (of|for) (1|one)( unit)?$|^(unit )?rate$/, 'unitPrice'],
  [/^bought for$|^(i )?(total )?(paid|spent)( total)?$|^(pack|package|price|cost)? ?[$€£]$/, 'packPrice'],
  [/^(price is |priced |sold |cost is |price |cost )?(per|by)$|^per (unit|qty|quantity|amount|how (many|much)|pack size|number)$|^(price|cost) (unit|uom)$/, 'perUnit'],
  [/^((no\.?|number|qty|quantity|how many) (of )?)?(packs|packages)( bought| purchased)?$|^(no\.?|number|qty|quantity) of pack(age)?s?$/, 'packs'],
  [/^((per|one|full|whole|1) )?batch of \d+\b|^for \d+( \p{L}+){0,2}$|^(count|ct|pcs|pieces)$/u, 'amount'],
  [/\b(line|extended|ext|sub ?total|total)\b|cost (in|per|for|of) (the )?(recipe|batch|amount)|batch cost|cost used|gesamt|summe/, 'lineCost'],
  [/(amount|amt|qty|quantity|weight) (per|for|in) (batch|pour|recipe|each)/, 'amount'],
  [/\b(per|each|a) (pour|batch|run)\b|\bmakes?\b|\byields?\b|batch (size|qty|quantity)|^st(ü|ue)ck(zahl)?$|^ergibt$/, 'makes'],
  [/(pack|pkg|package|purchase|buy|bulk|bought)\w* ?(uom|units?|measure)\b|packungseinheit/, 'packUnit'],
  [/\b(sell|sells|selling|retail|sale|list|verkaufs?)\b ?(price|for|preis)?|\brrp\b|verkaufspreis/, 'salePrice'],
  [/^([$€£]|eur|usd|gbp|cad|aud|nzd) ?(per|\/|each)|(price|cost|preis|kosten)\s*(per|by|\/|pro|je|each|ea\b)|\b(unit|each) ?(price|cost|[$€£])|per unit (price|cost)/, 'unitPrice'],
  [/price|cost|\bpaid\b|\bpay\b|preis|kosten|^([$€£]|eur|usd|gbp|cad|aud|nzd)$/, 'packPrice'],
  [/^(for|gets( me)?|you get|that buys)$/, 'packSize'],
  [/\bpack|package|\bpkg\b|\bsize\b|\bbuy\b|\bbought\b|\bbulk\b|purchase|packung|gebinde|container/, 'packSize'],
  [/^(uom|units?|einheit|measure|unit of measure|u\/m)$/, 'unit'],
  [/amount|\bamt\b|\bqty\b|quantity|\bused?\b|how much|how many|menge|needed|\bweight\b|\blength\b/, 'amount'],
  [/material|ingredient|component|\bparts?\b|suppl(y|ies)|^what$|^items?$|zutat|rohstoff|description/, 'material'],
  [/product|recipe|produkt|rezept|^name$|^title$|finished|\bsku\b|candle|\bsoaps?\b|\bbars?\b|\bbalm|jewel|kerze|seife|\bscent\b|design|\bpieces?\b|\blisting\b/, 'product'],
  [/minutes|\bmins?\b|^time\b|\btime$|hours?|labou?r/, 'minutes'],
  [/note|comment|\bfrom\b|vendor|supplier|\bstore\b|\bshop\b|where|\blink\b|\burl\b|source|lieferant|bemerkung|\bdate\b|brand/, 'note'],
];

/** "Cost of oils" over money, again for the wax and the wicks: what each material costs in the product on that row. */
export const COST_OF = /^costs? of (?:the )?(?!(?:goods|labou?r|time|overheads?|shipping|postage|all|one|1|each|batch|recipe|materials?|ingredients?|supplies|amount|sales?)\b)(\p{L}.*)$/iu;
/** A code column can stand in for a missing name column, but never beats one. */
export const CODE = /\bsku\b|\bcode\b|\b(product|item|recipe|style|listing) ?(id|no\.?|num(ber)?|#)(?=\W|$)/i;
/** A heading beside a cost that only a list of finished products would have. */
const FINISHED = /\b(sells?|selling|retail|profit|margin|mark ?up|labou?r|hours?|hrs|minutes|time)\b|^price$/i;

export const PAID_FOR_ALL = /\b(paid|spent|total)\b/i;
/** Headings over figures that are rightly left out of a cost: shares, totals, prices to sell at, codes, dates and notes. */
export const isUnusedOnPurpose = (heading: string): boolean => (PERCENT_HEADING.test(heading.trim()) || NOT_SHARE.test(heading.replace(/\btax\b/i, ''))) && !WASTE.test(tidy(heading)) && !/\b(waste|wastage|scrap)\b/i.test(heading) || CODE.test(heading) || /^#|\bdate\b|\b(wholesale|retail|msrp|rrp|value|row|rank|step|batch(es)? made|cogs|old|previous)\b|\bcost (each|per (one|jar|tin|item|piece|use))$/i.test(heading)
  || ['note', 'stock', 'lineCost', 'oneCost', 'yield', 'salePrice', 'minutes', 'makes'].includes(headingRole(heading)?.role ?? '') || isPerOne(heading);

/** One finished product per row with what it costs, but nothing about what goes into it. */
export function isFinishedList(heading: string[]): boolean {
  const roles = heading.map((h) => headingRole(h)?.role);
  // A product and a material on every row is not a list of finished products, whatever else is there.
  if (roles.includes('product') && heading.some((h, c) => roles[c] === 'material' && !/\bcosts?\b/i.test(h)) && (roles.includes('oneCost') || roles.includes('lineCost'))) return false;
  return heading.some((h) => /\b(cost|cogs)\b/i.test(h)) && heading.some((h) => FINISHED.test(h.trim()))
    && !roles.some((r) => r === 'amount' || r === 'packSize' || r === 'packUnit' || r === 'perUnit' || r === 'unit');
}

/** The same for a heading over amounts, where "Rose oz" is a product and its unit. "Candle 8 oz" is a size, so its unit stays in the name. */
export function headAndUnit(raw: string): { name: string; unit: string | null } {
  const plain = nameAndUnit(raw); const m = plain.unit ? null : /^(.*[^\d\s])[\s:-]+(\p{L}{1,6}\.?)$/u.exec(raw.trim()); const u = m && findUnit(m[2]!);
  return u && u.dim !== 'count' && !/^[MLml"']$/.test(m![2]!) ? { name: m![1]!, unit: u.id } : plain;
}

/** What a price is for, at the end of a heading: "per 100 g", "/lb", "per 5 lb bag". */
export const PRICE_FOR = /(?:\/|\b(?:per|pro|je|for) )\s*(\d[\d.,]*)?\s*(\p{L}[\p{L}.]*)?(?: \p{L}+)?\)?$/u;
const ANY_UNIT = /^(units?|one|each|material|ingredient|amount|measure|uom)$/;

export function headingRole(raw: string): { role: Role; unit: string | null; lot?: number } | null {
  raw = inDigits(raw); const text = raw.toLowerCase().replace(/[:*]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 40) return null;
  const inside = /\((?:in |per )?([^)]+)\)|(?:\/|\b(?:per|in|pro|je) )\s*([\p{L} .]+)$/u.exec(text);
  // "Cost/unit" means whatever unit that row uses, not a piece.
  const unit = inside && !/^units?$/.test((inside[1] ?? inside[2])!.trim()) ? findUnit((inside[1] ?? inside[2])!) : null;
  const words = tidy(raw);
  if (unit && unit.dim !== 'count' && /^per\b/.test(words)) return { role: 'unitPrice', unit: unit.id };
  const bare = findUnit(text);
  if (bare && bare.dim !== 'count') return { role: 'amount', unit: bare.id };
  if (isPerOne(raw)) return { role: 'amount', unit: findUnit(words.split(' ')[0]!)?.id ?? null };
  const role = RULES.find(([re]) => re.test(words))?.[1];
  if (!role) return null;
  if (role !== 'unitPrice' && role !== 'packPrice') return { role, unit: unit?.id ?? null };
  const priced = PRICE_FOR.exec(text); const lot = priced?.[1] ? parseNumber(priced[1]) : null; const by = priced?.[2] ? findUnit(priced[2]) : null;
  if (lot) return { role: 'unitPrice', unit: by?.id ?? null, lot };
  // "Cost per bottle" could be a pack, and "Cost per candle" the cost in one product. Neither is the price of one ounce.
  if (role === 'unitPrice' && priced?.[2] && !unit && !by && !ANY_UNIT.test(priced[2])) return { role: 'packPrice', unit: null };
  return { role: unit ? 'unitPrice' : role, unit: unit?.id ?? null };
}

/** "Clay (oz)", "Clay [oz]" or "Clay, oz" to a name and a unit. A capital M or L is more likely a shirt size. */
export function nameAndUnit(raw: string): { name: string; unit: string | null } {
  const m = /^(.*\S)\s*(?:[([]\s*(?:in |per )?([^)\]]+)[)\]]|,\s*(?:in )?(\p{L}[\p{L} .]*))$/u.exec(raw.trim());
  const word = (m?.[2] ?? m?.[3] ?? '').trim();
  const unit = word && !/^[ML]$/.test(word) ? findUnit(word) : null;
  return unit ? { name: m![1]!.replace(/[\s,]+$/, ''), unit: unit.id } : { name: raw.trim(), unit: null };
}

/** Roles that only figures can have. */
export const FIGURES: Role[] = ['amount', 'packSize', 'packPrice', 'unitPrice', 'lineCost', 'oneCost', 'makes', 'yield', 'salePrice', 'minutes', 'packs', 'delivery', 'stock'];
/** "Materials needed": what goes in, whatever else the heading says. */
export const MATERIAL_WORD = /\b(materials?|ingredients?|suppl(y|ies)|components?|parts)\b/i;
/** Roles about a whole product, so they stay the same from one of its materials to the next. */
export const OF_PRODUCT: Role[] = ['makes', 'salePrice', 'minutes'];
/** Roles that hold a cost or a price of some kind. */
export const COSTS: Role[] = ['packPrice', 'unitPrice', 'lineCost'];
export const MEASURE = /^(oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|yds?|yards?|ft|feet|inches|cups?|tbsp|tsp|gal|gallons?)$/i;
export const AMOUNT_WORD = /\b(qty|quantity|amounts?|amt|units?|pieces|pcs|count|weight|size|volume|how (much|many)|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|yds?|yards?|ft|feet|inches)\b/i;
export const USED_WORD = /\b(used?|uses|usage)\b|\bneed(s|ed)?\b|\brecipe\b|\b(per|in|into|for) (the |a |one |each )?(batch|recipe|pour)\b|\b(goes|going|put) in(to)?\b|\bconsumed\b|\bformula\b/i;
export const BUY_WORD = /\b(pack|package|pkg|purchased?|bought|buy|bulk|order(ed)?|invoice|store|got|received|container|bottle|bag|jar|case|tub|jug|vendor|supplier|net|gross|full)\b/i;
export const MONEY_WORD = /cost|price|paid|spent|\bvalue\b|[$€£]|\w total$/i;
