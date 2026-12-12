-- Access hygiene for the Jobs build. Nothing here changes what a signed-in person can do.
-- The helper functions behind the row rules were callable by the public (not signed in) role. They only ever answered "no" for it, but a helper has no reason to be open.
-- Needs migration_jobs_1. Safe to run twice.
revoke all on function public.jobs_can_edit(uuid), public.jobs_my_member(uuid), public.jobs_client_ok(uuid, uuid) from public, anon;
grant execute on function public.jobs_can_edit(uuid), public.jobs_my_member(uuid), public.jobs_client_ok(uuid, uuid) to authenticated;
-- The client-limit trigger and its number are used by the database itself only
revoke all on function public.jobs_free_clients(), public.job_clients_cap() from public, anon, authenticated;
