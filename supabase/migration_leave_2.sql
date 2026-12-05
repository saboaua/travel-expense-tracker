-- Vacation & sick leave, phase 2: requests, approvals, the team calendar. Run migration_leave_1.sql first. Safe to run twice.

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  member_id uuid not null references public.leave_members(id) on delete cascade,
  from_date date not null,
  from_part text not null default 'full' check (from_part in ('full', 'am', 'pm')),
  to_date date not null,
  to_part text not null default 'full' check (to_part in ('full', 'am', 'pm')),
  days numeric(5,1) not null check (days > 0 and days <= 400),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  note text check (note is null or char_length(note) <= 300),
  entered_by uuid references public.leave_members(id) on delete set null,
  decided_by uuid references public.leave_members(id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (to_date >= from_date and to_date - from_date <= 366)
);
create index if not exists leave_requests_org_idx on public.leave_requests (org_id, status, from_date);
create index if not exists leave_requests_member_idx on public.leave_requests (member_id, from_date);

drop trigger if exists leave_requests_audit on public.leave_requests;
create trigger leave_requests_audit after insert or update or delete on public.leave_requests for each row execute function public.leave_audit_row();

-- ---------------------------------------------------------------- counting (the same rules as src/lib/leave/days.ts)
-- Can this pair of parts start and end a request?
create or replace function public.leave_check_parts(p_from date, p_fp text, p_to date, p_tp text) returns boolean language sql immutable as $$
  select p_from is not null and p_to is not null and p_to >= p_from and p_fp in ('full', 'am', 'pm') and p_tp in ('full', 'am', 'pm') and (
    case when p_from = p_to then (p_fp = p_tp or p_fp = 'full' or p_tp = 'full') else (p_fp <> 'am' and p_tp <> 'pm') end)
$$;

-- Every day of a request and what it takes off, in half days. Weekends and holidays take nothing; a closed day (or half) was already taken off everyone.
create or replace function public.leave_request_days(p_org uuid, p_from date, p_fp text, p_to date, p_tp text)
returns table (r_day date, r_part text, r_halves int) language plpgsql stable security definer set search_path = public as $$
declare v_n int := p_to - p_from + 1; i int; v_date date; v_part text; v_am_shut boolean; v_pm_shut boolean; v_holiday boolean;
begin
  for i in 0 .. v_n - 1 loop
    v_date := p_from + i;
    v_part := case when v_n = 1 then (case when p_fp = 'full' then p_tp else p_fp end) when i = 0 then p_fp when i = v_n - 1 then p_tp else 'full' end;
    r_day := v_date; r_part := v_part;
    if extract(isodow from v_date) >= 6 then r_halves := 0; return next; continue; end if;
    select exists (select 1 from public.leave_holidays h where h.org_id = p_org and h.holiday_date = v_date) into v_holiday;
    if v_holiday then r_halves := 0; return next; continue; end if;
    select coalesce(bool_or(c.part in ('full', 'am')), false), coalesce(bool_or(c.part in ('full', 'pm')), false)
      into v_am_shut, v_pm_shut from public.leave_closed_days c where c.org_id = p_org and c.closed_date = v_date;
    r_halves := (case when v_part in ('full', 'am') and not v_am_shut then 1 else 0 end) + (case when v_part in ('full', 'pm') and not v_pm_shut then 1 else 0 end);
    return next;
  end loop;
end $$;

-- A year's balance: the sum of the ledger. A year with no allowance line yet counts the person's yearly days, so a request over New Year works.
create or replace function public.leave_year_balance(p_member uuid, p_year int) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(l.days) from public.leave_ledger l where l.member_id = p_member and l.year = p_year), 0)
    + case when exists (select 1 from public.leave_ledger l where l.member_id = p_member and l.year = p_year and l.kind = 'allowance') then 0
           else coalesce((select m.days_per_year from public.leave_members m where m.id = p_member), (select o.default_days from public.leave_members m join public.leave_orgs o on o.id = m.org_id where m.id = p_member), 0) end
$$;

-- Days asked for in a year by requests still waiting for an answer
create or replace function public.leave_year_pending(p_member uuid, p_year int, p_except uuid default null) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(d.r_halves), 0) / 2.0
  from public.leave_requests q, lateral public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part) d
  where q.member_id = p_member and q.status = 'pending' and (p_except is null or q.id <> p_except) and extract(year from d.r_day)::int = p_year
$$;

-- Who may answer a request from this person (status is checked by the caller): the owner, or an approver the person is assigned to, or any approver when nobody is assigned
create or replace function public.leave_decides_for(p_org uuid, p_member uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.leave_members me, public.leave_members t
    where me.org_id = p_org and me.user_id = auth.uid() and me.status = 'joined' and t.id = p_member and t.org_id = p_org
      and (me.role = 'owner' or (me.role <> 'view' and (me.role = 'approver' or me.can_approve) and me.id <> t.id and (t.approver_id is null or t.approver_id = me.id))))
$$;

