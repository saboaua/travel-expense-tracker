-- Job completion: the form the field person fills in (made by the owner), photos kept in a private bucket, and a report to read it back.
-- Needs migration_jobs_1.sql. Safe to run twice. The photo bucket needs Supabase Storage (on by default).

-- 1. Finish a job. Answers look like {"<field id>": {"l": "pH", "t": "number", "v": 7.4}}. The label and type are kept so the report still reads well if the owner renames the field later.
--    Required fields must be answered; photos must be the ones uploaded for this very job.
create or replace function public.jobs_finish(p_job uuid, p_answers jsonb, p_notes text) returns void language plpgsql security definer set search_path = public as $$
declare j public.jobs; f record; p jsonb; v jsonb; a jsonb := coalesce(p_answers, '{}'::jsonb);
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  if j.status = 'cancelled' then raise exception 'job_cancelled'; end if;
  if jsonb_typeof(a) <> 'object' or char_length(a::text) > 20000 or char_length(coalesce(p_notes, '')) > 2000 then raise exception 'bad_answers'; end if;
  for f in select id, required from public.job_fields where org_id = j.org_id and (kind is null or kind = j.kind) loop
    v := a -> f.id::text -> 'v';
    if f.required and (v is null or v = 'null'::jsonb or v = '""'::jsonb or v = '[]'::jsonb) then raise exception 'field_required'; end if;
  end loop;
  for p in select jsonb_array_elements(x.val -> 'v') from jsonb_each(a) x(key, val) where jsonb_typeof(x.val) = 'object' and jsonb_typeof(x.val -> 'v') = 'array' loop
    if jsonb_typeof(p) <> 'string' or (p #>> '{}') not like j.org_id::text || '/' || j.id::text || '/%' then raise exception 'bad_answers'; end if;
  end loop;
  update public.jobs set answers = a, work_notes = nullif(btrim(coalesce(p_notes, '')), ''), status = 'done', done_at = coalesce(done_at, now()) where id = p_job;
end $$;
revoke all on function public.jobs_finish(uuid, jsonb, text) from public, anon;
grant execute on function public.jobs_finish(uuid, jsonb, text) to authenticated;

-- 2. What was filled in, for the person it was given to and for managers
create or replace function public.jobs_report(p_job uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  return jsonb_build_object('status', j.status, 'answers', coalesce(j.answers, '{}'::jsonb), 'notes', j.work_notes, 'done_at', j.done_at);
end $$;
revoke all on function public.jobs_report(uuid) from public, anon;
grant execute on function public.jobs_report(uuid) to authenticated;

-- 3. Photos. A file is named <business id>/<job id>/<name>.jpg. It can be put in, read and removed by the people who may finish that job.
create or replace function public.jobs_photo_ok(p_name text) returns boolean language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_job uuid;
begin
  if p_name is null or split_part(p_name, '/', 1) !~ '^[0-9a-f-]{36}$' or split_part(p_name, '/', 2) !~ '^[0-9a-f-]{36}$' then return false; end if;
  v_org := split_part(p_name, '/', 1)::uuid; v_job := split_part(p_name, '/', 2)::uuid;
  return exists (select 1 from public.jobs j where j.id = v_job and j.org_id = v_org
    and (public.jobs_can_edit(v_org) or coalesce(j.assigned_member_id = public.jobs_my_member(v_org), false)));
end $$;
revoke all on function public.jobs_photo_ok(text) from public, anon;
grant execute on function public.jobs_photo_ok(text) to authenticated;

do $$ begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('job-photos', 'job-photos', false, 1500000, array['image/jpeg', 'image/png', 'image/webp'])
      on conflict (id) do update set public = false, file_size_limit = 1500000, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
    drop policy if exists "job photos read" on storage.objects;
    drop policy if exists "job photos add" on storage.objects;
    drop policy if exists "job photos remove" on storage.objects;
    create policy "job photos read" on storage.objects for select to authenticated using (bucket_id = 'job-photos' and public.jobs_photo_ok(name));
    create policy "job photos add" on storage.objects for insert to authenticated with check (bucket_id = 'job-photos' and public.jobs_photo_ok(name));
    create policy "job photos remove" on storage.objects for delete to authenticated using (bucket_id = 'job-photos' and public.jobs_photo_ok(name));
  end if;
end $$;
