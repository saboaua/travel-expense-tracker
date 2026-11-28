-- Ask the Telegram bot (a Pro feature): the limit and the daily question counter. Run once in the Supabase SQL Editor (safe to run more than once).
-- The questions themselves are never stored: only how many a person asked today.

do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pro_limits' and column_name = 'starts_telegram_ask') then
    alter table public.pro_limits add column starts_telegram_ask date;
    update public.pro_limits set starts_telegram_ask = current_date where id = 1;
  end if;
end $$;

alter table public.pro_limits add column if not exists pro_telegram_questions integer not null default 30 check (pro_telegram_questions between 1 and 1000);

create table if not exists public.telegram_ask_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count integer not null default 0 check (count >= 0),
  primary key (user_id, day)
);
alter table public.telegram_ask_usage enable row level security;
-- No policy on purpose: only the server (service role) counts, and nobody reads it through the app.

-- Counts one question and says whether it was allowed. The check and the count happen in one step, so two messages at once cannot pass the limit.
create or replace function public.claim_telegram_question(p_user uuid, p_day date, p_limit integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare used integer;
begin
  insert into public.telegram_ask_usage (user_id, day, count) values (p_user, p_day, 0) on conflict (user_id, day) do nothing;
  update public.telegram_ask_usage set count = count + 1 where user_id = p_user and day = p_day and count < p_limit returning count into used;
  delete from public.telegram_ask_usage where user_id = p_user and day < p_day - 7;
  return used is not null;
end $$;
revoke all on function public.claim_telegram_question(uuid, date, integer) from public, anon, authenticated;
grant execute on function public.claim_telegram_question(uuid, date, integer) to service_role;

-- The bot runs with the service role, so the community prices and the household split need a version it may call.
-- Community prices are the same for everyone, so the bot may use the existing lookup.
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'community_search' and p.pronargs = 3) then
    grant execute on function public.community_search(text, text[], text) to service_role;
  end if;
end $$;

-- What a cost split changes in one person's budget this month (the same as household_split_adjust, for the server). Never callable from the app.
create or replace function public.household_split_adjust_for(p_user uuid, p_month date)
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
    and r.purchase_date >= greatest(date_trunc('month', p_month)::date, h.split_from)
    and r.purchase_date < (date_trunc('month', p_month) + interval '1 month')::date
    and r.user_id in (select m3.user_id from public.household_members m3 where m3.household_id = h.id)
  group by r.currency
$$;
revoke all on function public.household_split_adjust_for(uuid, date) from public, anon, authenticated;
grant execute on function public.household_split_adjust_for(uuid, date) to service_role;

notify pgrst, 'reload schema';
