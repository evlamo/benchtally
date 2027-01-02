# Reference

Every screen, setting, unit, limit and rule. For a guided tour, read the [walk-through](walkthrough.md) first.

- [Screens](#screens)
- [Recording](#recording)
- [Settings](#settings)
- [Importing recipes](#importing-recipes)
- [Importing sales](#importing-sales)
- [Units](#units)
- [How costs are worked out](#how-costs-are-worked-out)
- [Year-end records](#year-end-records)
- [Backups and downloads](#backups-and-downloads)
- [Limits](#limits)
- [Keyboard and screen readers](#keyboard-and-screen-readers)

## Screens

| Screen | What it is for |
|---|---|
| **Bench** | What pays best per hour, what needs attention, and this month so far |
| **Recipes** | One recipe for each product. **Check all prices** tests every price against the pay you want |
| **Shelf** | Materials and finished goods, what they are worth, and what is low. **What to buy** and **Count the shelf** start here |
| **Sales** | Every order by month, and **Import a file** |
| **History** | Everything recorded, newest first. Edit or delete batches, sales, purchases and shelf entries here |
| **Year-end records** | Cost of goods for a year |
| **Settings** | Your shop, selling fees, your data |
| **Calculator** | One batch, with nothing saved. **Copy a link** puts the numbers in the link itself |

On a phone, History, Year-end records and Settings are under **Menu**.

## Recording

| Entry | Good to know |
|---|---|
| **Made a batch** | **Set out to make** decides how much material is used. **How many came out** shares that cost over the good ones. With 0, the whole batch counts as thrown away. |
| **Sold something** | One order can hold several products. Postage, discount, refund and fees are for the whole order. |
| **Bought supplies** | One purchase can hold several materials. Delivery is shared across them by value, to the cent. |
| **Counted the shelf** | Sets one item to what you found. Use **Count the shelf** to do many at once. |
| **Threw away or took home** | Thrown away, given away, or kept for yourself. Each has its own line in the year. |

A count sits in its day where you recorded it. What you recorded before it comes before it, and what you record later comes after. When a new entry, or a file of sales, falls on a day you counted the same items, Benchtally asks whether it happened before or after the count. When you count on a day that already has entries, you can say the count came first. Counts saved by earlier versions stay at the end of their day, after everything recorded up to then.

Before saving a file, check any changes to earlier orders. Each shows its cost and what you kept, before and after, with the same rounding as **Sales**. **Year end** works from purchases and stock for the whole year, including new sales, before rounding. It can differ from the sum of the lines.

An entry from before the day your records start would leave your starting stock out of its cost. So Benchtally asks whether to start your records earlier, and saves nothing until you answer. A file of sales asks once, for its oldest row. The day never moves into a locked year.

A batch or sale whose cost can't be worked out yet says **Cost missing**, on the entry, in the lists, in the files and in the year. It fills in by itself once you give the missing price, weight or unit. The cost of goods of a locked year stays as it was locked.

Closing a form after you typed something asks first.

If the same entry was changed in two tabs, both changes are kept where they don't touch. Where they do, it asks which one to use.

A change only goes into the shop its tab shows. If that shop was replaced, deleted or closed in another tab, nothing is saved, what you typed stays, and the page says what happened. The sample shop belongs to the tab you opened it in.

## Settings

| Setting | What it does |
|---|---|
| **Shop name** | Shown on the printed year-end page |
| **Your time is worth, per hour** | Splits prices into time and what you keep. Never part of year-end records |
| **Currency** | US dollar, British pound, euro, Canadian, Australian or New Zealand dollar. Changes the symbol only. Nothing is converted |
| **Usual units** | Whether ounces or grams come first when an import asks what a batch weighs. Nothing else uses it |
| **Records start on** | The day starting stock is dated. Entries from before this day are asked about |
| **Make what is missing when something sells** | On: selling more than you have counts the rest as made for that sale, and takes the materials off. Off: finished goods go below zero and are flagged |

A **fee set** is a percent of the order plus an amount for each order and each item. The percent is taken from what the buyer paid: items and postage, less the discount. The rates that come with a new shop are a starting point only. Copy yours from the place where you sell. Changing a fee set doesn't change old sales. Deleting one names the recipes that use it first.

## Importing recipes

Paste cells, or choose a `.csv`, `.tsv`, `.txt`, `.xlsx` or `.xlsm` file. An old `.xls` workbook has to be saved as `.xlsx` first.

It can read:

- product names with their materials listed under them
- one long list, a grid, or a recipe table beside a price table
- one row for each product, with Material 1, Material 2 and so on
- groups inside a recipe, such as oils and packaging
- prices by the pound or "per 10 lb", amounts by the ounce or in percent
- fractions, and commas for cents. A number that starts with "0," is always a decimal, so 0,250 is a quarter

It does not run formulas. It reads the results your spreadsheet saved.

Where your sheet and your shop have different prices for a material, yours stays unless you choose the sheet's.

This was tested with many made-up sheets, never with a real maker's own.

## Importing sales

You say which column is which. Include a date, product and either price each or total for the line. Check the preview against your file.

| Column | If it is missing |
|---|---|
| Date | Needed |
| Product name | Needed |
| How many | Counts as 1 |
| Price each, or total for the line | One of the two is needed to know what was paid |
| Order number | Each row is its own order |
| Where these sold (typed, not a column) | Within a file, one number identifies one order |
| Postage charged, discount, refund | Counts as 0 |
| Selling fee | The fee set you choose is used |
| Canceled or status | Without a status or cancellation column, remove canceled sales before importing |

Remove buyer details first. The page names hidden columns. It skips recognized personal headings and, outside Shopify, **Name**. Other unfamiliar columns need values that look like dates, numbers, amounts or short codes. A misleading heading or a code can still hide personal details. Rename missing sale columns and read again.

Use one shop per file. Outside fixed layouts, pick between competing columns if their values differ. Check repeated codes before treating rows as separate orders. A column of answers like **sent** and **paid** is not an order number. Shipping is not picked as a selling fee.

Check the status columns listed in the preview. Benchtally checks every one it recognizes, plus any you pick under **Canceled or status**. A cancellation fee is not a cancellation flag. **Canceled**, **cancelled** or **voided** marks the order for exclusion in any of them. So does **Yes**, **Y**, **true** or a date in a cancel or void column, or in another column you pick yourself. In a column like **Payment status**, where **Yes** may mean paid, the page asks. **No**, **N**, **false** and blank cells do not mark an order. For an unclear code like **x**, check the row in your file before answering. Your answer applies to that value in that column throughout this file. Check which orders were left out before saving.

Check **Not counted** for unused amounts. Use **Show all** to expand a long list. Replace percentages with money and rename the column, for example **Discount %** of 10 on a $40 sale becomes **Discount** of 4. A note alone does not stop Save.

**Order Total** does not fill the price picker. If an amount such as **Total** or **Amount paid** repeats on every line of an order, compare the two sums, even if you picked it under **Price each**. **Whole order** counts that total once and shares it across the items. These are estimates of each item's price. Use actual item prices if you have them. Check postage and discounts separately so you do not count them twice.

Exact matches are skipped. Equal sales without numbers can look identical to saved sales. To add genuinely new ones, put just those sales in a file with a unique **Order ID** for each new sale. Choose to add them if asked. Check possible matches by number or by date, item, quantity and price. Sales you typed by hand are checked too, by their product. Even one line can match. Compare the saved sale with the file, including refunds. Skip only sales already recorded. If the save was not confirmed, check **Sales** before trying again.

Version 1.0 did not keep alternate numbers. Changing both the number and line details can hide a repeat. Unrecognized headings, edited sales and identical purchases can fool the check. Compare with **Sales**. Undo removes a whole import, including orders missing from this file.

- One bad row leaves out the entire order. Without an order number each row stands alone. Quantity must be a whole number from 1 to 100,000.
- A file can write every discount with a minus, as Square does. If no sale in the file has one without, each is read as money off and the page says so. Selling fees work the same way when every sale has one. With mixed signs, the orders with a minus are left out.
- Other negative or unreadable amounts, conflicting dates or totals, and discounts or refunds above the available amount are not saved. Leave out plus signs and spaces between digits. Use up to six decimals for prices and whole cents for charges, discounts and refunds.
- A cancellation on an item excludes the whole numbered order. Check **Left out** for reversals, partial cancellations and refunds without amounts.
- No item and no price means a summary, even with a quantity. It supplies missing charges or confirms them, never adds them twice. Equal charges, discounts and refunds on every item line count once unless you tick the box to add them. Otherwise item charges add up.
- **Show all** expands the first six. **Left out** lists orders and rows. Check the counts on **Save**. Enter a missing sale by hand on **Sales**. For a sale already there use **Edit or refund**, with a positive refund.

The last import can be undone on the import page until you make the next one. Undo also forgets the columns and matches that import taught.

**Shopify.** With [Shopify's published headings](https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders), checked December 29, 2026, Benchtally picks **Name** for the order number and **Lineitem price** for the price of one. Numbers like **SOAP1001**, **#1001-CA** and **EN 1001** work. If Name has no digit, **Left out** gives the rows without showing the value. A full refund that includes tax is recorded before tax when **Refunded Amount** equals **Total** and **Total** less **Taxes** matches the sale before tax. Otherwise a refund above the sale before tax leaves the order out. This was tested with a made-up file that has every column in that list. The list says what each column means, not exactly how each cell is written, and no real export has been tried. "Checkout fees" in that file are charges the buyer paid, so they are not taken for selling fees.

**Etsy.** Etsy's help pages say how to download a file, but we found no official list of its columns. We make no claim about it. You can match the columns yourself.

**Square.** Use the **Items Detail CSV**, which has one row per item. People who use it describe discounts and returns written with a minus, checked December 31, 2026. We tried made-up rows in that shape, not a real export. Its returns are left out, so type each one on the original sale with **Edit or refund**.

## Units

| Kind | Units |
|---|---|
| Weight | oz, lb, g, kg, mg |
| Volume | fl oz, ml, l, tsp, tbsp, cup, pint, quart, gallon, drop |
| Length | in, ft, yd, mm, cm, m |
| Pieces | piece, pair, dozen |

A pound is 453.59237 grams. Cups, pints, quarts and gallons are the US ones. A drop counts as 0.05 ml, which is only a rough guide.

Units of the same kind mix freely. To go between weight and volume, Benchtally needs to know what a spoonful weighs, and asks. It never guesses.

"oz" is always weight. For volume, choose "fl oz".

## How costs are worked out

**The next batch** uses the latest price you paid for each material.

**Past batches and sales** use the average price of what was on the shelf on that day, delivery included. That is why a recipe and a batch made from it can show different costs.

**Waste** is added to what goes in by weight, volume or length. 5% waste on 100 g takes 105 g. It is never added to pieces.

**Using part of a batch** takes the same share of its cost. When the last piece leaves the shelf, exactly nothing is left behind.

**Fees** are rounded to the cent for each order.

**Pay per hour** is what one sale leaves after materials, fees and postage, times the number made, times 60, divided by batch minutes.

**Rounding.** Unit prices keep up to six decimals. Displayed totals round to cents, halves away from zero. The year uses unrounded stock values before rounding each part of the calculation. Rounded product lines can differ from the total. The stock file lists any rounding difference.

## Year-end records

Cost of goods is:

> stock at the start, plus purchases, plus what was used but not recorded as bought, less what you took for yourself, less stock at the end

The page works it out a second way, from what was sold, thrown away, given away and found missing. The two totals should match.

**Not included:** selling fees, postage you pay, tools, equipment, sales tax, paid staff and your own time.

**Four totals.** For a year you didn't track, type stock at the start, everything bought, what you took for yourself, and stock at the end. A typed end value becomes the next year's start, unless that year has its own. A year with typed or carried stock, or typed purchases, asks for its end value until you type one or count the shelf.

**Lock.** The year and earlier dates close to changes. Finish missing costs first. The page, Summary and Stock keep the locked figures. Other files use current entries. If a backup's locked figures do not add up, the page says so and uses totals from the entries.

**Unlock.** A year can only move when every later one can too. So unlocking a year also unlocks the locked years after it. The page asks first. Check each year and both amounts. If they change, the page asks again. Once unlocked, the original figures cannot be brought back by locking again.

**First count.** The first time you count a material, what can't be explained by your records is treated as stock you had at the start. If you typed a start value, or an end value for the year before, that total already holds your starting stock. A first count in that year, or one whose starting stock would reach back into it, then counts as a difference.

Stock is valued at the average price paid. Whether that suits you is a question for whoever does your taxes.

## Backups and downloads

| File | What it is |
|---|---|
| **Save a backup** | Everything in your shop, as one SQLite database ending in `.db` |
| **Everything (JSON)** | One shop's records without deleted History entries, in a form other programs can read |
| **Recipes, Materials, Shelf, Purchases, Batches, Sales** | One CSV file each, for a spreadsheet |

**Open a backup** takes the first two, including files from the older versions. It replaces the shop in this browser. It asks first, and names what is in the shop at that moment. If that shop changes before you answer, it asks again. If an old database holds several shops, you choose one.

Check the downloaded file before sharing. A .db backup keeps deleted History entries and their notes. A new JSON file leaves those entries out. Both keep current notes, product and listing names, import history, sale order and stock use. Neither carries unsaved drafts. JSON covers one shop, not the sample beside it, browser settings or pending requests. Older versions cannot open this new JSON.

Older JSON may lack import history, the order of same-day entries, how stock was used and the original locked totals. When opening it, Benchtally uses order numbers and where you sold to spot repeats, even for sales typed by hand. Reimporting sales without numbers can count them twice. Check stock and costs. Missing locked figures are recalculated with a warning. Prefer an old .db backup if you have one.

## Limits

| What | Most |
|---|---|
| Workbook | 15 MB |
| Text or pasted cells | 2 MB |
| Rows in one import, the heading included | 5,000 |
| Tabs read from a workbook | The first 60. The others are named |
| Lines in one order | 200 |
| Materials in one recipe | 400 |
| Pieces in one batch | 1,000,000 |
| Waste | 90% |
| Name | 120 characters |
| Note on a recipe | 2,000 characters |
| Any other note | 500 characters |
| Dates | From January 1, 2000 to today |

## Keyboard and screen readers

Everything works with **Tab**, **Enter**, **Space** and the arrow keys. **Escape** closes a form, and asks first if you typed something. The first press of **Tab** on a page shows a link that skips the menu. Benchtally respects the setting for reduced motion.

An automatic checker (axe) finds no serious problems. No person who uses a screen reader has tried it yet.

There is one color scheme, a light one.
