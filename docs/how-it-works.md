# How it works inside

For developers. Benchtally is a TypeScript and React app that builds to static files. It has no server side. Its database is SQLite, compiled to WebAssembly and running in the page.

## From a click to a saved record

```
client        a screen calls api.ts, as if there were a server
  -> client/desk.ts    takes a lock, loads the database, passes the request on
  -> backend/app.ts    routes and checks the request
  -> backend/service.ts    changes rows in SQLite, inside a transaction
  -> client/desk.ts    writes the whole database back to IndexedDB, then answers
```

A request only succeeds once its change is stored. If the write fails, the copy in memory is thrown away, the screen shows the error, and what was typed stays in the form.

| Folder | What is in it |
|---|---|
| `client` | Screens and shared parts. `desk.ts` holds the database and the lock |
| `backend` | Routes, rules, the database, exports, backups and the sample shop |
| `shared` | Money, units, recipe costs, the shelf and the year. No screen or database code |
| `shared/import` | Reading pasted cells, CSV and `.xlsx`, and working out what a sheet means |
| `scripts` | The small local server behind `npm start`, and two tools for looking at how a sheet is read |
| `tests` | Unit tests, browser tests and made-up files |

`backend` is named for its job, not its place. It once ran on a server. It is a [Hono](https://hono.dev/) app, which can answer requests without a network, so it moved into the page with few changes.

## Storage

Everything is in one SQLite file. It is kept as a single value in IndexedDB, with a random version beside it. Before each request, `desk.ts` compares the version and loads the file again if another tab has saved. A Web Lock makes tabs take turns.

This is simple and safe, and it has a cost: every change writes the whole file. That is fine for one maker's shop. It would not suit a large business.

`localStorage` holds what is typed but not saved, and the date of the last backup.

**Backups** are that same file. `backend/restore.ts` opens one in a database of its own, checks it, and only then replaces the shop. JSON format 2 restores the stored rows in records, settings and lockedYears, not the calculated sales and recipe views. The old reader requires a shop key, deliberately absent in format 2.

`backend/db.ts` holds one schema, the current one. An older file is not changed step by step: its records are copied into a fresh database, for every table and column that still exists. What the paid version kept about accounts and plans is not copied, and isn't in new backups.

## Which shop a change is for

The file can hold two shops, the maker's own and the sample. Row numbers alone don't say which shop they belong to, and a shop opened from a backup can use the same numbers again. So each shop has a random mark. Opening a backup gives it a new one.

- Each tab remembers the mark of the shop it shows, in `sessionStorage`. The sample is a choice of that tab, not of the browser.
- Every request carries the mark. `backend/app.ts` looks it up inside the same lock that saves. If that shop is gone, nothing is written, and the page keeps what was typed and says what happened.
- A change without a mark is refused.
- Replacing or deleting a shop asks about what is saved at that moment, not what the tab remembers. If the shop changes before the answer, it asks again.
- Tabs tell each other about changes with a `BroadcastChannel`. That is only to show news early. The rule above holds without it.

`tests/unit/tabs.test.ts` tries every address that changes something against a shop that was replaced or deleted. `tests/e2e/pairs.spec.ts` uses two real tabs that can't hear each other. There, adding a material stands for every change, and replacing, deleting and starting a shop, the sample and the backups are tried as well.

## Money and amounts

Every amount is a whole number.

- Money is in millionths of a dollar, or whatever the currency is.
- Weight, volume, length and pieces are in millionths of a gram, milliliter, meter or piece.

`mulDiv(a, b, d)` in `shared/money.ts` works out `a * b / d` and rounds halves away from zero. It switches to `BigInt` when the product is too big to be exact.

Sale unit prices keep their millionths. Order fees round to cents. Pay uses the batch minutes directly. The year rounds each component and shows any rounding difference in the second sum.

## The shelf

`replay` in `shared/engine.ts` works out every balance, cost and year from the list of entries alone. Nothing is stored that could drift away from it. The same entries always give the same answer, so a late entry or an edit needs no special case.

There is one exception. Locking a year stores its figures, and those are what the page shows until it is unlocked. It also stores the starting stock that first counts had worked out for that year or earlier, so the replay keeps it in place. They travel in both kinds of backup. A JSON file made before version 1.1.0 does not hold them, so its locked years are worked out again and can differ. Broken sums are recalculated and marked. Unlock compares every year and both costs in the write transaction.

Stock is valued at the moving average. When an item reaches zero, its whole value leaves with it, so no stray millionths stay behind.

The year is added up twice, from different parts of the replay. `yearSum` compares the two before any rounding.

## Reading a sheet

`shared/import/grid.ts` splits text into cells. `xlsx.ts` unpacks a workbook, with limits on its size. `layout.ts` decides what each part of the sheet is. `sums.ts` tests each reading of the numbers against totals already in the sheet. `read.ts` builds recipes and questions.

The rule throughout is to ask rather than guess. A question left open blocks saving.

`sales.ts` groups rows before checking them. It returns complete orders and a list of omissions. Recognized private columns are excluded from matching.

## Privacy, enforced

The build adds a content security policy that allows only the page's own address. A browser test sends something to another address and counts what arrives there: nothing, and one request once the policy is taken out. Another watches for requests while a file is imported.

## Hosting it yourself

`npm run build` writes `dist/`, to be served from the top of a domain. For a folder, set the base path:

```sh
BENCHTALLY_BASE=/my-folder/ BENCHTALLY_OUT=dist-folder npx vite build
```

`npm run build:pages` does this for `/benchtally/`. Any static host works. Fixed pages have their own HTML file, and `404.html` starts the app for the rest, which is how GitHub Pages expects it.

Browsers keep storage per domain. Host it on a domain where you trust every other page.

## Tests

| Where | What |
|---|---|
| `tests/unit/arithmetic.test.ts` | Thousands of made-up cases, checked against exact fractions and a separate, plain shelf book |
| `tests/unit/core.test.ts`, `shop.test.ts` | Worked examples by hand, and the rules of the shop |
| `tests/unit/backup.test.ts` | A database and an export made by the paid version, opened and compared number by number |
| `tests/unit/version-1-0-1.test.ts` | A shop, a backup and a JSON file made by version 1.0.1, compared the same way |
| `tests/unit/early.test.ts` | Entries from before the first day of records |
| `tests/unit/tabs.test.ts` | Two tabs on one database, and which shop a change goes into |
| `tests/unit/cents.test.ts` | Files, screens and sums agree to the cent, apart from the rounding described above |
| `tests/unit/shopify.test.ts` | A file with the columns Shopify publishes |
| `tests/unit/import.test.ts`, `shapes.test.ts`, `round*.test.ts` | Made-up sheets in many layouts |
| `tests/e2e` | The built app in Chromium, on a wide and a phone screen, with an accessibility check |

`npm run check` runs the browser tests in Chromium only. The main ones were also run once in Firefox, on version 1.0.0, and not since. Safari's engine wouldn't open even a blank page on the test computer, so Safari is not tested.
