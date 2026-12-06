-- Adds a Tools category to receipt lines (counts as Shopping in the budget). Rename or hide it in Admin > Receipt Categories > Grocery.
-- Run in the Supabase SQL Editor after migration_shopping_categories.sql. Safe to run more than once.
insert into public.grocery_categories (name, icon, sort_order, area) values ('Tools', 'wrench', 20, 'shopping')
on conflict (name) do nothing;
