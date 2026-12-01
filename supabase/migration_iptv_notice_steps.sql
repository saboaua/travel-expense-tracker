-- IPTV reminders at 5 days, 2 days and on the day a subscription ends (to the admin and to a linked client).
-- Each step is remembered as "<expire date>:<step>" so it is sent once per expiry date; renewing gives a new date, so the steps start again.
alter table public.iptv_clients add column if not exists reminded_steps text[] not null default '{}';
