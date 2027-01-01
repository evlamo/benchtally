# Changelog

What changed in Benchtally, newest first.

## 1.1.0, December 30, 2026

This version corrects numbers that could be wrong without a word. If you use figures for a year, read the first list. Shops and `.db` backups from version 1.0.1 open with the same figures. A JSON file holds less. A locked year is worked out again, and a sale can have a slightly different cost. The page says so when it happens.

### Wrong numbers

- A batch, sale or purchase from before the day your records start was costed as if your starting stock did not exist. Benchtally now asks whether to start your records earlier. If an earlier version saved such entries, **Bench** and the page for the year say how many. Nothing moves until you change **Records start on** in **Settings**.
- A batch or sale whose cost could not be worked out looked finished once it was saved. Now it says **Cost missing** on the entry, in the lists, in the files and in the year. It fills in by itself when you give the missing price, weight or unit. The cost of goods of a locked year stays as it was locked.
- 0,250 was read as 250. A number that starts with "0," is now always a decimal.
- A row of a sales file with an amount below zero was saved as a sale. It is now left out and listed with the reason, and adds no postage, discount or fee to its order.
- In a sales file, a column called Name was always taken as the order number, so two sales to the same person became one. Now that happens only in files from Shopify.
- The same order number from two shops was taken as a repeat. It is two orders when both places are named.
- A workbook with more than 60 tabs now names the ones that are not read.
- A locked year keeps its stored figures when the JSON file is opened. A JSON file made by an earlier version does not hold them, so there they are worked out again and can differ from what you locked. A `.db` backup from an earlier version does hold them.

### Saved means saved

- Changing a setting twice in a row keeps the second value.
- When a recipe with a new material can't be saved, neither is saved, so a corrected price is not lost.
- "I typed it wrong" on a price that came from a purchase corrects that purchase.
- Saving a new low mark no longer rounds a price with more decimals than the form shows.
- A recipe or a count that this browser can't keep while you type says so.

### It asks first

- Escape, the cross and **Cancel** ask before they throw away what you typed.
- An import can be undone until the next one, and forgets what it taught. Undo of recipes says how many you changed since. It respects a locked year.
- Deleting a fee set names the recipes that use it.
- Locking a year that isn't finished asks. Unlocking asks too, and says what the cost of goods of each year becomes.
- Undoing an import right after it, and deleting a material.
- An entry dated in another year, or a dearer price from today, shows which numbers it moves.
- Opening a backup says how new each side is.

### Words and defaults

- The first page says that this is about what an hour of work pays you. **Bench** says that the hour is the time spent making.
- The calculator starts without selling fees and shows the fees and the hourly rate beside the result. Saving from it never changes an hourly rate you chose.
- **Find a price** has a line for each fee set, by name.
- What the materials in one product cost is called **Materials for each** in the calculator, in the list of recipes, on a recipe, while you type one, and in the list after a new price. It was also called "Each" and "Cost each", which hid that your time and the fees are not in it.
- **Show the math** prints its steps with more decimals, and says that they are rounded.
- Changing a price with **Edit** shows the same list of new costs as a purchase does.
- **Settings** says when a backup was made and asks you to check that the file is there. It also says that some browsers clear a site's data by themselves.
- A material you bought but never counted is no longer called low, unless you set the mark yourself.
- A batch or sale of a deleted recipe keeps its name when you edit it.
- The year file says its sales are before discounts too. A note that is too long says how long it can be. A recipe can have 400 materials, typed or imported.
- The privacy page says that other pages on the same domain could read a shop.

### Not tested

- Firefox, Safari, real phones and screen readers were not run for this version. No real makers have tried it yet.

## 1.0.1, December 30, 2026

### Changed

- The first page says who Benchtally is for, and that a file you choose is not uploaded.
- In the list of recipes, each small bar is one whole price. Before, a dearer product had a longer bar, which looked like better pay. The key is above the list and names the stripes of a loss.
- Figures inside a sentence are set like the sentence, so a price no longer seems to have a gap in it.
- The README starts with what the tool is and how it is built. The pictures in the docs are new, and the list of other tools has its own page.

### Fixed

- A product without a price has no empty bar. **Add a selling price** looks like the link it is.
- On the ruler of a loss, the marker of the price no longer covers a number.
- The save bar of an import sits on the edge under it, and nothing shows in between.
- On a phone, the fields of a material in the calculator fill their rows, and the sales and costs of a year have more room between them.

### Not tested

- Firefox was not run again for this version. The rest is as listed under 1.0.0.

## 1.0.0, December 29, 2026

The first public version. Benchtally was built as a paid online service. It is now free and open source.

### Changed

- Everything is open to everyone. Prices, plans, trials, checkout and accounts are gone.
- It runs entirely in your browser. Records are no longer sent to a server.
- It is a set of static files that any web host can serve.
- Money you pay or are paid is always in whole cents, and tables that add up do so by hand.
- **Save a backup** and **Open a backup** move a shop between browsers.
- The sample shop is a choice of each tab. Your own shop can stay open in another.
- Messages appear in the menu bar, one at a time, and never over a button or a number.
- A loss is called a loss, without a minus sign.
- The bars on **Bench** show pay per hour.
- The numbers in a shared calculator link sit after the `#`, where the website can't see them. Older links still work.

### Fixed

- Every change says which shop it was made for. A tab left open can't write into the sample, or into a shop that has replaced its own.
- Replacing or deleting a shop always asks about what is saved at that moment, also from a tab that was opened earlier.
- Headings and rows agree to the cent. Year-end records add up exact values, and say so where lines rounded one by one can come to a few cents more or less.
- The shelf says that the price beside a material is the latest one. What it is worth is at the average paid.
- Printed year-end records no longer put a heading over the last row of a page.
- The sale form shows the same figure the saved sale will have.
- A sheet with a cost column beside each product's amount is no longer read as twice as many products.
- A new material's unit can be put right after a first wrong choice.
- Two edits of the same entry in two tabs are joined when they don't touch.
- A suggested price still pays what you asked for once the fee is rounded to the cent.
- Links and buttons on a phone are big enough for a finger.

### Kept

- Databases and "Everything" files from the paid version still open, with the same numbers. New backups no longer hold the old tables for accounts and plans.

### Not tested

- Real shops. No real maker has used it yet.
- Real Shopify and Etsy files. See [what it reads](README.md#what-it-reads).
- Safari, on a Mac or an iPhone. The full tests run in Chromium, and the main ones were also run once in Firefox.
