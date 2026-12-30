/**
 * Everyday words for what makers buy, by craft. A line with only a cost and one of these words in its name is a material.
 * Any other such line is asked about once: a material, or a cost of selling. Many are names of products too, as in "Wool hat",
 * so they never decide which way round a table is. Each is a pattern for a whole word.
 */
const GOODS = {
  soap: 'lye|tallow|lard|palm|shea|cocoa|coconut|olive|castor|jojoba|babassu|soy|bees ?wax|sugar|flour|starch|kaolin|bentonite|charcoal|citric|bicarb\\w*|naoh|koh|sls\\w*|glycerine?|aloe|vitamins?|essential|eo|fo|extracts?|vanilla|preservatives?|emulsif\\w+|pigments?',
  flowers: 'flowers?|florals?|petals?|leaves|foliage|greenery|eucalyptus|moss|berries|pine ?cones?|branch(?:es)?|twigs?|straw|raffia|bows?',
  sewing: 'tulle|lace|webbing|hardware|d-?rings?|buckles?|rivets?|eyelets?|grommets?|velcro|binding|bias|piping|interfacing|fleece|wool|merino|silk|satin|velvet|linen|denim|jersey|muslin|burlap|jute|hemp|cords?|cording|rope|macrame|fringe|tassels?|pom ?poms?|stuffing|polyfill|fiberfill|pillow forms?|needles?|handles?',
  jewelry: 'pins?|backings?|ear(?:ring)? (?:clutch(?:es)?|nuts?)|studs?|hoops?|findings?|crimps?|jump ?rings?|spacers?|connectors?|pendants?|cabochons?|gems?|gemstones?|crystals?|rhinestones?|turquoise|agate|quartz|epoxy|hardener|clips?|bits',
  clayAndWood: 'glazes?|underglazes?|slip|porcelain|stoneware|bisque|dowels?|plywood|lumber|boards?|screws?|nails?|hinges?|stain|varnish|sealer|sealant|lacquer|primer|sandpaper|solder|foil',
  making: 'waste|scrap|spoilage',
  printAndPack: 'acrylic|filaments?|sublimation|blanks?|htv|cardstock|envelopes?|sleeves?|cellophane|bubble|shrink|kraft|glass|vessels?|dust covers?|warning|batteries|canvas(?:es)?|sponges?|loofahs?',
};
export const KNOWN_GOODS = new RegExp(`\\b(?:${Object.values(GOODS).join('|')})\\b`, 'i');
/** An amount of power at a price is a cost of making. With no amount it may be a shop's bill. */
export const POWER = /^(electric(ity)?|power)\b/i;
