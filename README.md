# Benchtally

Benchtally works out what a handmade product really costs to make, and what an hour of your work earns when it sells. It is for people who make things in small batches and sell them: soap, candles, balms, jewelry, sewing, baking.

**[Try it in your browser](https://evlamo.github.io/benchtally/)**. There is no account and nothing to install. Press **Look around a sample shop** to see it filled in.

![A recipe in the sample shop. A tape measure splits the $22.00 price of a candle into materials, fees and postage, your time, and what is kept. Under it is the pay per hour, and beside it a tool to find a price.](docs/images/recipe.png)

## How it is built

- **A real database, inside the page.** Your shop is one SQLite file, run in the browser with WebAssembly and kept in the browser's own storage. No server ever receives it.
- **A backend without a server.** The screens ask a small web app, written with Hono, that answers inside the same page. A change is written to the browser's storage before the screen says it is saved.
- **Exact sums.** Money and amounts are whole numbers, in millionths. The tests check thousands of made-up cases against exact fractions.
- **Nothing stored that can drift.** Every balance, cost and year is worked out again from the list of what you recorded, except a year you locked. The year is added up in two different ways, and the two are compared.
- **It asks before it guesses.** Paste a messy recipe sheet and it works out the layout. Where it sees two ways to read a sheet, it asks before anything is saved.
- **Privacy the browser enforces.** The page tells the browser to refuse every address but its own.

It is written in TypeScript and React. [How it works inside](docs/how-it-works.md) has the details, and what these choices cost.

## Where it stands

No real makers have used it yet. It has only been tested by software and by its makers, with made-up shops. Check its numbers against your own before you rely on them, and [open an issue](https://github.com/evlamo/benchtally/issues) when something is off.

The full tests run in Chromium, which Chrome and Edge are built on, so use a current version of one of those. The main tests were run once in Firefox, on version 1.0.0, and not since. Safari, real phones and screen readers have not been tested.

## Quick start

### In a browser

1. Open <https://evlamo.github.io/benchtally/> in an ordinary window. A private window forgets everything when it closes.
2. Press **Look around a sample shop**. It holds five made-up products and three months of made-up sales. It never mixes with your own records.
3. Press **Start my own shop** at the top when you have seen enough. Paste your recipe spreadsheet, or press **Type one recipe**.

The [walk-through](docs/walkthrough.md) goes from there to a finished year.

### On your own computer

You need [Node.js](https://nodejs.org/) 24, or 26 and newer. Version 25 works too, but prints a warning.

```sh
git clone https://github.com/evlamo/benchtally.git
cd benchtally
npm install
npm start
```

Open <http://127.0.0.1:4381/>. Press Ctrl+C to stop. Your records are still there the next time you start it, as long as you use the same browser and the same address.

## What it does

- **Bench** shows which product pays you best for an hour of making, and what needs attention.
- **Recipes** cost a batch with waste, delivery, selling fees, postage and your own time, and find the price that pays what you want.
- **Shelf** follows materials and finished goods as you buy, make, sell and count.
- **Sales** are typed in, or imported from a file.
- **Year-end records** give the cost of goods for the year, to print or download. If you tracked nothing, four totals are enough.

The main figures have a **Show the math** link. Any two units of the same kind can be mixed, and cups can turn into grams once you say what one weighs.

![The Bench screen of the sample shop. Products are listed by pay per hour, the best one first, each with a bar as long as its pay.](docs/images/bench.png)

## What it reads

It reads cells pasted from Excel, Numbers or Google Sheets, and CSV, TSV, text and `.xlsx` files. Recipes can be laid out as blocks, as one long list, or as a grid with the products across the top. When it sees that a sheet can be read two ways, it asks. It can't see every case: in a sheet with whole prices, 1,250 is read as a thousand and more, also where it was meant as one and a quarter. Compare the costs with your own before you save.

![Checking a pasted spreadsheet before it is saved.](docs/images/import.png)

How well this is tested, plainly:

- **Recipe spreadsheets.** Tested with many made-up sheets, never with a real maker's own. Expect odd layouts to need your help.
- **Shopify orders.** Tested with a made-up file that has every column in [Shopify's published list](https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders). That list says what each column means, not exactly how each cell is written. No real Shopify export has been tried.
- **Etsy and Square.** No real exports tested. Check the columns, the totals and **Left out**. Press **Show all** for more than six orders. One bad row leaves out its entire order. Enter the sale by hand if it belongs in your records.

## Limits

- One shop, in one browser, on one device. To move it, save a backup and open it on the other one.
- One currency. Changing it changes the symbol only.
- Stock is valued at the average price paid. It doesn't do first in, first out.
- Sales tax, equipment, rent and wages are left out. This is not bookkeeping software.
- Year-end numbers are records, not tax advice.
- A file can be up to 2 MB as text or 15 MB as a workbook, and 5,000 rows at a time.
- The page needs a connection to load. After that, your records are read and saved on your own device.

## Who should use something else

Benchtally suits one person with one shop. It doesn't connect to your online shop, doesn't work for a team, and doesn't sync between devices. [These tools do more](docs/alternatives.md), with what each one cost on December 29, 2026. If the law asks you for batch and lot records, as it can for food and cosmetics, use a tool made for that.

## Privacy

There is no server that receives your records, and no statistics, advertising or cookies. The importer skips recognized buyer columns. Remove personal details from other columns before importing. The website that serves the page can see that your browser asked for it, as any website can, but not what you type.

Your records are not encrypted. Anyone who can use your browser profile can open them. Clearing the browser's data erases them, so save a backup from **Settings** and keep it somewhere else. More in [SECURITY.md](SECURITY.md).

## Questions

**Is it really free?** Yes. There is no paid version and nothing is held back.

**Why is a batch's cost different from the cost on the recipe?** The recipe uses the latest price you paid, because that is what the next batch will cost. A batch you already made uses the average price of what was on the shelf that day.

**Can I get my records out?** Yes, as CSV files, one JSON file, or a backup that is a normal SQLite database. Both new backup formats keep import history and locked figures. A .db backup also keeps deleted History entries and their notes. A new JSON file leaves those out. Both can still contain private information, including notes on other entries. Prefer .db when moving from an older version.

## Documentation

- [Walk-through](docs/walkthrough.md): from an empty shop to a year-end number, no technical knowledge needed
- [Reference](docs/reference.md): every screen, setting, unit, limit and rule
- [Troubleshooting](docs/troubleshooting.md): sheets that read wrong, numbers that look off, lost records
- [Tools that do more](docs/alternatives.md): what else there is, and what it cost
- [How it works inside](docs/how-it-works.md): for developers
- [Contributing](CONTRIBUTING.md), [security](SECURITY.md) and [changes](CHANGELOG.md)

## License

[MIT](LICENSE). Software and fonts made by others are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
