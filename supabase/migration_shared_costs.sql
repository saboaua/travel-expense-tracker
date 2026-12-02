-- Shared costs ledger for a household: grocery cost sharing + the mortgage/loan partner share, month by month.
-- Payments received are recorded (partial payments work), a partner can mark their share as sent, and the daily job adds a
-- reminder to the partner's Reminders list. Needs migration_household.sql, migration_mortgage_partner.sql and migration_reminders.sql.
-- Safe to run more than once.

-- Months before this one are not tracked (they were shared before this existed). Existing households start with last month.
alter table public.households add column if not exists shared_costs_from date;
update public.households set shared_costs_from = (date_trunc('month', current_date) - interval '1 month')::date where shared_costs_from is null;
alter table public.households alter column shared_costs_from set default date_trunc('month', current_date)::date;

create table if not exists public.household_payments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  month date not null,
  currency text not null,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  voided_at timestamptz
);
create index if not exists household_payments_hh on public.household_payments (household_id, month);

create table if not exists public.household_sent (
  household_id uuid not null references public.households(id) on delete cascade,
  month date not null,
  currency text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  marked_at timestamptz not null default now(),
  primary key (household_id, month, currency, user_id)
);

-- Per person: add the monthly reminder to my Reminders list, and how often to follow up
create table if not exists public.household_cost_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  add_to_reminders boolean not null default true,
  follow_up text not null default 'weekly' check (follow_up in ('weekly','biweekly','never')),
  updated_at timestamptz not null default now()
);

-- Which reminder the daily job made for whom (service role only)
create table if not exists public.household_cost_reminders (
  household_id uuid not null references public.households(id) on delete cascade,
  month date not null,
  currency text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete set null,
  last_nudged date,
  primary key (household_id, month, currency, user_id)
);

alter table public.household_payments enable row level security;
alter table public.household_sent enable row level security;
alter table public.household_cost_prefs enable row level security;
alter table public.household_cost_reminders enable row level security;

drop policy if exists "Read household payments" on public.household_payments;
create policy "Read household payments" on public.household_payments for select to authenticated using (household_id in (select public.my_household_ids()));
drop policy if exists "Read household sent" on public.household_sent;
create policy "Read household sent" on public.household_sent for select to authenticated using (household_id in (select public.my_household_ids()));
drop policy if exists "Own cost prefs" on public.household_cost_prefs;
create policy "Own cost prefs" on public.household_cost_prefs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- What each person is ahead (+) or behind (-) for one month, per currency. Grocery split (when on) plus the mortgage/loan partner share.
create or replace function public.household_cost_nets(p_household uuid, p_month date)
returns table (user_id uuid, currency text, net numeric)
language sql stable security definer set search_path = public as $$
  with m as (select date_trunc('month', p_month)::date as d),
  mem as (select hm.user_id from public.household_members hm where hm.household_id = p_household),
  n as (select greatest(count(*), 1)::numeric as c from mem),
  groc as (
    select r.user_id, r.currency, sum(r.total)::numeric as paid
    from public.grocery_receipts r, public.households h, m
    where h.id = p_household and h.split_on and h.split_from is not null and r.household
      and coalesce(r.prices_only, false) = false
      and r.purchase_date >= greatest(m.d, h.split_from) and r.purchase_date < (m.d + interval '1 month')::date
      and r.user_id in (select mem.user_id from mem)
    group by r.user_id, r.currency
  ),
  tot as (select g.currency, sum(g.paid) as total from groc g group by g.currency),
  g_net as (
    select mem.user_id, t.currency,
      coalesce((select g.paid from groc g where g.user_id = mem.user_id and g.currency = t.currency), 0) - t.total / (select c from n) as net
    from mem cross join tot t
  ),
  owed as (
    select mem.user_id, s.currency, -s.amount as net
    from mem cross join lateral public.household_mortgage_share_for(mem.user_id, p_month) s
  ),
  recv as (
    select c.user_id, c.currency, round(sum((c.amount + coalesce(c.amount2, 0)) * c.partner_pct / 100.0)::numeric, 2) * ((select c2 from n n2(c2)) - 1) as net
    from public.fixed_costs c, m
    where c.kind = 'mortgage' and c.active and c.schedule = 'monthly' and c.partner_pct is not null and c.partner_pct > 0
      and (c.start_month is null or c.start_month <= m.d) and (c.end_month is null or c.end_month >= m.d)
      and c.user_id in (select mem.user_id from mem) and public.hh_active(p_household)
    group by c.user_id, c.currency
  )
  select x.user_id, x.currency, round(sum(x.net), 2) from (
    select * from g_net union all select * from owed union all select * from recv
  ) x
  where date_trunc('month', p_month)::date >= coalesce((select h.shared_costs_from from public.households h where h.id = p_household), date '1900-01-01')
  group by x.user_id, x.currency having abs(round(sum(x.net), 2)) >= 0.005
