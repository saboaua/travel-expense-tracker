-- Service reports: when a job is finished, the client gets a private page (the business logo and contact, what was done, the readings, the photos) by email, WhatsApp, Telegram or a link.
-- Business Pro feature 'reports'. Needs migration_jobs_1 to 9. Safe to run twice.
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools', 'jobs_unlimited', 'invoicing', 'booking', 'routes', 'reports'));

alter table public.leave_orgs add column if not exists report_auto_email boolean not null default false;
alter table public.leave_orgs add column if not exists report_note text check (report_note is null or char_length(report_note) <= 300);
alter table public.jobs add column if not exists report_token text;
create unique index if not exists jobs_report_token_idx on public.jobs (report_token) where report_token is not null;

create or replace function public.leave_features(p_org uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'export', public.leave_feature_on(p_org, 'export'), 'ai_scans', public.leave_feature_on(p_org, 'ai_scans'), 'self_approve', public.leave_feature_on(p_org, 'self_approve'),
    'audit_full', public.leave_feature_on(p_org, 'audit_full'), 'schedule_tools', public.leave_feature_on(p_org, 'schedule_tools'), 'jobs_unlimited', public.leave_feature_on(p_org, 'jobs_unlimited'),
    'invoicing', public.leave_feature_on(p_org, 'invoicing'), 'booking', public.leave_feature_on(p_org, 'booking'), 'routes', public.leave_feature_on(p_org, 'routes'),
    'reports', public.leave_feature_on(p_org, 'reports'), '_places', public.leave_places_limit(p_org));
end $$;
revoke all on function public.leave_features(uuid) from public, anon;
grant execute on function public.leave_features(uuid) to authenticated;

-- The owner's two report settings
create or replace function public.jobs_report_settings(p_org uuid, p_auto_email boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.leave_role(p_org), '') <> 'owner' then raise exception 'not_allowed'; end if;
  update public.leave_orgs set report_auto_email = coalesce(p_auto_email, false), report_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_org;
end $$;
revoke all on function public.jobs_report_settings(uuid, boolean, text) from public, anon;
grant execute on function public.jobs_report_settings(uuid, boolean, text) to authenticated;

-- The private link of a finished job's report, made on first use. For managers and the person the job was given to (Business Pro).
create or replace function public.jobs_report_link(p_job uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare j public.jobs; c public.job_clients; o public.leave_orgs;
begin
  select * into j from public.jobs where id = p_job;
  if not found then raise exception 'not_allowed'; end if;
  if not (public.jobs_can_edit(j.org_id) or coalesce(j.assigned_member_id = public.jobs_my_member(j.org_id), false)) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(j.org_id, 'reports') then raise exception 'plan_feature'; end if;
  if j.status <> 'done' then raise exception 'job_not_done'; end if;
  if j.report_token is null then
    update public.jobs set report_token = replace(gen_random_uuid()::text, '-', '') where id = p_job returning report_token into j.report_token;
  end if;
  select * into c from public.job_clients where id = j.client_id;
  select * into o from public.leave_orgs where id = j.org_id;
  return jsonb_build_object('token', j.report_token, 'client_name', c.name, 'client_email', c.email, 'client_phone', c.phone, 'business', o.name, 'kind', j.kind, 'trade', o.trade, 'job_date', j.job_date);
end $$;
revoke all on function public.jobs_report_link(uuid) from public, anon;
grant execute on function public.jobs_report_link(uuid) to authenticated;

-- What the client page shows. For the app's server only; the page needs no sign-in, the private code is the key.
create or replace function public.report_public(p_token text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare j public.jobs; o public.leave_orgs; c public.job_clients; v_who text; v_asset text;
begin
  if p_token is null or char_length(p_token) < 20 then return null; end if;
  select * into j from public.jobs where report_token = p_token and status = 'done';
  if not found then return null; end if;
  if not public.leave_feature_on(j.org_id, 'reports') or coalesce(public.leave_org_locked(j.org_id), false) then return null; end if;
  select * into o from public.leave_orgs where id = j.org_id;
  select * into c from public.job_clients where id = j.client_id;
  select split_part(public.schedule_name(p.first_name, p.last_name, m.first_name, m.last_name, m.email), ' ', 1) into v_who
    from public.leave_members m left join public.profiles p on p.id = m.user_id where m.id = j.assigned_member_id;
  select label into v_asset from public.job_assets where id = j.asset_id;
  return jsonb_build_object(
    'business', jsonb_build_object('name', o.name, 'phone', o.contact_phone, 'email', o.contact_email, 'address', o.contact_address, 'trade', o.trade, 'note', o.report_note, 'has_logo', o.logo is not null),
    'client', split_part(c.name, ' ', 1), 'kind', j.kind, 'job_date', j.job_date, 'started_at', j.started_at, 'done_at', j.done_at, 'who', v_who, 'asset', v_asset, 'notes', j.work_notes,
    'answers', coalesce((select jsonb_agg(a.val order by coalesce(f.sort, 1000000), a.key) from jsonb_each(j.answers) a(key, val) left join public.job_fields f on f.id::text = a.key where jsonb_typeof(a.val) = 'object'), '[]'::jsonb));
end $$;
-- The logo as a picture, so an email can show it (many mail apps block pictures that are written into the message)
create or replace function public.report_logo(p_token text) returns text language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if p_token is null or char_length(p_token) < 20 then return null; end if;
  select o.logo into v from public.jobs j join public.leave_orgs o on o.id = j.org_id where j.report_token = p_token and j.status = 'done' and public.leave_feature_on(j.org_id, 'reports');
  return v;
end $$;
revoke all on function public.report_public(text), public.report_logo(text) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.report_public(text), public.report_logo(text) to service_role;
  end if;
end $$;
