-- Company closed days get their own part of Manage ("Closures"), separate from Holidays.
-- HR keeps access to closed days wherever the owner had switched Holidays on for HR; the owner can change it under Settings.
-- Run in the Supabase SQL Editor. Safe to run more than once.

alter table public.leave_orgs drop constraint if exists leave_orgs_hr_sections_check;
alter table public.leave_orgs add constraint leave_orgs_hr_sections_check check (hr_sections <@ array['people','staff','import','holidays','closures','notices','history','settings']);
alter table public.leave_orgs alter column hr_sections set default array['people','staff','import','holidays','closures','notices','history','settings'];
-- the owner-only guard has nobody signed in here, so it is paused for this one update
alter table public.leave_orgs disable trigger leave_orgs_guard;
update public.leave_orgs set hr_sections = hr_sections || array['closures'] where 'holidays' = any (hr_sections) and not 'closures' = any (hr_sections);
alter table public.leave_orgs enable trigger leave_orgs_guard;

drop policy if exists "leave_closed staff" on public.leave_closed_days;
create policy "leave_closed staff" on public.leave_closed_days for all to authenticated using (public.leave_can_section(org_id, 'closures')) with check (public.leave_can_section(org_id, 'closures'));
