-- Import (and the single-person entry) can now set a year's yearly vacation days, bonus vacation days and days carried forward,
-- as well as vacation taken and sick days. An empty cell leaves that part of the year as it is.
-- Run in the Supabase SQL Editor. Safe to run more than once.

create or replace function public.leave_history_apply_full(
  p_member uuid, p_year int, p_vacation numeric, p_sick numeric, p_note text,
  p_allowance numeric default null, p_bonus numeric default null, p_carry numeric default null
) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype;
begin
  -- taken and sick as before (this also checks the member and the year)
  perform public.leave_history_apply(p_member, p_year, p_vacation, p_sick, p_note);
  select * into m from public.leave_members where id = p_member;
  if (p_allowance is not null and (p_allowance < 0 or p_allowance > 366 or p_allowance * 2 <> floor(p_allowance * 2)))
     or (p_bonus is not null and (p_bonus < 0 or p_bonus > 366 or p_bonus * 2 <> floor(p_bonus * 2)))
     or (p_carry is not null and (p_carry < 0 or p_carry > 366 or p_carry * 2 <> floor(p_carry * 2))) then
    raise exception 'bad_days';
  end if;
  -- the year's yearly days and the days carried in: one line each, set to what the sheet says
  if p_allowance is not null then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by) values (m.org_id, p_member, p_year, 'allowance', p_allowance, 'Yearly days (imported)', auth.uid())
    on conflict (member_id, year, kind) where kind in ('allowance', 'carry', 'extra') do update set days = excluded.days, note = excluded.note;
  end if;
  if p_carry is not null then
    insert into public.leave_ledger (org_id, member_id, year, kind, days, note, created_by) values (m.org_id, p_member, p_year, 'carry', p_carry, 'Carried in (imported)', auth.uid())
    on conflict (member_id, year, kind) where kind in ('allowance', 'carry', 'extra') do update set days = excluded.days, note = excluded.note;
  end if;
  -- bonus: one imported line for the year, replaced when entered again
  if p_bonus is not null then
    delete from public.leave_ledger where member_id = p_member and kind = 'bonus' and period = 'hist-bonus-' || p_year;
    if p_bonus > 0 then
      insert into public.leave_ledger (org_id, member_id, year, kind, days, period, note, created_by) values (m.org_id, p_member, p_year, 'bonus', p_bonus, 'hist-bonus-' || p_year, 'Bonus vacation days (imported)', auth.uid());
    end if;
  end if;
end $$;
revoke all on function public.leave_history_apply_full(uuid, int, numeric, numeric, text, numeric, numeric, numeric) from public, anon, authenticated;

create or replace function public.leave_import_history(p_org uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; n int := 0; errs jsonb := '[]'::jsonb; v_member uuid;
begin
  if not public.leave_can_section(p_org, 'import') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'bad_rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    select id into v_member from public.leave_members where org_id = p_org and email = lower(btrim(coalesce(r->>'email', ''))) and status <> 'removed';
    if v_member is null then errs := errs || jsonb_build_object('row', i, 'email', r->>'email', 'error', 'not_found'); continue; end if;
    begin
      perform public.leave_history_apply_full(v_member, (r->>'year')::int, coalesce((r->>'vacation')::numeric, 0), coalesce((r->>'sick')::numeric, 0), r->>'note',
        (r->>'allowance')::numeric, (r->>'bonus')::numeric, (r->>'carry')::numeric);
      n := n + 1;
    exception when others then
      errs := errs || jsonb_build_object('row', i, 'email', r->>'email', 'error', case when sqlerrm ~ 'bad_year' then 'bad_year' when sqlerrm ~ 'bad_days' then 'bad_days' else 'bad_row' end);
    end;
  end loop;
  return jsonb_build_object('saved', n, 'errors', errs);
end $$;
revoke all on function public.leave_import_history(uuid, jsonb) from public, anon;
grant execute on function public.leave_import_history(uuid, jsonb) to authenticated;