$$;

-- Everything the shared-costs screen needs: the last p_months months of amounts, the payments, who marked "sent", settled months.
create or replace function public.household_ledger(p_months int default 6)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare hid uuid; k int := least(greatest(coalesce(p_months, 6), 1), 24);
begin
  select household_id into hid from public.household_members where user_id = auth.uid();
  if hid is null then return null; end if;
  return jsonb_build_object(
    'household_id', hid,
    'nets', coalesce((
      select jsonb_agg(jsonb_build_object('month', to_char(gm, 'YYYY-MM-DD'), 'user_id', x.user_id, 'currency', x.currency, 'net', x.net))
      from generate_series(date_trunc('month', current_date)::date - ((k - 1) || ' months')::interval, date_trunc('month', current_date)::date, interval '1 month') gm,
           lateral public.household_cost_nets(hid, gm::date) x
    ), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'month', to_char(p.month, 'YYYY-MM-DD'), 'currency', p.currency, 'from_user', p.from_user, 'to_user', p.to_user,
        'amount', p.amount, 'paid_on', to_char(p.paid_on, 'YYYY-MM-DD'), 'note', p.note) order by p.paid_on, p.created_at)
      from public.household_payments p where p.household_id = hid and p.voided_at is null), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(s.month, 'YYYY-MM-DD'), 'currency', s.currency, 'user_id', s.user_id))
      from public.household_sent s where s.household_id = hid), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(to_char(s.month, 'YYYY-MM-DD')) from public.household_settlements s where s.household_id = hid), '[]'::jsonb)
  );
end $$;

-- Payment received: the caller (who receives) records money from another member.
create or replace function public.household_record_payment(p_from uuid, p_month date, p_currency text, p_amount numeric, p_paid_on date, p_note text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare hid uuid; pid uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid();
  if hid is null then raise exception 'no_household'; end if;
  if not public.hh_active(hid) then raise exception 'pro_needed'; end if;
  if p_from is null or p_from = auth.uid() or not exists (select 1 from public.household_members where household_id = hid and user_id = p_from) then raise exception 'not_allowed'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'bad_amount'; end if;
  insert into public.household_payments (household_id, month, currency, from_user, to_user, amount, paid_on, note, created_by)
    values (hid, date_trunc('month', p_month)::date, upper(p_currency), p_from, auth.uid(), round(p_amount, 2), least(coalesce(p_paid_on, current_date), current_date), nullif(left(coalesce(p_note, ''), 200), ''), auth.uid())
    returning id into pid;
  return pid;
end $$;

-- Undo a payment you recorded
create or replace function public.household_void_payment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.household_payments set voided_at = now() where id = p_id and created_by = auth.uid() and voided_at is null;
end $$;

-- "I sent my share": tells the other person, does not close the month
create or replace function public.household_mark_sent(p_month date, p_currency text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid();
  if hid is null then raise exception 'no_household'; end if;
  if coalesce(p_on, true) then
    insert into public.household_sent (household_id, month, currency, user_id) values (hid, date_trunc('month', p_month)::date, upper(p_currency), auth.uid()) on conflict do nothing;
  else
    delete from public.household_sent where household_id = hid and month = date_trunc('month', p_month)::date and currency = upper(p_currency) and user_id = auth.uid();
  end if;
end $$;

revoke all on function public.household_cost_nets(uuid, date) from public, anon, authenticated;
grant execute on function public.household_cost_nets(uuid, date) to service_role;
revoke all on function public.household_ledger(int), public.household_record_payment(uuid, date, text, numeric, date, text), public.household_void_payment(uuid), public.household_mark_sent(date, text, boolean) from public, anon;
grant execute on function public.household_ledger(int), public.household_record_payment(uuid, date, text, numeric, date, text), public.household_void_payment(uuid), public.household_mark_sent(date, text, boolean) to authenticated;

-- the daily job asks whether a household is covered by Pro
grant execute on function public.hh_active(uuid) to service_role;

notify pgrst, 'reload schema';
