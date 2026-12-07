-- The owner's own vacation request now waits in Approvals like everyone else's, unless the owner ticks "Approve right away" on the request.
-- Requests entered for someone else, and the business's self / mixed approval settings, work as before.
-- Run in the Supabase SQL Editor. Safe to run more than once.

drop function if exists public.leave_submit_request(uuid, date, text, date, text, text, uuid);
create or replace function public.leave_submit_request(p_org uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_member uuid default null, p_approve_now boolean default false)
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
  -- instant when HR or the owner enters it for someone else, when the owner asks for it on their own request, or when the business lets people approve their own
  v_mode := case when public.leave_feature_on(p_org, 'self_approve') then o.approval_mode else 'approvers' end;
  if t.id <> me.id or (t.role = 'owner' and coalesce(p_approve_now, false)) or v_mode = 'self' or (v_mode = 'mixed' and t.approves_own) then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, days, status, note, entered_by, decided_by, decided_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  if v_status = 'approved' then perform public.leave_apply_request(v_id); end if;
  return v_id;
end $$;

revoke all on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean) from public, anon;
grant execute on function public.leave_submit_request(uuid, date, text, date, text, text, uuid, boolean) to authenticated;
