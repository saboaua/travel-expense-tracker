-- Vacation: the days in between. A request has three parts: the first day, the last day and the days in between, each whole, morning or afternoon.
-- So "every afternoon from 16 to 23 Dec" is one request that takes half a day for each working day. Weekends and holidays still take nothing and a
-- closed half is still not charged twice. Run in the Supabase SQL Editor AFTER migration_leave_19.sql. Safe to run more than once.
--
-- What this adds
--   * leave_requests.mid_part ('full' | 'am' | 'pm', default 'full'): every request already stored counts exactly as before.
--   * leave_request_days takes the part of the days in between (default 'full', so sick leave, which has no such part, is unchanged).
--   * leave_year_pending, leave_apply_request (the 'taken' lines), leave_decide_request, leave_request_check (rules and overlap, where an existing
--     request's middle days use its own mid_part), leave_submit_core / leave_submit_request / leave_link_submit, leave_edit_core /
--     leave_edit_request / leave_link_edit and leave_team_calendar and leave_export all use it.
--   * A mid part on a request of one or two days is stored as 'full' (there are no days in between).
--   * Sick leave is not changed: it keeps whole days in between.

alter table public.leave_requests add column if not exists mid_part text not null default 'full';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'leave_requests_mid_part_check' and conrelid = 'public.leave_requests'::regclass) then
    alter table public.leave_requests add constraint leave_requests_mid_part_check check (mid_part in ('full', 'am', 'pm'));
  end if;
end $$;

-- ---------------------------------------------------------------- every day of a request and what it takes off
drop function if exists public.leave_request_days(uuid, date, text, date, text);
create or replace function public.leave_request_days(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_mp text default 'full')
returns table (r_day date, r_part text, r_halves int) language plpgsql stable security definer set search_path = public as $$
declare v_n int := p_to - p_from + 1; i int; v_date date; v_part text; v_am_shut boolean; v_pm_shut boolean; v_holiday boolean;
begin
  for i in 0 .. v_n - 1 loop
    v_date := p_from + i;
    v_part := case when v_n = 1 then (case when p_fp = 'full' then p_tp else p_fp end) when i = 0 then p_fp when i = v_n - 1 then p_tp else coalesce(p_mp, 'full') end;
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

create or replace function public.leave_year_pending(p_member uuid, p_year int, p_except uuid default null) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(d.r_halves), 0) / 2.0
  from public.leave_requests q, lateral public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) d
  where q.member_id = p_member and q.status = 'pending' and (p_except is null or q.id <> p_except) and extract(year from d.r_day)::int = p_year
$$;

create or replace function public.leave_apply_request(p_request uuid) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; r record; v_days numeric;
begin
  select * into q from public.leave_requests where id = p_request;
  if exists (select 1 from public.leave_ledger where ref = q.id and kind = 'taken') then return; end if;
  select coalesce(m.days_per_year, o.default_days) into v_days from public.leave_members m join public.leave_orgs o on o.id = m.org_id where m.id = q.member_id;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) d group by 1 having sum(d.r_halves) > 0 loop
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by)
    values (q.org_id, q.member_id, r.y, 'allowance', coalesce(v_days, 0), 'Yearly days', auth.uid()) on conflict do nothing;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note, created_by)
    values (q.org_id, q.member_id, r.y, 'taken', -(r.h / 2.0), q.id, 'Vacation', auth.uid());
  end loop;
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
    for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) d group by 1 having sum(d.r_halves) > 0 loop
      if public.leave_year_balance(q.member_id, r.y) - public.leave_year_pending(q.member_id, r.y, q.id) < r.h / 2.0 then raise exception 'not_enough'; end if;
    end loop;
  end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = me.id, decided_at = now(),
    decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '') where id = q.id;
  if p_approve then perform public.leave_apply_request(q.id); end if;
end $$;

-- ---------------------------------------------------------------- the shared rules, now with the days in between
drop function if exists public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean);
create or replace function public.leave_request_check(p_org uuid, p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_except uuid default null, p_self boolean default false, p_mp text default 'full')
returns int language plpgsql security definer set search_path = public as $$
declare o public.leave_orgs%rowtype; v_today date; v_halves int; r record;
begin
  select * into o from public.leave_orgs where id = p_org;
  if not public.leave_check_parts(p_from, p_fp, p_to, p_tp) or p_to - p_from > 366 or p_mp is null or p_mp not in ('full', 'am', 'pm') then raise exception 'bad_dates'; end if;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if p_self and p_from < v_today then raise exception 'past_date'; end if;
  select coalesce(sum(d.r_halves), 0) into v_halves from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) d;
  if v_halves = 0 then raise exception 'no_days'; end if;
  if exists (
    select 1 from public.leave_requests q, lateral public.leave_request_days(p_org, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) a, lateral public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) b
    where q.member_id = p_member and q.status in ('pending', 'approved') and (p_except is null or q.id <> p_except)
      and a.r_day = b.r_day and a.r_halves > 0 and b.r_halves > 0 and (a.r_part = 'full' or b.r_part = 'full' or a.r_part = b.r_part)
  ) then raise exception 'overlap'; end if;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) d group by 1 having sum(d.r_halves) > 0 loop
    if public.leave_year_balance(p_member, r.y) - public.leave_year_pending(p_member, r.y, p_except) < r.h / 2.0 then raise exception 'not_enough'; end if;
  end loop;
  return v_halves;
