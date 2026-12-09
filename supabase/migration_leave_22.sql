-- Vacation and sick leave, part 22: the carry-forward limit is a mark by default.
-- New setting leave_orgs.carry_all (default on): every unused day still carries into the new year, the limit only drives the
-- mark and alerts in Overview. Switch it off and only the limit carries. Run in the Supabase SQL Editor after migration_leave_21.sql. Safe to run twice.

alter table public.leave_orgs add column if not exists carry_all boolean not null default true;

create or replace function public.leave_jobs_for(p_org uuid, p_today date default null) returns void language plpgsql security definer set search_path = public as $$
declare o public.leave_orgs%rowtype; v_today date; v_y int; m record; v_days numeric; v_allow numeric; v_prev numeric; v_carry numeric;
begin
  select * into o from public.leave_orgs where id = p_org;
  if not found then return; end if;
  v_today := coalesce(p_today, (now() at time zone coalesce(o.timezone, 'UTC'))::date);
  v_y := extract(year from v_today)::int;
  perform public.leave_sync_closed(p_org);
  perform public.leave_pay_bonus(p_org, v_y, v_today, 1);

  -- this year's days and the days carried in
  for m in select * from public.leave_members where org_id = p_org and status <> 'removed' and on_schedule and role <> 'view' and extract(year from start_date) <= v_y loop
    v_days := coalesce(m.days_per_year, o.default_days);
    v_allow := case when extract(year from m.start_date) = v_y
      then round(v_days * ((make_date(v_y + 1, 1, 1) - m.start_date)::numeric / (make_date(v_y + 1, 1, 1) - make_date(v_y, 1, 1))) * 2) / 2 else v_days end;
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'allowance', v_allow, 'Yearly days') on conflict do nothing;
    if m.extra_days > 0 and m.extra_from is not null and m.extra_from <= v_y then
      insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'extra', m.extra_days, 'Extra days for years of service') on conflict do nothing;
    end if;
    if extract(year from m.start_date) < v_y and exists (select 1 from public.leave_ledger where member_id = m.id and year = v_y - 1) then
      select coalesce(sum(days), 0) into v_prev from public.leave_ledger where member_id = m.id and year = v_y - 1;
      v_carry := floor(greatest(v_prev, 0) * 2) / 2;
      if o.carry_limit is not null and not o.carry_all then v_carry := least(v_carry, o.carry_limit); end if;
      if v_carry > 0 then
        insert into public.leave_ledger (org_id, member_id, year, kind, days, note) values (p_org, m.id, v_y, 'carry', v_carry, 'Carried from ' || (v_y - 1)) on conflict do nothing;
      end if;
    end if;
  end loop;
  perform public.leave_pay_bonus(p_org, v_y, v_today, 2);
end $$;

notify pgrst, 'reload schema';
