-- Job start times: the field person taps Start when they arrive, and the job keeps when it started and when it was finished.
-- Needs migration_jobs_1 to 5. Safe to run twice. Nothing changes for jobs that already exist (their start time stays empty).
alter table public.jobs add column if not exists started_at timestamptz;

create or replace function public.jobs_start(p_job uuid) returns timestamptz language plpgsql security definer set search_path = public as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  if j.status <> 'scheduled' then raise exception 'job_not_open'; end if;
  update public.jobs set started_at = coalesce(started_at, now()) where id = p_job returning started_at into j.started_at;
  return j.started_at;
end $$;
revoke all on function public.jobs_start(uuid) from public, anon;
grant execute on function public.jobs_start(uuid) to authenticated;

-- jobs_list gains started_at and done_at (a function's result shape cannot change in place)
drop function if exists public.jobs_list(uuid, date, date);
create function public.jobs_list(p_org uuid, p_from date, p_to date)
returns table (id uuid, client_id uuid, client_name text, client_phone text, client_email text, client_address text, kind text, job_date date, start_time time, end_time time, address text, notes text, status text, member_id uuid, who text, source text, request_token text, started_at timestamptz, done_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  if p_to - p_from > 400 then raise exception 'bad_dates'; end if;
  return query
    select j.id, j.client_id, c.name, c.phone, c.email, c.address, j.kind, j.job_date, j.start_time, j.end_time, j.address, j.notes, j.status, j.assigned_member_id,
           case when m.id is null then null else public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email) end,
           j.source, case when public.jobs_can_edit(p_org) then j.request_token else null end, j.started_at, j.done_at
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
