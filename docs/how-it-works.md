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
| `backend` | Routes, rules, the database and its migrations, exports, backups and the sample shop |
| `shared` | Money, units, recipe costs, the shelf and the year. No screen or database code |
| `shared/import` | Reading pasted cells, CSV and `.xlsx`, and working out what a sheet means |
| `scripts` | The small local server behind `npm start`, and two tools for looking at how a sheet is read |
| `tests` | Unit tests, browser tests and made-up files |

`backend` is named for its job, not its place. It once ran on a server. It is a [Hono](https://hono.dev/) app, which can answer requests without a network, so it moved into the page with few changes.

## Storage

One shop is one SQLite file. It is kept as a single value in IndexedDB, with a random version beside it. Before each request, `desk.ts` compares the version and loads the file again if another tab has saved. A Web Lock makes tabs take turns.

This is simple and safe, and it has a cost: every change writes the whole file. That is fine for one maker's shop. It would not suit a large business.

`localStorage` holds what is typed but not saved, and the date of the last backup.

**Backups** are that same file. `backend/restore.ts` opens one in a database of its own, checks it, runs any missing migrations, and only then replaces the shop. It also reads the older JSON export. Files from the paid version hold tables for accounts and plans. A migration removes them.

Migrations are in `backend/db.ts` and are never edited once released.

## Money and amounts

Every amount is a whole number.

- Money is in millionths of a dollar, or whatever the currency is.
- Weight, volume, length and pieces are in millionths of a gram, milliliter, meter or piece.

`mulDiv(a, b, d)` in `shared/money.ts` works out `a * b / d` and rounds halves away from zero. It switches to `BigInt` when the product is too big to be exact.

Unit prices keep their millionths. Money that changes hands is rounded to the cent by `cents()`. In a table that adds up, each line is rounded first, and the total is the sum of the lines. The year-end page shows any cent left over on its own line.

## The shelf

`replay` in `shared/engine.ts` works out every balance, cost and year from the list of entries alone. Nothing is stored that could drift away from it. The same entries always give the same answer, so a late entry or an edit needs no special case.

Stock is valued at the moving average. When an item reaches zero, its whole value leaves with it, so no stray millionths stay behind.

The year is added up twice, from different parts of the replay. `yearSum` compares the two before any rounding.

## Reading a sheet

`shared/import/grid.ts` splits text into cells. `xlsx.ts` unpacks a workbook, with limits on its size. `layout.ts` decides what each part of the sheet is. `sums.ts` tests each reading of the numbers against totals already in the sheet. `read.ts` builds recipes and questions.

The rule throughout is to ask rather than guess. A question left open blocks saving.

`sales.ts` does the same for orders. Columns that look private are dropped before anything else sees them.

## Privacy, enforced

The build adds a content security policy that allows only the page's own address. A test in the browser also watches for requests while a file is imported.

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
| `tests/unit/shopify.test.ts` | A file with the columns Shopify publishes |
| `tests/unit/import.test.ts`, `shapes.test.ts`, `round*.test.ts` | Made-up sheets in many layouts |
| `tests/e2e` | The built app in Chromium, on a wide and a phone screen, with an accessibility check |

`npm run check` runs the browser tests in Chromium only. The main ones were also run once in Firefox, on December 30, 2026. Safari's engine wouldn't open even a blank page on the test computer, so Safari is not tested.
