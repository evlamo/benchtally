// Sheets made up while fixing review 4, written before the reader was tried on them. Costs were worked out by hand.
// `|` stands for a cell edge. `asks` lists the questions that are fair, because a question beats a guess.

import { SHEETS as LAST } from './more-sheets-3.ts';

export const SHEETS: typeof LAST = {
  'cost for one candle, two recipes': { want: [['Fig Candle', 12, 30], ['Pine Candle', 6, 16.2]], asks: [], text: `Fig Candle|makes 12
Material|Cost per candle
Wax|$1.10
Wick|$0.15
Jar|$1.25
|
Pine Candle|makes 6
Material|Cost per candle
Wax|$1.30
Wick|$0.15
Jar|$1.25` },
  'cost for one with no batch size': { want: [['Tote', 1, 5.75]], asks: [], text: `Tote|
Material|Cost per tote
Canvas|$4.00
Thread|$0.25
Handles|$1.50` },
  'cost for one beside a real amount': { want: [['Oat Bar', 10, 5.2]], asks: [], text: `Oat Bar|makes 10|
Ingredient|Amount|Cost per bar
Olive oil|16 oz|$0.40
Lye|3 oz|$0.12` },
  'cost for the batch and for one, product in a column': { want: [['Rose', 10, 9.5], ['Mint', 5, 4]], asks: [], text: `Product|Makes|Material|Batch cost|Cost per soap
Rose|10|Oil|$4.00|$0.40
||Lye|$3.50|$0.35
||Wrap|$2.00|$0.20
Mint|5|Oil|$3.00|$0.60
||Lye|$1.00|$0.20` },
  'per batch and per bar with no word for cost': { want: [['Oat Bar', 10, 9.5]], asks: [], text: `Oat Bar|makes 10|
Material|Per batch|Per bar
Oil|$4.00|$0.40
Lye|$3.50|$0.35
Wrap|$2.00|$0.20` },
  'amounts per batch over a price': { want: [['Oat Bar', 10, 5.2]], asks: [], text: `Oat Bar|makes 10|
Material|Per batch|Price
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'how many products one bag makes': { want: [['Bath Bomb', 1, 0.6], ['Scrub', 1, 0.8]], asks: [], text: `Product|Material|Bag price|Makes from a bag
Bath Bomb|Soda|$12.00|40
Bath Bomb|Citric acid|$18.00|60
Scrub|Sugar|$8.00|20
Scrub|Oil|$20.00|50` },
  'uses in a pack under a title': { want: [['Gift Card', 1, 0.55]], asks: [], text: `Gift Card|makes 1|
Material|Pack price|Uses per pack
Cardstock|$10.00|50
Envelope|$7.00|20` },
  'a price list with a cost for one of each': { want: [], asks: [], text: `Supply|Pack cost|Pieces|Cost per item
Beads|$10.00|100|$0.10
Clasps|$6.50|25|$0.26` },
  'two recipes of only names and costs': { want: [['Rose Soap', 10, 5.73], ['Mint Soap', 8, 5.23]], asks: [], text: `Rose Soap|makes 10
Olive oil|$4.00
Lye|$1.73
|
Mint Soap|makes 8
Olive oil|$3.50
Lye|$1.73` },
  'names and costs, batch size on its own row': { want: [['Rose Soap', 10, 5.73]], asks: [], text: `Rose Soap|
Makes|10
Ingredient|Cost
Olive oil|$4.00
Lye|$1.73
Total|$5.73` },
  'names and costs with nothing to say what it is': { want: [], asks: ['list'], text: `Rose Soap|
Olive oil|$4.00
Lye|$1.73` },
  'costs with a total and no title': { want: [], asks: ['list'], text: `Material|Cost
Olive oil|$4.00
Lye|$1.73
Total|$5.73` },
  'a price list with a title': { want: [], asks: [], text: `Supplies 2026|
Olive oil|$14.00
Lye|$8.73
Labels|$12.00` },
  'a price list with a title and headings': { want: [], asks: [], text: `My price list|
Material|Price
Olive oil|$14.00
Lye|$8.73` },
  'amount and cost for each material across, products down': { want: [['Oat', 10, 6], ['Mint', 8, 5]], asks: [], text: `Name|Oil (oz)|Oil cost|Lye (oz)|Lye cost|Makes
Oat|16|4.80|3|1.20|10
Mint|14|4.00|2.5|1.00|8` },
  'the same with quantities': { want: [['Hoops', 1, 2.3], ['Studs', 1, 1.5]], asks: ['makes', 'makes'], text: `Product|Wire qty|Wire cost|Bead qty|Bead cost|Price
Hoops|2|$1.10|4|$1.20|$24
Studs|1|$0.55|2|$0.95|$18` },
  'amounts under a heading nobody knows': { want: [['Sugar Scrub', 6, 5.4]], asks: [], text: `Sugar Scrub|makes 6||
Ingredient|Portion|Bag size|Bag price
Sugar|3 lb|10 lb|$8.00
Oil|12 oz|54 oz|$13.50` },
  'one unknown column and no title': { want: [['Dollop', 1, 5.4]], asks: ['column'], text: `Ingredient|Dollop|Bag size|Bag price
Sugar|3 lb|10 lb|$8.00
Oil|12 oz|54 oz|$13.50` },
  'quantity required': { want: [['Sugar Scrub', 6, 5.4]], asks: [], text: `Sugar Scrub|makes 6||
Ingredient|Required|Bag size|Bag price
Sugar|3 lb|10 lb|$8.00
Oil|12 oz|54 oz|$13.50` },
  'a number, then its measure': { want: [['Sugar Scrub', 6, 5.4]], asks: [], text: `Sugar Scrub|makes 6|||
Ingredient|Need|Measurement|Bag size|Bag price
Sugar|3|lb|10 lb|$8.00
Oil|12|oz|54 oz|$13.50` },
  'details of a candle above its table': { want: [['Amber Candle', 12, 24]], asks: [], text: `Amber Candle|||
Batch no.|14||
Fragrance load|10%||
Pour temp|135 F||
Burn time|40 hours||
Candles made|12||
Material|Price per lb|Used (oz)|Cost
Wax|$2.40|80|$12.00
Scent|$24.00|8|$12.00` },
  'details of a soap with no headings': { want: [['Castile', 10, 5.2]], asks: [], text: `Castile||
Superfat|5%|
Cure time|6 weeks|
Makes|10|
Olive oil|16 oz|$4.00/lb
Lye|3 oz|$0.40/oz` },
  'two candles, each with details': { want: [['Amber', 12, 24], ['Pine', 6, 12]], asks: [], text: `Amber|||
Fragrance load|10%||
Makes|12||
Material|Price per lb|Used (oz)|
Wax|$2.40|80|
Scent|$24.00|8|
|||
Pine|||
Fragrance load|8%||
Makes|6||
Material|Price per lb|Used (oz)|
Wax|$2.40|40|
Scent|$24.00|4|` },
  'whole lines in one cell, with colons and an equals sign': { want: [['Lip Balm', 24, 12.1]], asks: ['costMeaning'], text: `Lip Balm (makes 24)
Beeswax: 4 oz = $4.00
Coconut oil: 6 oz = $2.10
Tubes: 24 = $6.00` },
  'whole lines in one cell, with only spaces': { want: [['Lip Balm', 24, 6.1]], asks: ['costMeaning'], text: `Lip Balm (makes 24)
Beeswax 4 oz $4.00
Coconut oil 6 oz $2.10` },
  'whole lines in one cell, each with a price per pound': { want: [['Rose Bar', 10, 5.2]], asks: [], text: `Rose Bar (makes 10)
Olive oil - 16 oz - $4.00/lb
Lye - 3 oz - $0.40/oz` },
  'the cost of the line beside its pack': { want: [['Fig Candle', 6, 14.1]], asks: [], text: `Fig Candle|makes 6|||
Material|Amount|Pack size|Pack price|Cost
Wax|3 lb|10 lb|$32.00|$9.60
Scent|3 oz|16 oz|$24.00|$4.50` },
  'a line cost that does not follow from the pack': { want: [['Fig Candle', 6, 14.1]], asks: ['differs'], text: `Fig Candle|makes 6|||
Material|Amount|Pack size|Pack price|Cost
Wax|3 lb|10 lb|$32.00|$19.60
Scent|3 oz|16 oz|$24.00|$4.50` },
  'overhead kept under the materials': { want: [['Rose Soap', 10, 5.73]], asks: [], text: `Rose Soap|makes 10
Material|Cost
Olive oil|$4.00
Lye|$1.73
Overhead|$2.00` },
  // Thrown at the reader once the sheets above passed. The first few were misread, and are why it now knows them.
  'cost for one bar beside its selling price': { want: [['Oat', 1, 0.95]], asks: [], text: `Product|Material|Cost per bar|Sells for
Oat|Oil|$0.40|$6
|Lye|$0.35|
|Wrap|$0.20|` },
  'cost for one and for twelve': { want: [['Soy Candle', 12, 30]], asks: [], text: `Soy Candle||
Material|Cost for 1|Cost for 12
Wax|$1.10|$13.20
Wick|$0.15|$1.80
Jar|$1.25|$15.00` },
  'prices under a recipe, with only a title': { want: [['Fig Candle', 6, 14.1]], asks: [], text: `Fig Candle|makes 6
Wax|3 lb
Scent|3 oz
|
PRICES|
Wax|$32.00 for 10 lb
Scent|$24 / 16 oz` },
  'an amount and a price in one cell': { want: [['Sugar Scrub, 6 jars', 1, 5.4]], asks: ['makes'], text: `Sugar Scrub, 6 jars
Sugar|3 lb @ $0.80|$2.40
Oil|12 oz @ $0.25|$3.00
Total||$5.40
Per jar||$0.90` },
  'the batch size as x12 after the name': { want: [['Bath Bomb x12', 1, 6]], asks: ['makes'], text: `Bath Bomb x12|
Soda|$2.40
Citric|$3.60` },
  'batch and each as the only headings': { want: [['Oat Bar', 10, 9.5]], asks: [], text: `Oat Bar (batch of 10)||
|Batch|Each
Oil|$4.00|$0.40
Lye|$3.50|$0.35
Wrap|$2.00|$0.20` },
  'a price for a hundred, and by the dozen': { want: [['Earrings', 1, 1.7]], asks: ['makes'], text: `Earrings||
Hooks|2|$12/100
Beads|6|$4 for 25
Cards|1|$6/doz` },
  'a comma in one amount and points in the prices': { want: [['Balm', 4, 3]], asks: [], text: `Balm|makes 4|
Shea|1,5 oz|$1.00/oz
Tin|4|$0.375 ea` },
  'the price per ounce before the amount and the name': { want: [['Soap', 8, 5.2]], asks: [], text: `Soap|makes 8||
Cost per oz|Oz used|Ingredient|Total
$0.25|16|Olive oil|$4.00
$0.40|3|Lye|$1.20` },
  'signs between the figures': { want: [['TOTE BAG', 1, 5.75]], asks: ['makes'], text: `TOTE BAG|||||
Material|Qty|x|Unit cost|=|Total
Canvas|1 yd|x|$4.00|=|$4.00
Handles|2|x|$0.75|=|$1.50
Label|1|x|$0.25|=|$0.25` },
  'names and costs side by side': { want: [['Rose Soap', 10, 5.73], ['Mint Soap', 8, 5.23]], asks: [], text: `Rose Soap|makes 10||Mint Soap|makes 8
Olive oil|$4.00||Olive oil|$3.50
Lye|$1.73||Lye|$1.73` },
};
