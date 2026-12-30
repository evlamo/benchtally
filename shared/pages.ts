/** Titles and descriptions for pages people can find or share. Used by the build and the browser. */
export const PAGES: Record<string, { title: string; description: string }> = {
  '/': { title: 'Benchtally: know what every product really pays you', description: 'Works out what handmade products really cost to make, batch by batch. Free, open source, and kept in your own browser.' },
  '/calculator': { title: 'Batch cost calculator for makers | Benchtally', description: 'Work out what one batch costs, what each piece costs, and what an hour of your work pays. Free.' },
  '/calculator/soap': { title: 'Soap batch cost calculator | Benchtally', description: 'Cost a batch of handmade soap by the ounce: oils, lye, scent and labels. See the cost of each bar and your pay per hour.' },
  '/calculator/candles': { title: 'Candle batch cost calculator | Benchtally', description: 'Cost a candle pour: wax by the pound, fragrance by the ounce, jars and wicks by the piece. See the cost of each candle and your pay per hour.' },
  '/calculator/jewelry': { title: 'Jewelry cost calculator | Benchtally', description: 'Cost a piece of handmade jewelry: chain by the inch, findings by the piece. See what each piece costs and your pay per hour.' },
  '/privacy': { title: 'Privacy | Benchtally', description: 'Your records stay in your own browser. There is no server, account or tracking.' },
};
/** The addresses inside a shop that never change. */
export const INNER = ['/start', '/bench', '/recipes', '/recipes/new', '/recipes/prices', '/shelf', '/shelf/plan', '/count', '/sales', '/sales/import', '/history', '/records', '/import', '/settings'];
