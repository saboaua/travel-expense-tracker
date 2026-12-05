-- Vacation and sick leave, part 7: staff list, extra days for years of service, past leave, and who HR can open.
-- Sections the owner can switch on or off for HR: people, staff, import, holidays, notices, history, settings. The owner always has all of them.

alter table public.leave_orgs add column if not exists hr_sections text[] not null default array['people','staff','import','holidays','notices','history','settings'];
alter table public.leave_orgs drop constraint if exists leave_orgs_hr_sections_check;
alter table public.leave_orgs add constraint leave_orgs_hr_sections_check check (hr_sections <@ array['people','staff','import','holidays','notices','history','settings']);
alter table public.leave_members add column if not exists extra_days numeric(4,1) not null default 0 check (extra_days between 0 and 50);
alter table public.leave_members add column if not exists extra_from int check (extra_from is null or extra_from between 2000 and 2200);

alter table public.leave_ledger drop constraint if exists leave_ledger_kind_check;
alter table public.leave_ledger add constraint leave_ledger_kind_check check (kind in ('allowance', 'carry', 'bonus', 'taken', 'closed', 'adjust', 'giveback', 'extra'));
drop index if exists public.leave_ledger_base_once;
create unique index if not exists leave_ledger_base_once on public.leave_ledger (member_id, year, kind) where kind in ('allowance', 'carry', 'extra');

-- Leave taken before the business started using the app: kept per person and year, and taken off the balance
create table if not exists public.leave_history (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  member_id uuid not null references public.leave_members(id) on delete cascade,
  year int not null check (year between 2000 and 2200),
  vacation_days numeric(5,1) not null default 0 check (vacation_days between 0 and 366),
  sick_days numeric(5,1) not null default 0 check (sick_days between 0 and 366),
  note text check (note is null or char_length(note) <= 200),
  entered_by uuid,
  created_at timestamptz not null default now(),
  unique (member_id, year)
);
create index if not exists leave_history_org_idx on public.leave_history (org_id, year);
alter table public.leave_history enable row level security;
drop policy if exists "leave_history read" on public.leave_history;
create policy "leave_history read" on public.leave_history for select to authenticated using (member_id = public.leave_my_member(org_id) or public.leave_is_staff(org_id));
revoke all on table public.leave_history from anon;
revoke insert, update, delete on public.leave_history from authenticated;
grant select on public.leave_history to authenticated;
drop trigger if exists leave_history_audit on public.leave_history;
create trigger leave_history_audit after insert or update or delete on public.leave_history for each row execute function public.leave_audit_row();

