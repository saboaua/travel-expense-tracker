-- Vacation & sick leave, phase 3: sick leave, company closed days taken off everyone, new-year days and carry-forward, the half-year bonus.
-- Run migration_leave_1.sql and migration_leave_2.sql first. Safe to run twice.

create table if not exists public.leave_sick (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  member_id uuid not null references public.leave_members(id) on delete cascade,
  from_date date not null,
  from_part text not null default 'full' check (from_part in ('full', 'am', 'pm')),
  to_date date not null,
  to_part text not null default 'full' check (to_part in ('full', 'am', 'pm')),
  days numeric(5,1) not null check (days > 0 and days <= 400),
  status text not null default 'reported' check (status in ('reported', 'confirmed', 'dismissed', 'cancelled')),
  note text check (note is null or char_length(note) <= 300),
  reported_by uuid references public.leave_members(id) on delete set null,
  confirmed_by uuid references public.leave_members(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 366)
);
create index if not exists leave_sick_org_idx on public.leave_sick (org_id, status, from_date);
create index if not exists leave_sick_member_idx on public.leave_sick (member_id, from_date);
drop trigger if exists leave_sick_audit on public.leave_sick;
create trigger leave_sick_audit after insert or update or delete on public.leave_sick for each row execute function public.leave_audit_row();

-- ---------------------------------------------------------------- company closed days come off everyone once
-- One 'closed' ledger line per person per closed day (weekdays that are not holidays). Run again whenever days, holidays or people change; it only adds what is missing and drops what no longer applies.
create or replace function public.leave_sync_closed(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.leave_ledger l where l.org_id = p_org and l.kind = 'closed' and not exists (
    select 1 from public.leave_closed_days c where c.id = l.ref and extract(isodow from c.closed_date) < 6
      and not exists (select 1 from public.leave_holidays h where h.org_id = c.org_id and h.holiday_date = c.closed_date));
  insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note)
  select p_org, m.id, extract(year from c.closed_date)::int, 'closed', -(case when c.part = 'full' then 1 else 0.5 end), c.id, left(c.name, 200)
  from public.leave_closed_days c
  join public.leave_members m on m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view' and m.start_date <= c.closed_date
  where c.org_id = p_org and extract(isodow from c.closed_date) < 6
    and not exists (select 1 from public.leave_holidays h where h.org_id = p_org and h.holiday_date = c.closed_date)
    and (c.part = 'full' or not exists (select 1 from public.leave_closed_days f where f.org_id = p_org and f.closed_date = c.closed_date and f.part = 'full'))
    and not exists (select 1 from public.leave_ledger l where l.ref = c.id and l.member_id = m.id and l.kind = 'closed');
end $$;

create or replace function public.leave_closed_changed() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.leave_sync_closed(coalesce(new.org_id, old.org_id));
  return null;
end $$;
drop trigger if exists leave_closed_sync on public.leave_closed_days;
create trigger leave_closed_sync after insert or update or delete on public.leave_closed_days for each row execute function public.leave_closed_changed();
drop trigger if exists leave_holidays_sync on public.leave_holidays;
create trigger leave_holidays_sync after insert or update or delete on public.leave_holidays for each row execute function public.leave_closed_changed();
drop trigger if exists leave_members_sync on public.leave_members;
create trigger leave_members_sync after insert or update of on_schedule, role, start_date, status on public.leave_members for each row execute function public.leave_closed_changed();

-- ---------------------------------------------------------------- sick leave
-- Who may confirm sick leave for this person: the owner, HR (not their own), or an approver who answers for them
create or replace function public.leave_confirms_sick_for(p_org uuid, p_member uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.leave_members me, public.leave_members t
    where me.org_id = p_org and me.user_id = auth.uid() and me.status = 'joined' and t.id = p_member and t.org_id = p_org
      and (me.role = 'owner' or (me.id <> t.id and (me.role = 'hr' or (me.role = 'approver' and (t.approver_id is null or t.approver_id = me.id))))))
$$;

