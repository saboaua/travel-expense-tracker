-- Vacation & sick leave, phase 4: the export data and undoing a confirmed sick report. Run migrations 1-3 first. Safe to run twice.

-- Everything one export needs, for one year, in one call. Allowed for the owner, HR and people with the Can export extra, and only when the business has export.
-- Sick days are included only for the owner, HR and approvers, and never with the note.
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
        'id', m.id, 'name', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'email', m.email, 'role', m.role, 'start_date', m.start_date,
        'allowance', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'allowance'), 0),
        'carry', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'carry'), 0),
        'bonus', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'bonus'), 0),
        'taken', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'taken'), 0),
        'closed', -coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind = 'closed'), 0),
        'adjust', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year and l.kind in ('adjust', 'giveback')), 0),
        'left', coalesce((select sum(days) from public.leave_ledger l where l.member_id = m.id and l.year = p_year), 0),
        'sick', case when v_sick then coalesce((select sum(s.days) from public.leave_sick s where s.member_id = m.id and s.status = 'confirmed' and extract(year from s.from_date) = p_year), 0) end
      ) order by m.email)
      from public.leave_members m left join public.profiles p on p.id = m.user_id
      where m.org_id = p_org and m.status <> 'removed' and m.on_schedule and m.role <> 'view'), '[]'::jsonb),
    'vacation', coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', q.from_date, 'from_part', q.from_part, 'to_date', q.to_date, 'to_part', q.to_part, 'days', q.days, 'status', q.status) order by q.from_date, m.email)
      from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
      where q.org_id = p_org and q.status in ('approved', 'pending', 'declined') and extract(year from q.from_date) <= p_year and extract(year from q.to_date) >= p_year), '[]'::jsonb),
    'sick', case when v_sick then coalesce((
      select jsonb_agg(jsonb_build_object('who', coalesce(nullif(btrim(coalesce(p.first_name, '')), ''), split_part(m.email, '@', 1)), 'from_date', s.from_date, 'from_part', s.from_part, 'to_date', s.to_date, 'to_part', s.to_part, 'days', s.days, 'status', s.status) order by s.from_date, m.email)
      from public.leave_sick s join public.leave_members m on m.id = s.member_id left join public.profiles p on p.id = m.user_id
      where s.org_id = p_org and s.status in ('confirmed', 'reported') and extract(year from s.from_date) <= p_year and extract(year from s.to_date) >= p_year), '[]'::jsonb) else '[]'::jsonb end,
    'holidays', coalesce((select jsonb_agg(jsonb_build_object('date', h.holiday_date, 'name', h.name) order by h.holiday_date) from public.leave_holidays h where h.org_id = p_org and extract(year from h.holiday_date) = p_year), '[]'::jsonb),
    'closed', coalesce((select jsonb_agg(jsonb_build_object('date', c.closed_date, 'part', c.part, 'name', c.name) order by c.closed_date) from public.leave_closed_days c where c.org_id = p_org and extract(year from c.closed_date) = p_year), '[]'::jsonb)
  );
end $$;

-- The owner or HR (not for their own) reopens a confirmed sick report as not confirmed. A bonus day taken back for it comes back unless other confirmed sick days still cover that half.
create or replace function public.leave_reopen_sick(p_sick uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.leave_sick%rowtype; me public.leave_members%rowtype; r record;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  select * into s from public.leave_sick where id = p_sick for update;
  if not found then raise exception 'not_found'; end if;
  select * into me from public.leave_members where org_id = s.org_id and user_id = auth.uid() and status = 'joined';
  if me.id is null or me.role not in ('owner', 'hr') or (me.role = 'hr' and me.id = s.member_id) then raise exception 'not_allowed'; end if;
  if s.status <> 'confirmed' then raise exception 'not_pending'; end if;
  update public.leave_sick set status = 'dismissed', confirmed_by = me.id, confirmed_at = now() where id = s.id;
  for r in select y, n from generate_series(extract(year from s.from_date)::int, extract(year from s.to_date)::int) y, generate_series(1, 2) n loop
    if s.from_date <= (case when r.n = 1 then make_date(r.y, 6, 30) else make_date(r.y, 12, 31) end)
       and s.to_date >= (case when r.n = 1 then make_date(r.y, 1, 1) else make_date(r.y, 7, 1) end)
       and not exists (
         select 1 from public.leave_sick o where o.member_id = s.member_id and o.id <> s.id and o.status = 'confirmed'
           and o.from_date <= (case when r.n = 1 then make_date(r.y, 6, 30) else make_date(r.y, 12, 31) end)
           and o.to_date >= (case when r.n = 1 then make_date(r.y, 1, 1) else make_date(r.y, 7, 1) end)) then
      delete from public.leave_ledger where member_id = s.member_id and kind = 'bonus' and period = r.y || '-H' || r.n || '-back';
    end if;
  end loop;
end $$;

revoke all on function public.leave_export(uuid, int), public.leave_reopen_sick(uuid) from public, anon;
grant execute on function public.leave_export(uuid, int), public.leave_reopen_sick(uuid) to authenticated;

notify pgrst, 'reload schema';
