-- Vacation and sick leave, part 5: Business Pro plans.
-- Free: one business, with the free places. A paid plan belongs to the OWNER and sets how many businesses they can own and how many
-- people each can hold. Admin creates the plans and their prices; people pay through the same bank and Bitcoin flow as Pro.
-- When a plan ends nothing is deleted: the oldest business stays fully usable, the extra ones become read only (no people changes)
-- until the plan is renewed.

create table if not exists public.leave_business_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  businesses int not null check (businesses between 2 and 50),
  seats int check (seats between 1 and 1000),
  monthly_price numeric(10,2) not null default 0 check (monthly_price >= 0),
  yearly_price numeric(10,2) not null default 0 check (yearly_price >= 0),
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.leave_business_plans enable row level security;
drop policy if exists "Read business plans" on public.leave_business_plans;
create policy "Read business plans" on public.leave_business_plans for select to authenticated using (active or public.leave_is_admin());
revoke insert, update, delete on public.leave_business_plans from authenticated, anon;

-- What an owner has bought. The limits are copied from the plan at purchase, so editing a plan later never changes what someone already paid for.
create table if not exists public.leave_owner_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan_id uuid references public.leave_business_plans(id) on delete set null,
  plan_name text not null default '',
  businesses int not null check (businesses >= 1),
  seats int,
  period text check (period in ('monthly','yearly')),
  ends_on date,
  source text not null default 'paid' check (source in ('paid','admin')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.leave_owner_plans enable row level security;
drop policy if exists "Read own business plan" on public.leave_owner_plans;
create policy "Read own business plan" on public.leave_owner_plans for select to authenticated using (user_id = auth.uid() or public.leave_is_admin());
revoke insert, update, delete on public.leave_owner_plans from authenticated, anon;

-- Payments: the same table and flow as Pro, marked as a business plan payment
alter table public.plan_payments add column if not exists kind text not null default 'pro' check (kind in ('pro','business'));
alter table public.plan_payments add column if not exists business_plan_id uuid references public.leave_business_plans(id) on delete set null;
-- One waiting payment per person for each kind, so a Business Pro payment never blocks a Pro one
drop index if exists public.plan_payments_one_pending;
create unique index if not exists plan_payments_one_pending_kind on public.plan_payments (user_id, kind) where status = 'pending';
drop policy if exists "Ask for Pro" on public.plan_payments;
create policy "Ask for Pro" on public.plan_payments for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and kind = 'pro');

-- ---------------------------------------------------------------- who may own what
create or replace function public.leave_owner_running(p_user uuid) returns public.leave_owner_plans language sql stable security definer set search_path = public as $$
  select * from public.leave_owner_plans where user_id = p_user and (ends_on is null or ends_on >= current_date)
$$;
-- How many businesses a person can own: one on the free plan
create or replace function public.leave_owner_cap(p_user uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select businesses from public.leave_owner_running(p_user) where user_id is not null), 1)
$$;
-- Oldest first: the first business is the one that always stays usable
create or replace function public.leave_org_rank(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select r.rank::int from (select id, row_number() over (order by created_at, id) as rank from public.leave_orgs where owner_id = (select owner_id from public.leave_orgs where id = p_org)) r where r.id = p_org
$$;
create or replace function public.leave_org_locked(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.leave_org_rank(p_org) > public.leave_owner_cap((select owner_id from public.leave_orgs where id = p_org)), false)
$$;
-- The owner's running plan counts for a business that is inside it
create or replace function public.leave_owner_plan_for(p_org uuid) returns public.leave_owner_plans language sql stable security definer set search_path = public as $$
  select p.* from public.leave_owner_plans p join public.leave_orgs o on o.owner_id = p.user_id
  where o.id = p_org and (p.ends_on is null or p.ends_on >= current_date) and not public.leave_org_locked(p_org)
$$;

create or replace function public.leave_places_limit(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select greatest(
    case
      when p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) then coalesce(p.seat_limit, 1000)
      when p.source = 'admin' and p.seat_limit is not null and (p.ends_on is null or p.ends_on >= current_date) then p.seat_limit
      else (select free_places from public.leave_settings where id = 1)
    end,
    coalesce((select coalesce(o.seats, 1000) from public.leave_owner_plan_for(p_org) o where o.user_id is not null), 0))
  from public.leave_org_plans p where p.org_id = p_org
$$;
create or replace function public.leave_feature_on(p_org uuid, p_feature text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from public.leave_org_features where org_id = p_org and feature = p_feature),
    coalesce((select p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) from public.leave_org_plans p where p.org_id = p_org), false)
      or exists (select 1 from public.leave_owner_plan_for(p_org) o where o.user_id is not null),
    false)
