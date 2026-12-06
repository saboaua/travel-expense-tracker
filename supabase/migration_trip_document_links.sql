-- Migration: link documents you already keep (passport, e-visa, driver's license...) to a trip, personal or business.
-- Run in the Supabase SQL Editor (safe to run more than once). Needs migration_documents.sql.
-- A link points at the document, it never copies it: the same passport can sit on every trip, and the Free document limit still counts the files only.

create table if not exists public.trip_document_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_id uuid not null references public.travel_documents(id) on delete cascade,
  trip_id uuid references public.trips(id) on delete cascade,
  personal_trip_id uuid references public.personal_projects(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint trip_document_links_one_trip check ((trip_id is null) <> (personal_trip_id is null))
);
create unique index if not exists trip_document_links_business_uq on public.trip_document_links (document_id, trip_id) where trip_id is not null;
create unique index if not exists trip_document_links_personal_uq on public.trip_document_links (document_id, personal_trip_id) where personal_trip_id is not null;
create index if not exists trip_document_links_user_idx on public.trip_document_links (user_id);

alter table public.trip_document_links enable row level security;
drop policy if exists "Own trip document links" on public.trip_document_links;
create policy "Own trip document links" on public.trip_document_links
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.travel_documents d where d.id = document_id and d.user_id = (select auth.uid()))
    and (trip_id is null or exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())))
    and (personal_trip_id is null or exists (select 1 from public.personal_projects p where p.id = personal_trip_id and p.user_id = (select auth.uid()) and p.kind = 'personal_trip'))
  );
