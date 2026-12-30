// Sheets made up while fixing review 3, written before the reader was tried on them. Costs were worked out by hand.
// `|` stands for a cell edge. `asks` lists the questions that are fair, because a question beats a guess.

export const SHEETS: Record<string, { want: [string, number, number][]; asks: string[]; text: string }> = {
  'pack size and its unit after the price': { want: [['Fig Candle', 6, 23.1]], asks: [], text: `Fig Candle|makes 6||||
Item|Used|Unit|Price|Per|Unit
Wax|3|lb|$32.00|10|lb
Scent|3|oz|$24.00|16|oz
Jar|6|ea|$36.00|24|ea` },
  'amounts run into their units': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10|
Olive oil|16oz|$4.00/lb
Lye|3oz|$0.40/oz` },
  'prices written as words': { want: [['Rose Bar', 10, 5.6]], asks: [], text: `Rose Bar|makes 10|
Olive oil|16 oz|$4 per pound
Lye|3 oz|0.40 per ounce
Label|10|4 cents each` },
  'cents': { want: [['Tag Set', 50, 6]], asks: [], text: `Tag Set|makes 50|
Item|Qty|Price each
Card|50|8¢
String|50|4¢` },
  'a price column in cents': { want: [['Tag Set', 50, 6]], asks: [], text: `Tag Set|makes 50|
Item|Qty|Price each (cents)
Card|50|8
String|50|4` },
  'pack sizes with container words': { want: [['Balm', 24, 13.55]], asks: [], text: `Balm|makes 24||
Material|Used|Pack|Pack price
Shea|12 oz|1 lb tub|$8.00
Jojoba|4 fl oz|16 fl oz bottle|$20.00
Tube|24|100-pack|$10.00
Label|24|250 ct|$1.5625` },
  'packs written as a multiple': { want: [['Balm', 10, 6]], asks: [], text: `Balm|makes 10||
Material|Used|Pack|Pack price
Shea|8 oz|2 x 1 lb|$16.00
Tin|10|5 x 20|$20.00` },
  'the pack in brackets after the price': { want: [['Fig Candle', 6, 14.1]], asks: [], text: `Fig Candle|makes 6|
Wax|3 lb|$32.00 (10 lb)
Scent|3 oz|$24.00 (16 oz)` },
  'the pack after the price in one cell': { want: [['Fig Candle', 6, 14.1]], asks: [], text: `Fig Candle|makes 6|
Item|Used|Price
Wax|3 lb|$32.00 for 10 lb
Scent|3 oz|$24.00/16 oz` },
  'a units row under the headings': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10|
Ingredient|Amount|Price
|oz|per lb
Olive oil|16|4.00
Lye|3|6.40` },
  'a title over everything': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `My soap costs 2025||
||
Rose Bar|makes 10|
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'recipes numbered in their names': { want: [['Rose Bar', 10, 5.2], ['Mint Bar', 9, 4.7]], asks: [], text: `Recipe 1: Rose Bar||
Makes 10||
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz
Recipe 2: Mint Bar||
Makes 9||
Olive oil|14 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'a range for the batch size': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar||
Yield|10-12 bars|
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'percent of the oils with the oil weight': { want: [['Castile', 8, 7]], asks: [], text: `Castile|makes 8|
Total oils|2 lb|
Oil|%|Price per lb
Olive|75|$4.00
Coconut|25|$2.00` },
  'cost each and line total, no signs': { want: [['Keychain', 1, 2.35]], asks: ['makes'], text: `Keychain|||
Part|Qty|Each|Total
Resin|1.5|0.50|0.75
Ring|1|0.40|0.40
Charm|2|0.60|1.20` },
  'price per pound and per ounce side by side': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10||
Ingredient|Oz|Price per lb|Price per oz
Olive oil|16|$4.00|$0.25
Lye|3|$6.40|$0.40` },
  'millilitres against litres': { want: [['Lotion', 4, 6.5]], asks: [], text: `Lotion|makes 4||
Ingredient|ml|Price per litre|
Water|300|1.00|
Oil|200|31.00|` },
  'batch cost and cost each beside the product': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Product|Makes|Ingredient|Oz|Price per oz|Batch cost|Cost each
Rose Bar|10|Olive oil|16|$0.25|$5.20|$0.52
||Lye|3|$0.40||` },
  'two for a price': { want: [['Gift Box', 1, 6.5]], asks: ['makes'], text: `Gift Box||
Item|Qty|Price
Bow|2|2 for $5.00
Box|1|$1.50 each` },
  'dozens and grosses': { want: [['Party Pack', 1, 3]], asks: ['makes'], text: `Party Pack||
Item|Qty|Price
Candle|6|$6.00/dozen` },
  'supplier and link columns': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Product|Makes|Material|Supplier|Item no.|Amount|Price
