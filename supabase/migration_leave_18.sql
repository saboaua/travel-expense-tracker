-- Vacation & sick leave: people who use a private link instead of an account ("link access").
-- Run in the Supabase SQL Editor AFTER migration_leave_17.sql. Safe to run more than once.
--
-- What this adds
--   * leave_members.access ('account' | 'link') and leave_members.link_state (HR-visible status only)
--   * leave_link_access / leave_link_sessions: the secrets (hashed link token, encrypted copy of the token, encrypted TOTP secret,
--     hashed backup codes, hashed sessions). RLS is ON with NO policies and everything is revoked from anon/authenticated:
--     only the server (service role) can read or write them. HR and the owner can never read a secret through a normal query.
--   * The request / cancel / sick rules now live in one shared core function each. The signed-in functions and the new
--     service-only leave_link_* functions both call that core, so balance, overlap, closed days and approver routing are written once.
--   * Guard triggers: a link member is always an employee (or view), never an approver, never approves their own, never has an account.

-- ---------------------------------------------------------------- members
alter table public.leave_members add column if not exists access text not null default 'account' check (access in ('account', 'link'));
alter table public.leave_members add column if not exists link_state text check (link_state in ('unopened', 'active', 'locked'));

-- ---------------------------------------------------------------- secret tables (service role only)
create table if not exists public.leave_link_access (
  member_id uuid primary key references public.leave_members(id) on delete cascade,
  token_hash text not null unique,
  token_enc text not null,
  totp_enc text,
  totp_confirmed_at timestamptz,
  totp_last_step bigint,                      -- last accepted 30-second step: a code can be used once (replay protection)
  failed int not null default 0,
  locked_at timestamptz,
  opened_at timestamptz,
  backup_hashes text[] not null default '{}',
  created_at timestamptz not null default now()
);
create table if not exists public.leave_link_sessions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.leave_members(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  last_seen timestamptz not null default now(),
  user_agent text check (user_agent is null or char_length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists leave_link_sessions_member_idx on public.leave_link_sessions (member_id);
create index if not exists leave_link_sessions_expiry_idx on public.leave_link_sessions (expires_at);

alter table public.leave_link_access enable row level security;
alter table public.leave_link_sessions enable row level security;
revoke all on table public.leave_link_access, public.leave_link_sessions from public, anon, authenticated;
grant all on table public.leave_link_access, public.leave_link_sessions to service_role;

-- ---------------------------------------------------------------- guard: what a link member can be
create or replace function public.leave_link_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.access is distinct from old.access then raise exception 'not_allowed'; end if;
  if new.access = 'link' then
    if new.role not in ('employee', 'view') then raise exception 'bad_role'; end if;
    new.can_approve := false;
    new.approves_own := false;
    new.user_id := null;
    new.link_state := coalesce(new.link_state, 'unopened');
  end if;
  return new;
end $$;
drop trigger if exists leave_members_link_guard on public.leave_members;
create trigger leave_members_link_guard before insert or update on public.leave_members for each row execute function public.leave_link_guard();

-- Removing a person ends their link at once
create or replace function public.leave_link_removed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'removed' and old.status is distinct from 'removed' then
    delete from public.leave_link_sessions where member_id = new.id;
    delete from public.leave_link_access where member_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists leave_members_link_removed on public.leave_members;
create trigger leave_members_link_removed after update of status on public.leave_members for each row execute function public.leave_link_removed();

-- ---------------------------------------------------------------- adding a person: one more option, p_access
drop function if exists public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric);
create or replace function public.leave_add_member(
  p_org uuid, p_email text, p_role text, p_can_approve boolean default false, p_can_export boolean default false, p_approves_own boolean default false,
  p_on_schedule boolean default true, p_approver uuid default null, p_start date default current_date, p_allowance numeric default null, p_carried numeric default 0,
  p_days_per_year numeric default null, p_access text default 'account'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_caller text := public.leave_role(p_org); v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid; v_year int := extract(year from coalesce(p_start, current_date))::int;
  v_counts boolean := coalesce(p_on_schedule, true) and p_role <> 'view'; v_link boolean := coalesce(p_access, 'account') = 'link';
begin
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if not public.leave_can_section(p_org, 'people') then raise exception 'not_allowed'; end if;
  if coalesce(v_caller, '') not in ('owner', 'hr') then raise exception 'not_allowed'; end if;
  if coalesce(p_access, 'account') not in ('account', 'link') then raise exception 'bad_role'; end if;
  if p_role not in ('hr', 'approver', 'employee', 'view') then raise exception 'bad_role'; end if;
  if v_link and p_role not in ('employee', 'view') then raise exception 'bad_role'; end if;
  if p_role = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then raise exception 'bad_email'; end if;
  if exists (select 1 from public.leave_members where org_id = p_org and email = v_email and status <> 'removed') then raise exception 'already_member'; end if;
  if p_approver is not null and not exists (select 1 from public.leave_members where id = p_approver and org_id = p_org and status <> 'removed') then raise exception 'bad_approver'; end if;
  if v_counts and public.leave_places_used(p_org) >= public.leave_places_limit(p_org) then raise exception 'places_full'; end if;
  -- a link person is part of the business at once (nothing to accept); the guard trigger keeps them an employee with no approving rights
  insert into public.leave_members (org_id, email, role, can_approve, can_export, approves_own, on_schedule, approver_id, start_date, days_per_year, access, link_state, status, joined_at)
  values (p_org, v_email, p_role, coalesce(p_can_approve, false) and not v_link, coalesce(p_can_export, false) and not v_link, coalesce(p_approves_own, false) and not v_link, coalesce(p_on_schedule, true), p_approver,
    coalesce(p_start, current_date), p_days_per_year, case when v_link then 'link' else 'account' end, case when v_link then 'unopened' end,
    case when v_link then 'joined' else 'invited' end, case when v_link then now() end)
  returning id into v_id;
  if p_allowance is not null then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (p_org, v_id, v_year, 'allowance', p_allowance, auth.uid());
  end if;
  if coalesce(p_carried, 0) <> 0 then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, created_by) values (p_org, v_id, v_year, 'carry', p_carried, auth.uid());
  end if;
  return v_id;
end $$;
revoke all on function public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric, text) to authenticated;

