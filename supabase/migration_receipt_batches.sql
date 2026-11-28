-- Community receipts: people upload receipts they already have, the server reads them in a scheduled batch (every few days, overnight),
-- an admin reviews the prices, and approved prices go to the community. Photos are deleted on approve or reject, and after 14 days at most.
-- Run once in the Supabase SQL Editor (safe to run more than once). Needs migration_admin_confirmed.sql (import_prices) first.
--
--  * receipt_batch_settings: one row the admin changes on the Batch reading page (every N days, pause, caps, how long photos are kept).
--  * receipt_runs: one row per batch reading, for the history and for the lock that keeps two readers from working at once.
--  * receipt_uploads: one row per uploaded receipt (who, status, the prices read). The photo itself is in the private bucket
--    community-receipts under <user id>/. Only the person who uploaded can see their own rows; everything else is the server.
--  * add_receipt_upload / remove_my_receipt_upload / my_receipt_limits: what the app calls for uploading.
--  * start_receipt_run, lock_receipt_run, claim_next_receipt: only for the server (service role), used by the batch worker.

create table if not exists public.receipt_batch_settings (
  id integer primary key default 1 check (id = 1),
  interval_days integer not null default 3 check (interval_days between 1 and 14),
  paused boolean not null default false,
  run_requested boolean not null default false,
  per_batch integer not null default 30 check (per_batch between 1 and 100),
  per_day integer not null default 30 check (per_day between 1 and 500),
  keep_days integer not null default 14 check (keep_days between 3 and 60),
  last_run_at timestamptz
);
insert into public.receipt_batch_settings (id) values (1) on conflict (id) do nothing;
alter table public.receipt_batch_settings enable row level security;
revoke all on table public.receipt_batch_settings from anon, authenticated;

create table if not exists public.receipt_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  trigger text not null default 'schedule' check (trigger in ('schedule', 'manual')),
  total integer not null default 0,
  read integer not null default 0,
  failed integer not null default 0,
  prices integer not null default 0,
  lock_until timestamptz
);
alter table public.receipt_runs enable row level security;
revoke all on table public.receipt_runs from anon, authenticated;

create table if not exists public.receipt_uploads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  path text,
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'uploaded' check (status in ('uploaded', 'reading', 'ready', 'failed', 'approved', 'rejected', 'expired')),
  attempts integer not null default 0,
  next_try_at timestamptz,
  store text,
  currency text,
  country text,
  rows jsonb,
  price_count integer not null default 0,
  error text,
  run_id uuid references public.receipt_runs(id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null
);
create index if not exists receipt_uploads_status_idx on public.receipt_uploads (status, created_at);
create index if not exists receipt_uploads_user_idx on public.receipt_uploads (user_id, created_at desc);
alter table public.receipt_uploads enable row level security;
revoke all on table public.receipt_uploads from anon, authenticated;
grant select on table public.receipt_uploads to authenticated;
drop policy if exists "Own receipt uploads read" on public.receipt_uploads;
create policy "Own receipt uploads read" on public.receipt_uploads for select to authenticated using (user_id = (select auth.uid()));

