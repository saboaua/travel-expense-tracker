-- Help topics for people who use a private link for vacation & sick leave (no account).
-- Run in the Supabase SQL Editor (safe to run more than once). Needs migration_help.sql first.
-- Each topic is added only the first time: after that, edit it in Admin > Help (a re-run never overwrites your edits).

insert into public.help_topics (slug, title, category, summary, body, sort_order) values

('leave-link-ask-time-off', 'Ask for time off from your link', 'Vacation & sick leave',
 'Open your private link, enter your 6-digit code and ask for vacation or report sick.',
$h$If your employer gave you a private link instead of an account, this is where you ask for time off.

## Ask for vacation
1. Open your link on your phone and enter the 6-digit code from your code app.
2. Open **Time off** and choose **Vacation**.
3. Pick the first and last day. On a longer request the first day can be a whole day or afternoon, and the last a whole day or morning.
4. Add a note if you like and send it.

Weekends, holidays and company closed days do not count, so you only see the days that really come off your balance.

## Report sick
1. Open **Time off** and choose **Sick**.
2. Pick the days (today or earlier) and send the report.
3. Your employer confirms it.

## Good to know
- You can take back a request while it is waiting, or before it starts.
- You only ever see your own days and requests.
- Keep your link private. Do not forward it.$h$, 100),

('leave-link-see-answer', 'See if your time off was approved or declined', 'Vacation & sick leave',
 'Your Approvals tab and an email tell you the answer, with the note from the person who answered.',
$h$You do not have to keep checking. When someone answers your request you get an email, and the answer is also on your page.

## On your page
1. Open your link and enter your code.
2. Open **Approvals**. Each request shows **Waiting**, **Approved** or **Declined**, and the note from the person who answered.
3. **Overview** shows your days left and your next time off.

## By email
The email goes to the address your employer has for you. It says whether the request was approved or declined, the dates, the days and the note. Use **Open my page** in the email to go to your page, then enter your code.

## Good to know
- If a request was declined, nothing comes off your days.
- Please do not forward the email: it contains a link to your page.$h$, 101),

('leave-link-home-screen', 'Add your page to the home screen', 'Vacation & sick leave',
 'Keep your time off page one tap away on your phone, like an app.',
$h$You can put your page on your phone like an app, so you do not need to look for the link again.

## iPhone
1. Open your link in **Safari**.
2. Tap the **Share** button.
3. Choose **Add to Home Screen** and tap **Add**.

## Android
1. Open your link in **Chrome**.
2. Tap the three dots at the top.
3. Choose **Add to Home screen** (or **Install app**).

## Good to know
- The icon opens your own page and asks for your code.
- Each phone asks for your code the first time and then remembers you for a while.$h$, 102),

('leave-link-lost-phone', 'Lost your phone or your code?', 'Vacation & sick leave',
 'Ask HR or the owner to reset your code. Your link and your days stay the same.',
$h$Your code app lives on your phone. If you lost the phone, changed phones or the page says your code is locked, ask HR or the owner for help.

## What to do
1. Tell HR or the owner you cannot sign in.
2. They choose **Reset code** on your name. This removes the old code and any signed-in phones.
3. Open your link again and set up a new code, then save your new backup codes.

## If you still have your backup codes
Choose **Use a backup code** on the code page and type one. Each backup code works once.

## If your link was shared by mistake
Tell HR or the owner. They can choose **Replace link**: you get a new link and the old one stops working at once.

## Good to know
- After 5 wrong codes the page locks until HR or the owner resets your code.
- Nobody can ask for time off in your name with only your link: the code is always needed.$h$, 103)

on conflict (slug) do nothing;

update public.help_topics set category = 'Vacation & sick leave' where slug like 'leave-%' and category <> 'Vacation & sick leave';
