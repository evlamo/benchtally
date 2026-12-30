// Sheets made up while fixing review 5. Costs were worked out by hand first.
// `|` stands for a cell edge. `asks` lists the questions that are fair, because a question beats a guess.

import { SHEETS as LAST } from './more-sheets-3.ts';

/** What was paid, what that bought, what went in and what that cost: $9.05 for 9, from the review. */
export const SOAP = [['Olive oil', '$24.00', '128 oz', '16 oz', '$3.00'], ['Coconut oil', '$18.00', '54 oz', '12 oz', '$4.00'], ['Lye', '$8.00', '32 oz', '4.2 oz', '$1.05'], ['Boxes', '$20.00', '180', '9', '$1.00']];
export const SOAP_HEADINGS = ['Ingredient|Price|Size|Amount used|Cost', 'Ingredient|Cost|Size|Amount used|Cost per batch', 'Ingredient|Package price|Package size|Amount used|Cost', 'Item|Cost|Amount in package|Amount used|Total', 'Material|Price|Quantity|Quantity used|Cost', 'Material|Cost|Amount purchased|Amount used|Cost used', 'Material|Total cost|Amount purchased|Amount used|Cost', 'Supply|Price paid|How much|How much used|Cost in batch', 'Material|I paid|I got|I use|Costs me', 'Material|Bulk cost|Bulk amount|Amount per batch|Cost per batch', 'Ingredient|Purchase cost|Purchase amount|Recipe amount|Recipe cost', 'Material|Cost|Qty|Qty used|Total cost', 'Material|Total cost|Total amount|Amount used|Cost of amount used', 'Material|Full price|Full size|Used|Cost', 'Item|Order total|Order qty|Qty used|Cost', 'Material|Cost|Total oz|Oz used|Batch cost'];

/** The same idea with other goods and other words: 3.00 + 3.00 + 1.125 + 6.00 = $13.125 for 12. */
export const BALM = [['Shea butter', '$30.00', '80 oz', '8 oz', '$3.00'], ['Beeswax', '$22.00', '44 oz', '6 oz', '$3.00'], ['Vitamin E', '$9.00', '4 oz', '0.5 oz', '$1.13'], ['Tins', '$24.00', '48', '12', '$6.00']];
export const BALM_HEADINGS = ['Supply|Paid|Bought|Used|Cost', 'Material|Cost of pack|Amount in pack|Amount needed|Cost', 'Item|Price|Weight|Weight used|Cost', 'Material|Invoice price|Invoice qty|Per batch|Batch cost', 'Ingredient|Bought for|Bought|Recipe uses|Comes to', 'Ingredient|Pkg cost|Pkg oz|Recipe oz|Recipe cost', 'Material|Cost|Amount|Usage|Cost', 'Material|Price|Pack|Qty|Total', 'Raw material|Purchase price|Purchased|Used per batch|Batch cost', 'Material|$|Oz|Oz per batch|$ per batch', 'Item|Total paid|Total amount|Amount for recipe|Recipe total', 'Supplies|Spent|Got|Use|Cost', 'Ingredient|Store price|Store size|My recipe|My cost', 'Material|Cost|Net wt|Amt used|Ext cost', 'Material|Price|Qty|Batch qty|Batch cost', 'Material|Cost|Quantity|Quantity|Cost'];

