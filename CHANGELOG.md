# Changelog

What changed in Benchtally, newest first.

## 1.0.0, December 29, 2026

The first public version. Benchtally was built as a paid online service. It is now free and open source.

### Changed

- Everything is open to everyone. Prices, plans, trials, checkout and accounts are gone.
- It runs entirely in your browser. Records are no longer sent to a server.
- It is a set of static files that any web host can serve.
- Money you pay or are paid is always in whole cents, and tables that add up do so by hand.
- **Save a backup** and **Open a backup** move a shop between browsers.
- The numbers in a shared calculator link sit after the `#`, where the website can't see them. Older links still work.

### Fixed

- The sale form shows the same figure the saved sale will have.
- A sheet with a cost column beside each product's amount is no longer read as twice as many products.
- A new material's unit can be put right after a first wrong choice.
- Two edits of the same entry in two tabs are joined when they don't touch.
- A suggested price still pays what you asked for once the fee is rounded to the cent.
- Links and buttons on a phone are big enough for a finger.

### Kept

- Databases and "Everything" files from the paid version still open, with the same numbers.

### Not tested

- Real shops. No real maker has used it yet.
- Real Shopify and Etsy files. See [what it reads](README.md#what-it-reads).
- Safari, on a Mac or an iPhone. The full tests run in Chromium, and the main ones were also run once in Firefox.
