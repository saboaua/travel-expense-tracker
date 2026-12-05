-- Holidays: a person's own list of national holidays, shown on the dashboards and (later) used by the vacation and sick leave tracker.
-- Safe to run more than once.

create table if not exists holiday_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  country text not null default 'AW' check (country ~ '^[A-Z]{2}$'),
  updated_at timestamptz not null default now()
);

create table if not exists holidays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  holiday_date date not null,
  name text not null check (char_length(name) between 1 and 120),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  -- builtin: worked out by the app, api: an online holiday list, file: an uploaded calendar, manual: typed in
  source text not null default 'manual' check (source in ('builtin', 'api', 'file', 'manual')),
  created_at timestamptz not null default now(),
  unique (user_id, holiday_date, name)
);
create index if not exists holidays_user_date_idx on holidays (user_id, holiday_date);

alter table holiday_settings enable row level security;
alter table holidays enable row level security;

drop policy if exists "holiday_settings own" on holiday_settings;
create policy "holiday_settings own" on holiday_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "holidays own" on holidays;
create policy "holidays own" on holidays for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

notify pgrst, 'reload schema';