-- Private bucket. Objects live under <user id>/. People can add, see and remove their own; the server reads them for the batch.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-receipts', 'community-receipts', false, 6291456, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Own community receipts read" on storage.objects;
create policy "Own community receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'community-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Own community receipts insert" on storage.objects;
create policy "Own community receipts insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'community-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Own community receipts delete" on storage.objects;
create policy "Own community receipts delete" on storage.objects for delete to authenticated
  using (bucket_id = 'community-receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- What the upload page needs to know: the caps, how many were used in the last 24 hours, and the reading rhythm.
create or replace function public.my_receipt_limits()
returns table (per_batch integer, per_day integer, used_today integer, interval_days integer, last_run_at timestamptz, keep_days integer)
language sql stable security definer set search_path = public as $$
  select s.per_batch, s.per_day,
         (select count(*)::integer from public.receipt_uploads u where u.user_id = (select auth.uid()) and u.created_at > now() - interval '24 hours'),
         s.interval_days, s.last_run_at, s.keep_days
  from public.receipt_batch_settings s where s.id = 1
$$;
revoke all on function public.my_receipt_limits() from public, anon;
grant execute on function public.my_receipt_limits() to authenticated;

-- Registers one uploaded receipt. Returns ok, off (sharing is off), limit (the daily cap), duplicate (the same photo was uploaded before) or invalid.
create or replace function public.add_receipt_upload(p_path text, p_hash text) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := (select auth.uid());
  cap integer;
  used integer;
begin
  if me is null then return 'invalid'; end if;
  if not coalesce((select share_prices from public.profiles where id = me), false) then return 'off'; end if;
  if p_path is null or left(p_path, char_length(me::text) + 1) <> me::text || '/' or char_length(p_path) > 200 then return 'invalid'; end if;
  p_hash := lower(coalesce(p_hash, ''));
  if p_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select per_day into cap from public.receipt_batch_settings where id = 1;
  select count(*) into used from public.receipt_uploads where user_id = me and created_at > now() - interval '24 hours';
  if used >= coalesce(cap, 30) then return 'limit'; end if;
  if exists (select 1 from public.receipt_uploads where hash = p_hash) then return 'duplicate'; end if;
  insert into public.receipt_uploads (user_id, path, hash) values (me, p_path, p_hash);
  return 'ok';
exception when unique_violation then
  return 'duplicate';
end $$;
revoke all on function public.add_receipt_upload(text, text) from public, anon;
grant execute on function public.add_receipt_upload(text, text) to authenticated;

-- Takes back an upload that has not been read yet (or could not be read). Returns the photo's path so the app can delete the file, or null.
create or replace function public.remove_my_receipt_upload(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare p text;
begin
  delete from public.receipt_uploads where id = p_id and user_id = (select auth.uid()) and status in ('uploaded', 'failed') returning path into p;
  return p;
end $$;
revoke all on function public.remove_my_receipt_upload(uuid) from public, anon;
grant execute on function public.remove_my_receipt_upload(uuid) to authenticated;

-- Server only: the batch worker. Starts a run (or returns the one already running).
create or replace function public.start_receipt_run(p_trigger text) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; n integer;
begin
  select id into rid from public.receipt_runs where status = 'running' order by started_at desc limit 1;
  if rid is not null then return rid; end if;
  select count(*) into n from public.receipt_uploads where status = 'uploaded' and path is not null and (next_try_at is null or next_try_at <= now());
  insert into public.receipt_runs (trigger, total) values (case when p_trigger = 'manual' then 'manual' else 'schedule' end, n) returning id into rid;
  update public.receipt_batch_settings set last_run_at = now(), run_requested = false where id = 1;
  return rid;
end $$;
revoke all on function public.start_receipt_run(text) from public, anon, authenticated;
grant execute on function public.start_receipt_run(text) to service_role;

-- Server only: one reader at a time. True when this caller now holds the run for p_seconds.
create or replace function public.lock_receipt_run(p_run uuid, p_seconds integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare got uuid;
begin
  update public.receipt_runs set lock_until = now() + make_interval(secs => greatest(10, least(p_seconds, 300)))
   where id = p_run and status = 'running' and (lock_until is null or lock_until < now()) returning id into got;
  return got is not null;
end $$;
revoke all on function public.lock_receipt_run(uuid, integer) from public, anon, authenticated;
grant execute on function public.lock_receipt_run(uuid, integer) to service_role;

-- Server only: takes the oldest waiting receipt for reading (never the same one twice at once).
create or replace function public.claim_next_receipt(p_run uuid) returns setof public.receipt_uploads
language sql security definer set search_path = public as $$
  update public.receipt_uploads u set status = 'reading', attempts = u.attempts + 1, run_id = p_run
   where u.id = (select c.id from public.receipt_uploads c
                  where c.status = 'uploaded' and c.path is not null and (c.next_try_at is null or c.next_try_at <= now())
                  order by c.created_at for update skip locked limit 1)
  returning u.*
$$;
revoke all on function public.claim_next_receipt(uuid) from public, anon, authenticated;
grant execute on function public.claim_next_receipt(uuid) to service_role;

notify pgrst, 'reload schema';
