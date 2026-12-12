-- What you service for a client: a pool, an AC unit, a septic tank, a home. Kept on the client with its details and how to get in (gate code, pets), and linked to jobs.
-- Needs migration_jobs_1 to 7. Safe to run twice. Free for every business: it is part of the client record.
create table if not exists public.job_assets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  client_id uuid not null references public.job_clients(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 80),
  specs jsonb not null default '{}'::jsonb check (jsonb_typeof(specs) = 'object' and char_length(specs::text) <= 4000),
  access text check (access is null or char_length(access) <= 500),
  address text check (address is null or char_length(address) <= 200),
  archived boolean not null default false,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists job_assets_client_idx on public.job_assets (client_id, archived);
create index if not exists job_assets_org_idx on public.job_assets (org_id);
alter table public.job_assets enable row level security;
drop policy if exists "job_assets read" on public.job_assets;
create policy "job_assets read" on public.job_assets for select to authenticated using (public.jobs_can_edit(org_id));
drop policy if exists "job_assets insert" on public.job_assets;
create policy "job_assets insert" on public.job_assets for insert to authenticated with check (public.jobs_can_edit(org_id));
drop policy if exists "job_assets update" on public.job_assets;
create policy "job_assets update" on public.job_assets for update to authenticated using (public.jobs_can_edit(org_id)) with check (public.jobs_can_edit(org_id));
drop policy if exists "job_assets delete" on public.job_assets;
create policy "job_assets delete" on public.job_assets for delete to authenticated using (public.jobs_can_edit(org_id));

-- an asset belongs to a client of the same business, and a client has a sensible number of them
create or replace function public.job_assets_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.job_clients c where c.id = new.client_id and c.org_id = new.org_id) then raise exception 'not_allowed'; end if;
  if tg_op = 'INSERT' and (select count(*) from public.job_assets a where a.client_id = new.client_id) >= 30 then raise exception 'too_many_assets'; end if;
  return new;
end $$;
drop trigger if exists job_assets_check on public.job_assets;
create trigger job_assets_check before insert or update of client_id, org_id on public.job_assets for each row execute function public.job_assets_check();

-- a job can be about one of the client's assets
alter table public.jobs add column if not exists asset_id uuid references public.job_assets(id) on delete set null;
create or replace function public.jobs_asset_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.asset_id is not null and not exists (select 1 from public.job_assets a where a.id = new.asset_id and a.org_id = new.org_id and a.client_id = new.client_id) then raise exception 'not_allowed'; end if;
  return new;
end $$;
drop trigger if exists jobs_asset_check on public.jobs;
create trigger jobs_asset_check before insert or update of asset_id, client_id on public.jobs for each row execute function public.jobs_asset_check();

-- What the person on the job needs to know about the thing they are servicing: managers and the person the job is given to
create or replace function public.jobs_asset_of(p_job uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare j public.jobs; a public.job_assets;
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  if j.asset_id is null then return null; end if;
  select * into a from public.job_assets where id = j.asset_id;
  if not found then return null; end if;
  return jsonb_build_object('label', a.label, 'specs', a.specs, 'access', a.access, 'address', a.address);
end $$;
revoke all on function public.jobs_asset_of(uuid) from public, anon;
grant execute on function public.jobs_asset_of(uuid) to authenticated;
revoke all on function public.job_assets_check(), public.jobs_asset_check() from public, anon, authenticated;

-- jobs_list gains asset_id (a function's result shape cannot change in place)
drop function if exists public.jobs_list(uuid, date, date);
create function public.jobs_list(p_org uuid, p_from date, p_to date)
returns table (id uuid, client_id uuid, client_name text, client_phone text, client_email text, client_address text, kind text, job_date date, start_time time, end_time time, address text, notes text, status text, member_id uuid, who text, source text, request_token text, started_at timestamptz, done_at timestamptz, asset_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  if p_to - p_from > 400 then raise exception 'bad_dates'; end if;
  return query
    select j.id, j.client_id, c.name, c.phone, c.email, c.address, j.kind, j.job_date, j.start_time, j.end_time, j.address, j.notes, j.status, j.assigned_member_id,
           case when m.id is null then null else public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email) end,
           j.source, case when public.jobs_can_edit(p_org) then j.request_token else null end, j.started_at, j.done_at, j.asset_id
    from public.jobs j
    join public.job_clients c on c.id = j.client_id
    left join public.leave_members m on m.id = j.assigned_member_id
    left join public.profiles p on p.id = m.user_id
    where j.org_id = p_org and j.job_date between p_from and p_to
      and (public.jobs_can_edit(p_org) or j.assigned_member_id = public.jobs_my_member(p_org))
    order by j.job_date, j.start_time;
end $$;
revoke all on function public.jobs_list(uuid, date, date) from public, anon;
grant execute on function public.jobs_list(uuid, date, date) to authenticated;
