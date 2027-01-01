# Troubleshooting

Before you try anything drastic, open **Settings** and press **Save a backup**. Never clear your browser's data to fix a problem without one, because that erases your shop.

## My shop is gone

Your records live in one browser, at one address. Check these first:

- **Another browser or device.** Each keeps its own shop. Go back to the one you used.
- **Another address.** The web version and a copy on your own computer are two places. So are `127.0.0.1:4381` and `localhost:4381`.
- **A private window.** It forgets everything when it closes.
- **The sample shop.** If a strip at the top says it is a sample, press **Back to my shop**. Only that tab shows the sample.
- **Cleared browser data.** The records are gone from this browser. Open your last backup with **Open a backup**.

Some browsers also clear a site's data by themselves when it hasn't been opened for a while, or when the disk is nearly full. A backup is the only sure protection.

Safari hasn't been tested, and Firefox only once, on version 1.0.0. If something fails there, try Chrome or Edge.

## My sheet reads wrong

Nothing is saved until you say it is right, so you can try things.

| What you see | What to do |
|---|---|
| No recipes were found | Copy the headings too, and leave out notes above the table. |
| A column means something else | Change it under **Is this what your columns mean?** |
| Costs are far too high or low | Check whether the price is for one unit or the whole pack. |
| Two products became one, or a heading became a product | Paste one part of the sheet at a time. |
| "That file has formulas with no saved results" | Open it in your spreadsheet, save it, and choose it again. Or paste the cells. |
| An old `.xls` file won't read | Save it as `.xlsx` or CSV. |
| Over 5,000 rows, 2 MB or 15 MB | Copy only the cells you need. |
| "Only the first 60 are read" | The workbook has more tabs. Copy the cells of the ones it names. |

On the import page, press **Download our template**. Replace the example candle with your own recipe.

If a layout keeps failing, [open an issue](https://github.com/evlamo/benchtally/issues) with a few made-up rows in the same shape. Don't post your own recipes.

## A number looks off

**A sale is missing from an import.** Check **Left out** for the order and all its rows. A negative refund, or a minus on only some of the discounts or fees, can leave out an entire order. Check the original and enter the sale by hand if needed. Do not turn a negative charge into a positive one.

**A locked year looks different after opening a backup.** A missing or inconsistent total is worked out again. Compare with the original .db backup before using it.

**The recipe says one cost and the batch another.** The recipe uses the latest price. The batch used the average price on the shelf that day.

**A material costs more than its amount times its price.** Look at **Waste** on the recipe. It adds to what you weigh, pour or cut.

**A recipe has no cost.** A price or a unit is missing. The line says which.

**It asks how much a spoonful weighs.** You buy by weight and use by volume, or the other way round. Weigh one spoonful and type it in. A scale beats a table found online.

**"oz" was read as weight.** It always is. Choose "fl oz" for volume.

**Something is below zero.** More left the shelf than arrived. Record the missing purchase or batch with its real date, or count it.

**A sale has no cost.** It isn't matched to a recipe, that recipe isn't finished, or it came from a batch made while the recipe wasn't finished. Open **Sales** and choose **Not matched to a recipe** or **Cost missing**. Once you give the missing price, weight or unit, the sales and batches that waited for it get their cost by themselves. The cost of goods of a locked year stays as it is until you unlock it.

**Year-end records warns about entries before the first day of your records.** Starting stock is left out of their cost. In **Settings**, set **Records start on** to the day of the oldest entry or earlier.

**The year moved after I added something old.** Late entries change what came after. Lock a year once it is filed.

## I can't save or change something

- **"Your 2025 records are locked", or another year.** Unlock the year on the **Year-end records** page, make the change, and lock it again.
- **Something changed in another tab.** Choose which version to keep. Nothing was overwritten.
- **"This shop was replaced in another tab."** Nothing was saved. The page still shows the old shop, so copy anything you typed that you need. Then press **Show my shop**.
- **"This shop was deleted in another tab."** Nothing was saved. If that was a mistake, open your last backup.
- **"The sample shop was closed in another tab."** Your own shop is as it was. Press **Show my shop** or **Go to the first page**.
- **Saving fails.** The browser may be blocking storage or out of space. Leave the page open so you don't lose what you typed, free some space, and save again.

## A backup won't open

- **"That file isn't a Benchtally backup, or it is damaged."** Choose a `.db` file from **Save a backup** or the file from **Everything (JSON)**. The CSV files can't be opened as a backup.
- **"That backup was made by a newer Benchtally."** Reload the page, or update your copy.
- **"That backup only holds the sample shop."** It was saved while the sample was open and you had no shop of your own.

A backup that fails never changes the shop you have.

## My own copy won't start

- **"There is nothing in dist yet."** Run `npm start`, which builds it first.
- **"Port 4381 is busy."** Another program uses it, perhaps another Benchtally. Stop that one. You can choose another port, but your shop is tied to the address, so it won't be there.
- **A blank page after opening `index.html` from a folder.** The app has to be served. Use `npm start`.
- **Errors about syntax or an unknown option.** Check that `node --version` says 24, or 26 and newer. Version 25 works too, but prints a warning.