-- The owner has every section; HR has the ones the owner switched on
create or replace function public.leave_can_section(p_org uuid, p_section text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(case public.leave_role(p_org)
    when 'owner' then true
    when 'hr' then (select p_section = any (hr_sections) from public.leave_orgs where id = p_org)
    else false end, false)
$$;

-- Only the owner decides what HR can open; self-approve and mixed stay a plan feature
create or replace function public.leave_orgs_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if new.approval_mode <> 'approvers' and new.approval_mode is distinct from old.approval_mode and not public.leave_feature_on(new.id, 'self_approve') then
    raise exception 'feature_off';
  end if;
  if new.hr_sections is distinct from old.hr_sections and coalesce(public.leave_role(new.id), '') <> 'owner' then
    raise exception 'not_allowed';
  end if;
  return new;
end $$;

-- Each set-up section is protected where its data is written
drop policy if exists "leave_orgs staff update" on public.leave_orgs;
create policy "leave_orgs staff update" on public.leave_orgs for update to authenticated using (public.leave_can_section(id, 'settings')) with check (public.leave_can_section(id, 'settings'));
drop policy if exists "leave_holidays staff" on public.leave_holidays;
create policy "leave_holidays staff" on public.leave_holidays for all to authenticated using (public.leave_can_section(org_id, 'holidays')) with check (public.leave_can_section(org_id, 'holidays'));
drop policy if exists "leave_closed staff" on public.leave_closed_days;
create policy "leave_closed staff" on public.leave_closed_days for all to authenticated using (public.leave_can_section(org_id, 'holidays')) with check (public.leave_can_section(org_id, 'holidays'));
drop policy if exists "leave_notify staff" on public.leave_notify_rules;
create policy "leave_notify staff" on public.leave_notify_rules for all to authenticated using (public.leave_can_section(org_id, 'notices')) with check (
  public.leave_can_section(org_id, 'notices') and (member_id is null or exists (select 1 from public.leave_members m where m.id = member_id and m.org_id = leave_notify_rules.org_id and m.status <> 'removed'))
);
drop policy if exists "leave_audit read" on public.leave_audit;
create policy "leave_audit read" on public.leave_audit for select to authenticated using (public.leave_can_section(org_id, 'history') or public.leave_is_admin());

-- ---------------------------------------------------------------- people and staff
create or replace function public.leave_add_member(
  p_org uuid, p_email text, p_role text, p_can_approve boolean default false, p_can_export boolean default false, p_approves_own boolean default false,
  p_on_schedule boolean default true, p_approver uuid default null, p_start date default current_date, p_allowance numeric default null, p_carried numeric default 0,
  p_days_per_year numeric default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_caller text := public.leave_role(p_org); v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid; v_year int := extract(year from coalesce(p_start, current_date))::int;
  v_counts boolean := coalesce(p_on_schedule, true) and p_role <> 'view';
begin
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if not public.leave_can_section(p_org, 'people') then raise exception 'not_allowed'; end if;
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
  -- days and carry belong to the Staff list; roles, approvers and the schedule belong to People
  if not public.leave_can_section(m.org_id, case when p_year is not null or p_allowance is not null or p_carried is not null or p_days_per_year is not null then 'staff' else 'people' end) then raise exception 'not_allowed'; end if;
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
  if m.user_id is distinct from auth.uid() and not public.leave_can_section(m.org_id, 'people') then raise exception 'not_allowed'; end if;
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
  if coalesce(public.leave_role(m.org_id), '') not in ('owner', 'hr') or not public.leave_can_section(m.org_id, 'people') then raise exception 'not_allowed'; end if;
  if m.role = 'hr' and public.leave_role(m.org_id) <> 'owner' then raise exception 'not_allowed'; end if;
  update public.leave_members set invited_at = now(), invite_expires_at = now() + interval '14 days' where id = p_member;
end $$;

-- New-year days, extra days for years of service, carry-forward, then the half-year bonus
create or replace function public.leave_jobs_for(p_org uuid, p_today date default null) returns void language plpgsql security definer set search_path = public as $$
declare o public.leave_orgs%rowtype; v_today date; v_y int; m record; v_days numeric; v_allow numeric; v_prev numeric; v_carry numeric;
begin
  select * into o from public.leave_orgs where id = p_org;
  if not found then return; end if;
  v_today := coalesce(p_today, (now() at time zone coalesce(o.timezone, 'UTC'))::date);
  v_y := extract(year from v_today)::int;
  perform public.leave_sync_closed(p_org);
  perform public.leave_pay_bonus(p_org, v_y, v_today, 1);

  -- this year's days and the days carried in
  for m in select * from public.leave_members where org_id = p_org and status <> 'removed' and on_schedule and role <> 'view' and extract(year from start_date) <= v_y loop
    v_days := coalesce(m.days_per_year, o.default_days);
    v_allow := case when extract(year from m.start_date) = v_y
      then round(v_days * ((make_date(v_y + 1, 1, 1) - m.start_date)::numeric / (make_date(v_y + 1, 1, 1) - make_date(v_y, 1, 1))) * 2) / 2 else v_days end;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'allowance', v_allow, 'Yearly days') on conflict do nothing;
    if m.extra_days > 0 and m.extra_from is not null and m.extra_from <= v_y then
      insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'extra', m.extra_days, 'Extra days for years of service') on conflict do nothing;
    end if;
    if extract(year from m.start_date) < v_y and exists (select 1 from public.leave_ledger where member_id = m.id and year = v_y - 1) then
      select coalesce(sum(days), 0) into v_prev from public.leave_ledger where member_id = m.id and year = v_y - 1;
      v_carry := floor(greatest(v_prev, 0) * 2) / 2;
      if o.carry_limit is not null then v_carry := least(v_carry, o.carry_limit); end if;
      if v_carry > 0 then
        insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'carry', v_carry, 'Carried from ' || (v_y - 1)) on conflict do nothing;
      end if;
    end if;
  end loop;
  perform public.leave_pay_bonus(p_org, v_y, v_today, 2);
