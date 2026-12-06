-- Free, Pro and Business plans. Run once in the Supabase SQL Editor, after migration_leave_11.sql and migration_household.sql. Safe to run again.
-- What it adds:
--   * Business plan owners count as Pro too (the Business plan includes Pro for the owner).
--   * A Pro person's spouse (the first other member of their household) gets Pro as well.
--   * The day business features move from Pro to Business, and who keeps them (current Pro people) until their plan ends or a fixed day.
--   * Admin switches that say which plan each feature starts at.
-- Nothing changes for anyone until the admin sets a start day for the split (Admin, Pro plan, Current Pro people).

alter table public.pro_limits
  add column if not exists feature_tiers jsonb not null default '{}'::jsonb,
  add column if not exists split_from date,
  add column if not exists grandfather_mode text not null default 'plan_ends',
  add column if not exists grandfather_until date;
alter table public.pro_limits drop constraint if exists pro_limits_grandfather_mode_check;
alter table public.pro_limits add constraint pro_limits_grandfather_mode_check check (grandfather_mode in ('plan_ends', 'fixed_date'));

-- Pro people who keep the business features after the split. One row each, written only by plan_set_split.
create table if not exists public.plan_grandfathered (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until date,
  created_at timestamptz not null default now()
);
alter table public.plan_grandfathered enable row level security;

create or replace function public.plan_has_business(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leave_owner_running(p_user) where user_id is not null)
$$;
revoke all on function public.plan_has_business(uuid) from public, anon, authenticated;

-- What a person has beyond their own Pro: a running Business plan, the right to keep business features, or a Pro spouse.
-- A signed-in person can only ask about themselves; the server (no signed-in person) can ask about anyone.
create or replace function public.plan_extras(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_pro boolean; v_business boolean; v_gf boolean; v_spouse boolean;
begin
  if auth.uid() is not null and p_user is distinct from auth.uid() then return null; end if;
  v_pro := exists (select 1 from public.user_plans where user_id = p_user and plan = 'pro' and (ends_on is null or ends_on >= current_date));
  v_business := public.plan_has_business(p_user);
  v_gf := v_pro and exists (select 1 from public.plan_grandfathered g where g.user_id = p_user and (g.until is null or g.until >= current_date));
  v_spouse := exists (
    select 1 from public.household_members m join public.households h on h.id = m.household_id
    where m.user_id = p_user and m.role = 'member'
      and (exists (select 1 from public.user_plans up where up.user_id = h.owner_id and up.plan = 'pro' and (up.ends_on is null or up.ends_on >= current_date))
           or public.plan_has_business(h.owner_id))
      and m.user_id = (select m2.user_id from public.household_members m2 where m2.household_id = m.household_id and m2.role = 'member' order by m2.joined_at, m2.user_id limit 1));
  return jsonb_build_object('business', v_business, 'grandfathered', v_gf, 'spouse_pro', v_spouse);
end $$;
revoke all on function public.plan_extras(uuid) from public, anon;
grant execute on function public.plan_extras(uuid) to authenticated, service_role;

-- The household works while its owner has Pro, or a Business plan (which includes Pro).
create or replace function public.hh_gate_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select starts_household is null or starts_household > current_date from public.pro_limits where id = 1), true)
      or exists (select 1 from public.profiles where id = p_user and role = 'admin')
      or exists (select 1 from public.user_plans where user_id = p_user and (ends_on is null or ends_on >= current_date))
      or public.plan_has_business(p_user)
$$;

-- Start (or clear) the split. Called by the server for an admin. From p_from, business features need the Business plan, except for
-- everyone who has Pro today: they keep them until their Pro ends (plan_ends) or until p_until (fixed_date).
create or replace function public.plan_set_split(p_from date, p_mode text, p_until date) returns int
language plpgsql security definer set search_path = public as $$
declare v_n int := 0;
begin
  if p_mode not in ('plan_ends', 'fixed_date') then raise exception 'bad_mode'; end if;
  if p_from is not null and p_mode = 'fixed_date' and (p_until is null or p_until < p_from) then raise exception 'bad_until'; end if;
  update public.pro_limits set split_from = p_from, grandfather_mode = p_mode, grandfather_until = case when p_mode = 'fixed_date' then p_until else null end, updated_at = now() where id = 1;
  delete from public.plan_grandfathered;
  if p_from is not null then
    insert into public.plan_grandfathered (user_id, until)
    select up.user_id, case when p_mode = 'fixed_date' then p_until else up.ends_on end
    from public.user_plans up where up.plan = 'pro' and (up.ends_on is null or up.ends_on >= current_date);
    get diagnostics v_n = row_count;
  end if;
  return v_n;
end $$;
revoke all on function public.plan_set_split(date, text, date) from public, anon, authenticated;
grant execute on function public.plan_set_split(date, text, date) to service_role;
