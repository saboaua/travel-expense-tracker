-- Leave: first name, last name and company number for each person, and a fuller export.
-- Safe to run more than once.
alter table public.leave_members add column if not exists first_name text check (first_name is null or char_length(first_name) between 1 and 80);
alter table public.leave_members add column if not exists last_name text check (last_name is null or char_length(last_name) between 1 and 80);
alter table public.leave_members add column if not exists company_number text check (company_number is null or char_length(company_number) between 1 and 40);
-- One company number per person in a business (a removed person gives theirs back)
create unique index if not exists leave_members_number_once on public.leave_members (org_id, lower(company_number)) where company_number is not null and status <> 'removed';

create or replace function public.leave_set_person(p_member uuid, p_first text, p_last text, p_number text) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; f text := nullif(btrim(coalesce(p_first, '')), ''); l text := nullif(btrim(coalesce(p_last, '')), ''); n text := nullif(btrim(coalesce(p_number, '')), '');
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  if not (public.leave_can_section(m.org_id, 'people') or public.leave_can_section(m.org_id, 'staff')) then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(m.org_id) then raise exception 'plan_ended'; end if;
  if char_length(coalesce(f, '')) > 80 or char_length(coalesce(l, '')) > 80 or char_length(coalesce(n, '')) > 40 then raise exception 'bad_person'; end if;
  if n is not null and exists (select 1 from public.leave_members x where x.org_id = m.org_id and x.id <> m.id and x.status <> 'removed' and lower(x.company_number) = lower(n)) then raise exception 'number_taken'; end if;
  update public.leave_members set first_name = f, last_name = l, company_number = n where id = p_member;
end $$;
revoke all on function public.leave_set_person(uuid, text, text, text) from public, anon;
grant execute on function public.leave_set_person(uuid, text, text, text) to authenticated;

-- The export lists every detail of each person: name, company number, email, role, start date, yearly and extra days
create or replace function public.leave_export(p_org uuid, p_year int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me public.leave_members%rowtype; v_sick boolean; v_org text;
begin
  select * into me from public.leave_members where org_id = p_org and user_id = auth.uid() and status = 'joined';
  if me.id is null or not (me.role in ('owner', 'hr') or me.can_export) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'export') then raise exception 'export_off'; end if;
  if p_year is null or p_year not between 2000 and 2200 then raise exception 'bad_dates'; end if;
  v_sick := me.role in ('owner', 'hr', 'approver');
  select name into v_org from public.leave_orgs where id = p_org;
  return jsonb_build_object(
    'org', v_org, 'year', p_year, 'sick_included', v_sick,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', coalesce(nullif(btrim(concat_ws(' ', m.first_name, m.last_name)), ''), nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'first_name', m.first_name, 'last_name', m.last_name, 'company_number', m.company_number, 'email', m.email, 'role', m.role, 'status', m.status,
        'start_date', m.start_date, 'days_per_year', m.days_per_year, 'extra_days', m.extra_days, 'extra_from', m.extra_from,
        'allowance', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('allowance', 'extra')), 0),
        'carry', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'carry'), 0),
        'bonus', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'bonus'), 0),
        'taken', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'taken'), 0),
        'closed', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'closed'), 0),
        'adjust', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('adjust', 'giveback')), 0),
        'left', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year), 0),
        'sick', case when v_sick then coalesce((select sum(s.days) from public.leave_sick s where s.member_id = m.id and s.status = 'confirmed' and extract(year from s.from_date) = p_year), 0) end
      ) order by m.company_number nulls last, m.last_name nulls last, m.first_name nulls last, m.email)
      from public.leave_members m left join public.profiles p on p.id = m.user_id
      where m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view'), '[]'::jsonb),
    'vacation', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(concat_ws(' ', m.first_name, m.last_name)), ''), nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', q.from_date, 'from_part', q.from_part, 'to_date', q.to_date, 'to_part', q.to_part, 'days', q.days, 'status', q.status) order by q.from_date, m.email)
      from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
      where q.org_id = p_org and q.status in ('approved', 'pending', 'declined') and extract(year from q.from_date) <= p_year and extract(year from q.to_date) >= p_year), '[]'::jsonb),
    'sick', case when v_sick then coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(concat_ws(' ', m.first_name, m.last_name)), ''), nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', s.from_date, 'from_part', s.from_part, 'to_date', s.to_date, 'to_part', s.to_part, 'days', s.days, 'status', s.status) order by s.from_date, m.email)
      from public.leave_sick s join public.leave_members m on m.id = s.member_id left join public.profiles p on p.id = m.user_id
      where s.org_id = p_org and s.status in ('confirmed', 'reported') and extract(year from s.from_date) <= p_year and extract(year from s.to_date) >= p_year), '[]'::jsonb) else '[]'::jsonb end,
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('date', h.holiday_date, 'name', h.name) order by h.holiday_date) from public.leave_holidays h where h.org_id = p_org and extract(year from h.holiday_date) = p_year), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('date', c.closed_date, 'part', c.part, 'name', c.name) order by c.closed_date) from public.leave_closed_days c where c.org_id = p_org and extract(year from c.closed_date) = p_year), '[]'::jsonb)
  );
end $$;
