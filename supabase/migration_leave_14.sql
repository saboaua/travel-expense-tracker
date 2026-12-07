-- Custom roles for a business: the owner and HR add, edit and delete roles (for example Supervisor, Payroll),
-- then give them to people. A role is a name on top of one of the built-in roles (HR, Approver, Employee, View only)
-- plus the extras it carries (can approve, can export, approves own requests). Only the owner can make or give an HR-based role.
-- Run in the Supabase SQL Editor. Safe to run more than once.

create table if not exists public.leave_roles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  base text not null check (base in ('hr', 'approver', 'employee', 'view')),
  can_approve boolean not null default false,
  can_export boolean not null default false,
  approves_own boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists leave_roles_name_uq on public.leave_roles (org_id, lower(btrim(name)));
alter table public.leave_roles enable row level security;
drop policy if exists "leave_roles read" on public.leave_roles;
create policy "leave_roles read" on public.leave_roles for select to authenticated using (public.leave_is_member(org_id));

alter table public.leave_members add column if not exists role_id uuid references public.leave_roles (id) on delete set null;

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
  end if;
  begin
    if p_id is null then
      insert into public.leave_roles (org_id, name, base, can_approve, can_export, approves_own)
      values (p_org, v_name, p_base, not v_view and coalesce(p_can_approve, false), coalesce(p_can_export, false), not v_view and coalesce(p_approves_own, false)) returning id into v_id;
    else
      update public.leave_roles set name = v_name, base = p_base, can_approve = not v_view and coalesce(p_can_approve, false), can_export = coalesce(p_can_export, false), approves_own = not v_view and coalesce(p_approves_own, false)
      where id = p_id returning id into v_id;
      -- everyone who has the role follows the change
      update public.leave_members m set role = r.base, can_approve = r.can_approve, can_export = r.can_export, approves_own = r.approves_own
      from public.leave_roles r where r.id = p_id and m.role_id = r.id and m.role <> 'owner' and m.status <> 'removed';
      if public.leave_places_used(p_org) > public.leave_places_limit(p_org) and v_old.base = 'view' and p_base <> 'view' then raise exception 'places_full'; end if;
    end if;
  exception when unique_violation then raise exception 'role_exists';
  end;
  return v_id;
end $$;
revoke all on function public.leave_save_role(uuid, uuid, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.leave_save_role(uuid, uuid, text, text, boolean, boolean, boolean) to authenticated;

-- Deleting a role keeps what people can do today; they just no longer carry the name
create or replace function public.leave_delete_role(p_role uuid) returns void language plpgsql security definer set search_path = public as $$
declare r public.leave_roles%rowtype; v_caller text;
begin
  select * into r from public.leave_roles where id = p_role;
  if not found then raise exception 'not_found'; end if;
  v_caller := public.leave_role(r.org_id);
  if coalesce(v_caller, '') not in ('owner', 'hr') or not public.leave_can_section(r.org_id, 'people') then raise exception 'not_allowed'; end if;
  if r.base = 'hr' and v_caller <> 'owner' then raise exception 'not_allowed'; end if;
  if public.leave_org_locked(r.org_id) then raise exception 'plan_ended'; end if;
  delete from public.leave_roles where id = p_role;
end $$;
revoke all on function public.leave_delete_role(uuid) from public, anon;
grant execute on function public.leave_delete_role(uuid) to authenticated;

-- Give a person a role (null: they go back to a built-in role and keep what they can do now)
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
  update public.leave_members set role = r.base, can_approve = r.can_approve, can_export = r.can_export, approves_own = r.approves_own, role_id = r.id where id = p_member;
end $$;
revoke all on function public.leave_set_member_role(uuid, uuid) from public, anon;
grant execute on function public.leave_set_member_role(uuid, uuid) to authenticated;
