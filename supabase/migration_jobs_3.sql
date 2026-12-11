-- The client booking link: a public page where a client picks a type of request and a free time, and sends a request. The owner (or a manager) confirms it.
-- The client gets a private tracking link for their request. Setting up the link is Business Pro ('booking').
-- Needs migration_jobs_1.sql and migration_jobs_2.sql. The public functions below are called only by the app's server (service role), never from the browser.

-- 1. A new plan feature key
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools', 'jobs_unlimited', 'invoicing', 'booking'));

-- 2. Where a job came from, and the private tracking code of a job that was requested from the link
alter table public.jobs add column if not exists source text not null default 'owner';
alter table public.jobs drop constraint if exists jobs_source_check;
alter table public.jobs add constraint jobs_source_check check (source in ('owner', 'link'));
alter table public.jobs add column if not exists request_token text;
alter table public.jobs add column if not exists requested_at timestamptz;
create unique index if not exists jobs_request_token_idx on public.jobs (request_token) where request_token is not null;

-- jobs_list gains the two columns (a function's result shape cannot change in place)
drop function if exists public.jobs_list(uuid, date, date);
create function public.jobs_list(p_org uuid, p_from date, p_to date)
returns table (id uuid, client_id uuid, client_name text, client_phone text, client_email text, client_address text, kind text, job_date date, start_time time, end_time time, address text, notes text, status text, member_id uuid, who text, source text, request_token text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  if p_to - p_from > 400 then raise exception 'bad_dates'; end if;
  return query
    select j.id, j.client_id, c.name, c.phone, c.email, c.address, j.kind, j.job_date, j.start_time, j.end_time, j.address, j.notes, j.status, j.assigned_member_id,
           case when m.id is null then null else public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email) end,
           j.source, case when public.jobs_can_edit(p_org) then j.request_token else null end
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

-- 3. The booking link's settings: when the business takes jobs
create table if not exists public.job_booking (
  org_id uuid primary key references public.leave_orgs(id) on delete cascade,
  enabled boolean not null default false,
  slug text unique check (slug is null or slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  work_days int[] not null default '{1,2,3,4,5}' check (work_days <@ array[1,2,3,4,5,6,7] and cardinality(work_days) > 0),
  open_time time not null default '08:00',
  close_time time not null default '16:00',
  slot_minutes int not null default 120 check (slot_minutes between 30 and 480),
  capacity int not null default 1 check (capacity between 1 and 50),
  min_notice_days int not null default 1 check (min_notice_days between 0 and 30),
  horizon_days int not null default 60 check (horizon_days between 7 and 180),
  kinds text[] not null default '{}',
  intro text check (intro is null or char_length(intro) <= 300),
  updated_at timestamptz not null default now(),
  check (open_time < close_time)
);
alter table public.job_booking enable row level security;
drop policy if exists "job_booking read" on public.job_booking;
create policy "job_booking read" on public.job_booking for select to authenticated using (public.jobs_can_edit(org_id));

create or replace function public.booking_save(p_org uuid, p_enabled boolean, p_slug text, p_work_days int[], p_open time, p_close time, p_slot int, p_capacity int, p_notice int, p_horizon int, p_kinds text[], p_intro text)
returns void language plpgsql security definer set search_path = public as $$
declare v_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if not public.jobs_can_edit(p_org) then raise exception 'not_allowed'; end if;
  if p_enabled and not public.leave_feature_on(p_org, 'booking') then raise exception 'plan_feature'; end if;
  if v_slug <> '' and v_slug !~ '^[a-z0-9][a-z0-9-]{2,39}$' then raise exception 'bad_slug'; end if;
  if p_enabled and v_slug = '' then raise exception 'bad_slug'; end if;
  if p_open >= p_close then raise exception 'bad_hours'; end if;
  begin
    insert into public.job_booking (org_id, enabled, slug, work_days, open_time, close_time, slot_minutes, capacity, min_notice_days, horizon_days, kinds, intro)
      values (p_org, p_enabled, nullif(v_slug, ''), p_work_days, p_open, p_close, p_slot, p_capacity, p_notice, p_horizon, coalesce(p_kinds, '{}'), nullif(btrim(p_intro), ''))
      on conflict (org_id) do update set enabled = excluded.enabled, slug = excluded.slug, work_days = excluded.work_days, open_time = excluded.open_time, close_time = excluded.close_time,
        slot_minutes = excluded.slot_minutes, capacity = excluded.capacity, min_notice_days = excluded.min_notice_days, horizon_days = excluded.horizon_days, kinds = excluded.kinds, intro = excluded.intro, updated_at = now();
  exception when unique_violation then raise exception 'slug_taken';
  end;
end $$;

-- 4. What the public page needs. Everything below answers only for a link that is switched on, on a plan that includes it.
create or replace function public.booking_org(p_slug text) returns uuid language sql stable security definer set search_path = public as $$
  select b.org_id from public.job_booking b
  where b.slug = lower(btrim(p_slug)) and b.enabled and public.leave_feature_on(b.org_id, 'booking') and not coalesce(public.leave_org_locked(b.org_id), false)
$$;

create or replace function public.booking_info(p_slug text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.booking_org(p_slug); o public.leave_orgs; b public.job_booking;
begin
  if v_org is null then return null; end if;
  select * into o from public.leave_orgs where id = v_org;
  select * into b from public.job_booking where org_id = v_org;
  return jsonb_build_object('name', o.name, 'logo', o.logo, 'phone', o.contact_phone, 'email', o.contact_email, 'address', o.contact_address, 'trade', o.trade,
    'timezone', o.timezone, 'today', (now() at time zone o.timezone)::date, 'kinds', b.kinds, 'intro', b.intro, 'work_days', b.work_days,
    'slot_minutes', b.slot_minutes, 'min_notice_days', b.min_notice_days, 'horizon_days', b.horizon_days);
end $$;

-- Every start time in a stretch of days, and whether it can still be booked: a working day, far enough ahead and not too far, not a closed day, with room left
create or replace function public.booking_open_slots(p_org uuid, p_from date, p_to date)
returns table (slot_day date, slot_start time, slot_open boolean) language plpgsql stable security definer set search_path = public as $$
declare b public.job_booking; v_tz text; v_today date; v_now time;
begin
  select * into b from public.job_booking where org_id = p_org;
  select coalesce(timezone, 'America/Aruba') into v_tz from public.leave_orgs where id = p_org;
  v_today := (now() at time zone v_tz)::date; v_now := (now() at time zone v_tz)::time;
  return query
    select d::date, make_time(m / 60, m % 60, 0),
      (d::date >= v_today + b.min_notice_days and d::date <= v_today + b.horizon_days
        and extract(isodow from d)::int = any (b.work_days)
        and not exists (select 1 from public.leave_closed_days c where c.org_id = p_org and c.closed_date = d::date and c.part = 'full')
        and (d::date > v_today or make_time(m / 60, m % 60, 0) > v_now)
        and (select count(*) from public.jobs j where j.org_id = p_org and j.job_date = d::date and j.status in ('requested', 'scheduled')
              and (extract(epoch from j.start_time) / 60)::int < m + b.slot_minutes and (extract(epoch from j.end_time) / 60)::int > m) < b.capacity)
    from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d,
         generate_series((extract(epoch from b.open_time) / 60)::int, (extract(epoch from b.close_time) / 60)::int - b.slot_minutes, b.slot_minutes) m
    order by 1, 2;
end $$;

create or replace function public.booking_slots(p_slug text, p_from date, p_to date) returns table (slot_day date, slot_start time, slot_open boolean) language plpgsql stable security definer set search_path = public as $$
declare v_org uuid := public.booking_org(p_slug);
begin
  if v_org is null then raise exception 'not_found'; end if;
  if p_to < p_from or p_to - p_from > 62 then raise exception 'bad_dates'; end if;
  return query select * from public.booking_open_slots(v_org, p_from, p_to);
end $$;

-- A client's request. The client is matched by phone number, or added. The job waits as 'requested' until the owner confirms. Returns the client's tracking code.
create or replace function public.booking_request(p_slug text, p_name text, p_phone text, p_email text, p_address text, p_kind text, p_date date, p_time time, p_notes text)
returns text language plpgsql security definer set search_path = public as $$
declare v_org uuid := public.booking_org(p_slug); b public.job_booking; v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_client uuid; v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  if v_org is null then raise exception 'not_found'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120 or char_length(v_digits) < 6 or char_length(v_digits) > 20
     or coalesce(p_kind, '') !~ '^[a-z0-9_-]{1,40}$' or char_length(coalesce(p_notes, '')) > 500 or char_length(coalesce(p_address, '')) > 200 or char_length(coalesce(p_email, '')) > 160 then raise exception 'bad_input'; end if;
  select * into b from public.job_booking where org_id = v_org;
  if cardinality(b.kinds) > 0 and not p_kind = any (b.kinds) then raise exception 'bad_input'; end if;
  perform pg_advisory_xact_lock(hashtext(v_org::text));
  if not exists (select 1 from public.booking_open_slots(v_org, p_date, p_date) where slot_start = p_time and slot_open) then raise exception 'slot_taken'; end if;
  if (select count(*) from public.jobs where org_id = v_org and status = 'requested') >= 100 then raise exception 'busy'; end if;
  if (select count(*) from public.jobs j join public.job_clients c on c.id = j.client_id
        where j.org_id = v_org and j.source = 'link' and j.requested_at > now() - interval '1 hour' and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_digits) >= 3 then raise exception 'busy'; end if;
  select id into v_client from public.job_clients where org_id = v_org and not archived and regexp_replace(coalesce(phone, ''), '\D', '', 'g') = v_digits limit 1;
  if v_client is null then
    begin
      insert into public.job_clients (org_id, name, phone, email, address) values (v_org, btrim(p_name), btrim(p_phone), nullif(btrim(p_email), ''), nullif(btrim(p_address), '')) returning id into v_client;
    exception when others then
      if sqlerrm like '%client_limit%' then raise exception 'busy'; end if;
      raise;
    end;
  end if;
  insert into public.jobs (org_id, client_id, kind, job_date, start_time, end_time, address, notes, status, source, request_token, requested_at)
    values (v_org, v_client, p_kind, p_date, p_time, (p_time + make_interval(mins => b.slot_minutes))::time, nullif(btrim(p_address), ''), nullif(btrim(p_notes), ''), 'requested', 'link', v_token, now());
  return v_token;
end $$;

-- The client's tracking page: where the request stands. It shows the business and the visit, never who is sent.
create or replace function public.booking_status(p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare j public.jobs; o public.leave_orgs; c public.job_clients;
begin
  select * into j from public.jobs where request_token = p_token;
  if not found or p_token is null or char_length(p_token) < 20 then return null; end if;
  select * into o from public.leave_orgs where id = j.org_id;
  select * into c from public.job_clients where id = j.client_id;
  return jsonb_build_object('id', j.id, 'status', j.status, 'kind', j.kind, 'job_date', j.job_date, 'start_time', j.start_time, 'end_time', j.end_time, 'address', j.address, 'notes', j.notes,
    'client_name', c.name, 'business', jsonb_build_object('name', o.name, 'logo', o.logo, 'phone', o.contact_phone, 'email', o.contact_email, 'address', o.contact_address, 'trade', o.trade, 'timezone', o.timezone),
    'today', (now() at time zone o.timezone)::date);
end $$;

-- The client takes the request back. Only a waiting or confirmed visit, and not on the day itself.
create or replace function public.booking_cancel(p_token text) returns void language plpgsql security definer set search_path = public as $$
declare j public.jobs; v_today date;
begin
  select * into j from public.jobs where request_token = p_token;
  if not found or p_token is null or char_length(p_token) < 20 then raise exception 'not_found'; end if;
  select (now() at time zone timezone)::date into v_today from public.leave_orgs where id = j.org_id;
  if j.status not in ('requested', 'scheduled') or j.job_date <= v_today then raise exception 'not_allowed'; end if;
  update public.jobs set status = 'cancelled' where id = j.id;
end $$;

-- These are for the app's server only
revoke all on function public.booking_org(text), public.booking_info(text), public.booking_open_slots(uuid, date, date), public.booking_slots(text, date, date),
  public.booking_request(text, text, text, text, text, text, date, time, text), public.booking_status(text), public.booking_cancel(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.booking_info(text), public.booking_slots(text, date, date), public.booking_request(text, text, text, text, text, text, date, time, text), public.booking_status(text), public.booking_cancel(text) to service_role;
  end if;
end $$;

revoke all on function public.booking_save(uuid, boolean, text, int[], time, time, int, int, int, int, text[], text) from public, anon;
grant execute on function public.booking_save(uuid, boolean, text, int[], time, time, int, int, int, int, text[], text) to authenticated;
