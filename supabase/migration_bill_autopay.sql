-- Automatic bank payment for utility bills.
-- A bill can carry the date your bank will pay it (auto_pay_on); the daily job marks it paid on that day.
-- utility_autopay remembers "every month for this kind of bill" so new bills (also from email) get the schedule.
alter table public.utility_bills add column if not exists auto_pay_on date;

create table if not exists public.utility_autopay (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  day smallint not null check (day between 1 and 31),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table public.utility_autopay enable row level security;
drop policy if exists "own autopay select" on public.utility_autopay;
drop policy if exists "own autopay insert" on public.utility_autopay;
drop policy if exists "own autopay update" on public.utility_autopay;
drop policy if exists "own autopay delete" on public.utility_autopay;
create policy "own autopay select" on public.utility_autopay for select using (auth.uid() = user_id);
create policy "own autopay insert" on public.utility_autopay for insert with check (auth.uid() = user_id);
create policy "own autopay update" on public.utility_autopay for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own autopay delete" on public.utility_autopay for delete using (auth.uid() = user_id);
