
// Pool lines get their own category (counts as shopping)
import { guessGroceryCategory as guessPool } from "../src/lib/personal/grocery";
import { areaOf as areaPool, shoppingSet as shopPool } from "../src/lib/personal/item-categories";
{
  const ok = guessPool("POOL DEEP LEAF RAKE DELUXE") === "Pool" && guessPool("Chlorine tablets 5kg") === "Pool" && guessPool("Garden hose 25m") === "Garden & hardware" && areaPool("Pool", shopPool()) === "shopping";
  if (!ok) { console.error("FAIL pool category"); process.exit(1); }
}