end $$;

-- Extra days for years of service: this many days on top of the yearly days, from this year on, every year
create or replace function public.leave_set_extra(p_member uuid, p_days numeric, p_from int) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; o public.leave_orgs%rowtype; v_y int;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if not public.leave_can_section(m.org_id, 'staff') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(m.org_id) then raise exception 'plan_ended'; end if;
  if m.user_id is not distinct from auth.uid() and public.leave_role(m.org_id) <> 'owner' then raise exception 'not_allowed'; end if;
  if p_days is null or p_days < 0 or p_days > 50 or p_days * 2 <> floor(p_days * 2) then raise exception 'bad_days'; end if;
  if p_days > 0 and (p_from is null or p_from < 2000 or p_from > 2200) then raise exception 'bad_year'; end if;
  select * into o from public.leave_orgs where id = m.org_id;
  v_y := extract(year from (now() at time zone coalesce(o.timezone, 'UTC')))::int;
  update public.leave_members set extra_days = p_days, extra_from = case when p_days > 0 then p_from end where id = p_member;
  -- this year's line follows the new setting; earlier years keep what they had
  delete from public.leave_ledger where member_id = p_member and year = v_y and kind = 'extra';
  if p_days > 0 and p_from <= v_y and m.on_schedule and m.role <> 'view' and extract(year from m.start_date) <= v_y then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by) values (m.org_id, p_member, v_y, 'extra', p_days, 'Extra days for years of service', auth.uid());
  end if;
end $$;

-- Leave taken before the app: no permission check, the two public functions below do that
create or replace function public.leave_history_apply(p_member uuid, p_year int, p_vacation numeric, p_sick numeric, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if p_year is null or p_year < 2000 or p_year > extract(year from now())::int then raise exception 'bad_year'; end if;
  if p_vacation is null or p_sick is null or p_vacation < 0 or p_sick < 0 or p_vacation > 366 or p_sick > 366 or p_vacation * 2 <> floor(p_vacation * 2) or p_sick * 2 <> floor(p_sick * 2) then raise exception 'bad_days'; end if;
  insert into public.leave_history (org_id, member_id, year, vacation_days, sick_days, note, entered_by) values (m.org_id, p_member, p_year, p_vacation, p_sick, nullif(left(btrim(coalesce(p_note, '')), 200), ''), auth.uid())
  on conflict (member_id, year) do update set vacation_days = excluded.vacation_days, sick_days = excluded.sick_days, note = excluded.note, entered_by = excluded.entered_by;
  delete from public.leave_ledger where member_id = p_member and kind = 'taken' and period = 'hist-' || p_year;
  if p_vacation > 0 then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, period, note, created_by) values (m.org_id, p_member, p_year, 'taken', -p_vacation, 'hist-' || p_year, 'Taken before using the app', auth.uid());
  end if;
end $$;