Rose Bar|10|Olive oil|Costco|44120|16 oz|$4.00/lb
||Lye|Acme|18|3 oz|$0.40/oz` },
  'one row per recipe with materials across and prices on top': { want: [['Rose', 10, 6.4], ['Mint', 8, 5.4]], asks: [], text: `Recipe|Makes|Olive|Scent
Price per oz||$0.25|$2.40
Rose|10|16|1
Mint|8|12|1` },
  'prices under a grid instead of beside it': { want: [['Rose', 10, 5.2], ['Mint', 9, 4.7]], asks: [], text: `Ingredient (oz)|Rose|Mint
Olive|16|14
Lye|3|3
Makes|10|9
||
Prices||
Olive|$4.00/lb|
Lye|$0.40/oz|` },
  'fractions of a yard and inches': { want: [['Bow', 4, 2.5]], asks: [], text: `Bow|makes 4|
Ribbon|36 in|$1.50/yd
Wire|2 ft|$0.50/ft` },
  'quantity before the name': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10|
Amount|Ingredient|Price
16 oz|Olive oil|$4.00/lb
3 oz|Lye|$0.40/oz` },
  'quantity, unit, then name, with no headings': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10||
16|oz|Olive oil|$4.00/lb
3|oz|Lye|$0.40/oz` },
  'grid with pack price and pack size': { want: [['Rose', 10, 5.2], ['Mint', 9, 4.7]], asks: [], text: `Material|Pack price|Pack size|Rose|Mint
Olive|$40.00|10 lb|16 oz|14 oz
Lye|$12.80|2 lb|3 oz|3 oz
Makes|||10|9` },
  'selling price beside each material row': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Name|Batch size|Sells for|Ingredient|Amount|Unit cost
Rose Bar|10|$7.00|Olive oil|16 oz|$0.25/oz
Rose Bar|10|$7.00|Lye|3 oz|$0.40/oz` },
  'free materials': { want: [['Rose Bar', 10, 4]], asks: [], text: `Rose Bar|makes 10|
Olive oil|16 oz|$4.00/lb
Scrap ribbon|10|free` },
  'a labor row with an hourly rate': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10||
Item|Amount|Unit|Unit price
Olive oil|16|oz|$0.25
Lye|3|oz|$0.40
Labor|1|hr|$15.00` },
  'sheets of cards with a cost per sheet': { want: [['Card Pack', 5, 4]], asks: [], text: `Card Pack|makes 5||
Item|Used|Cost per sheet|
Cardstock|10 sheets|$0.30|
Envelope|5|$0.20|` },
  'grams with thousands': { want: [['Big Batch', 100, 21]], asks: [], text: `Big Batch|makes 100|
Ingredient|Grams|Price per kg
Oil|2,500|$8.00
Wax|1,000|$1.00` },
  'two pounds of different things on one row': { want: [], asks: [], text: `Rose Bar|2 lb olive oil, 3 oz lye|$5.20
Mint Bar|1 lb olive oil, 2 oz lye|$2.80` },
  'price changes over time': { want: [['Rose Bar', 10, 4.5]], asks: [], text: `Rose Bar|makes 10||
Ingredient|Amount|Old price|New price
Olive oil|16 oz|$3.00/lb|$4.50/lb` },
  'units of the price in their own column': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10||||
Ingredient|Qty|Unit|Price|Price unit
Olive oil|16|oz|4.00|lb
Lye|3|oz|0.40|oz` },
  'cost per pack and packs used': { want: [['Hamper', 1, 9]], asks: ['makes'], text: `Hamper|||
Item|Packs used|Cost per pack|
Tissue|0.5|$2.00|
Soap|2|$4.00|` },
  'batch of in the title row': { want: [['Rose Bar', 12, 5.2]], asks: [], text: `Rose Bar - batch of 12||
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'a scoop and a pinch': { want: [['Bath Salt', 2, 3.5]], asks: [], text: `Bath Salt|makes 2|
Salt|1 lb|$3.00/lb
Mica|1 scoop|$0.50` },
  'net and gross columns': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10|||
Ingredient|Amount|Price ex VAT|Price inc VAT|
Olive oil|1 lb|$4.00/lb|$4.80/lb|
Lye|3 oz|$0.40/oz|$0.48/oz|` },
  'heading repeated, yields with a noun': { want: [['Rose Soap', 10, 5.2], ['Mint Soap', 9, 4.7]], asks: [], text: `Rose Soap|||
Yield|10 bars||
Ingredient|Qty|Unit|Cost per lb
Olive|16|oz|4.00
Lye|3|oz|6.40
|||
Mint Soap|||
Yield|9 bars||
Ingredient|Qty|Unit|Cost per lb
Olive|14|oz|4.00
Lye|3|oz|6.40` },
  'a gift set with candles in it': { want: [['Gift Set', 1, 1.5]], asks: ['price', 'makes'], text: `Gift Set||
Candles|2|
Box|1|$1.50 each` },
  'a price for a case': { want: [['Fig Candle', 6, 9.6]], asks: ['price'], text: `Fig Candle|makes 6||
Item|Used|Price|Per
Wax|3 lb|$32.00|10 lb
Jar|6|$36.00|case` },
  'numbered materials, some missing': { want: [['A', 4, 1.5], ['B', 2, 0.5]], asks: [], text: `Name|Material 1|Oz 1|$/oz 1|Material 2|Oz 2|$/oz 2|Makes
A|Wax|2|0.50|Scent|1|0.50|4
B|Wax|1|0.50||||2` },
  'grid of costs with a row of bars': { want: [['Rose', 10, 5.2], ['Mint', 9, 4.7]], asks: [], text: `Cost of|Rose|Mint
Olive|$4.00|$3.50
Lye|$1.20|$1.20
Bars|10|9` },
  'packs bought, their size and the total paid': { want: [['Bowl', 1, 0.9]], asks: [], text: `Material|Qty bought|Size|Total paid
Clay|2|25 lb|$90.00
|||
Bowl|makes 1||
Clay|8 oz||` },
  'ounces for one bar': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar|makes 10||
