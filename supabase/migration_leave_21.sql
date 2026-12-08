-- Vacation and sick leave, part 21: a request from someone who may approve their own (HR in Mixed mode) waits in Approvals,
-- unless 'Approve right away' is ticked, the same as for the owner. Run in the Supabase SQL Editor after migration_leave_20.sql. Safe to run twice.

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
  -- Entered by HR for someone else: approved. 'Approve right away' ticked: approved for the owner, and for a person who may approve their own (mixed mode).
  -- Unticked, a request in mixed mode waits in Approvals like everyone else's. Self mode (no approvals at all) stays instant.
  if t.id <> me.id
     or (coalesce(p_approve_now, false) and (t.role = 'owner' or (t.access <> 'link' and v_mode = 'mixed' and t.approves_own)))
     or (t.access <> 'link' and v_mode = 'self') then v_status := 'approved'; end if;
  insert into public.leave_requests (org_id, member_id, from_date, from_part, to_date, to_part, mid_part, days, status, note, entered_by, decided_by, decided_at)
  values (p_org, t.id, p_from, p_fp, p_to, p_tp, v_mp, v_halves / 2.0, v_status, nullif(left(btrim(coalesce(p_note, '')), 300), ''),
    case when t.id <> me.id then me.id end, case when v_status = 'approved' then me.id end, case when v_status = 'approved' then now() end)
  returning id into v_id;
  if v_status = 'approved' then perform public.leave_apply_request(v_id); end if;
  return v_id;
end $$;

notify pgrst, 'reload schema';