-- ---------------------------------------------------------------- shared core: ask for time off
-- The rules below are the ones that used to live inside leave_submit_request. p_me is the person acting (their member id).
-- Only the wrappers call this (not callable by anyone else). The ONLY change in the rules: a link person never approves their own request.
create or replace function public.leave_submit_core(p_org uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype;
  v_halves int; v_id uuid; v_status text := 'pending'; v_today date; v_mode text; r record;
begin
  select * into me from public.leave_members where id = p_me and org_id = p_org and status = 'joined';
  if me.id is null then raise exception 'not_allowed'; end if;
  select * into o from public.leave_orgs where id = p_org;
  if p_member is null or p_member = me.id then t := me;
  else
    if me.role not in ('owner', 'hr') then raise exception 'not_allowed'; end if;
    select * into t from public.leave_members where id = p_member and org_id = p_org and status <> 'removed';
    if t.id is null then raise exception 'not_found'; end if;
  end if;
  if not t.on_schedule or t.role = 'view' then raise exception 'not_allowed'; end if;
  if not public.leave_check_parts(p_from, p_fp, p_to, p_tp) or p_to - p_from > 366 then raise exception 'bad_dates'; end if;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if t.id = me.id and p_from < v_today then raise exception 'past_date'; end if;
  select coalesce(sum(d.r_halves), 0) into v_halves from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) d;
  if v_halves = 0 then raise exception 'no_days'; end if;
  if exists (
    select 1 from public.leave_requests q, lateral public.leave_request_days(p_org, q.from_date, q.from_part, q.to_date, q.to_part) a, lateral public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) b
    where q.member_id = t.id and q.status in ('pending', 'approved') and a.r_day = b.r_day and a.r_halves > 0 and b.r_halves > 0 and (a.r_part = 'full' or b.r_part = 'full' or a.r_part = b.r_part)
  ) then raise exception 'overlap'; end if;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) d group by 1 having sum(d.r_halves) > 0 loop
    if public.leave_year_balance(t.id, r.y) - public.leave_year_pending(t.id, r.y) < r.h / 2.0 then raise exception 'not_enough'; end if;
  end loop;
  -- instant when HR or the owner enters it for someone else, when the owner asks for it on their own request, or when the business lets people approve their own (never for a link person)
  v_mode := case when public.leave_feature_on(p_org, 'self_approve') then o.approval_mode else 'approvers' end;
  if t.id <> me.id or (t.role = 'owner' and coalesce(p_approve_now, false)) or (t.access <> 'link' and (v_mode = 'self' or (v_mode = 'mixed' and t.approves_own))) then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, days, status, note, entered_by, decided_by, decided_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  if v_status = 'approved' then perform public.leave_apply_request(v_id); end if;
  return v_id;