export const SHEETS: typeof LAST = {
  // F3: codes, sizes and detail rows
  'item codes beside the names of the parts': { want: [['My product', 1, 3.2]], asks: ['makes'], text: `Item Code|Description|Qty|Unit price
BD-04|Glass beads|20|$0.10
CR-10|Cord|1|$0.60
CL-02|Clasp|1|$0.60` },
  'codes under a product with a batch size': { want: [['Moon Bracelet', 2, 2.6]], asks: [], text: `Moon Bracelet|makes 2|||
SKU|Part|Qty|Price|Cost
BD-04|Beads|20|$0.10|$2.00
CR-10|Cord|1|$0.60|$0.60` },
  'sizes across the top with Makes first': { want: [['Oat soap, small', 10, 5], ['Oat soap, large', 20, 10]], asks: [], text: `Oat soap|Small|Large|Price
Makes|10|20|
Oil|16 oz|32 oz|$0.25/oz
Lye|4 oz|8 oz|$0.25/oz` },
  'sizes under a corner with no name': { want: [['Small batch', 10, 5], ['Large batch', 20, 10]], asks: [], text: `|Small batch|Large batch|Price
Makes|10|20|
Oil|16 oz|32 oz|$0.25/oz
Lye|4 oz|8 oz|$0.25/oz` },
  'a name and a count over the lines': { want: [['Bath bombs', 24, 12]], asks: [], text: `Bath bombs|24 ct||
Baking soda|3 lb|$2.00/lb|$6.00
Citric acid|1 lb|$6.00/lb|$6.00` },
  'a name and a count over the headings': { want: [['Lip balm', 20, 5.1]], asks: [], text: `Lip balm|20 tubes|||
Item|g used|Price|Pack g|Line
Beeswax|50|£12.00|500|£1.20
Shea|60|£9.00|600|£0.90
Tubes|20|£3.00|20|£3.00` },
  'a first line that is a material, not a name and a count': { want: [['My product', 1, 4]], asks: ['price', 'costMeaning', 'makes'], text: `Lavender|20 drops|
Wax|4 oz|$3.00
Jar|1|$1.00` },
  'name and quantity in two label rows': { want: [['Bath bombs', 24, 12]], asks: [], text: `Name|Bath bombs||
Qty|24||
Material|Amount|Price per lb|Total
Baking soda|3 lb|$2.00|$6.00
Citric acid|1 lb|$6.00|$6.00` },
  'per batch as a row under the name': { want: [['Pine car freshener', 10, 13]], asks: [], text: `Pine car freshener||||
Per batch: 10||||
Material|Per piece|Per batch|Unit cost|Batch cost
Felt (sheet)|0.5|5|$1.00|$5.00
Scent (ml)|2|20|$0.30|$6.00
String (ft)|1|10|$0.20|$2.00` },
  'per batch in two cells': { want: [['Pine car freshener', 10, 13]], asks: [], text: `Pine car freshener||||
Per batch|10|||
Material|Per piece|Per batch|Unit cost|Batch cost
Felt (sheet)|0.5|5|$1.00|$5.00
Scent (ml)|2|20|$0.30|$6.00
String (ft)|1|10|$0.20|$2.00` },
  // F4: what an hour is worth is not a material
  'an hourly rate under a materials total': { want: [['Mug Rug', 1, 2.6]], asks: ['makes'], text: `Mug Rug||
Fabric|0.25 yd|$5.00/yd
Batting|0.25 yd|$2.40/yd
Label|1|$0.75 each
Materials total||$2.60
Hourly rate||$18.00` },
  'a total that counts hours at a rate': { want: [['Tote', 2, 8.5]], asks: [], text: `Tote|makes 2|
Canvas|1 yd|$8.00/yd
Thread|1|$0.50 each
Hourly wage||$20.00
Labour hours|1.5|
Total cost||$38.50` },
  'my hourly rate above the materials': { want: [['Tote', 2, 8.5]], asks: [], text: `Tote|makes 2|
My hourly rate|$15.00|
Canvas|1 yd|$8.00/yd
Thread|1|$0.50 each` },
  'fees and postage in the total': { want: [['Bar', 4, 3.2]], asks: [], text: `Bar|makes 4|
Oil|16 oz|$0.20/oz
Materials total||$3.20
Etsy fee||$0.90
Shipping||$4.00
Total||$8.10` },
  'a grand total under the last of two recipes': { want: [['Rose', 10, 5.2], ['Mint', 10, 3.2]], asks: [], text: `Rose|makes 10|
Oil|16 oz|$0.20/oz
Lye|4 oz|$0.50/oz
Mint|makes 10|
Oil|16 oz|$0.20/oz
Grand total||$8.40` },
  'two amounts with one name, and one line that uses a whole pack': { want: [['Quilt', 1, 7]], asks: [], text: `Quilt|makes 1||
Material|Price|Amount|Amount
Cotton|$8.00|2 yd|1 yd
Batting|$3.00|1 yd|1 yd` },
  // F6: logs of batches
  'a log of batches by lot number': { want: [['Oat bar', 12, 10.8]], asks: [], text: `Batch No|Product|Makes|Ingredient|Amount|Price per lb
001|Oat bar|10|Oil|2 lb|$3.00
001|Oat bar|10|Lye|0.5 lb|$4.00
002|Oat bar|12|Oil|2.4 lb|$3.50
002|Oat bar|12|Lye|0.6 lb|$4.00` },
  'dates that belong to purchases': { want: [['Oat bar', 10, 8], ['Mint bar', 5, 5]], asks: [], text: `Product|Makes|Material|Amount|Price per lb|Date bought
Oat bar|10|Oil|2 lb|$3.00|1/2/2026
Oat bar|10|Lye|0.5 lb|$4.00|2/2/2026
Mint bar|5|Oil|1 lb|$3.00|1/2/2026
Mint bar|5|Mint|0.1 lb|$20.00|3/3/2026` },
  // Other shapes the review tried
  'finished products with their costs, and nothing that goes into them': { want: [], asks: [], text: `Product|Material cost|Packaging|Labor|Total|Price
Oat bar|$1.20|$0.30|$2.00|$3.50|$8.00
Mint bar|$1.10|$0.30|$2.00|$3.40|$8.00` },
  'the cost before the name': { want: [['Pine candle', 2, 5.15]], asks: ['costMeaning'], text: `Pine candle|makes 2|
$2.40|Soy wax|16 oz
$1.50|Fragrance|1 oz
$1.00|Jars|2
$0.25|Wicks|2` },
  'numbered components with a plain cost beside each': { want: [['Studs', 1, 0.94], ['Dangles', 1, 1.6]], asks: ['makes', 'makes'], text: `Item name|Component 1|Cost|Component 2|Cost|Component 3|Cost
Studs|Posts|$0.24|Resin|$0.50|Card|$0.20
Dangles|Hooks|$0.40|Resin|$1.00|Card|$0.20` },
  'two amounts nobody named, beside the price of an ounce': { want: [['Bar', 4, 5.2]], asks: ['unused'], text: `Bar|makes 4|||
Material|Qty|Qty|Price per oz
Oil|16|21|$0.20
Lye|4|7|$0.50` },
};
