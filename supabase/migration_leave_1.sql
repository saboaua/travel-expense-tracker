-- Vacation & sick leave tracker, phase 1: businesses, plans and feature switches, people and roles, invites,
-- holidays, closed days, allowances (as ledger lines), notification choices and an audit log.
-- Writes that touch people, seats or balances go through functions that check the caller's role; everything else uses row policies.
-- Safe to run more than once.

-- ---------------------------------------------------------------- settings an admin can change
create table if not exists public.leave_settings (
  id int primary key default 1 check (id = 1),
  free_places int not null default 4 check (free_places between 1 and 1000)
);
insert into public.leave_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------- tables
create table if not exists public.leave_orgs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  country text not null default 'AW' check (country ~ '^[A-Z]{2}$'),
  region text check (region is null or char_length(region) <= 60),
  timezone text not null default 'America/Aruba' check (char_length(timezone) between 3 and 60),
  approval_mode text not null default 'approvers' check (approval_mode in ('approvers', 'self', 'mixed')),
  default_days numeric(4,1) not null default 20 check (default_days between 0 and 100),
  carry_limit numeric(4,1) check (carry_limit is null or carry_limit between 0 and 100),
  notify_push boolean not null default true,
  notify_email boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists leave_orgs_owner_idx on public.leave_orgs (owner_id);

create table if not exists public.leave_org_plans (
  org_id uuid primary key references public.leave_orgs(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'paid')),
  tier text check (tier is null or char_length(tier) <= 40),
  seat_limit int check (seat_limit is null or seat_limit between 1 and 1000),
  source text not null default 'free' check (source in ('free', 'paid', 'admin')),
  ends_on date,
  updated_at timestamptz not null default now()
);

create table if not exists public.leave_org_features (
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  feature text not null check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full')),
  enabled boolean not null,
  source text not null default 'admin' check (source in ('paid', 'admin')),
  primary key (org_id, feature)
);

create table if not exists public.leave_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  role text not null check (role in ('owner', 'hr', 'approver', 'employee', 'view')),
  can_approve boolean not null default false,
  can_export boolean not null default false,
  approves_own boolean not null default false,
  on_schedule boolean not null default true,
  approver_id uuid references public.leave_members(id) on delete set null,
  start_date date not null default current_date,
  days_per_year numeric(4,1) check (days_per_year is null or days_per_year between 0 and 100),
  status text not null default 'invited' check (status in ('invited', 'joined', 'removed')),
  invited_at timestamptz not null default now(),
  invite_expires_at timestamptz not null default (now() + interval '14 days'),
  joined_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists leave_members_org_idx on public.leave_members (org_id);
create index if not exists leave_members_user_idx on public.leave_members (user_id) where user_id is not null;
create index if not exists leave_members_email_idx on public.leave_members (email);
create unique index if not exists leave_members_email_once on public.leave_members (org_id, email) where status <> 'removed';
create unique index if not exists leave_members_user_once on public.leave_members (org_id, user_id) where user_id is not null and status <> 'removed';
create unique index if not exists leave_members_one_owner on public.leave_members (org_id) where role = 'owner' and status <> 'removed';

create table if not exists public.leave_holidays (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  holiday_date date not null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  region text check (region is null or char_length(region) <= 60),
  source text not null default 'manual' check (source in ('builtin', 'api', 'file', 'manual')),
  created_at timestamptz not null default now(),
  unique (org_id, holiday_date, name)
);
create index if not exists leave_holidays_org_date_idx on public.leave_holidays (org_id, holiday_date);

