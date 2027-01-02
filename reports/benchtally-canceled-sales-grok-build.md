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

## Fix-up

An independent audit found two regressions in the first fix.

1. Any status that started with a cancel word was treated as canceled. `Cancel request denied`, `Canceled - no` and `Cancelled - reinstated` are unknown again, as on main. A status is canceled only when it is a cancel word alone, or a cancel word followed by a date, such as `Canceled Mar 7, 2026` or `Cancelled on 2026-03-07`.
2. A heading such as `Cancellation charge` or `Cancel cost` became a cancel flag. Cells like `-`, `N/A`, `5 USD`, `CHF 5` or `¥500` then held every order and a $50 file totaled $0. A heading that contains charge, cost, price or fee is a cancel flag only when the filled cells are yes, no, true or false. Amounts, dashes and N/A are not flags and do not hold orders. `Cancelled (no charge)` with yes or no values still leaves the canceled order out, and the file totals $50.

Tests now cover every audit example. The earlier new tests still pass. Existing tests were not weakened.

Counts from the fix-up run:

- 42 files, 1366 unit tests passed
- `npm ci`: passed
- `npm test`: 1366 passed
- `npm run check`: typecheck passed, lint passed, 1366 unit tests passed, browser tests 538 passed and 5 skipped

The same items listed under Not tested still apply. No new browser test was added for the audit examples.

## Fix-up 2

A second audit found one remaining gap. A status such as `Cancel denied Mar 7, 2026` was treated as canceled because the leftover text still contained a date. That silently dropped a valid sale.

The rule now is: after trimming, a status is canceled only when it is a cancel word alone, or a cancel word, then an optional connector (`on`, `at`, `-`, `:`, or a comma), then text that is a date by itself, with nothing else left over. Any other words after the cancel word keep the status unknown, as on main.

Table tests cover:

- Unknown: `Cancel denied Mar 7, 2026`, `Cancellation reversed 2026-03-07`, `Cancel request pending on Mar 7, 2026`
- Canceled: `Canceled`, `Cancelled on 2026-03-07`, `Canceled: Mar 7, 2026`, `CANCELED Mar 7 2026`

Each of those $50 files still totals $50. Earlier tests still pass. Existing tests were not weakened.

Counts from the fix-up 2 run:

- 42 files, 1373 unit tests passed
- `npm ci`: passed
- `npm test`: 1373 passed
- `npm run check`: typecheck passed, lint passed, 1373 unit tests passed, browser tests 538 passed and 5 skipped

The same items listed under Not tested still apply. No new browser test was added for these status examples.
