
// Pool lines get their own category (counts as shopping)
import { guessGroceryCategory as guessPool } from "../src/lib/personal/grocery";
import { areaOf as areaPool, shoppingSet as shopPool } from "../src/lib/personal/item-categories";
{
  const ok = guessPool("POOL DEEP LEAF RAKE DELUXE") === "Pool" && guessPool("Chlorine tablets 5kg") === "Pool" && guessPool("Garden hose 25m") === "Garden & hardware" && areaPool("Pool", shopPool()) === "shopping";
  if (!ok) { console.error("FAIL pool category"); process.exit(1); }
}

// Tools get their own category (counts as shopping)
{
  const ok = guessPool("20V IMPACT DRIVER 285NM (KIT") === "Tools" && guessPool("Cordless drill") === "Tools" && guessPool("Hammer 500g") === "Tools" && guessPool("Screws 50 pack") === "Garden & hardware" && guessPool("Garden hose 25m") === "Garden & hardware" && areaPool("Tools", shopPool()) === "shopping";
  if (!ok) { console.error("FAIL tools category"); process.exit(1); }
}

// A shop's name gives the category of lines the scan could not place
import { storeDefaultCategory as shopDefault } from "../src/lib/personal/grocery";
{
  const ok = shopDefault("Ferreteria Villa Exclusivo") === "Tools" && shopDefault("Aruba Pool Supply") === "Pool" && shopDefault("Botica Mahuma") === "Pharmacy" && shopDefault("Zara") === "Clothing" && shopDefault("Super Food") === null && shopDefault("") === null;
  if (!ok) { console.error("FAIL store default category"); process.exit(1); }
}
