-- Vacation & sick leave: change a request that is still waiting (and the same for link people), a company closure can be absorbed by the
-- company instead of coming off everyone's days, and each end of a longer request can be the whole day, the morning or the afternoon.
-- Run in the Supabase SQL Editor AFTER migration_leave_18.sql. Safe to run more than once.
--
-- What this adds
--   * leave_request_check: the day count and every rule for asking for time off (bad dates, past dates, holidays and closed days,
--     overlap, balance including the other waiting requests), written once. leave_submit_core now calls it, and so does the edit.
--   * leave_edit_core / leave_edit_request / leave_link_edit: the person who asked (or the owner / HR for anyone) changes the dates, parts
--     and note of a request that is still waiting. The request stays pending; the days are counted again with the same rules.
--     The history shows the change (the request row is audited by its trigger like every other change).
--   * Retracting an approved request needs nothing new: leave_cancel_request / leave_link_cancel already give the days back.
--   * leave_closed_days.deducts (default true: every existing closure stays deducted). With false the company absorbs the day: leave_sync_closed writes
--     no 'closed' ledger lines for it and removes them when a closure is switched to absorbed (and writes them again when switched back).
--     A request over a closed day never charges that part again, either way (leave_request_days is unchanged). leave_export lists 'deducts'.
--   * leave_check_parts: on a longer request the first and the last day may each be whole, morning or afternoon, in any mix (the days between stay whole).
--     Requests already stored count exactly as before, because only refusals were removed. Sick leave uses the same rule.

-- ---------------------------------------------------------------- parts of the day at each end
-- A single day: any part (two parts of one day must agree unless one is the whole day). A longer request: each end is free.
create or replace function public.leave_check_parts(p_from date, p_fp text, p_to date, p_tp text) returns boolean language sql immutable as $$
  select p_from is not null and p_to is not null and p_to >= p_from and p_fp in ('full', 'am', 'pm') and p_tp in ('full', 'am', 'pm') and (
    case when p_from = p_to then (p_fp = p_tp or p_fp = 'full' or p_tp = 'full') else true end)
$$;

-- ---------------------------------------------------------------- company closed days: deducted from everyone, or absorbed by the company
alter table public.leave_closed_days add column if not exists deducts boolean not null default true;

create or replace function public.leave_sync_closed(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.leave_ledger l where l.org_id = p_org and l.kind = 'closed' and not exists (
    select 1 from public.leave_closed_days c where c.id = l.ref and c.deducts and extract(isodow from c.closed_date) < 6
      and not exists (select 1 from public.leave_holidays h where h.org_id = c.org_id and h.holiday_date = c.closed_date));
  insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note)
  select p_org, m.id, extract(year from c.closed_date)::int, 'closed', -(case when c.part = 'full' then 1 else 0.5 end), c.id, left(c.name, 200)
  from public.leave_closed_days c
  join public.leave_members m on m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view' and m.start_date <= c.closed_date
  where c.org_id = p_org and c.deducts and extract(isodow from c.closed_date) < 6
    and not exists (select 1 from public.leave_holidays h where h.org_id = p_org and h.holiday_date = c.closed_date)
    and (c.part = 'full' or not exists (select 1 from public.leave_closed_days f where f.org_id = p_org and f.closed_date = c.closed_date and f.part = 'full'))
    and not exists (select 1 from public.leave_ledger l where l.ref = c.id and l.member_id = m.id and l.kind = 'closed');
end $$;
-- the lines of closures that are already stored follow the new column at once (nothing changes while every closure still deducts)
select public.leave_sync_closed(o.id) from public.leave_orgs o;

-- The export lists whether each closure was deducted (the balances in it come from the ledger, so they already follow)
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
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)), 'from_date', q.from_date, 'from_part', q.from_part, 'to_date', q.to_date, 'to_part', q.to_part, 'days', q.days, 'status', q.status) order by q.from_date, m.email)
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

