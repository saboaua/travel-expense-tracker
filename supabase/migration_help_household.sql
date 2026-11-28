-- Help topic: household (Personal). Run in the Supabase SQL Editor (safe to run more than once). Needs migration_help.sql first.
-- Added only the first time: after that, edit it in Admin > Help (a re-run never overwrites your edits).

insert into public.help_topics (slug, title, category, summary, body, sort_order) values
('household', 'Household: shared list and spending', 'Personal',
 'Share one shopping list with your partner and see what each of you spent on the household, with an optional cost split.',
$h$**Household** lets you and your partner share one shopping list and see the household's grocery spending. It is a **Pro** feature. The owner's Pro covers the household, and your partner joins free.

## Start
1. Open **Personal > Groceries > Household**.
2. Tap **Start a household**.
3. Enter your partner's email and tap **Invite**. They sign in with that email, open **Household** and tap **Join**.

A household has room for 5 people. Only the list and the receipts you mark Household are shared. Everything else stays private.

## One shopping list
- There is one list. Each item is **Shared** or **Private**. Use the filter at the top: **All**, **Mine** or **Shared**.
- New items go to Shared. Tap the people icon next to the box to keep an item private. Only you see private items.
- Tap the box to mark an item bought. Both of you see it straight away, with who bought it.
- **Clear bought items** removes the ticked ones.
- Your partner gets one message every 30 minutes at most: "Maria added to the shared list." It never says what.

## Household spending
1. Open a grocery receipt and turn on **Household**. You can also turn it on when you add a receipt.
2. Open **Household spending** to see what each of you paid in a month, and the total. Your partner sees the store, date and total, never the items or the photo.
3. Marking a receipt Household does **not** change your own budget.

## Share the cost
The owner can turn on **Share the cost**. It splits the household's receipts equally.
- The screen shows who owes whom, for example "Maria owes you AWG 50".
- Your own budget then counts **your share** of the household's receipts instead of what you paid. It counts from the 1st of the month you turn it on.
- Tap **Settle up** when you have paid each other. That month then shows Settled.
- Receipts in another currency are listed but left out of the balance.

## Leaving and Pro
- Anyone can leave. You keep your own receipts and private items. If the owner leaves, the household closes.
- If the owner's Pro ends, the household pauses: you can read the shared list, and everything works again when Pro returns. Nothing is deleted.$h$, 43)
on conflict (slug) do nothing;
