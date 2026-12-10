/** Which small icon says what kind of place a shop is, from its name. Pure, so it is unit-tested. The first match wins; anything else is a plain shop. */
export type ShopIcon = "package" | "truck" | "bot" | "hammer" | "sofa" | "basket" | "pill" | "fuel" | "utensils" | "paw" | "shirt" | "phone" | "store";

const RULES: [ShopIcon, RegExp][] = [
  ["truck", /\b(aliexpress|temu|shein|shipping|delivery|courier)\b/i],
  ["package", /\b(amazon|order|online|ebay|etsy)\b/i],
  ["bot", /\b(anthropic|openai|claude|chatgpt|software|app store|google play|apple\.com)\b/i],
  ["hammer", /\b(kooyman|hardware|ferreter\w*|tools?|paint|lumber|ace|depot|lowe'?s)\b/i],
  ["sofa", /\b(furniture|muebl\w*|villa|ikea|decor|home\s?center|mattress)\b/i],
  ["pill", /\b(pharmacy|farmacia|drug|medic\w*|clinic|dentist|optic\w*)\b/i],
  ["fuel", /\b(gas|fuel|texaco|valero|delta|station|petrol)\b/i],
  ["utensils", /\b(restaurant|wendy'?s|mcdonald'?s|burger|pizza|cafe|café|coffee|bakery|grill|bar|kfc|subway)\b/i],
  ["paw", /\b(pets?|vet|animal)\b/i],
  ["shirt", /\b(clothes|clothing|fashion|zara|shoe\w*|boutique|h&m)\b/i],
  ["phone", /\b(electronic\w*|phone|tech|computer|apple|samsung|best buy)\b/i],
  ["basket", /\b(super\s?market|supermarket|food|plaza|market|grocer\w*|cost-u-less|ling|mart)\b/i],
];

export function shopIcon(name: string): ShopIcon {
  for (const [icon, re] of RULES) if (re.test(name)) return icon;
  return "store";
}
