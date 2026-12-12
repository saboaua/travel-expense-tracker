-- Repeating visits: a pool every Tuesday, an AC clean every 3 months. The visits are made as normal jobs a few weeks ahead, so they show on the schedule and can be changed one by one.
-- Business Pro feature 'routes'. Needs migration_jobs_1 to 8. Safe to run twice.
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools', 'jobs_unlimited', 'invoicing', 'booking', 'routes'));

create or replace function public.leave_features(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'export', public.leave_feature_on(p_org, 'export'), 'ai_scans', public.leave_feature_on(p_org, 'ai_scans'), 'self_approve', public.leave_feature_on(p_org, 'self_approve'),
    'audit_full', public.leave_feature_on(p_org, 'audit_full'), 'schedule_tools', public.leave_feature_on(p_org, 'schedule_tools'), 'jobs_unlimited', public.leave_feature_on(p_org, 'jobs_unlimited'),
    'invoicing', public.leave_feature_on(p_org, 'invoicing'), 'booking', public.leave_feature_on(p_org, 'booking'), 'routes', public.leave_feature_on(p_org, 'routes'), '_places', public.leave_places_limit(p_org));
end $$;
revoke all on function public.leave_features(uuid) from public, anon;
grant execute on function public.leave_features(uuid) to authenticated;

create table if not exists public.job_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  client_id uuid not null references public.job_clients(id) on delete cascade,
  asset_id uuid references public.job_assets(id) on delete set null,
  kind text not null check (char_length(kind) between 1 and 40),
  every_weeks int not null default 1 check (every_weeks in (1, 2, 3, 4, 6, 8, 13)),
  start_date date not null,
  end_date date,
  start_time time not null,
  end_time time not null,
  assigned_member_id uuid references public.leave_members(id) on delete set null,
  address text check (address is null or char_length(address) <= 200),
  notes text check (notes is null or char_length(notes) <= 500),
  active boolean not null default true,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  check (end_date is null or end_date >= start_date)
);
create index if not exists job_plans_org_idx on public.job_plans (org_id, active);
alter table public.job_plans enable row level security;
drop policy if exists "job_plans read" on public.job_plans;
create policy "job_plans read" on public.job_plans for select to authenticated using (public.jobs_can_edit(org_id));
-- no insert, update or delete policy: plans change only through the functions below

alter table public.jobs add column if not exists plan_id uuid references public.job_plans(id) on delete set null;
create unique index if not exists jobs_plan_day_idx on public.jobs (plan_id, job_date) where plan_id is not null;

-- Makes the visits of every active plan for the next p_days days (default 8 weeks). Safe to call again and again: a day that already has its visit is skipped.
create or replace function public.jobs_plan_fill(p_org uuid, p_days int default 56) returns int language plpgsql security definer set search_path = public as $$
declare n int; v_today date;
begin
  if not public.jobs_can_edit(p_org) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'routes') then return 0; end if;
  select (now() at time zone o.timezone)::date into v_today from public.leave_orgs o where o.id = p_org;
  with made as (
    insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time, assigned_member_id, address, notes, status, asset_id, plan_id)
    select p.org_id, p.client_id, p.kind, d::date, p.start_time, p.end_time, p.assigned_member_id, p.address, p.notes, 'scheduled', p.asset_id, p.id
    from public.job_plans p
    join public.job_clients c on c.id = p.client_id and not c.archived
    cross join lateral generate_series(greatest(p.start_date, v_today), v_today + least(greatest(coalesce(p_days, 56), 1), 120), interval '1 day') d
    where p.org_id = p_org and p.active and (d::date - p.start_date) % (p.every_weeks * 7) = 0 and (p.end_date is null or d::date <= p.end_date)
    on conflict (plan_id, job_date) where plan_id is not null do nothing
    returning 1)
  select count(*) into n from made;
  return n;
end $$;

-- Creates or changes a repeating visit (Business Pro). Changing one remakes its upcoming visits that nobody has started.
create or replace function public.jobs_plan_save(
  p_org uuid, p_id uuid, p_client uuid, p_asset uuid, p_kind text, p_every_weeks int, p_start_date date, p_end_date date,
  p_start time, p_end time, p_member uuid, p_address text, p_notes text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_today date;
begin
  if not public.jobs_can_edit(p_org) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'routes') then raise exception 'plan_feature'; end if;
  if not exists (select 1 from public.job_clients c where c.id = p_client and c.org_id = p_org) then raise exception 'not_allowed'; end if;
  if p_asset is not null and not exists (select 1 from public.job_assets a where a.id = p_asset and a.org_id = p_org and a.client_id = p_client) then raise exception 'not_allowed'; end if;
  if p_member is not null and not exists (select 1 from public.leave_members m where m.id = p_member and m.org_id = p_org and m.status <> 'removed') then raise exception 'not_allowed'; end if;
  select (now() at time zone o.timezone)::date into v_today from public.leave_orgs o where o.id = p_org;
  if v_id is null then
    insert into public.job_plans (org_id, client_id, asset_id, kind, every_weeks, start_date, end_date, start_time, end_time, assigned_member_id, address, notes)
    values (p_org, p_client, p_asset, btrim(p_kind), p_every_weeks, p_start_date, p_end_date, p_start, p_end, p_member, nullif(btrim(coalesce(p_address, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''))
    returning id into v_id;
  else
    if not exists (select 1 from public.job_plans where id = v_id and org_id = p_org) then raise exception 'not_allowed'; end if;
    update public.job_plans set client_id = p_client, asset_id = p_asset, kind = btrim(p_kind), every_weeks = p_every_weeks, start_date = p_start_date, end_date = p_end_date, start_time = p_start, end_time = p_end,
      assigned_member_id = p_member, address = nullif(btrim(coalesce(p_address, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), ''), active = true where id = v_id;
    delete from public.jobs where plan_id = v_id and job_date >= v_today and status = 'scheduled' and started_at is null;
  end if;
  perform public.jobs_plan_fill(p_org);
  return v_id;
end $$;

-- Stops a repeating visit and removes its upcoming visits that nobody has started. Visits already done stay. Open to managers whatever the plan, so a business can always stop one.
create or replace function public.jobs_plan_end(p_plan uuid) returns void language plpgsql security definer set search_path = public as $$
declare p public.job_plans; v_today date;
begin
  select * into p from public.job_plans where id = p_plan;
  if not found or not public.jobs_can_edit(p.org_id) then raise exception 'not_allowed'; end if;
  select (now() at time zone o.timezone)::date into v_today from public.leave_orgs o where o.id = p.org_id;
  update public.job_plans set active = false, end_date = least(coalesce(end_date, v_today), greatest(v_today, start_date)) where id = p_plan;
  delete from public.jobs where plan_id = p_plan and job_date >= v_today and status = 'scheduled' and started_at is null;
end $$;

revoke all on function public.jobs_plan_fill(uuid, int), public.jobs_plan_save(uuid, uuid, uuid, uuid, text, int, date, date, time, time, uuid, text, text), public.jobs_plan_end(uuid) from public, anon;
grant execute on function public.jobs_plan_fill(uuid, int), public.jobs_plan_save(uuid, uuid, uuid, uuid, text, int, date, date, time, time, uuid, text, text), public.jobs_plan_end(uuid) to authenticated;
