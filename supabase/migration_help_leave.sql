-- Help topics for the dashboard choices (simple welcome card, holiday card) and for Vacation & sick leave.
-- Run in the Supabase SQL Editor (safe to run more than once). Needs migration_help.sql first.
-- Each topic is added only the first time: after that, edit it in Admin > Help (a re-run never overwrites your edits).

insert into public.help_topics (slug, title, category, summary, body, sort_order) values

('simple-welcome-card', 'Show a simple welcome card', 'Getting started',
 'Choose between the full welcome card (greeting, date and weather) and a simple one with only your picture and the bell.',
$h$The welcome card is the first thing on your dashboard. You can keep it full or make it simple.

## Change it
1. Open **Profile** (on a phone: **Menu**, then **Profile**).
2. Open the **Dashboard** section.
3. Under **Welcome card**, pick one:
   - **Full**: a greeting with your name, the date and the weather.
   - **Simple**: only your picture, the online mark and the bell.
4. The dashboard changes at once.

## Good to know
- The choice is saved on your profile, so it follows you to every phone and computer you sign in on.
- The simple card leaves more room for what you came to do.$h$, 7),

('holiday-card', 'Show or hide the holiday card', 'Getting started',
 'Turn the holiday card on your dashboard on or off from your profile.',
$h$On special days the dashboard can show a holiday card. It is on by default, and you can turn it off.

## Turn it off or on
1. Open **Profile** (on a phone: **Menu**, then **Profile**).
2. Open the **Dashboard** section.
3. Switch **Show the holiday card** off or on.

## Good to know
- The choice is saved on your profile, so it follows you to every device.
- Turning the card off only hides it. Nothing else on your dashboard changes.
- Public holidays for your business are managed separately, under **Business > Vacation & sick leave > Manage > Holidays**.$h$, 8),

('leave-get-started', 'Set up vacation & sick leave for your business', 'Vacation & sick leave',
 'Create your business, add your people, choose who approves requests and set how many days everyone gets.',
$h$Vacation & sick leave keeps track of days off for your team: who asked, who answered, who is away and how many days are left.

## Open it
1. Open **Business** and choose **Vacation & sick leave**.
2. Open your business (or create it the first time). You are its **Owner**.

## Set it up, in this order
1. **Manage > Settings**: set the **days a year** new people get and an optional **carry-forward limit**. Choose how requests are approved (see "Who answers vacation requests").
2. **Manage > People**: add each person with their email. They join when they sign in with that email within 14 days. Pick their **role**, their days and **who approves their requests**.
3. **Manage > Holidays**: add the public holidays. They are never taken off anyone's days.
4. **Manage > Closures**: add days the whole business is closed. They come off everyone's days once.
5. **Manage > Staff**: check each person's days, days carried in and start date.

## The four tabs
- **Overview**: your days, who is away today and the team calendar.
- **Time off**: ask for vacation or report sick.
- **Approvals**: requests waiting for your answer (shown to people who can answer).
- **Manage**: everything you set up (shown to the owner, HR and anyone allowed to export).

## Good to know
- Places: your plan includes a number of places, shown under People as "3 of 4 places used". People who are only viewing do not use a place.
- The owner can switch the whole feature on or off per business from the admin area.$h$, 10),

