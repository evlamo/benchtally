# Benchtally

Benchtally works out what a handmade product really costs you to make, and what an hour of your work earns when it sells.

You type a recipe or paste the spreadsheet you already have. Record what you buy, make and sell, and it keeps the shelf, the cost of each batch and your year-end cost of goods in step. It runs in your browser and keeps everything there.

![The Bench screen of the sample shop. Products are listed by pay per hour, the best one first, each with a bar as long as its pay.](docs/images/bench.png)

- It is free and open source, under the MIT license. There is no account.
- Your records stay in your browser. Nothing you type is sent anywhere.
- Every figure can show the math behind it.
- Waste, delivery, selling fees, postage and your own time all have a place.
- Any two units of the same kind can be mixed, and cups can turn into grams once you say what one weighs.

No real makers have used it yet. It has only been tested by software and by its makers, with made-up shops. Check its numbers against your own before you rely on them, and [open an issue](https://github.com/evlamo/benchtally/issues) when something is off.

## Who it is for

People who make things in small batches and sell them: soap, candles, balms, jewelry, sewing, baking. It suits one person with one shop who wants to know which products pay, and wants a tidy cost of goods number at the end of the year.

## Who should use something else

Benchtally doesn't connect to your online shop, doesn't work for a team, and doesn't sync between devices. These do more. We opened each page on December 29, 2026. Prices and features change, so check before you decide.

| Use this | If you want | What its page said that day |
|---|---|---|
| [Craftybase, also sold as Stocksmith](https://stocksmith.io/pricing/) | Orders brought in from your sales channels | From $24 a month for one sales channel, or $49 a month on the Studio plan. 14-day trial. |
| [Inventora](https://inventora.com/pricing-plans) | Inventory software kept online for you | $23, $48 or $120 a month. 7-day trial. |
| [Ardent Seller](https://ardentseller.app/pricing) | An online service with a free level | Free for 50 transactions a month. Paid plans from $15 a month when you pay for a year at once ($180). Paying by the month costs more. |
| A spreadsheet | Full control, and a few products whose prices rarely change | |

If you sell food, cosmetics or anything else that needs batch and lot records by law, use a tool made for that. Benchtally doesn't track lot numbers.

## Quick start

### In a browser, nothing to install

The web version is at <https://evlamo.github.io/benchtally/>. Use a current Chrome, Edge or Firefox. Safari hasn't been tested yet. Don't use a private window, which forgets everything when it closes.

1. Press **Look around a sample shop**. It holds five made-up products and three months of made-up sales.
2. Press **Start my own shop** at the top when you have seen enough. The sample never mixes with your own records. Only the tab you opened it in shows it, or a copy of that tab.
3. Paste your recipe spreadsheet, or press **Type one recipe**. You check everything before it is saved.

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

## A normal week

**When you buy.** Press **Record**, then **Bought supplies**. The new price is used from that day on.

**When you make.** Record **Made a batch**. The materials come off the shelf, and what came out goes on it.

**When you sell.** Record a sale, or import a file from your shop once a week. Stock and materials come off by themselves.

**Now and then.** Open **Bench** to see what pays best and what is running low. Count the shelf. Save a backup.

**In January.** Open **Year-end records**, work through **Still to do**, and print the page. If you tracked nothing, four totals are enough.

![One recipe. The bar shows where its price goes, and the table below lists what goes in a batch.](docs/images/recipe.png)

## What it reads

It reads cells pasted from Excel, Numbers or Google Sheets, and CSV, TSV, text and `.xlsx` files. Recipes can be laid out as blocks, as one long list, or as a grid with the products across the top. When a sheet can be read two ways, it asks.

![Checking a pasted spreadsheet before it is saved.](docs/images/import.png)

How well this is tested, plainly:

- **Recipe spreadsheets.** Tested with many made-up sheets, never with a real maker's own. Expect odd layouts to need your help.
- **Shopify orders.** Tested with a made-up file that has every column in [Shopify's published list](https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders). That list says what each column means, not exactly how each cell is written. No real Shopify export has been tried.
- **Etsy orders.** Not tested. Etsy's help pages say how to download a file, but we found no official list of its columns, so we make no claim. You can still try one: you say which column is which, and you see every order before it is saved.

## Limits

- One shop, in one browser, on one device. To move it, save a backup and open it on the other one.
- One currency. Changing it changes the symbol only.
- Stock is valued at the average price paid. It doesn't do first in, first out.
- Sales tax, equipment, rent and wages are left out. This is not bookkeeping software.
- Year-end numbers are records, not tax advice.
- A file can be up to 2 MB as text or 15 MB as a workbook, and 5,000 rows at a time.
- The page needs a connection to load. After that, your records are read and saved on your own device.

## Privacy

There is no server that receives your records, and no statistics, advertising or cookies. The page also tells the browser to refuse any address but its own. Names, emails and addresses of buyers in a sales file are left out when you import it.

Your records are not encrypted. Anyone who can use your browser profile can open them. Clearing the browser's data erases them, so save a backup from **Settings** and keep it somewhere else.

The website that serves the page (GitHub Pages, for the web version) can see that your browser asked for it, as any website can. It doesn't see what you type. More in [SECURITY.md](SECURITY.md).

## Questions

**Is it really free?** Yes. There is no paid version and nothing is held back.

**Why does it ask what my hour is worth?** To show whether a price pays you. That figure never counts in your year-end records.

**Why is a batch's cost different from the cost on the recipe?** The recipe uses the latest price you paid, because that is what the next batch will cost. A batch you already made uses the average price of what was on the shelf that day.

**Can I use it on my phone?** Yes, but a phone and a computer keep separate records.

**What if I forget to record something?** Add it later with its real date, and everything after it is worked out again. Counting the shelf puts the rest right.

**Can I get my records out?** Yes, as CSV files, one JSON file, or a backup that is a normal SQLite database.

## Documentation

- [Walk-through](docs/walkthrough.md): from an empty shop to a year-end number, no technical knowledge needed
- [Reference](docs/reference.md): every screen, setting, unit, limit and rule
- [Troubleshooting](docs/troubleshooting.md): sheets that read wrong, numbers that look off, lost records
- [How it works inside](docs/how-it-works.md): for developers
- [Contributing](CONTRIBUTING.md), [security](SECURITY.md) and [changes](CHANGELOG.md)

## License

[MIT](LICENSE). Software and fonts made by others are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