$$;

-- A new business: free is one, a plan allows more
create or replace function public.leave_create_org(p_name text, p_country text default 'AW', p_timezone text default 'America/Aruba', p_on_schedule boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_email text;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if p_name is null or char_length(btrim(p_name)) = 0 or char_length(btrim(p_name)) > 80 then raise exception 'bad_name'; end if;
  if p_country !~ '^[A-Z]{2}$' then raise exception 'bad_country'; end if;
  if (select count(*) from public.leave_orgs where owner_id = v_uid) >= public.leave_owner_cap(v_uid) then raise exception 'too_many'; end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is null then raise exception 'no_email'; end if;
  insert into public.leave_orgs (owner_id, name, country, timezone) values (v_uid, btrim(p_name), p_country, p_timezone) returning id into v_org;
  insert into public.leave_org_plans (org_id) values (v_org);
  insert into public.leave_members (org_id, user_id, email, role, on_schedule, status, joined_at, can_approve, can_export)
  values (v_org, v_uid, v_email, 'owner', coalesce(p_on_schedule, true), 'joined', now(), true, true);
  insert into public.leave_notify_rules (org_id, event, role) values
    (v_org, 'vacation_requested', 'approver'),
    (v_org, 'vacation_approved', 'hr'), (v_org, 'vacation_approved', 'owner'),
    (v_org, 'sick_reported', 'approver'), (v_org, 'sick_reported', 'hr'), (v_org, 'sick_reported', 'owner'),
    (v_org, 'sick_confirmed', 'hr'), (v_org, 'sick_confirmed', 'owner');
  return v_org;
end $$;

create or replace function public.leave_add_member(
  p_org uuid, p_email text, p_role text, p_can_approve boolean default false, p_can_export boolean default false, p_approves_own boolean default false,
  p_on_schedule boolean default true, p_approver uuid default null, p_start date default current_date, p_allowance numeric default null, p_carried numeric default 0,
  p_days_per_year numeric default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_caller text := public.leave_role(p_org); v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid; v_year int := extract(year from coalesce(p_start, current_date))::int;
  v_counts boolean := coalesce(p_on_schedule, true) and p_role <> 'view';
begin
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if coalesce(v_caller, '') not in ('owner', 'hr') then raise exception 'not_allowed'; end if;
  if p_role not in ('hr', 'approver', 'employee', 'view') then raise exception 'bad_role'; end if;
  if p_role = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then raise exception 'bad_email'; end if;
  if exists (select 1 from public.leave_members where org_id = p_org and email = v_email and status <> 'removed') then raise exception 'already_member'; end if;
  if p_approver is not null and not exists (select 1 from public.leave_members where id = p_approver and org_id = p_org and status <> 'removed') then raise exception 'bad_approver'; end if;
  if v_counts and public.leave_places_used(p_org) >= public.leave_places_limit(p_org) then raise exception 'places_full'; end if;
  insert into public.leave_members (org_id, email, role, can_approve, can_export, approves_own, on_schedule, approver_id, start_date, days_per_year)
  values (p_org, v_email, p_role, coalesce(p_can_approve, false), coalesce(p_can_export, false), coalesce(p_approves_own, false), coalesce(p_on_schedule, true), p_approver, coalesce(p_start, current_date), p_days_per_year)
  returning id into v_id;
  if p_allowance is not null then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (p_org, v_id, v_year, 'allowance', p_allowance, auth.uid());
  end if;
  if coalesce(p_carried, 0) <> 0 then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (p_org, v_id, v_year, 'carry', p_carried, auth.uid());
  end if;
  return v_id;
end $$;

create or replace function public.leave_update_member(
  p_member uuid, p_role text default null, p_can_approve boolean default null, p_can_export boolean default null, p_approves_own boolean default null,
  p_on_schedule boolean default null, p_approver uuid default null, p_clear_approver boolean default false,
  p_year int default null, p_allowance numeric default null, p_carried numeric default null, p_days_per_year numeric default null
) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; v_caller text; v_new_role text; v_new_sched boolean;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if public.leave_org_locked(m.org_id) then raise exception 'plan_ended'; end if;
  v_caller := public.leave_role(m.org_id);
  if coalesce(v_caller, '') not in ('owner', 'hr') then raise exception 'not_allowed'; end if;
  if m.role = 'owner' and (p_role is not null and p_role <> 'owner') then raise exception 'not_allowed'; end if;
  if m.role = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if p_role is not null and p_role not in ('hr', 'approver', 'employee', 'view') and m.role <> 'owner' then raise exception 'bad_role'; end if;
  if p_role = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  -- HR cannot change their own balance; only the owner can
  if (p_allowance is not null or p_carried is not null or p_days_per_year is not null) and m.user_id = auth.uid() and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if p_approver is not null and not exists (select 1 from public.leave_members where id = p_approver and org_id = m.org_id and status <> 'removed' and id <> m.id) then raise exception 'bad_approver'; end if;
  v_new_role := coalesce(p_role, m.role);
  v_new_sched := coalesce(p_on_schedule, m.on_schedule);
  if (v_new_sched and v_new_role <> 'view') and not (m.on_schedule and m.role <> 'view') and public.leave_places_used(m.org_id) >= public.leave_places_limit(m.org_id) then raise exception 'places_full'; end if;
  update public.leave_members set role = v_new_role, can_approve = coalesce(p_can_approve, can_approve), can_export = coalesce(p_can_export, can_export),
    approves_own = coalesce(p_approves_own, approves_own), on_schedule = v_new_sched, days_per_year = coalesce(p_days_per_year, days_per_year),
    approver_id = case when p_clear_approver then null else coalesce(p_approver, approver_id) end
  where id = p_member;
  if p_year is not null then
    if p_allowance is not null then
      insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (m.org_id, m.id, p_year, 'allowance', p_allowance, auth.uid())
      on conflict (member_id, year, kind) where kind in ('allowance', 'carry') do update set days = excluded.days, created_by = excluded.created_by;
    end if;
    if p_carried is not null then
      insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (m.org_id, m.id, p_year, 'carry', p_carried, auth.uid())
      on conflict (member_id, year, kind) where kind in ('allowance', 'carry') do update set days = excluded.days, created_by = excluded.created_by;
    end if;
  end if;
end $$;

create or replace function public.leave_remove_member(p_member uuid) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; v_caller text;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if public.leave_org_locked(m.org_id) and m.user_id is distinct from auth.uid() then raise exception 'plan_ended'; end if;
  v_caller := public.leave_role(m.org_id);
  if m.user_id = auth.uid() and m.role <> 'owner' then
    null; -- a person can always leave
  elsif coalesce(v_caller, '') not in ('owner', 'hr') then raise exception 'not_allowed';
  end if;
  if m.role = 'owner' then raise exception 'not_allowed'; end if;
  if m.role = 'hr' and v_caller <> 'owner' and m.user_id is distinct from auth.uid() then raise exception 'not_allowed'; end if;
  update public.leave_members set status = 'removed', removed_at = now(), approver_id = null where id = p_member;
  update public.leave_members set approver_id = null where approver_id = p_member;
  delete from public.leave_notify_rules where member_id = p_member;
end $$;

-- What the signed-in person has: the limit, how many they own, the plan, and which businesses are read only
create or replace function public.leave_my_plan() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cap', public.leave_owner_cap(auth.uid()),
    'owned', (select count(*) from public.leave_orgs where owner_id = auth.uid()),
    'plan_name', (select plan_name from public.leave_owner_running(auth.uid()) where user_id is not null),
    'seats', (select seats from public.leave_owner_running(auth.uid()) where user_id is not null),
    'period', (select period from public.leave_owner_running(auth.uid()) where user_id is not null),
    'ends_on', (select ends_on from public.leave_owner_plans where user_id = auth.uid()),
    'running', exists (select 1 from public.leave_owner_running(auth.uid()) where user_id is not null),
    'locked', coalesce((select jsonb_agg(id) from public.leave_orgs where owner_id = auth.uid() and public.leave_org_locked(id)), '[]'::jsonb))
$$;

revoke all on function public.leave_owner_running(uuid), public.leave_owner_cap(uuid), public.leave_org_rank(uuid), public.leave_org_locked(uuid), public.leave_owner_plan_for(uuid), public.leave_my_plan() from public, anon;
grant execute on function public.leave_owner_cap(uuid), public.leave_org_locked(uuid), public.leave_my_plan() to authenticated;
revoke all on function public.leave_create_org(text, text, text, boolean), public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric), public.leave_remove_member(uuid) from public, anon;
grant execute on function public.leave_create_org(text, text, text, boolean), public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric), public.leave_remove_member(uuid) to authenticated;