end $$;

-- ---------------------------------------------------------------- ask for time off
drop function if exists public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean);
create or replace function public.leave_submit_core(p_org uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false, p_mp text default 'full')
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype;
  v_halves int; v_id uuid; v_status text := 'pending'; v_mode text; v_mp text := coalesce(p_mp, 'full');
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
  v_halves := public.leave_request_check(p_org, t.id, p_from, p_fp, p_to, p_tp, null, t.id = me.id, v_mp);
  if p_to - p_from < 2 then v_mp := 'full'; end if;
  v_mode := case when public.leave_feature_on(p_org, 'self_approve') then o.approval_mode else 'approvers' end;
  if t.id <> me.id or (t.role = 'owner' and coalesce(p_approve_now, false)) or (t.access <> 'link' and (v_mode = 'self' or (v_mode = 'mixed' and t.approves_own))) then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, mid_part, days, status, note, entered_by, decided_by, decided_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_mp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  if v_status = 'approved' then perform public.leave_apply_request(v_id); end if;
  return v_id;
end $$;

drop function if exists public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean);
create or replace function public.leave_submit_request(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false, p_mid text default 'full')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select id into v_me from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  return public.leave_submit_core(p_org, v_me, p_from, p_fp, p_to, p_tp, p_note, p_member, p_approve_now, p_mid);
end $$;

drop function if exists public.leave_link_submit(uuid, date, text, date, text, text);
create or replace function public.leave_link_submit(p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mid text default 'full')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from public.leave_members where id = p_member and access = 'link' and status = 'joined';
  if v_org is null then raise exception 'not_allowed'; end if;
  return public.leave_submit_core(v_org, p_member, p_from, p_fp, p_to, p_tp, p_note, null, false, p_mid);
end $$;

-- ---------------------------------------------------------------- change a waiting request
drop function if exists public.leave_edit_core(uuid, uuid, date, text, date, text, text);
create or replace function public.leave_edit_core(p_request uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mp text default 'full')
returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; t public.leave_members%rowtype; v_halves int; v_mp text := coalesce(p_mp, 'full');
begin
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where id = p_me and org_id = q.org_id and status = 'joined';
  if me.id is null then raise exception 'not_allowed'; end if;
  if not (me.id = q.member_id or me.role in ('owner', 'hr')) then raise exception 'not_allowed'; end if;
  if q.status <> 'pending' then raise exception 'not_pending'; end if;
  select * into t from public.leave_members where id = q.member_id and status <> 'removed';
  if t.id is null then raise exception 'not_found'; end if;
  if not t.on_schedule or t.role = 'view' then raise exception 'not_allowed'; end if;
  v_halves := public.leave_request_check(q.org_id, t.id, p_from, p_fp, p_to, p_tp, q.id, t.id = me.id, v_mp);
  if p_to - p_from < 2 then v_mp := 'full'; end if;
  update public.leave_requests
     set from_date = p_from, from_part = p_fp, to_date = p_to, to_part = p_tp, mid_part = v_mp, days = v_halves / 2.0, note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
   where id = q.id;
end $$;

drop function if exists public.leave_edit_request(uuid, date, text, date, text, text);
create or replace function public.leave_edit_request(p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mid text default 'full')
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select org_id into v_org from public.leave_requests where id = p_request;
  if v_org is null then raise exception 'not_found'; end if;
  select id into v_me from public.leave_members where org_id = v_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  perform public.leave_edit_core(p_request, v_me, p_from, p_fp, p_to, p_tp, p_note, p_mid);
end $$;

drop function if exists public.leave_link_edit(uuid, uuid, date, text, date, text, text);
create or replace function public.leave_link_edit(p_member uuid, p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mid text default 'full')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.leave_members where id = p_member and access = 'link' and status = 'joined') then raise exception 'not_allowed'; end if;
  perform public.leave_edit_core(p_request, p_member, p_from, p_fp, p_to, p_tp, p_note, p_mid);
end $$;

