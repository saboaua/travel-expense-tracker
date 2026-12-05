-- Dashboard display choices, kept on the person's profile so they follow them to every device.
-- welcome_style: 'full' is the greeting card with name, weather and date; 'simple' is only the picture, the online mark and the bell.
-- show_holiday_card: the big card for the next public holiday on the dashboard.
alter table public.profiles add column if not exists welcome_style text not null default 'full';
alter table public.profiles drop constraint if exists profiles_welcome_style_check;
alter table public.profiles add constraint profiles_welcome_style_check check (welcome_style in ('full', 'simple'));
alter table public.profiles add column if not exists show_holiday_card boolean not null default true;