Ingredient|Oz per bar|Price per lb|
Olive|1.6|4.00|
Lye|0.3|6.40|` },
  'the batch size only in a heading': { want: [['Rose Bar', 12, 5.2]], asks: [], text: `Rose Bar||
Ingredient|For 12 bars|Price
Olive|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'pounds in one column and ounces in the next': { want: [['Rose Bar', 10, 6.2]], asks: [], text: `Rose Bar|makes 10||
Ingredient|lb|oz|Price per lb
Olive|1|4|$4.00
Lye||3|$6.40` },
  'stock with its value': { want: [], asks: [], text: `Item|On hand|Unit cost|Total value
Wax|12 lb|$3.20|$38.40
Jar|24|$1.50|$36.00` },
  'sizes across the top': { want: [['8 oz', 1, 2.4], ['16 oz', 1, 4.8]], asks: [], text: `Material|8 oz|16 oz|Price per oz
Wax|7|14|0.20
Scent|0.5|1|2.00` },
  'cost per bar beside the line': { want: [['Rose', 10, 5.2]], asks: [], text: `Product|Yield|Ingredient|Qty per batch (oz)|Cost per oz|Cost per bar
Rose|10|Olive|16|0.25|0.40
Rose|10|Lye|3|0.40|0.12` },
  'a grid with nothing in its corner': { want: [['Rose', 10, 5.2], ['Mint', 9, 4.7]], asks: [], text: `|Rose|Mint|per oz
Olive|16 oz|14 oz|$0.25
Lye|3 oz|3 oz|$0.40
Yield|10|9|` },
  'supplies under the recipe': { want: [['Fig candle', 6, 23.1]], asks: [], text: `Fig candle|makes 6|
Wax|3 lb|
Scent|3 oz|
Jar|6|
||
Supplies|Paid|Got
Wax|$32.00|10 lb
Scent|$24.00|16 oz
Jar|$36.00|24` },
  'findings and a price each': { want: [['Studs', 1, 2.58]], asks: ['makes'], text: `Style: Studs||
Findings|Qty|Ea.
Post|2|0.15
Stone|2|1.10
Card|1|0.08` },
  'group totals and overhead': { want: [['Rose', 10, 5.2]], asks: [], text: `Rose|makes 10||
Oils|||
Olive|16 oz|$0.25/oz|$4.00
Oils total|||$4.00
Other|||
Lye|3 oz|$0.40/oz|$1.20
Subtotal|||$5.20
Overhead 10%|||$0.52` },
  'what a finished bar weighs': { want: [['Rose', 10, 5.2]], asks: [], text: `Product|Makes|Bar weight|Ingredient|Amount|Price
Rose|10|4.5 oz|Olive|16 oz|$4.00/lb
|||Lye|3 oz|$0.40/oz` },
  'euro commas with a pack under Pro': { want: [['Feige', 6, 23.1]], asks: [], text: `Produkt|Ergibt|Material|Menge|Einheit|Preis|Pro
Feige|6|Wachs|3|kg|32,00|10 kg
||Duft|30|g|24,00|160 g
||Glas|6|Stk|36,00|24` },
  'metric with packs': { want: [['Fig', 6, 19.2]], asks: [], text: `Fig (makes 6)|||
Ingredient|Amount|Pack|Pack price
Wax|1200 g|5 kg|€40,00
Scent|90 ml|1 l|€40,00
Jar|6|12|€12,00` },
};
