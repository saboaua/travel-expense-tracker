-- Credit card: what is charged to the card each month, what you pay to clear it, and one USD to AWG rate for the whole app.
-- Payments to the card are recorded here (by hand, or by the bank automatically on a day you set); they are transfers, not spending.
-- Safe to run more than once.

-- One rate for converting between USD and AWG (the florin is pegged at 1.79). Admins change it; everyone reads it.
alter table public.app_settings add column if not exists usd_awg_rate numeric(8,4) not null default 1.79 check (usd_awg_rate > 0);

-- Per person: where tracking starts, whether IPTV provider fees count as card charges, and the automatic bank payment
create table if not exists public.credit_card_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tracking_from date not null default (date_trunc('month', current_date) - interval '1 month')::date,
  include_iptv boolean not null default true,
  auto_amount numeric(12,2) check (auto_amount is null or auto_amount > 0),
  auto_currency text check (auto_currency is null or auto_currency in ('AWG', 'USD')),
  auto_day smallint check (auto_day is null or auto_day between 1 and 31),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_card_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  paid_on date not null default current_date,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null check (currency in ('AWG', 'USD')),
  note text check (note is null or char_length(note) <= 200),
  source text not null default 'manual' check (source in ('manual', 'auto')),
  auto_month text check (auto_month is null or auto_month ~ '^\d{4}-\d{2}$'),
  created_at timestamptz not null default now()
);
create index if not exists credit_card_payments_user_idx on public.credit_card_payments (user_id, paid_on desc);
-- the daily job records an automatic payment once per month
create unique index if not exists credit_card_payments_auto_once on public.credit_card_payments (user_id, auto_month) where source = 'auto';

alter table public.credit_card_settings enable row level security;
alter table public.credit_card_payments enable row level security;
drop policy if exists "Own card settings" on public.credit_card_settings;
create policy "Own card settings" on public.credit_card_settings for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "Own card payments" on public.credit_card_payments;
create policy "Own card payments" on public.credit_card_payments for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on table public.credit_card_settings, public.credit_card_payments from anon;

notify pgrst, 'reload schema';
