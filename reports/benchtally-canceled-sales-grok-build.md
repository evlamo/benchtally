# Benchtally canceled sales

## Bug

Some sales files saved a canceled order as income. A file that should total $50 could total $70 when the canceled $20 order was kept. The same $50 file could total $0 when every dated canceled status was held back and no order was counted.

Two reading rules caused this:

1. A status such as `Canceled Mar 7, 2026` was not treated as a clear cancellation. The reader asked about it as an unknown code or date. Until that question was answered, the order was left out of the total. If every row used that kind of status, the file totaled $0. If the question was answered as keep, the canceled order was saved as income.
2. A cancel heading was ignored when it also contained `charge`, `cost` or `price`. `Cancelled (no charge)` was not read as a cancel flag, so a Yes in that column did not leave the order out. The $20 canceled order stayed in income and the file totaled $70.

## What changed

The cancel flag rule no longer drops a heading just because it mentions charge, cost or price. A heading is still not a flag when it names a fee, amount, policy, penalty, rate, percent or total. If the heading mentions cost, price or charge and every filled cell is a money amount, it is still treated as an amount column, not a cancel flag.

A status value is a clear cancellation when it is `Canceled`, `Cancelled`, `Cancel`, `Void` or `Voided`, or when that word is followed by more text such as a date.

Files:

- `shared/import/sale-columns.ts`
- `shared/import/sales.ts`
- `tests/unit/canceled-sales-income.test.ts`

Existing tests were not weakened or deleted. No packages were added.

## Tests

The new tests failed before the fix and passed after it. They use a $30 sale, a $20 sale and a $20 canceled order, and they require the kept orders to total $50.

- Dated canceled status, including `Canceled Mar 7, 2026`, under `Status`, `Order Status` and `Fulfillment Status`
- Cancel headings `Cancelled (no charge)`, `Cancelled (no cost)`, `Void (no price)` and `Charge cancelled`
- Amount headings such as `Cancel cost` and `Cancellation charge` stay out of the cancel flags

Counts from this run:

- Before the new tests: 1360 unit tests
- After the new tests: 42 files, 1363 unit tests passed
- `npm ci`: passed
- `npm test`: 1363 passed
- `npm run check`: typecheck passed, lint passed, 1363 unit tests passed, browser tests 538 passed and 5 skipped

## Not tested

- No new browser test was added for these sales files. The existing browser suite was run, including the older cancel and sales import checks.
- Real shop exports were not used. The files in the new tests are made up.
- Firefox, Safari and screen readers were not run.
- A person picking the cancel column by hand was not tried in the browser for these headings. The unit tests use the automatic reading.