create table if not exists public.leave_closed_days (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  closed_date date not null,
  part text not null default 'full' check (part in ('full', 'am', 'pm')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (org_id, closed_date, part)
);
create index if not exists leave_closed_org_date_idx on public.leave_closed_days (org_id, closed_date);

-- Every balance is the sum of these lines
create table if not exists public.leave_ledger (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  member_id uuid not null references public.leave_members(id) on delete cascade,
  year int not null check (year between 2000 and 2200),
  kind text not null check (kind in ('allowance', 'carry', 'bonus', 'taken', 'closed', 'adjust', 'giveback')),
  days numeric(5,1) not null check (days between -400 and 400),
  period text check (period is null or char_length(period) <= 20),
  ref uuid,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists leave_ledger_member_idx on public.leave_ledger (member_id, year);
create unique index if not exists leave_ledger_base_once on public.leave_ledger (member_id, year, kind) where kind in ('allowance', 'carry');
create unique index if not exists leave_ledger_job_once on public.leave_ledger (member_id, kind, period) where period is not null;

create table if not exists public.leave_notify_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  event text not null check (event in ('vacation_requested', 'vacation_approved', 'sick_reported', 'sick_confirmed')),
  role text check (role in ('approver', 'hr', 'owner')),
  member_id uuid references public.leave_members(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((role is not null) <> (member_id is not null))
);
create unique index if not exists leave_notify_role_once on public.leave_notify_rules (org_id, event, role) where role is not null;
create unique index if not exists leave_notify_member_once on public.leave_notify_rules (org_id, event, member_id) where member_id is not null;

-- No foreign key on purpose: the history outlives a removed business
create table if not exists public.leave_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  actor_id uuid,
  table_name text not null,
  action text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists leave_audit_org_idx on public.leave_audit (org_id, created_at desc);

-- ---------------------------------------------------------------- who is who (security definer, so the policies stay short and cannot loop)
create or replace function public.leave_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;
create or replace function public.leave_role(p_org uuid) returns text language sql stable security definer set search_path = public as $$
  select role from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined' limit 1
$$;
create or replace function public.leave_is_staff(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.leave_role(p_org) in ('owner', 'hr'), false)
$$;
create or replace function public.leave_is_member(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.leave_role(p_org) is not null
$$;
create or replace function public.leave_my_member(p_org uuid) returns uuid language sql stable security definer set search_path = public as $$
  select id from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined' limit 1
$$;

-- Places on the schedule: everyone on it counts except View only people, removed people and invites that ran out
create or replace function public.leave_places_used(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.leave_members
  where org_id = p_org and on_schedule and role <> 'view' and (status = 'joined' or (status = 'invited' and invite_expires_at > now()))
$$;
create or replace function public.leave_places_limit(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select case
    when p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) then coalesce(p.seat_limit, 1000)
    when p.source = 'admin' and p.seat_limit is not null and (p.ends_on is null or p.ends_on >= current_date) then p.seat_limit
    else (select free_places from public.leave_settings where id = 1)
  end
  from public.leave_org_plans p where p.org_id = p_org
$$;


-- One question for every screen and route: does this business have this feature? An admin switch wins; otherwise a running paid plan has them all.
create or replace function public.leave_feature_on(p_org uuid, p_feature text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from public.leave_org_features where org_id = p_org and feature = p_feature),
    (select p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) from public.leave_org_plans p where p.org_id = p_org),
    false)
$$;

-- Self-approve and mixed modes are a plan feature
create or replace function public.leave_orgs_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if new.approval_mode <> 'approvers' and new.approval_mode is distinct from old.approval_mode and not public.leave_feature_on(new.id, 'self_approve') then
    raise exception 'feature_off';
  end if;
  return new;
end $$;
drop trigger if exists leave_orgs_guard on public.leave_orgs;
create trigger leave_orgs_guard before update on public.leave_orgs for each row execute function public.leave_orgs_guard();

-- ---------------------------------------------------------------- audit trigger
create or replace function public.leave_audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_row jsonb;
begin
  v_row := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_org := (case when tg_table_name = 'leave_orgs' then v_row->>'id' else v_row->>'org_id' end)::uuid;
  if v_org is null then return null; end if;
  insert into public.leave_audit (org_id, actor_id, table_name, action, before, after)
  values (v_org, auth.uid(), tg_table_name, tg_op, case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end, case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end);
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['leave_orgs', 'leave_org_plans', 'leave_org_features', 'leave_members', 'leave_holidays', 'leave_closed_days', 'leave_notify_rules', 'leave_ledger'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.leave_audit_row()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- row policies
alter table public.leave_settings enable row level security;
alter table public.leave_orgs enable row level security;
alter table public.leave_org_plans enable row level security;
alter table public.leave_org_features enable row level security;
alter table public.leave_members enable row level security;
alter table public.leave_holidays enable row level security;
alter table public.leave_closed_days enable row level security;
alter table public.leave_ledger enable row level security;
alter table public.leave_notify_rules enable row level security;
alter table public.leave_audit enable row level security;

drop policy if exists "leave_settings read" on public.leave_settings;
create policy "leave_settings read" on public.leave_settings for select to authenticated using (true);
drop policy if exists "leave_settings admin" on public.leave_settings;
create policy "leave_settings admin" on public.leave_settings for all to authenticated using (public.leave_is_admin()) with check (public.leave_is_admin());

drop policy if exists "leave_orgs read" on public.leave_orgs;
create policy "leave_orgs read" on public.leave_orgs for select to authenticated using (public.leave_is_member(id) or public.leave_is_admin());
drop policy if exists "leave_orgs staff update" on public.leave_orgs;
create policy "leave_orgs staff update" on public.leave_orgs for update to authenticated using (public.leave_is_staff(id)) with check (public.leave_is_staff(id));

drop policy if exists "leave_org_plans read" on public.leave_org_plans;
create policy "leave_org_plans read" on public.leave_org_plans for select to authenticated using (public.leave_is_member(org_id) or public.leave_is_admin());
drop policy if exists "leave_org_plans admin" on public.leave_org_plans;
create policy "leave_org_plans admin" on public.leave_org_plans for all to authenticated using (public.leave_is_admin()) with check (public.leave_is_admin());

drop policy if exists "leave_org_features read" on public.leave_org_features;
create policy "leave_org_features read" on public.leave_org_features for select to authenticated using (public.leave_is_member(org_id) or public.leave_is_admin());
drop policy if exists "leave_org_features admin" on public.leave_org_features;
create policy "leave_org_features admin" on public.leave_org_features for all to authenticated using (public.leave_is_admin()) with check (public.leave_is_admin());

-- Members are read here; they are changed only through the functions below
drop policy if exists "leave_members read" on public.leave_members;
create policy "leave_members read" on public.leave_members for select to authenticated using (
  user_id = auth.uid() or public.leave_is_staff(org_id) or public.leave_is_admin()
  or (public.leave_role(org_id) = 'approver' and approver_id = public.leave_my_member(org_id))
);

drop policy if exists "leave_holidays read" on public.leave_holidays;
create policy "leave_holidays read" on public.leave_holidays for select to authenticated using (public.leave_is_member(org_id));
drop policy if exists "leave_holidays staff" on public.leave_holidays;
create policy "leave_holidays staff" on public.leave_holidays for all to authenticated using (public.leave_is_staff(org_id)) with check (public.leave_is_staff(org_id));

drop policy if exists "leave_closed read" on public.leave_closed_days;
create policy "leave_closed read" on public.leave_closed_days for select to authenticated using (public.leave_is_member(org_id));
drop policy if exists "leave_closed staff" on public.leave_closed_days;
create policy "leave_closed staff" on public.leave_closed_days for all to authenticated using (public.leave_is_staff(org_id)) with check (public.leave_is_staff(org_id));

drop policy if exists "leave_ledger read" on public.leave_ledger;
create policy "leave_ledger read" on public.leave_ledger for select to authenticated using (member_id = public.leave_my_member(org_id) or public.leave_is_staff(org_id));

drop policy if exists "leave_notify read" on public.leave_notify_rules;
create policy "leave_notify read" on public.leave_notify_rules for select to authenticated using (public.leave_is_staff(org_id));
drop policy if exists "leave_notify staff" on public.leave_notify_rules;
create policy "leave_notify staff" on public.leave_notify_rules for all to authenticated using (public.leave_is_staff(org_id)) with check (
  public.leave_is_staff(org_id) and (member_id is null or exists (select 1 from public.leave_members m where m.id = member_id and m.org_id = leave_notify_rules.org_id and m.status <> 'removed'))
);

drop policy if exists "leave_audit read" on public.leave_audit;
create policy "leave_audit read" on public.leave_audit for select to authenticated using (public.leave_is_staff(org_id) or public.leave_is_admin());

revoke all on table public.leave_settings, public.leave_orgs, public.leave_org_plans, public.leave_org_features, public.leave_members, public.leave_holidays,
  public.leave_closed_days, public.leave_ledger, public.leave_notify_rules, public.leave_audit from anon;
-- people, balances and the history change only through the functions below
revoke insert, update, delete on public.leave_members, public.leave_ledger, public.leave_audit from authenticated;
revoke insert, delete on public.leave_orgs from authenticated;

-- ---------------------------------------------------------------- functions
-- A new business: the caller becomes its owner. At most three per person.
create or replace function public.leave_create_org(p_name text, p_country text default 'AW', p_timezone text default 'America/Aruba', p_on_schedule boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_org uuid; v_email text;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if p_name is null or char_length(btrim(p_name)) = 0 or char_length(btrim(p_name)) > 80 then raise exception 'bad_name'; end if;
  if p_country !~ '^[A-Z]{2}$' then raise exception 'bad_country'; end if;
  if (select count(*) from public.leave_orgs where owner_id = v_uid) >= 3 then raise exception 'too_many'; end if;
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

-- Links the signed-in person to invites sent to their email address (valid 14 days, that address only)
create or replace function public.leave_claim_invites() returns int language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_email text; v_n int;
begin
  if v_uid is null then return 0; end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is null then return 0; end if;
  update public.leave_members set user_id = v_uid, status = 'joined', joined_at = now()
  where email = v_email and status = 'invited' and user_id is null and invite_expires_at > now()
    and not exists (select 1 from public.leave_members x where x.org_id = leave_members.org_id and x.user_id = v_uid and x.status <> 'removed');
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Adds a person. The caller must be the owner or HR; only the owner can add HR. The allowance and carried-in days arrive worked out by the app.
create or replace function public.leave_add_member(
  p_org uuid, p_email text, p_role text, p_can_approve boolean default false, p_can_export boolean default false, p_approves_own boolean default false,
  p_on_schedule boolean default true, p_approver uuid default null, p_start date default current_date, p_allowance numeric default null, p_carried numeric default 0,
  p_days_per_year numeric default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_caller text := public.leave_role(p_org); v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid; v_year int := extract(year from coalesce(p_start, current_date))::int;
  v_counts boolean := coalesce(p_on_schedule, true) and p_role <> 'view';
begin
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

-- Changes a person's role, extras, approver, schedule and, for a year, their allowance and carried days. Null leaves a value as it is.
create or replace function public.leave_update_member(
  p_member uuid, p_role text default null, p_can_approve boolean default null, p_can_export boolean default null, p_approves_own boolean default null,
  p_on_schedule boolean default null, p_approver uuid default null, p_clear_approver boolean default false,
  p_year int default null, p_allowance numeric default null, p_carried numeric default null, p_days_per_year numeric default null
) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; v_caller text; v_new_role text; v_new_sched boolean;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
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

-- Removing keeps the history: the person stops having access and the place is freed
create or replace function public.leave_remove_member(p_member uuid) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; v_caller text;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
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

create or replace function public.leave_resend_invite(p_member uuid) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status <> 'invited' then raise exception 'not_found'; end if;
  if coalesce(public.leave_role(m.org_id), '') not in ('owner', 'hr') then raise exception 'not_allowed'; end if;
  if m.role = 'hr' and public.leave_role(m.org_id) <> 'owner' then raise exception 'not_allowed'; end if;
  update public.leave_members set invited_at = now(), invite_expires_at = now() + interval '14 days' where id = p_member;
end $$;

revoke all on function public.leave_create_org(text, text, text, boolean), public.leave_claim_invites(),
  public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric),
  public.leave_remove_member(uuid), public.leave_resend_invite(uuid) from public, anon;
grant execute on function public.leave_create_org(text, text, text, boolean), public.leave_claim_invites(),
  public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric),
  public.leave_remove_member(uuid), public.leave_resend_invite(uuid), public.leave_places_used(uuid), public.leave_places_limit(uuid), public.leave_feature_on(uuid, text) to authenticated;

notify pgrst, 'reload schema';
