-- Your own categories (Other > New type) can sit under a main category (Shopping, Home, Transport...).
-- Run in the Supabase SQL Editor. Safe to run more than once.
alter table public.receipt_types add column if not exists main text;
notify pgrst, 'reload schema';