-- ---------------------------------------------------------------- the shared rules
-- Returns the half days the request takes off, or raises the same codes as asking for time off. p_except leaves one request out of the
-- overlap and balance counting (the request being changed); p_self is true when the person is acting for themselves (no past dates then).
create or replace function public.leave_request_check(p_org uuid, p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_except uuid default null, p_self boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare o public.leave_orgs%rowtype; v_today date; v_halves int; r record;
begin
  select * into o from public.leave_orgs where id = p_org;
  if not public.leave_check_parts(p_from, p_fp, p_to, p_tp) or p_to - p_from > 366 then raise exception 'bad_dates'; end if;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if p_self and p_from < v_today then raise exception 'past_date'; end if;
  select coalesce(sum(d.r_halves), 0) into v_halves from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) d;
  if v_halves = 0 then raise exception 'no_days'; end if;
  if exists (
    select 1 from public.leave_requests q, lateral public.leave_request_days(p_org, q.from_date, q.from_part, q.to_date, q.to_part) a, lateral public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) b
    where q.member_id = p_member and q.status in ('pending', 'approved') and (p_except is null or q.id <> p_except)
      and a.r_day = b.r_day and a.r_halves > 0 and b.r_halves > 0 and (a.r_part = 'full' or b.r_part = 'full' or a.r_part = b.r_part)
  ) then raise exception 'overlap'; end if;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp) d group by 1 having sum(d.r_halves) > 0 loop
    if public.leave_year_balance(p_member, r.y) - public.leave_year_pending(p_member, r.y, p_except) < r.h / 2.0 then raise exception 'not_enough'; end if;
  end loop;
  return v_halves;
end $$;

-- ---------------------------------------------------------------- ask for time off (same as migration 18, now using the shared rules)
create or replace function public.leave_submit_core(p_org uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype;
  v_halves int; v_id uuid; v_status text := 'pending'; v_mode text;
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
  v_halves := public.leave_request_check(p_org, t.id, p_from, p_fp, p_to, p_tp, null, t.id = me.id);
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

-- ---------------------------------------------------------------- change a waiting request
-- Only the person who asked, or the owner / HR for anyone, and only while it is still waiting. An answered request cannot change: cancel it and ask again.
create or replace function public.leave_edit_core(p_request uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; t public.leave_members%rowtype; v_halves int;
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
  v_halves := public.leave_request_check(q.org_id, t.id, p_from, p_fp, p_to, p_tp, q.id, t.id = me.id);
  update public.leave_requests
     set from_date = p_from, from_part = p_fp, to_date = p_to, to_part = p_tp, days = v_halves / 2.0, note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
   where id = q.id;
end $$;

create or replace function public.leave_edit_request(p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select org_id into v_org from public.leave_requests where id = p_request;
  if v_org is null then raise exception 'not_found'; end if;
  select id into v_me from public.leave_members where org_id = v_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  perform public.leave_edit_core(p_request, v_me, p_from, p_fp, p_to, p_tp, p_note);
end $$;

-- A link person changes their own waiting request (the core refuses anyone else's: a link person is never owner or HR)
create or replace function public.leave_link_edit(p_member uuid, p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.leave_members where id = p_member and access = 'link' and status = 'joined') then raise exception 'not_allowed'; end if;
  perform public.leave_edit_core(p_request, p_member, p_from, p_fp, p_to, p_tp, p_note);
end $$;

-- ---------------------------------------------------------------- who may call what
revoke all on function public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean), public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean),
  public.leave_edit_core(uuid, uuid, date, text, date, text, text), public.leave_link_edit(uuid, uuid, date, text, date, text, text) from public, anon, authenticated;
grant execute on function public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean), public.leave_submit_core(uuid, uuid, date, text, date, text, text, uuid, boolean),
  public.leave_edit_core(uuid, uuid, date, text, date, text, text), public.leave_link_edit(uuid, uuid, date, text, date, text, text) to service_role;
revoke all on function public.leave_edit_request(uuid, date, text, date, text, text) from public, anon;
grant execute on function public.leave_edit_request(uuid, date, text, date, text, text) to authenticated;

notify pgrst, 'reload schema';
