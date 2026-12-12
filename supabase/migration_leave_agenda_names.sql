-- The team calendar and agenda showed only a first name (or the start of an email address). Now they show the full name, the same way the export does:
-- first and last name from the person's profile, or from what HR entered for them, or the start of their email as a last resort.
-- Replaces leave_team_calendar and leave_team_sick (their latest versions) and changes nothing else. Safe to run twice.

drop function if exists public.leave_team_calendar(uuid, date, date);
create or replace function public.leave_team_calendar(p_org uuid, p_from date, p_to date)
returns table (request_id uuid, member_id uuid, who text, from_date date, from_part text, to_date date, to_part text, status text, mid_part text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  return query
    select q.id, q.member_id,
      coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)),
      q.from_date, q.from_part, q.to_date, q.to_part, q.status, q.mid_part
    from public.leave_requests q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
    where q.org_id = p_org and q.from_date <= p_to and q.to_date >= p_from and m.status <> 'removed'
      and (q.status = 'approved' or (q.status = 'pending' and (q.member_id = public.leave_my_member(p_org) or public.leave_is_staff(p_org) or public.leave_decides_for(q.org_id, q.member_id))))
    order by q.from_date, q.created_at;
end $$;
revoke all on function public.leave_team_calendar(uuid, date, date) from public, anon;
grant execute on function public.leave_team_calendar(uuid, date, date) to authenticated;

create or replace function public.leave_team_sick(p_org uuid, p_from date, p_to date)
returns table (sick_id uuid, member_id uuid, who text, from_date date, from_part text, to_date date, to_part text, status text, kind text)
language plpgsql stable security definer set search_path = public as $$
declare v_role text; v_me uuid;
begin
  if not public.leave_is_member(p_org) then raise exception 'not_allowed'; end if;
  v_role := public.leave_role(p_org); v_me := public.leave_my_member(p_org);
  return query
    select q.id, q.member_id,
      coalesce(nullif(btrim(concat_ws(' ', coalesce(nullif(btrim(p.first_name), ''), m.first_name), coalesce(nullif(btrim(p.last_name), ''), m.last_name))), ''), split_part(m.email, '@', 1)),
      q.from_date, q.from_part, q.to_date, q.to_part, q.status,
      case when v_role in ('owner', 'hr', 'approver') or q.member_id = v_me then 'sick' else 'away' end
    from public.leave_sick q join public.leave_members m on m.id = q.member_id left join public.profiles p on p.id = m.user_id
    where q.org_id = p_org and q.status in ('reported', 'confirmed') and q.from_date <= p_to and q.to_date >= p_from and m.status <> 'removed'
    order by q.from_date, q.created_at;
end $$;
revoke all on function public.leave_team_sick(uuid, date, date) from public, anon;
grant execute on function public.leave_team_sick(uuid, date, date) to authenticated;