create or replace function public.leave_enter_history(p_member uuid, p_year int, p_vacation numeric, p_sick numeric, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.leave_members where id = p_member;
  if v_org is null then raise exception 'not_found'; end if;
  if not (public.leave_can_section(v_org, 'import') or public.leave_can_section(v_org, 'staff')) then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(v_org) then raise exception 'plan_ended'; end if;
  perform public.leave_history_apply(p_member, p_year, p_vacation, p_sick, p_note);
end $$;

-- Many people at once, from a sheet: [{ "email": "...", "year": 2025, "vacation": 12, "sick": 3, "note": "" }]. Returns how many were saved and what was refused.
create or replace function public.leave_import_history(p_org uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; n int := 0; errs jsonb := '[]'::jsonb; v_member uuid;
begin
  if not public.leave_can_section(p_org, 'import') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'bad_rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    select id into v_member from public.leave_members where org_id = p_org and email = lower(btrim(coalesce(r->>'email', ''))) and status <> 'removed';
    if v_member is null then errs := errs || jsonb_build_object('row', i, 'email', r->>'email', 'error', 'not_found'); continue; end if;
    begin
      perform public.leave_history_apply(v_member, (r->>'year')::int, coalesce((r->>'vacation')::numeric, 0), coalesce((r->>'sick')::numeric, 0), r->>'note');
      n := n + 1;
    exception when others then
      errs := errs || jsonb_build_object('row', i, 'email', r->>'email', 'error', case when sqlerrm ~ 'bad_year' then 'bad_year' when sqlerrm ~ 'bad_days' then 'bad_days' else 'bad_row' end);
    end;
  end loop;
  return jsonb_build_object('saved', n, 'errors', errs);
end $$;

revoke all on function public.leave_can_section(uuid, text), public.leave_set_extra(uuid, numeric, int), public.leave_history_apply(uuid, int, numeric, numeric, text),
  public.leave_enter_history(uuid, int, numeric, numeric, text), public.leave_import_history(uuid, jsonb),
  public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric), public.leave_remove_member(uuid), public.leave_resend_invite(uuid) from public, anon;
grant execute on function public.leave_can_section(uuid, text), public.leave_set_extra(uuid, numeric, int), public.leave_enter_history(uuid, int, numeric, numeric, text), public.leave_import_history(uuid, jsonb),
  public.leave_add_member(uuid, text, text, boolean, boolean, boolean, boolean, uuid, date, numeric, numeric, numeric),
  public.leave_update_member(uuid, text, boolean, boolean, boolean, boolean, uuid, boolean, int, numeric, numeric, numeric), public.leave_remove_member(uuid), public.leave_resend_invite(uuid) to authenticated;

-- The export's yearly days include the extra days for years of service, so its columns still add up
create or replace function public.leave_export(p_org uuid, p_year int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.leave_members%rowtype; v_sick boolean; v_org text;
begin
  select * into me from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined';
  if me.id is null or not (me.role in ('owner', 'hr') or me.can_export) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'export') then raise exception 'export_off'; end if;
  if p_year is null or p_year not between 2000 and 2200 then raise exception 'bad_dates'; end if;
  v_sick := me.role in ('owner', 'hr', 'approver');
  select name into v_org from public.leave_orgs where id = p_org;
  return jsonb_build_object(
    'org', v_org, 'year', p_year, 'sick_included', v_sick,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'email', m.email, 'role', m.role, 'start_date', m.start_date,
        'allowance', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('allowance', 'extra')), 0),
        'carry', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'carry'), 0),
        'bonus', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'bonus'), 0),
        'taken', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'taken'), 0),
        'closed', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'closed'), 0),
        'adjust', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('adjust', 'giveback')), 0),
        'left', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year), 0),
        'sick', case when v_sick then coalesce((select sum(s.days) from public.leave_sick s where s.member_id = m.id and s.status = 'confirmed' and extract(year from s.from_date) = p_year), 0) end
      ) order by m.email)
      from public.leave_members m left join public.profiles p on p.id = m.user_id
      where m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view'), '[]'::jsonb),
    'vacation', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', q.from_date, 'from_part', q.from_part, 'to_date', q.to_date, 'to_part', q.to_part, 'days', q.days, 'status', q.status) order by q.from_date, m.email)
      from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
      where q.org_id = p_org and q.status in ('approved', 'pending', 'declined') and extract(year from q.from_date) <= p_year and extract(year from q.to_date) >= p_year), '[]'::jsonb),
    'sick', case when v_sick then coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', s.from_date, 'from_part', s.from_part, 'to_date', s.to_date, 'to_part', s.to_part, 'days', s.days, 'status', s.status) order by s.from_date, m.email)
      from public.leave_sick s join public.leave_members m on m.id = s.member_id left join public.profiles p on p.id = m.user_id
      where s.org_id = p_org and s.status in ('confirmed', 'reported') and extract(year from s.from_date) <= p_year and extract(year from s.to_date) >= p_year), '[]'::jsonb) else '[]'::jsonb end,
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('date', h.holiday_date, 'name', h.name) order by h.holiday_date) from public.leave_holidays h where h.org_id = p_org and extract(year from h.holiday_date) = p_year), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('date', c.closed_date, 'part', c.part, 'name', c.name) order by c.closed_date) from public.leave_closed_days c where c.org_id = p_org and extract(year from c.closed_date) = p_year), '[]'::jsonb)
  );
end $$;
