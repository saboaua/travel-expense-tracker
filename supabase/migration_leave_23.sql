-- Vacation and sick leave, part 23: move approved time off to other days ("Move" next to Retract).
-- Run in the Supabase SQL Editor AFTER migration_leave_22.sql. Safe to run more than once.
--
-- How a move works
--   * A move is a NEW request linked to the original (leave_requests.moves_request). The original stays approved, and keeps its days
--     deducted, until the move is approved. An original has at most one waiting move (partial unique index).
--   * Declined, or cancelled / withdrawn while waiting: the original is untouched. Edit and Cancel work on a waiting move like on any request.
--   * When the move becomes approved (Approvals, or straight away when the usual self-approve rules allow it) the same transaction cancels the
--     original, writes the 'giveback' lines exactly like cancelling an approved request, and then writes the move's 'taken' lines.
--     If the original was cancelled meanwhile, approving the move just works as a normal request (the link is cleared).
--   * leave_request_check takes p_ignore: a request left out of the overlap check and whose deducted days count as available again. A move is
--     counted like this: balance = current balance + original days - new days, and the original's own days never block the new ones.
--   * leave_move_core / leave_move_request / leave_link_move: the person who asked (or the owner / HR for anyone), only while the original is
--     approved and its first day is today or later. A person on a private link moves their own request through leave_link_move.
--   * leave_decide_request releases the original before the balance check, and leave_edit_core keeps ignoring the original.

alter table public.leave_requests add column if not exists moves_request uuid null references public.leave_requests(id) on delete set null;
create unique index if not exists leave_requests_one_open_move on public.leave_requests (moves_request) where moves_request is not null and status = 'pending';

-- ---------------------------------------------------------------- the shared rules, now able to leave the original of a move out
drop function if exists public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean, text);
create or replace function public.leave_request_check(p_org uuid, p_member uuid, p_from date, p_fp text, p_to date, p_tp text, p_except uuid default null, p_self boolean default false, p_mp text default 'full', p_ignore uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare o public.leave_orgs%rowtype; v_today date; v_halves int; r record; v_back numeric;
begin
  select * into o from public.leave_orgs where id = p_org;
  if not public.leave_check_parts(p_from, p_fp, p_to, p_tp) or p_to - p_from > 366 or p_mp is null or p_mp not in ('full', 'am', 'pm') then raise exception 'bad_dates'; end if;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if p_self and p_from < v_today then raise exception 'past_date'; end if;
  select coalesce(sum(d.r_halves), 0) into v_halves from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) d;
  if v_halves = 0 then raise exception 'no_days'; end if;
  if exists (
    select 1 from public.leave_requests q, lateral public.leave_request_days(p_org, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) a, lateral public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) b
    where q.member_id = p_member and q.status in ('pending', 'approved') and (p_except is null or q.id <> p_except) and (p_ignore is null or q.id <> p_ignore)
      and a.r_day = b.r_day and a.r_halves > 0 and b.r_halves > 0 and (a.r_part = 'full' or b.r_part = 'full' or a.r_part = b.r_part)
  ) then raise exception 'overlap'; end if;
  for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(p_org, p_from, p_fp, p_to, p_tp, p_mp) d group by 1 having sum(d.r_halves) > 0 loop
    -- the days the ignored (approved) request holds in this year are about to be given back
    select coalesce(-sum(l.days), 0) into v_back from public.leave_ledger l join public.leave_requests q on q.id = l.ref
      where p_ignore is not null and l.ref = p_ignore and l.kind = 'taken' and l.year = r.y and q.status = 'approved' and q.member_id = p_member;
    if public.leave_year_balance(p_member, r.y) + v_back - public.leave_year_pending(p_member, r.y, p_except) < r.h / 2.0 then raise exception 'not_enough'; end if;
  end loop;
  return v_halves;
end $$;

