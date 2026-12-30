# Contributing

Bug reports, fixes and reports from real makers are all welcome. The most useful thing right now is a recipe sheet or sales file that reads wrong, described with made-up names and numbers.

## Reporting a problem

[Open an issue](https://github.com/evlamo/benchtally/issues) with the browser and version, computer or phone, what you pressed, and what you expected. For a wrong number, give the figures that lead to it. Issues are public, so don't attach a real shop's file or backup.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Setting up

You need [Node.js](https://nodejs.org/) 24, or 26 and newer. Version 25 works too, but prints a warning.

```sh
git clone https://github.com/evlamo/benchtally.git
cd benchtally
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app with live reload at `http://127.0.0.1:4383/` |
| `npm start` | Builds the app and serves it at `http://127.0.0.1:4381/` |
| `npm run build` | Writes the static site to `dist/`, to be served from the top of a domain |
| `npm run build:pages` | Writes it to `dist-pages/`, to be served from `/benchtally/` |
| `npm run typecheck` | Checks types |
| `npm run lint` | Checks the code with oxlint |
| `npm test` | Unit tests, a few seconds |
| `npm run e2e` | Builds twice, then runs the browser tests on a wide and a phone screen |
| `npm run pictures` | Takes a picture of every screen into `shots/`, which Git ignores |
| `npm run check` | Types, lint, unit tests and browser tests |

The browser tests need Chromium once:

```sh
npx playwright install chromium
```

They run one at a time and take ten minutes or more. They use ports 4381 and 4383, so stop `npm start` first.

[How it works inside](docs/how-it-works.md) explains the folders and the arithmetic.

## Rules worth knowing before a change

- **Money is never a floating point number.** Amounts are whole millionths, and `shared/money.ts` does the multiplying and dividing. A figure that is shown added up is rounded to the cent first, so the page adds up by hand.
- **A changed sum needs a second opinion.** `tests/unit/arithmetic.test.ts` works the same figures out another way, with exact fractions. Extend it.
- **Nothing leaves the browser.** No analytics, no remote fonts, no calls to other servers. A feature that needs one doesn't fit here.
- **Old files must still open.** When the schema in `backend/db.ts` changes, raise `SHAPE`, and add a file made by the version before it to `tests/fixtures`.
- **A change belongs to one shop.** New routes that change something go through `need(c)`, and `tests/unit/tabs.test.ts` fails until they are listed there.
- **Ask, don't guess.** When a sheet can be read two ways, the app asks. A wrong cost that looks right is the worst outcome.
- **Work is never lost silently.** A failed save says so and keeps what was typed.
- **Everything works with a keyboard,** has a name for screen readers, and fits a screen 320 pixels wide.

## Pull requests

Keep each one to a single change, and say what you saw before and after. Add a test that fails without your fix.

If you add a package or a font, its license has to allow it to be shared. The build stops when a bundled package has no license file.

Interface text and docs use plain words and no em dashes. Don't claim something was tested unless it was.

By contributing you agree that your work is released under the MIT license.