end $$;

create or replace function public.leave_submit_request(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into v_me from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  return public.leave_submit_core(p_org, v_me, p_from, p_fp, p_to, p_tp, p_note, p_member, p_approve_now);
end $$;

-- A link person asks for their own time off
create or replace function public.leave_link_submit(p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.leave_members where id = p_member and access = 'link' and status = 'joined';
  if v_org is null then raise exception 'not_allowed'; end if;
  return public.leave_submit_core(v_org, p_member, p_from, p_fp, p_to, p_tp, p_note, null, false);
end $$;

-- ---------------------------------------------------------------- shared core: cancel a request
create or replace function public.leave_cancel_core(p_request uuid, p_me uuid) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; o public.leave_orgs%rowtype; v_today date; v_staff boolean;
begin
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where id = p_me and org_id = q.org_id and status = 'joined';
  if me.id is null then raise exception 'not_allowed'; end if;
  select * into o from public.leave_orgs where id = q.org_id;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  v_staff := me.role in ('owner', 'hr');
  if q.status not in ('pending', 'approved') then raise exception 'not_pending'; end if;
  if not v_staff and not (me.id = q.member_id and (q.status = 'pending' or q.from_date >= v_today)) then raise exception 'not_allowed'; end if;
  if q.status = 'approved' then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note, created_by)
    select q.org_id, q.member_id, l.year, 'giveback', -sum(l.days), q.id, 'Vacation cancelled', auth.uid()
    from public.leave_ledger l where l.ref = q.id and l.kind = 'taken' group by l.year;
  end if;
  update public.leave_requests set status = 'cancelled', cancelled_at = now() where id = q.id;
end $$;

create or replace function public.leave_cancel_request(p_request uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select org_id into v_org from public.leave_requests where id = p_request;
  if v_org is null then raise exception 'not_found'; end if;
  select id into v_me from public.leave_members where org_id = v_org and user_id = auth.uid() and status = 'joined';
  perform public.leave_cancel_core(p_request, v_me);
end $$;

create or replace function public.leave_link_cancel(p_member uuid, p_request uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.leave_members where id = p_member and access = 'link' and status = 'joined') then raise exception 'not_allowed'; end if;
  perform public.leave_cancel_core(p_request, p_member);
end $$;

-- ---------------------------------------------------------------- shared core: report sick
create or replace function public.leave_report_sick_core(p_org uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype; v_halves int; v_id uuid; v_today date; v_status text := 'reported';
begin
  select * into me from public.leave_members where id = p_me and org_id = p_org and status = 'joined';
  if me.id is null then raise exception 'not_allowed'; end if;
  select * into o from public.leave_orgs where id = p_org;
  if p_member is null or p_member = me.id then t := me;
  else
    select * into t from public.leave_members where id = p_member and org_id = p_org and status <> 'removed';
    if t.id is null then raise exception 'not_found'; end if;
    if not public.leave_confirms_sick_for(p_org, t.id) then raise exception 'not_allowed'; end if;
  end if;
  if not t.on_schedule or t.role = 'view' then raise exception 'not_allowed'; end if;
  if not public.leave_check_parts(p_from, p_fp, p_to, p_tp) or p_to - p_from > 366 then raise exception 'bad_dates'; end if;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if t.id = me.id and p_from > v_today then raise exception 'future_sick'; end if;
  select coalesce(sum(d.r_halves), 0) into v_halves from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) d;
  if v_halves = 0 then raise exception 'no_days'; end if;
  if exists (
    select 1 from public.leave_sick q, lateral public.leave_request_days(p_org, q.from_date, q.from_part, q.to_date, q.to_part) a, lateral public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) b
    where q.member_id = t.id and q.status in ('reported', 'confirmed') and a.r_day = b.r_day and a.r_halves > 0 and b.r_halves > 0 and (a.r_part = 'full' or b.r_part = 'full' or a.r_part = b.r_part)
  ) then raise exception 'overlap'; end if;
  -- reported for someone else by a person who may confirm it: confirmed at once
  if t.id <> me.id then v_status := 'confirmed'; end if;
  insert into public.leave_sick (org_id, member_id, from_date, from_part, to_date, to_part, days, status, note, reported_by, confirmed_by, confirmed_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''), me.id,
    case when v_status = 'confirmed' then me.id end, case when v_status = 'confirmed' then now() end) returning id into v_id;
  if v_status = 'confirmed' then perform public.leave_sick_takeback(v_id); end if;
  return v_id;
