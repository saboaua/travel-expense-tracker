-- IPTV: the provider you buy from (name + two links) and the payment for every subscription period.
-- The client pays you in AWG, you pay your provider in USD; the rate used is saved with the payment so the profit never changes later.
-- Needs migration_subscriptions.sql, migration_iptv_customers.sql and migration_iptv_manage.sql. Safe to run more than once.

alter table public.app_settings add column if not exists iptv_provider_name text check (iptv_provider_name is null or char_length(iptv_provider_name) <= 80);
alter table public.app_settings add column if not exists iptv_provider_reset_url text check (iptv_provider_reset_url is null or (char_length(iptv_provider_reset_url) <= 300 and iptv_provider_reset_url ~* '^https?://'));
alter table public.app_settings add column if not exists iptv_provider_web_url text check (iptv_provider_web_url is null or (char_length(iptv_provider_web_url) <= 300 and iptv_provider_web_url ~* '^https?://'));

create table if not exists public.iptv_payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.iptv_clients(id) on delete cascade,
  renewal_id uuid unique references public.iptv_renewals(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  price_awg numeric(12,2) check (price_awg is null or price_awg >= 0),               -- what the client pays you (AWG)
  fee_usd numeric(12,2) check (fee_usd is null or fee_usd >= 0),                     -- what you pay your provider (USD)
  rate numeric(8,4) check (rate is null or rate > 0),                                -- AWG per 1 USD, saved with the payment
  status text not null default 'pending' check (status in ('paid', 'pending')),
  paid_amount_awg numeric(12,2) check (paid_amount_awg is null or paid_amount_awg >= 0),
  paid_on date,
  nudged_on date,                                                                    -- last "payment still pending" reminder
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists iptv_payments_client_idx on public.iptv_payments (client_id, period_start desc);
create index if not exists iptv_payments_status_idx on public.iptv_payments (status, paid_on);

drop trigger if exists iptv_payments_touch on public.iptv_payments;
create trigger iptv_payments_touch before update on public.iptv_payments
  for each row execute function public.personal_touch_updated_at();

alter table public.iptv_payments enable row level security;
drop policy if exists "Admin manages iptv payments" on public.iptv_payments;
create policy "Admin manages iptv payments" on public.iptv_payments
  for all to authenticated using (public.iptv_is_admin()) with check (public.iptv_is_admin());
revoke all on table public.iptv_payments from anon;

-- Subscriptions that already exist were all paid: one paid period each, amounts unknown (they are left out of the profit figures).
insert into public.iptv_payments (client_id, period_start, period_end, status, paid_on)
  select c.id, coalesce(c.renewal_date, c.date_subscribed), c.expire_date, 'paid', coalesce(c.renewal_date, c.date_subscribed)
  from public.iptv_clients c
  where not exists (select 1 from public.iptv_payments p where p.client_id = c.id);

-- A renewal starts the next paid period: pending, with the price, fee and rate of the last one already filled in.
create or replace function public.iptv_payment_on_renewal() returns trigger
language plpgsql security definer set search_path = public as $$
declare last_p public.iptv_payments;
begin
  select * into last_p from public.iptv_payments where client_id = new.client_id order by period_start desc, created_at desc limit 1;
  insert into public.iptv_payments (client_id, renewal_id, period_start, period_end, price_awg, fee_usd, rate, status)
    values (new.client_id, new.id, new.renewed_on, new.expires_after, last_p.price_awg, last_p.fee_usd, last_p.rate, 'pending')
    on conflict (renewal_id) do nothing;
  return new;
end $$;
drop trigger if exists iptv_renewal_payment on public.iptv_renewals;
create trigger iptv_renewal_payment after insert on public.iptv_renewals
  for each row execute function public.iptv_payment_on_renewal();
revoke all on function public.iptv_payment_on_renewal() from public, anon, authenticated;

notify pgrst, 'reload schema';