('leave-ask-time-off', 'Ask for time off', 'Vacation & sick leave',
 'Pick the days, see exactly how many come off, and send the request. Half days work too.',
$h$## Ask for vacation
1. Open **Vacation & sick leave**, then your business.
2. Tap **Ask for time off** at the top, or open the **Time off** tab and stay on **Vacation**.
3. Pick the **First day** and, if it is longer, the **Last day**.
4. For a single day you can choose **Whole day**, **Morning** or **Afternoon**. For several days, the first day can be a whole day or afternoon only, and the last day a whole day or morning only.
5. Add a **note** if you like.
6. Check the box under the form: it shows how many days will come off and why some days are not counted.
7. Tap **Send request**.

## What is not counted
Weekends, public holidays and company closed days never come off your days.

## After you send it
- Your request shows under **Your requests** as **Waiting**. You can **Cancel** it while it is waiting, or before it starts once it is approved.
- When someone answers, it changes to **Approved** or **Declined**, with their reason if they gave one.
- Your **Overview** shows how many days are left and how many are waiting for an answer.

## For owners and HR
- The **For** list lets you ask for someone else. It is saved as approved straight away and comes off that person's days, not yours.
- As the owner, your own request waits in **Approvals** like everyone else's. Tick **Approve right away** on the form if you want it approved at once.$h$, 20),

('leave-approvals', 'Answer vacation and sick requests', 'Vacation & sick leave',
 'See what is waiting for you, approve one request or all of a person''s requests, and confirm sick reports.',
$h$## Approvals
The **Approvals** tab shows a blue number when something is waiting for you.

1. Open **Approvals**. Requests are grouped by person, with the total days for each.
2. Tap **Approve** to say yes. Tap **Decline** to say no: you can type a reason, then confirm.
3. If a person has several requests, **Approve all** answers them one after another after you confirm.
4. If the database refuses one, you see why and the rest stay waiting.

## Who answers what
- The **owner** can answer everything.
- An **approver** answers requests from the people assigned to them, or from anyone who has no approver set.
- You see **Waiting for an approver** on a request you cannot answer.

## Who answers vacation requests
Under **Manage > Settings > How requests are approved**:
- **Approvers answer every request**: the default.
- **Everyone approves their own requests**: requests are approved by the person asking (business plans only).
- **Mixed: set it per person**: tick **approves own requests** for the people you trust (business plans only).

## Sick reports
Sick reports appear in their own card.
- **Confirm** accepts the sick days. **Not confirmed** dismisses them.
- Confirmed by mistake? Use **Reopen** under **Confirmed sick leave**. A bonus day that was taken back for it comes back.

## Answered requests
The last answered requests stay listed under **Answered**.$h$, 30),

('leave-report-sick', 'Report sick', 'Vacation & sick leave',
 'Report sick days so your approver can confirm them. Sick days do not come off your vacation days.',
$h$1. Open **Vacation & sick leave** and your business.
2. Open the **Time off** tab and switch to **Sick**.
3. Pick the **Day** (or the first and last day) and the part of the day.
4. Add a **note** if you like and send it.

## What happens next
- The report shows as **Reported**. You can **Take back** a report while it is waiting.
- Your approver, HR or the owner **confirms** it. Confirmed sick days are kept for the record and shown on your **Overview** under **Sick days confirmed**.
- **Sick days do not come off your vacation days.**
- On the team calendar, people who may not see sick leave only see that you are away.

## Good to know
- Sick leave is for people who are on the vacation schedule. People who only view cannot report sick.
- The owner and HR can report sick for someone else with the **For** list.$h$, 40),

('leave-people-roles', 'People and roles', 'Vacation & sick leave',
 'Add people, give them a role, and make your own roles for positions such as Supervisor or Payroll.',
$h$## Add a person
1. Open **Manage > People**.
2. Fill in **First name**, **Last name**, **Company number** and **Email**.
3. Choose the **Role**, **Days a year** and **Who approves their requests**.
4. Leave **On the vacation schedule** ticked for people who take vacation.
5. Tap **Add and send invite**. They join when they sign in with that email within 14 days. Use **Resend invite** if it expires.

## The roles
- **Owner**: does everything. There is one owner.
- **HR**: manages people, days, holidays and the parts of Manage the owner switched on.
- **Approver**: answers requests and confirms sick leave.
- **Employee**: asks for time off and reports sick.
- **View only**: sees the team calendar only.

## Edit a role or make your own
The **Roles** card is on the People page. The owner and HR can use it; only the owner can create, edit or give an HR-based role.
- **Edit** a built-in role to rename it or to set the extras a new person starts with. Its permissions stay the same and it cannot be deleted.
- **Add a role** to make your own: give it a name, choose what it **works like** (HR, Approver, Employee or View only) and tick the extras: **can approve**, **can export**, **approves own requests**.
- Everyone who has one of your own roles follows any change you make to it.
- **Delete** a role you made: people keep what they can do now but lose the name.

## Give a role
Tap **Edit** on a person and pick the role in the list. Your own roles show with what they work like.

## Good to know
- Names show in full wherever a first and last name are filled in. Otherwise the email name is shown.
- **Remove** takes a person out of the business.$h$, 50),

('leave-days-and-history', 'Days, carry-forward and history', 'Vacation & sick leave',
 'See how many days each person has, carry days into a new year, import earlier years from Excel and read the history of your days.',
$h$## Where the days are set
- **Manage > Settings**: the default days a year and the carry-forward limit for new people.
- **Manage > Staff**: each person's start date, **Days a year**, **Carried in** for a year, **Extra days a year** (for years of service) and the days already taken. Choose the **Year** at the top.
- Under each person, **What was added** lists every line: yearly days, carried in, bonus, extra and taken. It warns you when something looks like too many days.

## How a year works
- New years start by themselves, and days carry forward up to your limit.
- A person who starts part way through the year gets their days in proportion.
- Vacation that is approved comes off. Company closed days come off everyone once. Weekends and public holidays never do.

## Import earlier years from Excel
1. Open **Manage > Import** and download the template.
2. Fill in one row per person and year: **Email**, **Year**, **Yearly vacation days**, **Bonus vacation days**, **Carried forward**, **Vacation days taken** and **Sick days taken**, with an optional **Note**.
3. Upload it and check the preview, then import.
- An empty cell for yearly days, bonus or carried forward leaves that part as it is.
- Entering the same person and year again replaces the taken and sick days. It does not add to them.

## Your own history
On **Overview**, tap **See the history of your days** to see, year by year, the days carried in, the yearly days, bonus, extra and taken, and how many are left.

## Export
**Manage > Export** downloads a year as Excel or PDF. The owner, HR and anyone with **can export** can use it, when the business has export.$h$, 60),

('leave-holidays-closures', 'Holidays and company closed days', 'Vacation & sick leave',
 'Public holidays never come off anyone''s days. Company closed days come off everyone once.',
$h$They look alike on the calendar but they work differently, so each has its own part of **Manage**.

## Holidays
- Open **Manage > Holidays** to add public holidays, or import a year.
- A holiday is **never** taken off anyone's days, even in the middle of a vacation.
- Holidays show on the team calendar with their name and a coloured day.

## Closures
- Open **Manage > Closures** to add a day the whole business is closed, whole day, morning or afternoon.
- A closed day **comes off everyone's days once**.
- It shows on the calendar in grey with "Company closed".

## Good to know
- If a holiday is missing on the calendar, check that the year is added under **Holidays**.
- The owner decides whether HR can open Holidays and Closures, under **Manage > Settings > What HR can open**.$h$, 70),

('leave-calendar-overview', 'Overview and the team calendar', 'Vacation & sick leave',
 'See your days, who is away today and the calendar for the whole business, as a month or as a list.',
$h$## Overview
- At the top: your name and role, how many days are **left this year**, and what is **waiting for an answer**.
- The bar shows your days: **taken**, **waiting** and **company closed**, out of all your days.
- **Allowance** shows days this year, carried in and bonus. **Used & other leave** shows taken, company closed and sick days confirmed.
- **Away today** lists who is away. It reads "Full team available" when no one is.

## The team calendar
The calendar is below **Away today**.
- **Month** shows each day with the people who are away. Holidays are coloured with their name, and company closed days are grey.
- **Agenda** lists the next 90 days by month: absences, closures and holidays, each with a status such as **Waiting**, **Away**, **Holiday** or **Closure**.
- A dashed outline means a request is still waiting for an answer.

## From the dashboard
The vacation card on your dashboard opens your **Time off** tab, or **Approvals** when requests are waiting for you. The **Home** button at the top brings you back.$h$, 80),

('leave-notices-settings', 'Notices and settings for vacation & sick leave', 'Vacation & sick leave',
 'Choose who is told about requests and sick reports, and what HR can open.',
$h$## Notices
Under **Manage > Notices** choose, for each event, who gets told, and whether to send by **Push** or **Email**.
- Notices never include dates or amounts. The details stay inside the app, for the people allowed to see them.
- Anyone who is not the owner, HR or an approver only hears about their own requests.

## History
**Manage > History** shows who changed what, newest first. Every plan sees the latest changes to people, requests and settings. The full log, with filters and older pages, is part of business plans.

## Settings
**Manage > Settings** (owner):
- The **name** of the business.
- **How requests are approved**.
- **Days a year** and **carry-forward limit** for new people.
- **What HR can open**: switch each part of Manage on or off for HR. You always keep every part.

## Good to know
- The Export part is open to the owner, HR and anyone with **can export**.
- Business plans add places and the approval choices "everyone approves their own" and "mixed".$h$, 90)

on conflict (slug) do nothing;

-- Put the Vacation & sick leave topics under one heading, even if some were added earlier
update public.help_topics set category = 'Vacation & sick leave' where slug like 'leave-%' and category <> 'Vacation & sick leave';
