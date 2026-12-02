-- Mortgage: the part your partner pays. Your budget counts only your share; a partner in your Household counts theirs.
-- Needs migration_household.sql and migration_fixed_costs.sql first. Safe to run more than once.

alter table public.fixed_costs add column if not exists partner_pct smallint check (partner_pct is null or partner_pct between 1 and 100);

-- What the partner share of the OTHER household members' mortgages adds to a person's budget in a month, per currency.
-- Only a total comes back: never the mortgage, its amount or who it belongs to.
create or replace function public.household_mortgage_share_for(p_user uuid, p_month date)
returns table (currency text, amount numeric)
language sql stable security definer set search_path = public as $$
  select c.currency, round(sum((c.amount + coalesce(c.amount2, 0)) * c.partner_pct / 100.0)::numeric, 2)
  from public.fixed_costs c
  where c.kind = 'mortgage' and c.active and c.schedule = 'monthly' and c.partner_pct is not null and c.partner_pct > 0
    and c.user_id <> p_user
    and (c.start_month is null or c.start_month <= date_trunc('month', p_month)::date)
    and (c.end_month is null or c.end_month >= date_trunc('month', p_month)::date)
    and c.user_id in (
      select m.user_id from public.household_members m
      where m.household_id in (select m2.household_id from public.household_members m2 where m2.user_id = p_user)
        and public.hh_active(m.household_id)
    )
  group by c.currency
$$;

create or replace function public.household_mortgage_share(p_month date)
returns table (currency text, amount numeric)
language sql stable security definer set search_path = public as $$
  select * from public.household_mortgage_share_for(auth.uid(), p_month)
$$;

revoke all on function public.household_mortgage_share_for(uuid, date) from public, anon, authenticated;
grant execute on function public.household_mortgage_share_for(uuid, date) to service_role;
revoke all on function public.household_mortgage_share(date) from public, anon;
grant execute on function public.household_mortgage_share(date) to authenticated;
