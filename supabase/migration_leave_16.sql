-- The built-in roles (HR, Approver, Employee, View only) now appear in Roles next to the ones you make, so you can rename them
-- and set the extras a new person starts with. Their permissions stay what they are; only the owner can give or edit HR.
-- Run in the Supabase SQL Editor after migration_leave_14.sql. Safe to run more than once.

alter table public.leave_roles add column if not exists builtin boolean not null default false;
create unique index if not exists leave_roles_builtin_uq on public.leave_roles (org_id, base) where builtin;

create or replace function public.leave_ensure_roles(p_org uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.leave_roles (org_id, name, base, builtin) values
    (p_org, 'HR', 'hr', true), (p_org, 'Approver', 'approver', true), (p_org, 'Employee', 'employee', true), (p_org, 'View only', 'view', true)
  on conflict do nothing;
  -- people on a built-in role are tied to its row, so its name shows on them; their own extras are not touched
  update public.leave_members m set role_id = r.id
  from public.leave_roles r where r.org_id = p_org and r.builtin and r.base = m.role and m.org_id = p_org and m.role_id is null and m.role <> 'owner' and m.status <> 'removed';
end $$;
revoke all on function public.leave_ensure_roles(uuid) from public, anon, authenticated;

do $$ declare o record; begin for o in select id from public.leave_orgs loop perform public.leave_ensure_roles(o.id); end loop; end $$;

create or replace function public.leave_orgs_seed_roles() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.leave_ensure_roles(new.id); return new; end $$;
drop trigger if exists leave_orgs_seed_roles on public.leave_orgs;
create trigger leave_orgs_seed_roles after insert on public.leave_orgs for each row execute function public.leave_orgs_seed_roles();

-- Save: a built-in role keeps its permissions; its name and the extras a new person starts with can change, and it cannot be deleted
create or replace function public.leave_save_role(
  p_org uuid, p_id uuid, p_name text, p_base text, p_can_approve boolean, p_can_export boolean, p_approves_own boolean
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_caller text; v_name text := btrim(coalesce(p_name, '')); v_old public.leave_roles%rowtype; v_id uuid; v_view boolean := p_base = 'view';
begin
  v_caller := public.leave_role(p_org);
  if coalesce(v_caller, '') not in ('owner', 'hr') or not public.leave_can_section(p_org, 'people') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(p_org) then raise exception 'plan_ended'; end if;
  if p_base not in ('hr', 'approver', 'employee', 'view') then raise exception 'bad_role'; end if;
  if char_length(v_name) < 1 or char_length(v_name) > 40 then raise exception 'bad_role_name'; end if;
  if p_base = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if p_id is not null then
    select * into v_old from public.leave_roles where id = p_id and org_id = p_org;
    if not found then raise exception 'not_found'; end if;
    if v_old.base = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
    if v_old.builtin and p_base <> v_old.base then raise exception 'bad_role'; end if;
  end if;
  begin
    if p_id is null then
      insert into public.leave_roles (org_id, name, base, can_approve, can_export, approves_own)
      values (p_org, v_name, p_base, not v_view and coalesce(p_can_approve, false), coalesce(p_can_export, false), not v_view and coalesce(p_approves_own, false)) returning id into v_id;
    else
      update public.leave_roles set name = v_name, base = p_base, can_approve = not v_view and coalesce(p_can_approve, false), can_export = coalesce(p_can_export, false), approves_own = not v_view and coalesce(p_approves_own, false)
      where id = p_id returning id into v_id;
      if not v_old.builtin then
        update public.leave_members m set role = r.base, can_approve = r.can_approve, can_export = r.can_export, approves_own = r.approves_own
        from public.leave_roles r where r.id = p_id and m.role_id = r.id and m.role <> 'owner' and m.status <> 'removed';
        if public.leave_places_used(p_org) > public.leave_places_limit(p_org) and v_old.base = 'view' and p_base <> 'view' then raise exception 'places_full'; end if;
      end if;
    end if;
  exception when unique_violation then raise exception 'role_exists';
  end;
  return v_id;
end $$;

create or replace function public.leave_delete_role(p_role uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_roles%rowtype; v_caller text;
begin
  select * into r from public.leave_roles where id = p_role;
  if not found then raise exception 'not_found'; end if;
  v_caller := public.leave_role(r.org_id);
  if coalesce(v_caller, '') not in ('owner', 'hr') or not public.leave_can_section(r.org_id, 'people') then raise exception 'not_allowed'; end if;
  if r.base = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if r.builtin then raise exception 'builtin_role'; end if;
  if public.leave_org_locked(r.org_id) then raise exception 'plan_ended'; end if;
  delete from public.leave_roles where id = p_role;
end $$;

-- Give a person a role. A built-in role sets the role and its name only; their own extras stay as they are.
create or replace function public.leave_set_member_role(p_member uuid, p_role uuid) returns void language plpgsql security definer set search_path = public as $$
declare m public.leave_members%rowtype; r public.leave_roles%rowtype; v_caller text;
begin
  select * into m from public.leave_members where id = p_member;
  if not found or m.status = 'removed' then raise exception 'not_found'; end if;
  v_caller := public.leave_role(m.org_id);
  if coalesce(v_caller, '') not in ('owner', 'hr') or not public.leave_can_section(m.org_id, 'people') then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(m.org_id) then raise exception 'plan_ended'; end if;
  if m.role = 'owner' then raise exception 'not_allowed'; end if;
  if m.role = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if p_role is null then
    update public.leave_members set role_id = null where id = p_member;
    return;
  end if;
  select * into r from public.leave_roles where id = p_role and org_id = m.org_id;
  if not found then raise exception 'bad_role'; end if;
  if r.base = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if m.on_schedule and m.role = 'view' and r.base <> 'view' and public.leave_places_used(m.org_id) >= public.leave_places_limit(m.org_id) then raise exception 'places_full'; end if;
  if r.builtin then
    update public.leave_members set role = r.base, role_id = r.id where id = p_member;
  else
    update public.leave_members set role = r.base, can_approve = r.can_approve, can_export = r.can_export, approves_own = r.approves_own, role_id = r.id where id = p_member;
  end if;
end $$;
