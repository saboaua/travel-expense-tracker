-- Jobs for a business: clients, and the jobs done for them (installs, repairs, services, cleaning, pool stops...), each with a day, a time and who does it.
-- Owner, HR and Approver (the managers) keep the clients and the jobs. An employee reads only the jobs given to them, and the client details those jobs need.
-- The free plan holds 10 clients; Business Pro ('jobs_unlimited') has no limit.

-- 1. A new plan feature key
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools', 'jobs_unlimited'));

-- 2. The kind of work the business does. It picks the job types the owner sees (AC, plumbing, pool...). Only the owner sets it.
alter table public.leave_orgs add column if not exists trade text;
alter table public.leave_orgs drop constraint if exists leave_orgs_trade_check;
alter table public.leave_orgs add constraint leave_orgs_trade_check
  check (trade is null or trade in ('ac', 'plumbing', 'pool', 'cleaning', 'painting', 'handyman', 'septic', 'garden', 'other'));

create or replace function public.jobs_set_trade(p_org uuid, p_trade text) returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.leave_role(p_org), '') <> 'owner' then raise exception 'not_allowed'; end if;
  update public.leave_orgs set trade = p_trade where id = p_org;
end $$;

-- 3. Who may manage jobs, and which member row is yours in a business
create or replace function public.jobs_can_edit(p_org uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.leave_role(p_org) in ('owner', 'hr', 'approver'), false)
$$;
create or replace function public.jobs_my_member(p_org uuid) returns uuid language sql stable security definer set search_path = public as $$
  select id from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined' limit 1
$$;

-- 4. Clients
create table if not exists public.job_clients (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 160),
  address text check (address is null or char_length(address) <= 200),
  notes text check (notes is null or char_length(notes) <= 500),
  archived boolean not null default false,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists job_clients_org_idx on public.job_clients (org_id, archived, name);
alter table public.job_clients enable row level security;

-- 5. Jobs
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  client_id uuid not null references public.job_clients(id) on delete restrict,
  kind text not null check (char_length(kind) between 1 and 40),
  job_date date not null,
  start_time time not null,
  end_time time not null,
  assigned_member_id uuid references public.leave_members(id) on delete set null,
  address text check (address is null or char_length(address) <= 200),
  notes text check (notes is null or char_length(notes) <= 500),
  status text not null default 'scheduled' check (status in ('requested', 'scheduled', 'done', 'cancelled')),
  -- what the person in the field filled in (by field id), their free comments, and when it was finished
  answers jsonb not null default '{}'::jsonb,
  work_notes text check (work_notes is null or char_length(work_notes) <= 4000),
  done_at timestamptz,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index if not exists jobs_org_day_idx on public.jobs (org_id, job_date);
create index if not exists jobs_member_idx on public.jobs (assigned_member_id, job_date);
create index if not exists jobs_client_idx on public.jobs (client_id);
alter table public.jobs enable row level security;

-- The client and the person of a job must belong to the same business
create or replace function public.jobs_client_ok(p_org uuid, p_client uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.job_clients where id = p_client and org_id = p_org)
$$;

drop policy if exists "job_clients read" on public.job_clients;
create policy "job_clients read" on public.job_clients for select to authenticated
  using (public.jobs_can_edit(org_id) or exists (select 1 from public.jobs j where j.client_id = job_clients.id and j.assigned_member_id = public.jobs_my_member(job_clients.org_id)));
drop policy if exists "job_clients insert" on public.job_clients;
create policy "job_clients insert" on public.job_clients for insert to authenticated with check (public.jobs_can_edit(org_id));
drop policy if exists "job_clients update" on public.job_clients;
create policy "job_clients update" on public.job_clients for update to authenticated using (public.jobs_can_edit(org_id)) with check (public.jobs_can_edit(org_id));
drop policy if exists "job_clients delete" on public.job_clients;
create policy "job_clients delete" on public.job_clients for delete to authenticated using (public.jobs_can_edit(org_id));

drop policy if exists "jobs read" on public.jobs;
create policy "jobs read" on public.jobs for select to authenticated
  using (public.jobs_can_edit(org_id) or assigned_member_id = public.jobs_my_member(org_id));
drop policy if exists "jobs insert" on public.jobs;
create policy "jobs insert" on public.jobs for insert to authenticated
  with check (public.jobs_can_edit(org_id) and public.jobs_client_ok(org_id, client_id) and (assigned_member_id is null or public.schedule_member_ok(org_id, assigned_member_id)));
