-- How much the holiday card on the Personal dashboard shows, kept on the profile so it follows the person to every device.
-- 'simple' is the days-left banner with the live timer and the See all row; 'full' also lists the next two holidays and the bridge-day tip.
alter table public.profiles add column if not exists holiday_card_style text not null default 'simple';
alter table public.profiles drop constraint if exists profiles_holiday_card_style_check;
alter table public.profiles add constraint profiles_holiday_card_style_check check (holiday_card_style in ('simple', 'full'));
