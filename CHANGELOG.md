# Changelog

What changed in Benchtally, newest first.

## 1.1.0

Compared with the published 1.0.0 (0c9a524). Back up before switching. Existing shops are not reimported or corrected automatically.

### Check your sales

- A bad line now leaves out its whole order. Previously a refund row could leave a partial sale, a negative charge could become positive and an oversized refund could be cut down. Review **Left out** and enter missing sales by hand. A file that writes every discount with a minus, as Square does, is read as before, and the page now says so.
- Summary rows no longer double charges. **Show all** expands the first six orders. Shopify order names need a digit. Full Shopify refunds can exclude tax when Total and Taxes confirm the amounts.
- Recipe and sales imports wait for saved choices before you can edit. A late year-end report no longer hides the totals you are typing for another year.
- The sales preview lists unused columns, amounts first. It checks all recognized status columns, lists canceled orders and asks about unclear codes before saving. You can also pick a yes or no flag yourself. Postage is not picked as a selling fee. Percentage discounts are not money amounts.
- Compare the two sums when a total could be for each line or the whole order. Check possible repeats against the saved items and amounts before skipping sales. Saving checks again, including changes from another tab.
- Earlier orders whose costs change show the old and new cost and earnings. Year totals are separate.
- Sales keep unit prices below a cent. Pay per hour uses the full batch time. Bench shows the unit and the steps show the calculation.
- Two shops can use the same order number if you name both places. Check each shop's file separately.

### Stock and years

- Benchtally asks before moving the start of your records. An unfinished batch or sale shows a missing cost. Giving a missing price can fill that cost without rewriting a locked year.
- Locking an unfinished year asks first. Unlocking shows the old and new cost for every year it opens. If another tab changes those figures it asks again.
- New JSON backups keep locked figures, repeats and how sales used stock. A .db backup keeps deleted History entries and their notes. JSON leaves them out. Both keep notes on current entries. Older pages refuse this JSON. When opening old JSON, order numbers now help spot repeats, but sales without numbers can count twice. Prefer the original .db file. If saved figures do not add up, the page warns and uses totals from the entries.
- A shelf count keeps its date with the amounts. If the browser cannot keep a draft, the page warns you.

### Other changes

- The calculator starts with no fees. **Find a price** compares fee sets. Recipe bars show shares of each selling price, not relative earnings.
- Undoing an import asks first and respects locked years. Opening a backup shows what it would replace. The latest setting wins when changed twice in a row.
- A number like 0,250 reads as a quarter. Workbooks with more than 60 tabs list the unread tabs.

No real shops, hardware phones, Firefox, Safari or screen readers tested for this release.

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
