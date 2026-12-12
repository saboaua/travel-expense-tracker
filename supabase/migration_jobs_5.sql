-- Business Pro audit fixes. Needs migration_leave_5, migration_jobs_1 to 4. Safe to run twice.
--  1. The app admin owns a business that has every Business Pro feature, as many places and as many businesses as needed (an admin can still switch one feature off for one business).
--  2. One answer for "what can this business use": leave_features(org). The app asks it instead of working it out by itself, so a screen can never disagree with the database
--     (before, a plan held on the owner's account counted in the database but the screen still showed "Business Pro" locks).
--  3. The materials list is part of invoicing: adding a material needs the Pro feature in the database too (changing or removing what exists stays open after a plan ends).

create or replace function public.leave_owner_is_admin(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leave_orgs o join public.profiles p on p.id = o.owner_id where o.id = p_org and p.role = 'admin')
$$;
revoke all on function public.leave_owner_is_admin(uuid) from public, anon;

create or replace function public.leave_feature_on(p_org uuid, p_feature text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select enabled from public.leave_org_features where org_id = p_org and feature = p_feature),
    coalesce((select p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) from public.leave_org_plans p where p.org_id = p_org), false)
      or exists (select 1 from public.leave_owner_plan_for(p_org) o where o.user_id is not null)
      or public.leave_owner_is_admin(p_org),
    false)
$$;

create or replace function public.leave_places_limit(p_org uuid) returns int language sql stable security definer set search_path = public as $$
  select greatest(
    coalesce((select case
      when p.plan = 'paid' and (p.ends_on is null or p.ends_on >= current_date) then coalesce(p.seat_limit, 1000)
      when p.source = 'admin' and p.seat_limit is not null and (p.ends_on is null or p.ends_on >= current_date) then p.seat_limit
      else (select free_places from public.leave_settings where id = 1)
    end from public.leave_org_plans p where p.org_id = p_org), (select free_places from public.leave_settings where id = 1)),
    coalesce((select coalesce(o.seats, 1000) from public.leave_owner_plan_for(p_org) o where o.user_id is not null), 0),
    case when public.leave_owner_is_admin(p_org) then 1000 else 0 end)
$$;

create or replace function public.leave_owner_cap(p_user uuid) returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.profiles where id = p_user and role = 'admin') then 1000
    else coalesce((select businesses from public.leave_owner_running(p_user) where user_id is not null), 1) end
$$;

-- What a business can use right now, for anyone in it
create or replace function public.leave_features(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'export', public.leave_feature_on(p_org, 'export'), 'ai_scans', public.leave_feature_on(p_org, 'ai_scans'), 'self_approve', public.leave_feature_on(p_org, 'self_approve'),
    'audit_full', public.leave_feature_on(p_org, 'audit_full'), 'schedule_tools', public.leave_feature_on(p_org, 'schedule_tools'), 'jobs_unlimited', public.leave_feature_on(p_org, 'jobs_unlimited'),
    'invoicing', public.leave_feature_on(p_org, 'invoicing'), 'booking', public.leave_feature_on(p_org, 'booking'), '_places', public.leave_places_limit(p_org));
end $$;
revoke all on function public.leave_features(uuid) from public, anon;
grant execute on function public.leave_features(uuid) to authenticated;

-- Materials: adding needs invoicing; reading, changing and removing stay with the managers
drop policy if exists "job_materials managers" on public.job_materials;
drop policy if exists "job_materials read" on public.job_materials;
drop policy if exists "job_materials add" on public.job_materials;
drop policy if exists "job_materials change" on public.job_materials;
drop policy if exists "job_materials remove" on public.job_materials;
create policy "job_materials read" on public.job_materials for select to authenticated using (public.jobs_can_edit(org_id));
create policy "job_materials add" on public.job_materials for insert to authenticated with check (public.jobs_can_edit(org_id) and public.leave_feature_on(org_id, 'invoicing'));
create policy "job_materials change" on public.job_materials for update to authenticated using (public.jobs_can_edit(org_id)) with check (public.jobs_can_edit(org_id));
create policy "job_materials remove" on public.job_materials for delete to authenticated using (public.jobs_can_edit(org_id));
