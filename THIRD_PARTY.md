# Third-party software and fonts

Benchtally's own code is under the MIT license in `LICENSE`. What follows is not ours. Everything is used unmodified, and each license allows it to be used, bundled and shared the way Benchtally does.

## In the app

These packages end up in the files that `npm run build` writes. The build also collects their full license texts in `licenses.txt`, which the app links to from its Privacy page.

| Package | Version | License | Source |
|---|---|---|---|
| React, React DOM | 19.3.1 | MIT | https://github.com/facebook/react |
| Scheduler | 0.28.0 | MIT | https://github.com/facebook/react |
| React Router | 8.5.5 | MIT | https://github.com/remix-run/react-router |
| @remix-run/route-pattern | 0.22.1 | MIT | https://github.com/remix-run/remix |
| cookie-es | 3.1.1 | MIT | https://github.com/unjs/cookie-es |
| Hono | 5.0.4 | MIT | https://github.com/honojs/hono |
| Zod | 4.6.7 | MIT | https://github.com/colinhacks/zod |
| SQLite WASM | 3.55.0-build1 | Apache 2.0 | https://github.com/sqlite/sqlite-wasm |

cookie-es comes with React Router. Benchtally sets no cookies.

## Fonts

All fonts are under the SIL Open Font License 1.1. It allows bundling. It does not allow selling the font files by themselves. The files come from the Fontsource packages, version 5.3.1.

| Family | Source |
|---|---|
| Archivo | https://github.com/Omnibus-Type/Archivo |
| Atkinson Hyperlegible Next | https://github.com/googlefonts/atkinson-hyperlegible-next |
| Atkinson Hyperlegible Mono | https://github.com/googlefonts/atkinson-hyperlegible-next-mono |

## Samples

The sample shop, the sheets and the orders in the tests are made up. The file with Shopify's column headings was written for this project from the list on Shopify's help page. Shopify and Etsy are trademarks of their owners, who have nothing to do with this project.

## Only for development

These are not part of the built app: TypeScript and Playwright (Apache 2.0), Vite, Vitest, the React plugin for Vite, oxlint and the type packages (MIT), axe-core (MPL 2.0) and Lightning CSS (MPL 2.0). `@hono/node-server` (MIT) is listed in `package.json` but is no longer used. `package-lock.json` lists every package with its exact version.
