-- Work schedule for a business: who works when, and where (office, remote or a job site).
-- Owner, HR and Approver (the managers) create, change and delete shifts. Everyone else in the business reads the published ones, and only those.
-- Copying a week is a paid feature ('schedule_tools'); everything else is free.

-- 1. A new plan feature key
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools'));

-- 2. Shifts
create table if not exists public.schedule_shifts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  member_id uuid not null references public.leave_members(id) on delete cascade,
  shift_date date not null,
  start_time time not null,
  end_time time not null,
  kind text not null default 'office' check (kind in ('office', 'remote', 'site')),
  place text check (place is null or char_length(place) <= 120),
  address text check (address is null or char_length(address) <= 200),
  notes text check (notes is null or char_length(notes) <= 500),
  published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (start_time <> end_time)
);
create index if not exists schedule_shifts_org_day_idx on public.schedule_shifts (org_id, shift_date);
create index if not exists schedule_shifts_member_idx on public.schedule_shifts (member_id, shift_date);
alter table public.schedule_shifts enable row level security;

-- 3. Who may edit: owner, HR and Approver (a custom role keeps its built-in role in this column)
create or replace function public.schedule_can_edit(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.leave_role(p_org) in ('owner', 'hr', 'approver'), false)
$$;

-- A shift's person must belong to the same business
create or replace function public.schedule_member_ok(p_org uuid, p_member uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.leave_members where id = p_member and org_id = p_org and status <> 'removed')
$$;

drop policy if exists "schedule read" on public.schedule_shifts;
create policy "schedule read" on public.schedule_shifts for select to authenticated
  using (public.schedule_can_edit(org_id) or (published and public.leave_is_member(org_id)));
drop policy if exists "schedule insert" on public.schedule_shifts;
create policy "schedule insert" on public.schedule_shifts for insert to authenticated
  with check (public.schedule_can_edit(org_id) and public.schedule_member_ok(org_id, member_id));
drop policy if exists "schedule update" on public.schedule_shifts;
create policy "schedule update" on public.schedule_shifts for update to authenticated
  using (public.schedule_can_edit(org_id)) with check (public.schedule_can_edit(org_id) and public.schedule_member_ok(org_id, member_id));
drop policy if exists "schedule delete" on public.schedule_shifts;
create policy "schedule delete" on public.schedule_shifts for delete to authenticated
  using (public.schedule_can_edit(org_id));

-- 4. Publish or unpublish a stretch of days in one go
create or replace function public.schedule_publish(p_org uuid, p_from date, p_to date, p_publish boolean) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.schedule_can_edit(p_org) then raise exception 'not_allowed'; end if;
  update public.schedule_shifts set published = p_publish where org_id = p_org and shift_date between p_from and p_to and published <> p_publish;
  get diagnostics n = row_count;
  return n;
end $$;

-- 5. Copy one week to another (paid: Schedule tools). Copies are drafts; a copied shift that lands on a day the person is off is flagged on screen.
create or replace function public.schedule_copy_week(p_org uuid, p_from date, p_to date) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.schedule_can_edit(p_org) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'schedule_tools') then raise exception 'plan_feature'; end if;
  if p_from = p_to then raise exception 'same_week'; end if;
  insert into public.schedule_shifts (org_id, member_id, shift_date, start_time, end_time, kind, place, address, notes, published, created_by)
    select org_id, member_id, shift_date + (p_to - p_from), start_time, end_time, kind, place, address, notes, false, auth.uid()
    from public.schedule_shifts s
    where s.org_id = p_org and s.shift_date between p_from and p_from + 6
      and public.schedule_member_ok(p_org, s.member_id)
      and not exists (select 1 from public.schedule_shifts x where x.member_id = s.member_id and x.shift_date = s.shift_date + (p_to - p_from) and x.start_time = s.start_time and x.end_time = s.end_time);
  get diagnostics n = row_count;
  return n;
end $$;

-- 6. Names for the schedule. Employees can only read their own member row, so the names of colleagues come through these two functions,
--    which hand out a display name and nothing else (the profile name, then the name HR typed, then the start of the email).
create or replace function public.schedule_name(p_first text, p_last text, p_hr_first text, p_hr_last text, p_email text) returns text language sql immutable as $$
  select coalesce(
    nullif(btrim(concat_ws(' ', nullif(btrim(coalesce(p_first, '')), ''), nullif(btrim(coalesce(p_last, '')), ''))), ''),
    nullif(btrim(concat_ws(' ', nullif(btrim(coalesce(p_hr_first, '')), ''), nullif(btrim(coalesce(p_hr_last, '')), ''))), ''),
    split_part(p_email, '@', 1))
$$;

-- The week's shifts with the name of who works each. Managers see drafts too; everyone else only what is published.
create or replace function public.schedule_week(p_org uuid, p_from date, p_to date)
returns table (id uuid, member_id uuid, who text, shift_date date, start_time time, end_time time, kind text, place text, address text, notes text, published boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  if p_to - p_from > 62 then raise exception 'bad_dates'; end if;
  return query
    select s.id, s.member_id, public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email), s.shift_date, s.start_time, s.end_time, s.kind, s.place, s.address, s.notes, s.published
    from public.schedule_shifts s
    join public.leave_members m on m.id = s.member_id
    left join public.profiles p on p.id = m.user_id
    where s.org_id = p_org and s.shift_date between p_from and p_to and m.status <> 'removed'
      and (s.published or public.schedule_can_edit(p_org))
    order by s.shift_date, s.start_time;
end $$;

-- Who can be put on the schedule (managers only): people on the schedule who are not View only.
create or replace function public.schedule_people(p_org uuid)
returns table (member_id uuid, who text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.schedule_can_edit(p_org) then raise exception 'not_allowed'; end if;
  return query
    select m.id, public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email)
    from public.leave_members m left join public.profiles p on p.id = m.user_id
    where m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view'
    order by 2;
end $$;

revoke all on function public.schedule_week(uuid, date, date), public.schedule_people(uuid), public.schedule_publish(uuid, date, date, boolean), public.schedule_copy_week(uuid, date, date) from public, anon;
grant execute on function public.schedule_week(uuid, date, date), public.schedule_people(uuid), public.schedule_publish(uuid, date, date, boolean), public.schedule_copy_week(uuid, date, date) to authenticated;