-- ---------------------------------------------------------------- swap: cancel the original of a move that is being approved
-- Gives the original's days back exactly like cancelling an approved request, and cancels it. True when it swapped, false when there is
-- nothing to swap (not a move, or the original is no longer approved). Runs inside the transaction that approves the move.
create or replace function public.leave_move_release(p_request uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; o public.leave_requests%rowtype;
begin
  select * into q from public.leave_requests where id = p_request;
  if not found or q.moves_request is null then return false; end if;
  select * into o from public.leave_requests where id = q.moves_request for update;
  if not found or o.status <> 'approved' or o.member_id <> q.member_id then return false; end if;
  insert into public.leave_ledger (org_id, member_id, year, kind, days, ref, note, created_by)
  select o.org_id, o.member_id, l.year, 'giveback', -sum(l.days), o.id, 'Vacation cancelled', auth.uid()
  from public.leave_ledger l where l.ref = o.id and l.kind = 'taken' group by l.year;
  update public.leave_requests set status = 'cancelled', cancelled_at = now() where id = o.id;
  return true;
end $$;

-- ---------------------------------------------------------------- answer a request (migration 20, now swapping a move)
create or replace function public.leave_decide_request(p_request uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; r record; v_moved boolean := false;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = q.org_id and user_id = auth.uid() and status = 'joined';
  if me.id is null or not public.leave_decides_for(q.org_id, q.member_id) then raise exception 'not_allowed'; end if;
  if q.status <> 'pending' then raise exception 'not_pending'; end if;
  if p_approve then
    v_moved := public.leave_move_release(q.id); -- a move: the original's days go back first, so the check below counts them as available
    for r in select extract(year from d.r_day)::int as y, sum(d.r_halves)::int as h from public.leave_request_days(q.org_id, q.from_date, q.from_part, q.to_date, q.to_part, q.mid_part) d group by 1 having sum(d.r_halves) > 0 loop
      if public.leave_year_balance(q.member_id, r.y) - public.leave_year_pending(q.member_id, r.y, q.id) < r.h / 2.0 then raise exception 'not_enough'; end if;
    end loop;
  end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = me.id, decided_at = now(),
    decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    moves_request = case when v_moved or not p_approve then moves_request end -- an original that is gone is no longer a move
  where id = q.id;
  if p_approve then perform public.leave_apply_request(q.id); end if;
end $$;

-- ---------------------------------------------------------------- change a waiting request (migration 20; a waiting move still leaves its original out)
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
  v_halves := public.leave_request_check(q.org_id, t.id, p_from, p_fp, p_to, p_tp, q.id, t.id = me.id, v_mp, q.moves_request);
  if p_to - p_from < 2 then v_mp := 'full'; end if;
  update public.leave_requests
     set from_date = p_from, from_part = p_fp, to_date = p_to, to_part = p_tp, mid_part = v_mp, days = v_halves / 2.0, note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
   where id = q.id;
end $$;

-- ---------------------------------------------------------------- move approved time off
-- The person who asked, or the owner / HR for anyone. Only while the original is approved and starts today or later, and has no waiting move.
-- The new request is waiting, or approved straight away by the same rules as asking (entered by HR for someone else; "Approve right away" for the
-- owner and for a person who may approve their own in Mixed mode; Self mode). Approved means the swap happens now.
create or replace function public.leave_move_core(p_request uuid, p_me uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mp text default 'full', p_approve_now boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare q public.leave_requests%rowtype; me public.leave_members%rowtype; t public.leave_members%rowtype; o public.leave_orgs%rowtype;
  v_halves int; v_id uuid; v_status text := 'pending'; v_mode text; v_mp text := coalesce(p_mp, 'full'); v_today date;
begin
  select * into q from public.leave_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where id = p_me and org_id = q.org_id and status = 'joined';
  if me.id is null then raise exception 'not_allowed'; end if;
  if not (me.id = q.member_id or me.role in ('owner', 'hr')) then raise exception 'not_allowed'; end if;
  select * into o from public.leave_orgs where id = q.org_id;
  v_today := (now() at time zone coalesce(o.timezone, 'UTC'))::date;
  if q.status <> 'approved' then raise exception 'not_approved'; end if;
  if q.from_date < v_today then raise exception 'move_past'; end if;
  if exists (select 1 from public.leave_requests x where x.moves_request = q.id and x.status = 'pending') then raise exception 'move_open'; end if;
  select * into t from public.leave_members where id = q.member_id and status <> 'removed';
  if t.id is null then raise exception 'not_found'; end if;
  if not t.on_schedule or t.role = 'view' then raise exception 'not_allowed'; end if;
  v_halves := public.leave_request_check(q.org_id, t.id, p_from, p_fp, p_to, p_tp, null, t.id = me.id, v_mp, q.id);
  if p_to - p_from < 2 then v_mp := 'full'; end if;
  v_mode := case when public.leave_feature_on(q.org_id, 'self_approve') then o.approval_mode else 'approvers' end;
  if t.id <> me.id
     or (coalesce(p_approve_now, false) and (t.role = 'owner' or (t.access <> 'link' and v_mode = 'mixed' and t.approves_own)))
     or (t.access <> 'link' and v_mode = 'self') then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, mid_part, days, status, note, entered_by, decided_by, decided_at, moves_request)
  values (q.org_id, t.id, p_from, p_fp, p_to, p_tp, v_mp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end, q.id)
  returning id into v_id;
  if v_status = 'approved' then
    perform public.leave_move_release(v_id);
    perform public.leave_apply_request(v_id);
  end if;
  return v_id;
end $$;

create or replace function public.leave_move_request(p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mid text default 'full', p_approve_now boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_me uuid;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select org_id into v_org from public.leave_requests where id = p_request;
  if v_org is null then raise exception 'not_found'; end if;
  select id into v_me from public.leave_members where org_id = v_org and user_id = auth.uid() and status = 'joined';
  if v_me is null then raise exception 'not_allowed'; end if;
  return public.leave_move_core(p_request, v_me, p_from, p_fp, p_to, p_tp, p_note, p_mid, p_approve_now);
end $$;

-- A link person moves their own approved request (the core refuses anyone else's: a link person is never owner or HR). Never approved right away.
create or replace function public.leave_link_move(p_member uuid, p_request uuid, p_from date, p_fp text, p_to date, p_tp text, p_note text default null, p_mid text default 'full')
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.leave_members where id = p_member and access = 'link' and status = 'joined') then raise exception 'not_allowed'; end if;
  return public.leave_move_core(p_request, p_member, p_from, p_fp, p_to, p_tp, p_note, p_mid, false);
end $$;

-- ---------------------------------------------------------------- who may call what (as migration 19 / 20)
revoke all on function public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean, text, uuid), public.leave_move_release(uuid),
  public.leave_move_core(uuid, uuid, date, text, date, text, text, text, boolean), public.leave_link_move(uuid, uuid, date, text, date, text, text, text) from public, anon, authenticated;
grant execute on function public.leave_request_check(uuid, uuid, date, text, date, text, uuid, boolean, text, uuid), public.leave_move_release(uuid),
  public.leave_move_core(uuid, uuid, date, text, date, text, text, text, boolean), public.leave_link_move(uuid, uuid, date, text, date, text, text, text) to service_role;
revoke all on function public.leave_move_request(uuid, date, text, date, text, text, text, boolean) from public, anon;
grant execute on function public.leave_move_request(uuid, date, text, date, text, text, text, boolean) to authenticated;

notify pgrst, 'reload schema';