drop policy if exists "jobs update" on public.jobs;
create policy "jobs update" on public.jobs for update to authenticated
  using (public.jobs_can_edit(org_id))
  with check (public.jobs_can_edit(org_id) and public.jobs_client_ok(org_id, client_id) and (assigned_member_id is null or public.schedule_member_ok(org_id, assigned_member_id)));
drop policy if exists "jobs delete" on public.jobs;
create policy "jobs delete" on public.jobs for delete to authenticated using (public.jobs_can_edit(org_id));

-- 5b. The fields the person in the field fills in when they finish a job. The owner makes them, for one job type or for all (kind is null).
create table if not exists public.job_fields (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  kind text check (kind is null or char_length(kind) between 1 and 40),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  field_type text not null default 'text' check (field_type in ('text', 'number', 'yesno', 'choice', 'photo')),
  options text[] not null default '{}',
  required boolean not null default false,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists job_fields_org_idx on public.job_fields (org_id, kind, sort);
alter table public.job_fields enable row level security;
drop policy if exists "job_fields read" on public.job_fields;
create policy "job_fields read" on public.job_fields for select to authenticated using (public.leave_is_member(org_id));
drop policy if exists "job_fields write" on public.job_fields;
create policy "job_fields write" on public.job_fields for all to authenticated using (public.jobs_can_edit(org_id)) with check (public.jobs_can_edit(org_id));

-- Finish a job: the person it is given to (or a manager) saves the answers and their comments, and the job is done.
create or replace function public.jobs_finish(p_job uuid, p_answers jsonb, p_notes text) returns void language plpgsql security definer set search_path = public as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  if j.status = 'cancelled' then raise exception 'job_cancelled'; end if;
  update public.jobs set answers = coalesce(p_answers, '{}'::jsonb), work_notes = nullif(btrim(coalesce(p_notes, '')), ''), status = 'done', done_at = coalesce(done_at, now()) where id = p_job;
end $$;

-- 6. The free plan holds 10 clients. Archived clients do not count. Business Pro ('jobs_unlimited') has no limit.
create or replace function public.jobs_free_clients() returns int language sql immutable as $$ select 10 $$;
create or replace function public.job_clients_cap() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.archived then return new; end if;
  if tg_op = 'UPDATE' and not old.archived then return new; end if;
  if not public.leave_feature_on(new.org_id, 'jobs_unlimited')
     and (select count(*) from public.job_clients where org_id = new.org_id and not archived and id <> new.id) >= public.jobs_free_clients() then
    raise exception 'client_limit';
  end if;
  return new;
end $$;
drop trigger if exists job_clients_cap on public.job_clients;
create trigger job_clients_cap before insert or update of archived on public.job_clients for each row execute function public.job_clients_cap();

-- 7. The jobs of a stretch of days, with the client and who does each. Managers get every job; anyone else only the jobs given to them.
create or replace function public.jobs_list(p_org uuid, p_from date, p_to date)
returns table (id uuid, client_id uuid, client_name text, client_phone text, client_email text, client_address text, kind text, job_date date, start_time time, end_time time, address text, notes text, status text, member_id uuid, who text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  if p_to - p_from > 400 then raise exception 'bad_dates'; end if;
  return query
    select j.id, j.client_id, c.name, c.phone, c.email, c.address, j.kind, j.job_date, j.start_time, j.end_time, j.address, j.notes, j.status, j.assigned_member_id,
           case when m.id is null then null else public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email) end
    from public.jobs j
    join public.job_clients c on c.id = j.client_id
    left join public.leave_members m on m.id = j.assigned_member_id
    left join public.profiles p on p.id = m.user_id
    where j.org_id = p_org and j.job_date between p_from and p_to
      and (public.jobs_can_edit(p_org) or j.assigned_member_id = public.jobs_my_member(p_org))
    order by j.job_date, j.start_time;
end $$;

revoke all on function public.jobs_list(uuid, date, date), public.jobs_set_trade(uuid, text), public.jobs_finish(uuid, jsonb, text) from public, anon;
grant execute on function public.jobs_list(uuid, date, date), public.jobs_set_trade(uuid, text), public.jobs_finish(uuid, jsonb, text) to authenticated;
