-- Vacation and sick leave, part 8: the date a person really joined the company.
-- The first year's days are given pro rata from the start date, so a person added today with their real start date set later
-- would only get the days left in the year. This sets the real date and puts this year's days right at once.
create or replace function public.leave_set_start(p_member uuid, p_start date) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; o public.leave_orgs%rowtype; v_y int; v_days numeric; v_allow numeric;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if not public.leave_can_section(m.org_id, 'staff') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(m.org_id) then raise exception 'plan_ended'; end if;
  if m.user_id is not distinct from auth.uid() and public.leave_role(m.org_id) <> 'owner' then raise exception 'not_allowed'; end if;
  select * into o from public.leave_orgs where id = m.org_id;
  v_y := extract(year from (now() at time zone coalesce(o.timezone, 'UTC')))::int;
  if p_start is null or p_start < date '1950-01-01' or p_start > (now() at time zone coalesce(o.timezone, 'UTC'))::date then raise exception 'bad_date'; end if;
  update public.leave_members set start_date = p_start where id = p_member;
  -- this year's yearly days follow the new date; earlier years are left as they are
  if m.on_schedule and m.role <> 'view' then
    v_days := coalesce(m.days_per_year, o.default_days);
    v_allow := case when extract(year from p_start) = v_y
      then round(v_days * ((make_date(v_y + 1, 1, 1) - p_start)::numeric / (make_date(v_y + 1, 1, 1) - make_date(v_y, 1, 1))) * 2) / 2 else v_days end;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by) values (m.org_id, p_member, v_y, 'allowance', v_allow, 'Yearly days', auth.uid())
    on conflict (member_id, year, kind) where kind in ('allowance', 'carry', 'extra') do update set days = excluded.days;
  end if;
end $$;
revoke all on function public.leave_set_start(uuid, date) from public, anon;
grant execute on function public.leave_set_start(uuid, date) to authenticated;
