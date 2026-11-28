-- Help topic: contribute receipts (Personal). Run in the Supabase SQL Editor (safe to run more than once). Needs migration_help.sql first.
-- Added only the first time: after that, edit it in Admin > Help (a re-run never overwrites your edits).

insert into public.help_topics (slug, title, category, summary, body, sort_order) values
('contribute-receipts', 'Contribute receipts', 'Personal',
 'Upload the receipts you already have, many at once. They are read overnight and the prices help other shoppers.',
$h$If you share prices with the community, you can **upload the receipts you already have**, many at a time. You do not need to do anything else.

## How to do it
1. Open **Add a price** and tap **Have receipts to share? Upload many at once**, or go to Groceries and choose Contribute receipts.
2. Tap **Choose receipts** and pick the photos. You can add up to 30 at a time, and 30 a day.
3. That is all. Nothing is read while you wait.

## What happens next
- Every few days, overnight, all uploaded receipts are **read together**. The page tells you the next reading day.
- An admin looks at the prices and approves them. Approved prices are added to the community prices.
- Each receipt shows where it is: **Waiting to be read**, **Being read**, **In review**, **Added**, **Not used** or **Could not read it**.
- A receipt that could not be read: **Remove** it and upload a clearer photo.

## Your photos
- Only photos work, not PDFs.
- Only the **shop, products, sizes and prices** are kept. Not your name, card or loyalty number.
- The photo is **deleted as soon as the receipt is approved or rejected**, and never kept longer than 14 days.
- Removing a receipt before it is read deletes the photo at once. Deleting your account deletes any photos still waiting.

## Needs sharing on
Prices are shared with other shoppers, so **Share my receipt prices** has to be on. The page offers to turn it on.$h$, 45)
on conflict (slug) do nothing;
