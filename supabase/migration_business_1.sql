-- Start a business in one step: its name, the kind of work (or none, for leave and schedule only) and the details printed on invoices.
-- Needs migration_leave_5 and migration_jobs_1 + 2. Safe to run twice.
-- A plain business (no kind of work) has no Jobs section; the owner adds one later in Manage. Everything is created together or not at all.
create or replace function public.leave_start_business(
  p_name text, p_country text default 'AW', p_on_schedule boolean default true, p_trade text default null,
  p_phone text default null, p_email text default null, p_address text default null, p_currency text default 'AWG'
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_trade text := nullif(btrim(coalesce(p_trade, '')), ''); v_email text := nullif(btrim(coalesce(p_email, '')), '');
begin
  if v_trade is not null and v_trade not in ('ac', 'plumbing', 'pool', 'cleaning', 'painting', 'handyman', 'septic', 'garden', 'other') then raise exception 'bad_trade'; end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 160) then raise exception 'bad_email'; end if;
  v_org := public.leave_create_org(p_name, coalesce(p_country, 'AW'), 'America/Aruba', coalesce(p_on_schedule, true));
  update public.leave_orgs set trade = v_trade, contact_phone = nullif(btrim(coalesce(p_phone, '')), ''), contact_email = v_email,
    contact_address = nullif(btrim(coalesce(p_address, '')), ''), currency = coalesce(nullif(upper(btrim(coalesce(p_currency, ''))), ''), 'AWG')
  where id = v_org;
  return v_org;
end $$;
revoke all on function public.leave_start_business(text, text, boolean, text, text, text, text, text) from public, anon;
grant execute on function public.leave_start_business(text, text, boolean, text, text, text, text, text) to authenticated;
