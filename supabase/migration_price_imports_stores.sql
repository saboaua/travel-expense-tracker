-- Shows how many prices each upload added per supermarket on the Community prices page.
alter table public.price_imports add column if not exists stores jsonb;

-- The November 2026 file uploaded before this existed (12 + 46 = 58 rows)
update public.price_imports
   set stores = '{"Ling & Sons Food Market": 12, "Hua Run Supercenter": 46}'::jsonb
 where stores is null and file_name = 'community-prices-2026-11-size-column.xlsx';
