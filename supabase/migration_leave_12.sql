-- A person the business lets approve their own requests (Mixed and ticked on their profile, or everyone) can answer their own waiting requests.
-- Run in the Supabase SQL Editor. Safe to run more than once.
create or replace function public.leave_decides_for(p_org uuid, p_member uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.leave_members me, public.leave_members t
    where me.org_id = p_org and me.user_id = auth.uid() and me.status = 'joined' and t.id = p_member and t.org_id = p_org
      and (me.role = 'owner'
        or (me.role <> 'view' and (me.role = 'approver' or me.can_approve) and me.id <> t.id and (t.approver_id is null or t.approver_id = me.id))
        or (me.id = t.id and me.role <> 'view' and public.leave_feature_on(p_org, 'self_approve')
            and exists (select 1 from public.leave_orgs o where o.id = p_org and (o.approval_mode = 'self' or (o.approval_mode = 'mixed' and me.approves_own))))))
$$;
