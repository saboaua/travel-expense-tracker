-- Migration: Budget period. Lets the monthly budget run from your payday instead of the calendar month.
-- Run in the Supabase SQL Editor (safe to run more than once). Needs migration_budget.sql first.
-- mode: 'calendar' (default, 1st to the last day) or 'payday'.
-- start_day: the day the period starts, 1 to 28, or 0 for "the last day of the month".
-- pays_for: 'same' = a period starting 24 Nov is the November budget, 'next' = it is the December budget.
-- A budget saved for one month ("Only December") keeps working: it belongs to the month the period is named after.

create table if not exists public.personal_budget_period (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'calendar' check (mode in ('calendar', 'payday')),
  start_day int not null default 1 check (start_day between 0 and 28),
  pays_for text not null default 'next' check (pays_for in ('same', 'next')),
  updated_at timestamptz not null default now()
);

alter table public.personal_budget_period enable row level security;
drop policy if exists "Own budget period" on public.personal_budget_period;
create policy "Own budget period" on public.personal_budget_period
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- What a cost split changes in your budget between two dates (the same as household_split_adjust, for a payday period).
create or replace function public.household_split_adjust_range(p_from date, p_to date)
returns table (currency text, amount numeric)
language sql stable security definer set search_path = public as $$
  with h as (
    select hh.id, hh.split_from, (select count(*) from public.household_members m where m.household_id = hh.id) as n
    from public.households hh
    where hh.split_on and hh.split_from is not null and hh.id in (select public.my_household_ids())
  )
  select r.currency, round(sum(r.total)::numeric / greatest(max(h.n), 1) - coalesce(sum(r.total) filter (where r.user_id = auth.uid()), 0)::numeric, 2)
  from public.grocery_receipts r, h
  where r.household
    and coalesce(r.prices_only, false) = false
    and r.purchase_date >= greatest(p_from, h.split_from)
    and r.purchase_date <= p_to
    and r.user_id in (select m.user_id from public.household_members m where m.household_id = h.id)
  group by r.currency
$$;

-- The same for the server (alerts and Telegram). Never callable from the app.
create or replace function public.household_split_adjust_for_range(p_user uuid, p_from date, p_to date)
returns table (currency text, amount numeric)
language sql stable security definer set search_path = public as $$
  with h as (
    select hh.id, hh.split_from, (select count(*) from public.household_members m where m.household_id = hh.id) as n
    from public.households hh
    where hh.split_on and hh.split_from is not null
      and hh.id in (select m2.household_id from public.household_members m2 where m2.user_id = p_user)
  )
  select r.currency, round(sum(r.total)::numeric / greatest(max(h.n), 1) - coalesce(sum(r.total) filter (where r.user_id = p_user), 0)::numeric, 2)
  from public.grocery_receipts r, h
  where r.household
    and coalesce(r.prices_only, false) = false
    and r.purchase_date >= greatest(p_from, h.split_from)
    and r.purchase_date <= p_to
    and r.user_id in (select m3.user_id from public.household_members m3 where m3.household_id = h.id)
  group by r.currency
$$;
revoke all on function public.household_split_adjust_for_range(uuid, date, date) from public, anon, authenticated;
grant execute on function public.household_split_adjust_for_range(uuid, date, date) to service_role;

notify pgrst, 'reload schema';