end $$;

create or replace function public.leave_report_sick(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into v_me from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  return public.leave_report_sick_core(p_org, v_me, p_from, p_fp, p_to, p_tp, p_note, p_member);
end $$;

create or replace function public.leave_link_report_sick(p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.leave_members where id = p_member and access = 'link' and status = 'joined';
  if v_org is null then raise exception 'not_allowed'; end if;
  return public.leave_report_sick_core(v_org, p_member, p_from, p_fp, p_to, p_tp, p_note, null);
end $$;

create or replace function public.leave_cancel_sick_core(p_sick uuid, p_me uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.leave_sick%rowtype; me public.leave_members%rowtype;
begin
  select * into s from public.leave_sick where id = p_sick for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where id = p_me and org_id = s.org_id and status = 'joined';
  if me.id is null or not (me.id = s.member_id or me.role in ('owner', 'hr')) then raise exception 'not_allowed'; end if;
  if s.status <> 'reported' then raise exception 'not_pending'; end if;
  update public.leave_sick set status = 'cancelled' where id = s.id;
end $$;

create or replace function public.leave_cancel_sick(p_sick uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select org_id into v_org from public.leave_sick where id = p_sick;
  if v_org is null then raise exception 'not_found'; end if;
  select id into v_me from public.leave_members where org_id = v_org and user_id = auth.uid() and status = 'joined';
  perform public.leave_cancel_sick_core(p_sick, v_me);
end $$;

create or replace function public.leave_link_cancel_sick(p_member uuid, p_sick uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.leave_members where id = p_member and access = 'link' and status = 'joined') then raise exception 'not_allowed'; end if;
  perform public.leave_cancel_sick_core(p_sick, p_member);
end $$;

-- ---------------------------------------------------------------- secret handling (atomic steps, server only)
-- A wrong code: count it, lock at p_max
create or replace function public.leave_link_fail(p_member uuid, p_max int default 5) returns table (r_failed int, r_locked boolean) language plpgsql security definer set search_path = public as $$
begin
  return query
    update public.leave_link_access a set failed = a.failed + 1, locked_at = case when a.locked_at is null and a.failed + 1 >= p_max then now() else a.locked_at end
    where a.member_id = p_member returning a.failed, a.locked_at is not null;
  if exists (select 1 from public.leave_link_access where member_id = p_member and locked_at is not null) then
    update public.leave_members set link_state = 'locked' where id = p_member and link_state is distinct from 'locked';
  end if;
end $$;

-- A right code: reset the counter
create or replace function public.leave_link_ok(p_member uuid) returns void language sql security definer set search_path = public as $$
  update public.leave_link_access set failed = 0 where member_id = p_member and locked_at is null
$$;

-- Accept a code step once only: true the first time, false for a replay or an older step
create or replace function public.leave_link_use_step(p_member uuid, p_step bigint) returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.leave_link_access set totp_last_step = p_step, failed = 0
  where member_id = p_member and locked_at is null and totp_confirmed_at is not null and (totp_last_step is null or totp_last_step < p_step);
  return found;
end $$;

-- Use a backup code once: true when it was there and is now gone
create or replace function public.leave_link_use_backup(p_member uuid, p_hash text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.leave_link_access set backup_hashes = array_remove(backup_hashes, p_hash), failed = 0
  where member_id = p_member and locked_at is null and totp_confirmed_at is not null and p_hash = any (backup_hashes);
  return found;
end $$;

-- First successful code: the setup is done (only once; a second try finds it already confirmed)
create or replace function public.leave_link_confirm(p_member uuid, p_hashes text[], p_step bigint) returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.leave_link_access set totp_confirmed_at = now(), backup_hashes = coalesce(p_hashes, '{}'), totp_last_step = p_step, failed = 0
  where member_id = p_member and locked_at is null and totp_confirmed_at is null and totp_enc is not null;
  if not found then return false; end if;
  update public.leave_members set link_state = 'active' where id = p_member;
  return true;
end $$;

-- Owner / HR: forget the code (lost phone or locked). The link stays; the person sets up a new code.
create or replace function public.leave_link_reset(p_member uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.leave_link_access set totp_enc = null, totp_confirmed_at = null, totp_last_step = null, backup_hashes = '{}', failed = 0, locked_at = null where member_id = p_member;
  delete from public.leave_link_sessions where member_id = p_member;
  update public.leave_members set link_state = 'unopened' where id = p_member and access = 'link';
end $$;

-- Owner / HR: a new link. The old one stops working at once and every signed-in phone has to sign in again; the code stays.
create or replace function public.leave_link_replace(p_member uuid, p_hash text, p_enc text) returns void language plpgsql security definer set search_path = public as $$
begin
  update public.leave_link_access set token_hash = p_hash, token_enc = p_enc where member_id = p_member;
  if not found then raise exception 'not_found'; end if;
  delete from public.leave_link_sessions where member_id = p_member;
end $$;

-- Who may manage a link person's link: the owner, or HR where the business gave HR the People section; not while the plan has ended
create or replace function public.leave_can_manage_link(p_member uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(public.leave_role(m.org_id), '') in ('owner', 'hr') and public.leave_can_section(m.org_id, 'people') and not public.leave_org_locked(m.org_id)
    from public.leave_members m where m.id = p_member and m.access = 'link' and m.status <> 'removed'), false)
$$;

-- ---------------------------------------------------------------- who may call what
-- The cores and the secret steps: server (service role) only
revoke all on function public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean), public.leave_cancel_core(uuid, uuid),
  public.leave_report_sick_core(uuid, uuid, date, text, date, text, text, uuid), public.leave_cancel_sick_core(uuid, uuid),
  public.leave_link_submit(uuid, date, text, date, text, text), public.leave_link_cancel(uuid, uuid),
  public.leave_link_report_sick(uuid, date, text, date, text, text), public.leave_link_cancel_sick(uuid, uuid),
  public.leave_link_fail(uuid, int), public.leave_link_ok(uuid), public.leave_link_use_step(uuid, bigint), public.leave_link_use_backup(uuid, text),
  public.leave_link_confirm(uuid, text[], bigint), public.leave_link_reset(uuid), public.leave_link_replace(uuid, text, text),
  public.leave_link_guard(), public.leave_link_removed() from public, anon, authenticated;
grant execute on function public.leave_link_submit(uuid, date, text, date, text, text), public.leave_link_cancel(uuid, uuid),
  public.leave_link_report_sick(uuid, date, text, date, text, text), public.leave_link_cancel_sick(uuid, uuid),
  public.leave_link_fail(uuid, int), public.leave_link_ok(uuid), public.leave_link_use_step(uuid, bigint), public.leave_link_use_backup(uuid, text),
  public.leave_link_confirm(uuid, text[], bigint), public.leave_link_reset(uuid), public.leave_link_replace(uuid, text, text) to service_role;
-- The balance helpers the link page reads
grant execute on function public.leave_year_balance(uuid, int), public.leave_year_pending(uuid, int, uuid) to service_role;
-- The signed-in functions keep their callers
revoke all on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean), public.leave_cancel_request(uuid),
  public.leave_report_sick(uuid, date, text, date, text, text, uuid), public.leave_cancel_sick(uuid), public.leave_can_manage_link(uuid) from public, anon;
grant execute on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean), public.leave_cancel_request(uuid),
  public.leave_report_sick(uuid, date, text, date, text, text, uuid), public.leave_cancel_sick(uuid), public.leave_can_manage_link(uuid) to authenticated;

notify pgrst, 'reload schema';