-- Writes the days of an approved request into the ledger, once. A year that has no allowance line yet gets one first.
create or replace function public.leave_apply_request(p_request uuid) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; r record; v_days numeric;
begin
  select * into q from public.leave_requests where id = p_request;
  if exists (select 1 from public.leave_ledger where ref = q.id and kind = 'taken') then return; end if;
  select coalesce(m.days_per_year, o.default_days) into v_days from public.leave_members m join public.leave_orgs o on o.id = m.org_id where m.id = q.member_id;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part) d group by 1 having sum(d.r_halves) > 0 loop
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by)
    values (q.org_id, q.member_id, r.y, 'allowance', coalesce(v_days, 0), 'Yearly days', auth.uid()) on conflict do nothing;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note, created_by)
    values (q.org_id, q.member_id, r.y, 'taken', -(r.h / 2.0), q.id, 'Vacation', auth.uid());
  end loop;
end $$;

-- ---------------------------------------------------------------- the people-facing functions
create or replace function public.leave_submit_request(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype;
  v_halves int; v_id uuid; v_status text := 'pending'; v_today date; v_mode text; r record;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  select * into me from public.leave_members where org_id = p_org and user_id = v_uid and status = 'joined';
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
  -- instant when HR or the owner enters it, for the owner's own, or when the business lets people approve their own
  v_mode := case when public.leave_feature_on(p_org, 'self_approve') then o.approval_mode else 'approvers' end;
  if t.id <> me.id or t.role = 'owner' or v_mode = 'self' or (v_mode = 'mixed' and t.approves_own) then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, days, status, note, entered_by, decided_by, decided_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  if v_status = 'approved' then perform public.leave_apply_request(v_id); end if;
  return v_id;
end $$;

create or replace function public.leave_decide_request(p_request uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; r record;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = q.org_id and user_id = auth.uid() and status = 'joined';
  if me.id is null or not public.leave_decides_for(q.org_id, q.member_id) then raise exception 'not_allowed'; end if;
  if q.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_approve then
    for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part) d group by 1 having sum(d.r_halves) > 0 loop
      if public.leave_year_balance(q.member_id, r.y) - public.leave_year_pending(q.member_id, r.y, q.id) < r.h / 2.0 then raise exception 'not_enough'; end if;
    end loop;
  end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = me.id, decided_at = now(),
    decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '') where id = q.id;
  if p_approve then perform public.leave_apply_request(q.id); end if;
end $$;

-- The person cancels their own (waiting, or approved and not started); the owner and HR can cancel any. Days come back through a giveback line.
create or replace function public.leave_cancel_request(p_request uuid) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; o public.leave_orgs%rowtype; v_today date; v_staff boolean;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = q.org_id and user_id = auth.uid() and status = 'joined';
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

-- How many requests wait for an answer from the caller
create or replace function public.leave_waiting(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.leave_requests q where q.org_id = p_org and q.status = 'pending' and public.leave_decides_for(q.org_id, q.member_id)
$$;

-- Everyone in the business sees who is away. Waiting requests show only to the person, the owner, HR and the people who can answer them.
create or replace function public.leave_team_calendar(p_org uuid, p_from date, p_to date)
returns table (request_id uuid, member_id uuid, who text, from_date date, from_part text, to_date date, to_part text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return query
    select q.id, q.member_id, coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), q.from_date, q.from_part, q.to_date, q.to_part, q.status
    from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
    where q.org_id = p_org and q.from_date <= p_to and q.to_date >= p_from and m.status <> 'removed'
      and (q.status = 'approved' or (q.status = 'pending' and (q.member_id = public.leave_my_member(p_org) or public.leave_is_staff(p_org) or public.leave_decides_for(q.org_id, q.member_id))))
    order by q.from_date, q.created_at;
end $$;

-- ---------------------------------------------------------------- row policies: read here, change only through the functions above
alter table public.leave_requests enable row level security;
drop policy if exists "leave_requests read" on public.leave_requests;
create policy "leave_requests read" on public.leave_requests for select to authenticated using (
  member_id = public.leave_my_member(org_id) or public.leave_is_staff(org_id) or public.leave_is_admin() or public.leave_decides_for(org_id, member_id)
);
revoke all on table public.leave_requests from anon;
revoke insert, update, delete on public.leave_requests from authenticated;

-- helpers that take a member id stay inside the database
revoke all on function public.leave_request_days(uuid, date, text, date, text), public.leave_year_balance(uuid, int), public.leave_year_pending(uuid, int, uuid),
  public.leave_apply_request(uuid), public.leave_check_parts(date, text, date, text) from public, anon, authenticated;
revoke all on function public.leave_submit_request(uuid, date, text, date, text, text, uuid), public.leave_decide_request(uuid, boolean, text), public.leave_cancel_request(uuid),
  public.leave_waiting(uuid), public.leave_team_calendar(uuid, date, date), public.leave_decides_for(uuid, uuid) from public, anon;
grant execute on function public.leave_submit_request(uuid, date, text, date, text, text, uuid), public.leave_decide_request(uuid, boolean, text), public.leave_cancel_request(uuid),
  public.leave_waiting(uuid), public.leave_team_calendar(uuid, date, date), public.leave_decides_for(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