-- ---------------------------------------------------------------- the team calendar and the export carry the part too
drop function if exists public.leave_team_calendar(uuid, date, date);
create or replace function public.leave_team_calendar(p_org uuid, p_from date, p_to date)
returns table (request_id uuid, member_id uuid, who text, from_date date, from_part text, to_date date, to_part text, status text, mid_part text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return query
    select q.id, q.member_id, coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), q.from_date, q.from_part, q.to_date, q.to_part, q.status, q.mid_part
    from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
    where q.org_id = p_org and q.from_date <= p_to and q.to_date >= p_from and m.status <> 'removed'
      and (q.status = 'approved' or (q.status = 'pending' and (q.member_id = public.leave_my_member(p_org) or public.leave_is_staff(p_org) or public.leave_decides_for(q.org_id, q.member_id))))
    order by q.from_date, q.created_at;
end $$;

-- The export lists the part of the days in between for each vacation request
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
        'id', m.id, 'name', coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)), 'first_name', coalesce(nullif(btrim(p.first_name), ''), m.first_name), 'last_name', coalesce(nullif(btrim(p.last_name), ''), m.last_name), 'company_number', m.company_number, 'email', m.email, 'role', m.role, 'status', m.status,
        'start_date', m.start_date, 'days_per_year', m.days_per_year, 'extra_days', m.extra_days, 'extra_from', m.extra_from,
        'allowance', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('allowance', 'extra')), 0),
        'carry', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'carry'), 0),
        'bonus', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'bonus'), 0),
        'taken', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'taken'), 0),
        'closed', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'closed'), 0),
        'adjust', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('adjust', 'giveback')), 0),
        'left', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year), 0),
        'sick', case when v_sick then coalesce((select sum(s.days) from public.leave_sick s where s.member_id = m.id and s.status = 'confirmed' and extract(year from s.from_date) = p_year), 0) end
      ) order by m.company_number nulls last, coalesce(nullif(btrim(p.last_name), ''), m.last_name) nulls last, coalesce(nullif(btrim(p.first_name), ''), m.first_name) nulls last, m.email)
      from public.leave_members m left join public.profiles p on p.id = m.user_id
      where m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view'), '[]'::jsonb),
    'vacation', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)), 'from_date', q.from_date, 'from_part', q.from_part, 'to_date', q.to_date, 'to_part', q.to_part, 'mid_part', q.mid_part, 'days', q.days, 'status', q.status) order by q.from_date, m.email)
      from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
      where q.org_id = p_org and q.status in ('approved', 'pending', 'declined') and extract(year from q.from_date) <= p_year and extract(year from q.to_date) >= p_year), '[]'::jsonb),
    'sick', case when v_sick then coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)), 'from_date', s.from_date, 'from_part', s.from_part, 'to_date', s.to_date, 'to_part', s.to_part, 'days', s.days, 'status', s.status) order by s.from_date, m.email)
      from public.leave_sick s join public.leave_members m on m.id = s.member_id left join public.profiles p on p.id = m.user_id
      where s.org_id = p_org and s.status in ('confirmed', 'reported') and extract(year from s.from_date) <= p_year and extract(year from s.to_date) >= p_year), '[]'::jsonb) else '[]'::jsonb end,
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('date', h.holiday_date, 'name', h.name) order by h.holiday_date) from public.leave_holidays h where h.org_id = p_org and extract(year from h.holiday_date) = p_year), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('date', c.closed_date, 'part', c.part, 'name', c.name, 'deducts', c.deducts) order by c.closed_date) from public.leave_closed_days c where c.org_id = p_org and extract(year from c.closed_date) = p_year), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------- who may call what (as migration 19 / 18)
revoke all on function public.leave_request_days(uuid, date, text, date, text, text), public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean, text),
  public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean, text), public.leave_edit_core(uuid, uuid, date, text, date, text, text, text),
  public.leave_link_submit(uuid, date, text, date, text, text, text), public.leave_link_edit(uuid, uuid, date, text, date, text, text, text) from public, anon, authenticated;
grant execute on function public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean, text),
  public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean, text), public.leave_edit_core(uuid, uuid, date, text, date, text, text, text),
  public.leave_link_submit(uuid, date, text, date, text, text, text), public.leave_link_edit(uuid, uuid, date, text, date, text, text, text) to service_role;
revoke all on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean, text), public.leave_edit_request(uuid, date, text, date, text, text, text),
  public.leave_team_calendar(uuid, date, date) from public, anon;
grant execute on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean, text), public.leave_edit_request(uuid, date, text, date, text, text, text),
  public.leave_team_calendar(uuid, date, date) to authenticated;

notify pgrst, 'reload schema';