-- Sick days already reported or confirmed for a bonus half that was paid: take the bonus back, once
create or replace function public.leave_sick_takeback(p_sick uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.leave_sick%rowtype; r record; v_year int;
begin
  select * into s from public.leave_sick where id = p_sick;
  for r in select y, n from generate_series(extract(year from s.from_date)::int, extract(year from s.to_date)::int) y, generate_series(1, 2) n loop
    if s.from_date <= (case when r.n = 1 then make_date(r.y, 6, 30) else make_date(r.y, 12, 31) end)
       and s.to_date >= (case when r.n = 1 then make_date(r.y, 1, 1) else make_date(r.y, 7, 1) end) then
      select year into v_year from public.leave_ledger where member_id = s.member_id and kind = 'bonus' and period = r.y || '-H' || r.n;
      if found then
        insert into public.leave_ledger (org_id, member_id, year, kind, days, period, note, created_by)
        values (s.org_id, s.member_id, v_year, 'bonus', -1, r.y || '-H' || r.n || '-back', 'Bonus day taken back: sick leave', auth.uid()) on conflict do nothing;
      end if;
    end if;
  end loop;
end $$;

create or replace function public.leave_report_sick(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype; v_halves int; v_id uuid; v_today date; v_status text := 'reported';
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  select * into me from public.leave_members where org_id = p_org and user_id = v_uid and status = 'joined';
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

create or replace function public.leave_confirm_sick(p_sick uuid, p_confirm boolean) returns void language plpgsql security definer set search_path = public as $$
declare s public.leave_sick%rowtype; me public.leave_members%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into s from public.leave_sick where id = p_sick for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = s.org_id and user_id = auth.uid() and status = 'joined';
  if me.id is null or not public.leave_confirms_sick_for(s.org_id, s.member_id) then raise exception 'not_allowed'; end if;
  if s.status <> 'reported' then raise exception 'not_pending'; end if;
  update public.leave_sick set status = case when p_confirm then 'confirmed' else 'dismissed' end, confirmed_by = me.id, confirmed_at = now() where id = s.id;
  if p_confirm then perform public.leave_sick_takeback(s.id); end if;
end $$;

-- The person takes back their own report while it is unconfirmed; the owner and HR can too
create or replace function public.leave_cancel_sick(p_sick uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.leave_sick%rowtype; me public.leave_members%rowtype;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into s from public.leave_sick where id = p_sick for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = s.org_id and user_id = auth.uid() and status = 'joined';
  if me.id is null or not (me.id = s.member_id or me.role in ('owner', 'hr')) then raise exception 'not_allowed'; end if;
  if s.status <> 'reported' then raise exception 'not_pending'; end if;
  update public.leave_sick set status = 'cancelled' where id = s.id;
end $$;

create or replace function public.leave_sick_waiting(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.leave_sick s where s.org_id = p_org and s.status = 'reported' and public.leave_confirms_sick_for(s.org_id, s.member_id)
$$;

-- Who is off sick. The owner, HR and approvers (and the person) see it as sick; everyone else sees only that the person is away.
create or replace function public.leave_team_sick(p_org uuid, p_from date, p_to date)
returns table (sick_id uuid, member_id uuid, who text, from_date date, from_part text, to_date date, to_part text, status text, kind text)
language plpgsql stable security definer set search_path = public as $$
declare v_role text; v_me uuid;
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  v_role := public.leave_role(p_org); v_me := public.leave_my_member(p_org);
  return query
    select q.id, q.member_id, coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), q.from_date, q.from_part, q.to_date, q.to_part, q.status,
      case when v_role in ('owner', 'hr', 'approver') or q.member_id = v_me then 'sick' else 'away' end
    from public.leave_sick q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
    where q.org_id = p_org and q.status in ('reported', 'confirmed') and q.from_date <= p_to and q.to_date >= p_from and m.status <> 'removed'
    order by q.from_date, q.created_at;
end $$;

-- ---------------------------------------------------------------- the jobs
-- The bonus for the two most recent halves that have closed: a day for a half without confirmed sick leave. A waiting report holds it.
-- Pass 1 pays what lands before this year (so last year's carry-forward includes it); pass 2 pays what lands in this year (so it never counts toward the carry).
create or replace function public.leave_pay_bonus(p_org uuid, p_y int, p_today date, p_pass int) returns void language plpgsql security definer set search_path = public as $$
declare h record;
begin
  for h in
    select y, n, (case when n = 1 then make_date(y, 1, 1) else make_date(y, 7, 1) end) as first_day, (case when n = 1 then make_date(y, 6, 30) else make_date(y, 12, 31) end) as last_day
    from generate_series(p_y - 1, p_y) y, generate_series(1, 2) n
    where (case when n = 1 then make_date(y, 7, 1) else make_date(y + 1, 1, 1) end) <= p_today
    order by (case when n = 1 then make_date(y, 7, 1) else make_date(y + 1, 1, 1) end) desc limit 2
  loop
    continue when (case when h.n = 1 then h.y else h.y + 1 end) <> p_y and p_pass = 2;
    continue when (case when h.n = 1 then h.y else h.y + 1 end) = p_y and p_pass = 1;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, period, note)
    select p_org, m2.id, case when h.n = 1 then h.y else h.y + 1 end, 'bonus', 1, h.y || '-H' || h.n, 'Bonus day: no sick leave ' || (case when h.n = 1 then 'Jan to Jun ' else 'Jul to Dec ' end) || h.y
    from public.leave_members m2
    where m2.org_id = p_org and m2.status <> 'removed' and m2.on_schedule and m2.role <> 'view' and m2.start_date <= h.first_day
      and not exists (select 1 from public.leave_ledger l where l.member_id = m2.id and l.kind = 'bonus' and l.period = h.y || '-H' || h.n)
      and not exists (select 1 from public.leave_sick s where s.member_id = m2.id and s.status in ('reported', 'confirmed') and s.from_date <= h.last_day and s.to_date >= h.first_day)
    on conflict do nothing;
  end loop;
end $$;

-- New-year days and carry-forward, then the half-year bonus. Safe to run any day, any number of times: every line is added once.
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

-- Any member of the business can run it for their business (it is the same for everyone and only adds what is due)
create or replace function public.leave_run_jobs(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.leave_is_member(p_org) or public.leave_is_admin()) then raise exception 'not_allowed'; end if;
  perform public.leave_jobs_for(p_org, null);
end $$;

-- Every business, for the daily job (service role only)
create or replace function public.leave_run_all() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from public.leave_orgs loop perform public.leave_jobs_for(r.id, null); n := n + 1; end loop;
  return n;
end $$;

-- ---------------------------------------------------------------- row policies and grants
alter table public.leave_sick enable row level security;
drop policy if exists "leave_sick read" on public.leave_sick;
create policy "leave_sick read" on public.leave_sick for select to authenticated using (
  member_id = public.leave_my_member(org_id) or public.leave_is_staff(org_id) or public.leave_is_admin() or public.leave_confirms_sick_for(org_id, member_id)
);
revoke all on table public.leave_sick from anon;
revoke insert, update, delete on public.leave_sick from authenticated;

revoke all on function public.leave_sync_closed(uuid), public.leave_sick_takeback(uuid), public.leave_pay_bonus(uuid, int, date, int), public.leave_jobs_for(uuid, date), public.leave_run_all(), public.leave_closed_changed() from public, anon, authenticated;
revoke all on function public.leave_report_sick(uuid, date, text, date, text, text, uuid), public.leave_confirm_sick(uuid, boolean), public.leave_cancel_sick(uuid),
  public.leave_sick_waiting(uuid), public.leave_team_sick(uuid, date, date), public.leave_run_jobs(uuid), public.leave_confirms_sick_for(uuid, uuid) from public, anon;
grant execute on function public.leave_report_sick(uuid, date, text, date, text, text, uuid), public.leave_confirm_sick(uuid, boolean), public.leave_cancel_sick(uuid),
  public.leave_sick_waiting(uuid), public.leave_team_sick(uuid, date, date), public.leave_run_jobs(uuid), public.leave_confirms_sick_for(uuid, uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant execute on function public.leave_run_all() to service_role; end if;
end $$;

-- bring existing businesses up to date: closed days off everyone, this year's days
select public.leave_jobs_for(id, null) from public.leave_orgs;

notify pgrst, 'reload schema';
