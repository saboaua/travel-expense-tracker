-- Household: share one shopping list and see household grocery spending with a partner (a Pro feature; the owner's Pro covers the household).
-- Run once in the Supabase SQL Editor (safe to run more than once). Run it BEFORE using the Household page.
-- Membership changes only go through the functions below; the tables are read-only for people.

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  currency text not null default 'AWG' check (char_length(currency) = 3),
  split_on boolean not null default false,
  split_from date,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)
);

create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  invited_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (household_id, email)
);

create table if not exists public.household_settlements (
  household_id uuid not null references public.households(id) on delete cascade,
  month date not null,
  settled_by uuid references auth.users(id) on delete set null,
  settled_at timestamptz not null default now(),
  primary key (household_id, month)
);

-- Pro limit: from this day sharing needs Pro. Set to today only the first time the column is added.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pro_limits' and column_name = 'starts_household') then
    alter table public.pro_limits add column starts_household date;
    update public.pro_limits set starts_household = current_date where id = 1;
  end if;
end $$;

-- The shopping list: items can belong to the household and be ticked off by either person.
alter table public.shopping_list_items add column if not exists household_id uuid references public.households(id) on delete set null;
alter table public.shopping_list_items add column if not exists done boolean not null default false;
alter table public.shopping_list_items add column if not exists done_by uuid references auth.users(id) on delete set null;
alter table public.shopping_list_items add column if not exists done_at timestamptz;
alter table public.shopping_list_items add column if not exists added_by uuid default auth.uid();
create index if not exists shopping_list_items_household_idx on public.shopping_list_items (household_id) where household_id is not null;

-- A grocery receipt can be marked Household. It stays in your own budget unless the household shares the cost.
alter table public.grocery_receipts add column if not exists household boolean not null default false;

-- Helpers used by the policies (security definer so the policies never loop on the members table).
create or replace function public.my_household_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

-- Sharing needs Pro from the start day; an admin always has it. Before the start day nothing is locked.
create or replace function public.hh_gate_ok(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select starts_household is null or starts_household > current_date from public.pro_limits where id = 1), true)
      or exists (select 1 from public.profiles where id = p_user and role = 'admin')
      or exists (select 1 from public.user_plans where user_id = p_user and (ends_on is null or ends_on >= current_date))
$$;

-- The household works while its owner's Pro is active. When it ends the household is read-only until Pro returns.
create or replace function public.hh_active(p_household uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.households h where h.id = p_household and public.hh_gate_ok(h.owner_id))
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;
alter table public.household_settlements enable row level security;

drop policy if exists "Read own household" on public.households;
create policy "Read own household" on public.households for select to authenticated using (id in (select public.my_household_ids()));
drop policy if exists "Read household members" on public.household_members;
create policy "Read household members" on public.household_members for select to authenticated using (household_id in (select public.my_household_ids()));
drop policy if exists "Read household invites" on public.household_invites;
create policy "Read household invites" on public.household_invites for select to authenticated using (household_id in (select public.my_household_ids()));
drop policy if exists "Read household settlements" on public.household_settlements;
create policy "Read household settlements" on public.household_settlements for select to authenticated using (household_id in (select public.my_household_ids()));

-- Shopping list: yours, plus the household's. Changing a shared item needs the household to be active.
drop policy if exists "Own shopping list" on public.shopping_list_items;
drop policy if exists "Shopping list read" on public.shopping_list_items;
drop policy if exists "Shopping list add" on public.shopping_list_items;
drop policy if exists "Shopping list change" on public.shopping_list_items;
drop policy if exists "Shopping list remove" on public.shopping_list_items;
create policy "Shopping list read" on public.shopping_list_items for select to authenticated
  using (user_id = (select auth.uid()) or household_id in (select public.my_household_ids()));
create policy "Shopping list add" on public.shopping_list_items for insert to authenticated
  with check (user_id = (select auth.uid()) and (household_id is null or (household_id in (select public.my_household_ids()) and public.hh_active(household_id))));
create policy "Shopping list change" on public.shopping_list_items for update to authenticated
  using ((user_id = (select auth.uid()) and household_id is null) or (household_id in (select public.my_household_ids()) and public.hh_active(household_id)) or user_id = (select auth.uid()))
  with check ((user_id = (select auth.uid()) and (household_id is null or household_id in (select public.my_household_ids()))) or (household_id in (select public.my_household_ids()) and public.hh_active(household_id)));
create policy "Shopping list remove" on public.shopping_list_items for delete to authenticated
  using ((user_id = (select auth.uid()) and household_id is null) or (household_id in (select public.my_household_ids()) and public.hh_active(household_id)) or user_id = (select auth.uid()));

