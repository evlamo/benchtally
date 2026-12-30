// Sheets made up while fixing review 2, each a layout the reader had not been built on. Costs were worked out by hand.

/** `want` is each recipe's name, batch size and batch cost. `asks` is the kind of each question, because a fair question beats a guess. */
export const SHEETS: Record<string, { want: [string, number, number][]; asks: string[]; text: string }> = {
  'unit cost column': { want: [['Rosemary Shampoo Bar', 1, 7.03], ['Mint Lip Balm', 1, 2.76]], asks: ['makes', 'makes'], text: `Product,Ingredient,Qty,Unit,Unit Cost,Total Cost
Rosemary Shampoo Bar,SCI,200,g,0.018,3.60
Rosemary Shampoo Bar,Cocoa butter,40,g,0.02,0.80
Rosemary Shampoo Bar,Rosemary EO,8,g,0.11,0.88
Rosemary Shampoo Bar,Box,5,pcs,0.35,1.75
,,,,Total,7.03
Mint Lip Balm,Beeswax,30,g,0.02,0.60
Mint Lip Balm,Tube,12,pcs,0.18,2.16` },
  'one recipe with a title': { want: [['Vanilla Bean Candle', 12, 55.28]], asks: [], text: `Vanilla Bean Candle
Yield: 12
Ingredient,Amount,Price
Coconut wax,6 lb,$4.50/lb
Vanilla oil,8 oz,$1.75/oz
Wicks,12,$0.09 each
Jars,12,$1.10 each
Total,,$55.28` },
  'pack price written as text': { want: [['Bath Bomb', 1, 4.13], ['Shower Steamer', 1, 3.07]], asks: ['makes', 'weigh', 'makes'], text: `Item\tWhat I use\tWhere from\tHow it is sold
Bath Bomb\t\t\t
Baking soda\t2 lb\tcostco\t$8.99 for 13.5 lb
Citric acid\t1 lb\tonline\t$14.00 / 5 lb
Mica\t1 tsp\tonline\t$6.00 / 1 oz
Shower Steamer\t\t\t
Baking soda\t1 lb\tcostco\t$8.99 for 13.5 lb
Menthol\t10 g\tonline\t$12 / 50 g` },
  'no headings at all': { want: [['Amber Candle', 1, 2.95], ['Pine Candle', 1, 1.3]], asks: ['makes', 'makes'], text: `Amber Candle,Wax,8 oz,$3.20/lb
Amber Candle,Wick,1,$0.10 ea
Amber Candle,Jar,1,$1.25 ea
Pine Candle,Wax,6 oz,$3.20/lb
Pine Candle,Wick,1,$0.10 ea` },
  'grid with a unit column and $/lb': { want: [['Small Candle', 1, 1.9], ['Large Candle', 1, 3.8]], asks: [], text: `Materials,Unit,Small Candle,Large Candle,$/lb
Wax,oz,8,16,2.40
Scent,oz,0.5,1,22.40
Batch makes,,1,1,` },
  'price per 100 g': { want: [['Body Butter', 6, 8.1]], asks: [], text: `Body Butter,makes 6,,
Ingredient,Grams,Price per 100g,
Mango butter,300,1.90,
Avocado oil,150,1.60,` },
  'price per dozen': { want: [['Pin Set', 3, 3.5]], asks: [], text: `Product,Makes,Material,Qty,Price per dozen
Pin Set,3,Blank,6,$4.00
,,Card,3,$6.00` },
  'grid with groups and totals': { want: [['Rose', 10, 7.2], ['Mint', 10, 7.5]], asks: [], text: `Ingredient,Rose,Mint,Cost per oz
OILS,,,
Olive,16,16,$0.25
Palm,8,10,$0.15
SCENT,,,
Rose EO,1,,$2.00
Mint EO,,1,$2.00
PACKAGING,,,
Bars made,10,10,
Total cost,$7.20,$7.50,` },
  'sewing by the yard': { want: [['Zip Pouch', 4, 13.47]], asks: [], text: `Zip Pouch,makes 4,
Fabric,3/4 yd,$12.99/yd
Lining,0.5 yd,$4.50 per yard
Zipper,4,$0.35
Label,4,$0.02` },
  'amount and cost pairs per product': { want: [['Rose', 1, 5], ['Mint', 1, 4]], asks: [], text: `Material,Rose qty,Rose cost,Mint qty,Mint cost
Wax,8 oz,$3.00,8 oz,$3.00
Jar,1,$2.00,0.5,$1.00` },
  'pack columns with a worked out price': { want: [['Fig', 8, 9.2]], asks: [], text: `Material,Bought,Paid,Cost per oz
Wax,10 lb,$32.00,$0.20
Scent,16 oz,$24.00,$1.50
,,,
Fig,makes 8,,
Wax,40 oz,,
Scent,0.8 oz,,` },
  'semicolons and commas': { want: [['Rosenseife', 10, 6.5]], asks: [], text: `Rosenseife;ergibt 10;
Zutat;Menge;Preis pro kg
Olivenöl;500 g;8,00
Kokosöl;250 g;10,00` },
  'cups and spoons': { want: [['Sugar Scrub', 4, 5.5]], asks: [], text: `Sugar Scrub,,,
Yield,4 jars,,
Ingredient,Amount,Price,
Sugar,2 1/2 cups,$0.40 per cup,
Oil,1 cup,$2.50 per cup,
Jars,4,$0.50 each,` },
  'totals, wholesale and retail rows': { want: [['Keychain', 1, 2.35]], asks: ['makes'], text: `Keychain,,,
Item,Qty,Unit price,Total
Resin,1.5,$0.50,$0.75
Ring,1,$0.40,$0.40
Charm,2,$0.60,$1.20
Total cost,,,$2.35
Wholesale,,,$6.00
Retail,,,$12.00` },
  'left over stock and a bought column': { want: [], asks: [], text: `Supply,Bought,Unit,Paid,Remaining
Wax,10,lb,$32.00,4
Jars,24,ea,$30.00,9` },
  'ounces in the material heading and jars': { want: [['Amber Candle', 6, 13.2]], asks: [], text: `Amber Candle (makes 6),,
Material (oz),Amount,Price per lb
Wax,48,$3.20
Scent,3,$19.20` },
  'two amounts for one line': { want: [['Salve', 10, 4.5]], asks: [], text: `Salve,makes 10,,
Ingredient,oz,grams,price per oz
Oil,8,226.8,$0.30
Wax,2,56.7,$1.05` },
  'recipe names in one column, facts in others': { want: [['Dog Collar', 1, 5.1], ['Leash', 1, 7.7]], asks: ['makes', 'makes'], text: `Product,Material,Used,Cost each,Line
Dog Collar,Webbing,1.5 ft,$0.60,$0.90
Dog Collar,Buckle,1,$3.00,$3.00
Dog Collar,D ring,2,$0.60,$1.20
Leash,Webbing,6 ft,$0.60,$3.60
Leash,Clasp,1,$4.10,$4.10` },
  'price per 1000': { want: [['Stickers', 50, 3]], asks: [], text: `Stickers,makes 50,
Vinyl sheet,5,$0.40 each
Backing card,50,$20.00 per 1000` },
  'percent with weight in the product row': { want: [['Lotion', 8, 6.4]], asks: [], text: `Lotion,makes 8,,
Batch weight,800 g,,
Phase,Ingredient,%,Cost per kg
Water phase,Water,70,$1.00
Oil phase,Oil,25,$18.00
Cool down,Preservative,5,$56.00` },
  'pounds and ounces mixed in one cell': { want: [['Tallow Balm', 5, 5.5]], asks: [], text: `Tallow Balm,makes 5,
Tallow,1 lb 4 oz,$4.00/lb
Tin,5,$0.10` },
  'ampersand groups in capitals under a product column': { want: [['Clay Mask', 12, 7]], asks: [], text: `Clay Mask,,,
Makes 12,,,
DRY INGREDIENTS,,,
Clay,10 oz,$0.40/oz,
WET INGREDIENTS,,,
Aloe,4 oz,$0.60/oz,
JARS & LIDS,,,
Pots,12,$0.05,` },
  'two heading rows over pairs': { want: [['Rose', 1, 5], ['Mint', 1, 4]], asks: [], text: `,Rose,,Mint,
Material,Qty,Cost,Qty,Cost
Wax,8 oz,$3.00,8 oz,$3.00
Jar,1,$2.00,0.5,$1.00` },
  'cost per bottle with a bottle size': { want: [['Room Spray', 6, 7.8]], asks: [], text: `Room Spray,makes 6,,,
Ingredient,Amount,Bottle size,Cost per bottle,
Alcohol,24 oz,32 oz,$8.00,
Scent,1 oz,4 oz,$7.20,` },
  'cost per bottle with no size': { want: [['Room Spray', 6, 15.2]], asks: ['costMeaning'], text: `Room Spray,makes 6,
Ingredient,Amount,Cost per bottle
Alcohol,24 oz,$8.00
Scent,1 oz,$7.20` },
  'cost per candle is the line': { want: [['Amber', 12, 24.6]], asks: [], text: `Amber,makes 12,,
Item,Qty,Unit cost,Cost per batch
Wax,6 lb,$2.50,$15.00
Jar,12,$0.70,$8.40
Wick,12,$0.10,$1.20` },
  'notes rows between lines': { want: [['Fig Soap', 9, 6.1]], asks: [], text: `Fig Soap,makes 9,
*new recipe from March,,
Olive,1 lb,$4.00/lb
remember to order more,,
Shea,0.25 lb,$8.40/lb` },
  'numbered rows': { want: [['Fig Soap', 9, 6.1]], asks: [], text: `#,Ingredient,Amount,Unit,Price per lb
,Fig Soap,makes 9,,
1,Olive,1,lb,4.00
2,Shea,0.25,lb,8.40` },
  'each product twice, small and large': { want: [['Fig Small', 1, 2], ['Fig Large', 1, 4]], asks: ['makes', 'makes'], text: `Product,Size,Material,Amount,Price per oz
Fig,Small,Wax,4 oz,$0.50
Fig,Large,Wax,8 oz,$0.50` },
  'price list to the right of the recipe': { want: [['Mint Bar', 10, 5.75]], asks: [], text: `Mint Bar,,,,Prices,
Makes,10,,,Olive,$4.00/lb
Olive,1 lb,,,Mint EO,$1.75/oz
Mint EO,1 oz,,,,` },
  'fees and shipping in the list': { want: [['Mug', 1, 5.2]], asks: ['makes'], text: `Mug,,
Clay,2 lb,$0.60/lb
Glaze,4 oz,$1.00/oz
Shipping,,$8.00
Etsy fee,,$1.95
Profit,,$14.85` },
  'amounts in words': { want: [['Bracelet', 1, 2]], asks: ['makes'], text: `Bracelet,,
Item,Amount,Price each
Cord,one,$0.75
Bead,10,$0.20` },
  'cents without a zero': { want: [['Tag', 100, 0.06]], asks: ['costMeaning'], text: `Tag,makes 100,
Card,100,.05
String,100,.01` },
  'pack of N in the name': { want: [['Balm', 24, 8.4]], asks: [], text: `Balm,makes 24,,
Material,Used,Pack,Pack price
Butter,12 oz,16 oz,$8.00
Tube,24,pack of 100,$10.00` },
  'kg price with gram amounts and VAT row': { want: [['Bar', 8, 4.6]], asks: [], text: `Bar,8 bars,
Ingredient,g,EUR/kg
Oil,800,5.00
Lye,120,5.00
VAT,,0.92` },
  'dates and order numbers in a purchase log': { want: [], asks: [], text: `Date,Supplier,Item,Qty,Total
1/5/2025,Acme,Wax 10 lb,1,$32.00
2/9/2025,Acme,Wax 10 lb,1,$36.00` },
  'yield below the lines': { want: [['Loaf', 12, 9], ['Bomb', 6, 3]], asks: [], text: `Loaf,,
Oil,2 lb,$4.00/lb
Mica,1 oz,$1.00/oz
Yield: 12 bars,,
,,
Bomb,,
Soda,2 lb,$1.50/lb
Yield: 6,,` },
  'grid the other way with prices beside names': { want: [['Rose', 10, 0], ['Mint', 8, 0]], asks: ['price', 'price'], text: `Batch,Makes,Olive ($0.25/oz),Scent ($2.40/oz)
Rose,10,16,1
Mint,8,12,1` },
  'percent of waste column': { want: [['Rose', 4, 8.2]], asks: [], text: `Rose,makes 4,,
Item,Qty,Waste %,Price
Oil,1 lb,5%,$4.00/lb
Clay,2 lb,0%,$2.00/lb` },
};
