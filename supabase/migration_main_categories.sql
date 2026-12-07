-- Personal section: every receipt-line and quick-spend category belongs to a main category (Food, Shopping, Home...).
-- Run in the Supabase SQL Editor. Safe to run more than once. Changes no totals: it only adds a label.
alter table public.grocery_categories add column if not exists main text;
alter table public.quick_spend_categories add column if not exists main text;

update public.grocery_categories set main = case
  when name in ('Produce','Meat & Seafood','Dairy & Eggs','Bakery','Pantry','Beverages','Snacks','Frozen') then 'Food'
  when name in ('Clothing','Electronics','Toys & games','Stationery & art','Shopping') then 'Shopping'
  when name in ('Household','Tools','Garden & hardware','Pool') then 'Home'
  when name in ('Pharmacy','Personal Care') then 'Health & care'
  when name = 'Pet' then 'Leisure'
  else 'Savings & other' end
where main is null;

update public.quick_spend_categories set main = case
  when name in ('Coffee & snacks','Street food') then 'Food'
  when name = 'Transport' then 'Transport'
  when name = 'Personal care' then 'Health & care'
  when name = 'House' then 'Home'
  else 'Savings & other' end
where main is null;

notify pgrst, 'reload schema';