-- Everything the screen needs in one call: who is in, who is invited, whether it is active, which months are settled.
create or replace function public.household_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  hid uuid;
  h public.households;
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
  result jsonb;
begin
  select household_id into hid from public.household_members where user_id = me;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'from', coalesce(nullif(p.first_name, ''), split_part(coalesce(p.full_name, p.email, ''), ' ', 1), 'Someone'))), '[]'::jsonb)
    into result
    from public.household_invites i left join public.profiles p on p.id = i.invited_by
    where i.email = mail and mail <> '';
  if hid is null then
    return jsonb_build_object('household', null, 'my_invites', result, 'can_host', public.hh_gate_ok(me));
  end if;
  select * into h from public.households where id = hid;
  return jsonb_build_object(
    'household', jsonb_build_object('id', h.id, 'owner_id', h.owner_id, 'currency', h.currency, 'split_on', h.split_on, 'split_from', h.split_from, 'active', public.hh_active(h.id)),
    'me', me,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'joined_at', m.joined_at,
        'name', coalesce(nullif(p.first_name, ''), nullif(split_part(coalesce(p.full_name, ''), ' ', 1), ''), split_part(coalesce(p.email, ''), '@', 1), 'Member')) order by m.joined_at), '[]'::jsonb)
      from public.household_members m left join public.profiles p on p.id = m.user_id where m.household_id = hid),
    'invites', case when h.owner_id = me then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email) order by i.created_at), '[]'::jsonb) from public.household_invites i where i.household_id = hid) else '[]'::jsonb end,
    'settled', (select coalesce(jsonb_agg(to_char(s.month, 'YYYY-MM-DD')), '[]'::jsonb) from public.household_settlements s where s.household_id = hid),
    'my_invites', result,
    'can_host', public.hh_gate_ok(me)
  );
end $$;

create or replace function public.household_create(p_currency text default 'AWG') returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); hid uuid;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.household_members where user_id = me) then raise exception 'already_in_household'; end if;
  if not public.hh_gate_ok(me) then raise exception 'pro_needed'; end if;
  insert into public.households (owner_id, currency) values (me, upper(coalesce(nullif(trim(p_currency), ''), 'AWG'))) returning id into hid;
  insert into public.household_members (household_id, user_id, role) values (hid, me, 'owner');
  return hid;
end $$;

create or replace function public.household_invite(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); hid uuid; mail text := lower(trim(coalesce(p_email, '')));
begin
  select household_id into hid from public.household_members where user_id = me and role = 'owner';
  if hid is null then raise exception 'not_owner'; end if;
  if not public.hh_active(hid) then raise exception 'pro_needed'; end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email'; end if;
  if exists (select 1 from auth.users where id = me and lower(email) = mail) then raise exception 'own_email'; end if;
  if (select count(*) from public.household_members where household_id = hid) + (select count(*) from public.household_invites where household_id = hid and email <> mail) >= 5 then raise exception 'household_full'; end if;
  insert into public.household_invites (household_id, email, invited_by) values (hid, mail, me) on conflict (household_id, email) do nothing;
end $$;

create or replace function public.household_accept(p_invite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); inv public.household_invites; mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  select * into inv from public.household_invites where id = p_invite and email = mail;
  if inv.id is null then raise exception 'no_invite'; end if;
  if exists (select 1 from public.household_members where user_id = me) then raise exception 'already_in_household'; end if;
  if not public.hh_active(inv.household_id) then raise exception 'pro_needed'; end if;
  if (select count(*) from public.household_members where household_id = inv.household_id) >= 5 then raise exception 'household_full'; end if;
  insert into public.household_members (household_id, user_id, role) values (inv.household_id, me, 'member');
  delete from public.household_invites where id = inv.id;
end $$;

create or replace function public.household_decline(p_invite uuid) returns void
language sql security definer set search_path = public as $$
  delete from public.household_invites where id = p_invite and (email = lower(coalesce(auth.jwt() ->> 'email', ''))
    or household_id in (select household_id from public.household_members where user_id = auth.uid() and role = 'owner'))
$$;

-- Leaving: a member just leaves. The owner leaving closes the household (shared list items become private to whoever added them).
create or replace function public.household_leave() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); hid uuid; r text;
begin
  select household_id, role into hid, r from public.household_members where user_id = me;
  if hid is null then return; end if;
  if r = 'owner' then
    delete from public.households where id = hid;
  else
    update public.shopping_list_items set household_id = null where household_id = hid and user_id = me;
    delete from public.household_members where household_id = hid and user_id = me;
  end if;
