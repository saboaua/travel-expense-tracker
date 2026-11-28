-- Help topic: ask the Telegram bot (Personal). Run in the Supabase SQL Editor (safe to run more than once). Needs migration_help.sql first.
-- Added only the first time: after that, edit it in Admin > Help (a re-run never overwrites your edits).

insert into public.help_topics (slug, title, category, summary, body, sort_order) values
('telegram-ask', 'Ask the Telegram bot', 'Personal',
 'Ask for the best price, your budget, your bills and your shopping list in a Telegram chat, and send ideas to the team.',
$h$Once your Telegram is linked, you can **ask the bot questions** in a private chat with it. Asking is a **Pro** feature. Ideas are free for everyone.

## What you can ask
- **/price corona extra**: the cheapest store and price I know, how old that price is, and what you last paid. If more than one product matches, I show buttons to choose.
- **/budget**: how much is left this month, and the area closest to its limit.
- **/bills**: bills and subscriptions due in the next 30 days.
- **/list**: your shopping list. **/add milk** adds to it. In a household I ask whether it is shared or private.

You can also write it as a sentence, for example "where is Corona Extra cheapest?" or "how much is left in my budget?". Sentences in Spanish, Dutch and Papiamento work too, when the AI reader is on.

## Buttons under a price
- **Open in app** opens the Price tracker.
- **Add to list** puts the product on your shopping list.
- **Watch this price** opens the tracker, where you can start a price watch.

## Your questions are private
Nothing you ask is stored or shown to anyone, including the team. Only the number of questions you asked today is counted. I answer only in a private chat, never in a group.

## Limits
Pro can ask up to 30 questions a day. The count resets at midnight. Free keeps /help, /notify and /idea.

## Send an idea
Write **/idea** and your idea, for example "/idea a dark mode for the receipts page". It goes to the team with your name, and it is the only thing that is shared. You can send up to 5 a day.$h$, 44)
on conflict (slug) do nothing;
