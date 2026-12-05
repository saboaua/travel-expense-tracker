-- Leave: a logo for each business. Stored as a small image (a data URL) in the business record, so no storage bucket is needed.
-- Only the owner sets or removes it. Safe to run more than once.
alter table public.leave_orgs add column if not exists logo text;
alter table public.leave_orgs drop constraint if exists leave_orgs_logo_ok;
alter table public.leave_orgs add constraint leave_orgs_logo_ok check (logo is null or (logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' and char_length(logo) <= 150000));

create or replace function public.leave_set_logo(p_org uuid, p_logo text) returns void language plpgsql security definer set search_path = public as $$
begin
  if public.leave_role(p_org) is distinct from 'owner' then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if p_logo is not null and p_logo !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then raise exception 'bad_logo'; end if;
  if p_logo is not null and char_length(p_logo) > 150000 then raise exception 'bad_logo'; end if;
  update public.leave_orgs set logo = p_logo where id = p_org;
end $$;
revoke all on function public.leave_set_logo(uuid, text) from public, anon;
grant execute on function public.leave_set_logo(uuid, text) to authenticated;