end $$;

create or replace function public.household_remove(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid() and role = 'owner';
  if hid is null then raise exception 'not_owner'; end if;
  if p_user = auth.uid() then raise exception 'use_leave'; end if;
  update public.shopping_list_items set household_id = null where household_id = hid and user_id = p_user;
  delete from public.household_members where household_id = hid and user_id = p_user;
end $$;

-- Cost sharing: equal split. Turning it on counts from the 1st of this month.
create or replace function public.household_set_split(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid() and role = 'owner';
  if hid is null then raise exception 'not_owner'; end if;
  if not public.hh_active(hid) then raise exception 'pro_needed'; end if;
  update public.households set split_on = coalesce(p_on, false), split_from = case when coalesce(p_on, false) then date_trunc('month', current_date)::date else null end where id = hid;
end $$;

create or replace function public.household_settle(p_month date) returns void
language plpgsql security definer set search_path = public as $$
declare hid uuid;
begin
  select household_id into hid from public.household_members where user_id = auth.uid();
  if hid is null then raise exception 'no_household'; end if;
  if not public.hh_active(hid) then raise exception 'pro_needed'; end if;
  insert into public.household_settlements (household_id, month, settled_by) values (hid, date_trunc('month', p_month)::date, auth.uid()) on conflict (household_id, month) do nothing;
end $$;

-- The household's receipts for one month: store, date, total and who paid. Never the items or the photo.
create or replace function public.household_month(p_month date)
returns table (id uuid, paid_by uuid, mine boolean, store text, purchase_date date, total numeric, currency text)
language sql stable security definer set search_path = public as $$
  select r.id, r.user_id, r.user_id = auth.uid(), r.store, r.purchase_date, r.total::numeric, r.currency
  from public.grocery_receipts r
  where r.household
    and coalesce(r.prices_only, false) = false
    and r.purchase_date >= date_trunc('month', p_month)::date
    and r.purchase_date < (date_trunc('month', p_month) + interval '1 month')::date
    and r.user_id in (select m.user_id from public.household_members m where m.household_id in (select public.my_household_ids()))
  order by r.purchase_date desc, r.created_at desc
  limit 500
$$;

-- What the cost split changes in YOUR budget this month, per currency: your share minus what you paid. Nothing when the split is off.
create or replace function public.household_split_adjust(p_month date)
returns table (currency text, amount numeric)
language sql stable security definer set search_path = public as $$
  with h as (
    select hh.id, hh.split_from, (select count(*) from public.household_members m where m.household_id = hh.id) as n
    from public.households hh
    where hh.split_on and hh.split_from is not null and hh.id in (select public.my_household_ids())
  )
  select r.currency, round(sum(r.total)::numeric / greatest(max(h.n), 1) - coalesce(sum(r.total) filter (where r.user_id = auth.uid()), 0)::numeric, 2)
  from public.grocery_receipts r, h
  where r.household
    and coalesce(r.prices_only, false) = false
    and r.purchase_date >= greatest(date_trunc('month', p_month)::date, h.split_from)
    and r.purchase_date < (date_trunc('month', p_month) + interval '1 month')::date
    and r.user_id in (select m.user_id from public.household_members m where m.household_id = h.id)
  group by r.currency
$$;

-- The other people in your household (for the message when you add to the shared list).
create or replace function public.household_others() returns setof uuid
language sql stable security definer set search_path = public as $$
  select m.user_id from public.household_members m
  where m.household_id in (select public.my_household_ids()) and m.user_id <> auth.uid()
    and public.hh_active(m.household_id)
$$;

revoke all on function public.household_state(), public.household_create(text), public.household_invite(text), public.household_accept(uuid), public.household_decline(uuid),
  public.household_leave(), public.household_remove(uuid), public.household_set_split(boolean), public.household_settle(date), public.household_month(date),
  public.household_split_adjust(date), public.household_others(), public.my_household_ids(), public.hh_gate_ok(uuid), public.hh_active(uuid) from public, anon;
grant execute on function public.household_state(), public.household_create(text), public.household_invite(text), public.household_accept(uuid), public.household_decline(uuid),
  public.household_leave(), public.household_remove(uuid), public.household_set_split(boolean), public.household_settle(date), public.household_month(date),
  public.household_split_adjust(date), public.household_others(), public.my_household_ids(), public.hh_gate_ok(uuid), public.hh_active(uuid) to authenticated;

notify pgrst, 'reload schema';
