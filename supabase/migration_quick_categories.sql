-- Migration: Quick spend categories. The category buttons on Quick spend become an editable list in Admin > Categories > Quick spend.
-- Run in the Supabase SQL Editor (safe to run more than once). Needs migration_audit_fixes.sql first (it adds the categories.manage permission).
-- House and Other are built in: the app keeps them on the page even if they are switched off, because House opens the house fields.
-- A spend saved under a category you later delete keeps its name.

create table if not exists public.quick_spend_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 1 and 60),
  icon text not null default 'tag',
  enabled boolean not null default true,
  sort_order int not null default 100,
  created_at timestamptz default now()
);

insert into public.quick_spend_categories (name, icon, sort_order) values
  ('Coffee & snacks', 'coffee', 1),
  ('Street food', 'utensils', 2),
  ('Transport', 'bus', 3),
  ('Personal care', 'sparkles', 4),
  ('House', 'home', 5),
  ('Other', 'tag', 6)
on conflict (name) do nothing;

alter table public.quick_spend_categories enable row level security;

drop policy if exists "Authenticated can read quick spend categories" on public.quick_spend_categories;
create policy "Authenticated can read quick spend categories"
  on public.quick_spend_categories for select
  to authenticated
  using (true);

drop policy if exists "Category managers manage quick spend categories" on public.quick_spend_categories;
create policy "Category managers manage quick spend categories"
  on public.quick_spend_categories for all
  to authenticated
  using (public.has_permission('categories.manage'))
  with check (public.has_permission('categories.manage'));

notify pgrst, 'reload schema';
