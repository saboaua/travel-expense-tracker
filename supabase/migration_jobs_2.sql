-- Invoices for jobs: a materials list, invoices with labor and material lines, sending details, and marking an invoice paid (which makes it a receipt).
-- Owner, HR and Approver (the managers) work with invoices. Employees do not see them. Creating and changing invoices is Business Pro ('invoicing').
-- Needs migration_jobs_1.sql.

-- 1. A new plan feature key
alter table public.leave_org_features drop constraint if exists leave_org_features_feature_check;
alter table public.leave_org_features add constraint leave_org_features_feature_check
  check (feature in ('export', 'ai_scans', 'self_approve', 'audit_full', 'schedule_tools', 'jobs_unlimited', 'invoicing'));

-- 2. What goes on every invoice: how to reach the business and how to pay it. Only the owner sets these.
alter table public.leave_orgs add column if not exists contact_phone text check (contact_phone is null or char_length(contact_phone) <= 40);
alter table public.leave_orgs add column if not exists contact_email text check (contact_email is null or char_length(contact_email) <= 160);
alter table public.leave_orgs add column if not exists contact_address text check (contact_address is null or char_length(contact_address) <= 200);
alter table public.leave_orgs add column if not exists pay_instructions text check (pay_instructions is null or char_length(pay_instructions) <= 500);
alter table public.leave_orgs add column if not exists currency text not null default 'AWG' check (currency ~ '^[A-Z]{3}$');

create or replace function public.jobs_set_profile(p_org uuid, p_phone text, p_email text, p_address text, p_pay text, p_currency text) returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.leave_role(p_org), '') <> 'owner' then raise exception 'not_allowed'; end if;
  update public.leave_orgs set contact_phone = nullif(btrim(p_phone), ''), contact_email = nullif(btrim(p_email), ''), contact_address = nullif(btrim(p_address), ''),
    pay_instructions = nullif(btrim(p_pay), ''), currency = coalesce(nullif(upper(btrim(p_currency)), ''), 'AWG') where id = p_org;
end $$;

-- 3. The materials list: what the business sells, so a line can be added to an invoice in one tap
create table if not exists public.job_materials (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  unit text not null default 'each' check (char_length(unit) between 1 and 20),
  price numeric(12, 2) not null default 0 check (price >= 0),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists job_materials_org_idx on public.job_materials (org_id, archived, name);
alter table public.job_materials enable row level security;
drop policy if exists "job_materials managers" on public.job_materials;
create policy "job_materials managers" on public.job_materials for all to authenticated using (public.jobs_can_edit(org_id)) with check (public.jobs_can_edit(org_id));

-- 4. Invoices and their lines
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  number int not null,
  client_id uuid not null references public.job_clients(id) on delete restrict,
  job_id uuid references public.jobs(id) on delete set null,
  issue_date date not null default current_date,
  due_date date,
  currency text not null default 'AWG' check (currency ~ '^[A-Z]{3}$'),
  tax_pct numeric(5, 2) not null default 0 check (tax_pct between 0 and 100),
  discount numeric(12, 2) not null default 0 check (discount >= 0),
  notes text check (notes is null or char_length(notes) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  total numeric(12, 2) not null default 0,
  paid_on date,
  paid_method text check (paid_method is null or paid_method in ('cash', 'transfer', 'card', 'other')),
  paid_note text check (paid_note is null or char_length(paid_note) <= 200),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (org_id, number)
);
create index if not exists invoices_org_idx on public.invoices (org_id, issue_date desc);
create index if not exists invoices_client_idx on public.invoices (client_id);
create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  org_id uuid not null references public.leave_orgs(id) on delete cascade,
  kind text not null default 'other' check (kind in ('labor', 'material', 'other')),
  description text not null check (char_length(btrim(description)) between 1 and 200),
  qty numeric(10, 2) not null check (qty > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  sort int not null default 0
);
create index if not exists invoice_lines_invoice_idx on public.invoice_lines (invoice_id, sort);
alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
drop policy if exists "invoices read" on public.invoices;
create policy "invoices read" on public.invoices for select to authenticated using (public.jobs_can_edit(org_id));
drop policy if exists "invoices delete draft" on public.invoices;
create policy "invoices delete draft" on public.invoices for delete to authenticated using (public.jobs_can_edit(org_id) and status = 'draft');
drop policy if exists "invoice_lines read" on public.invoice_lines;
create policy "invoice_lines read" on public.invoice_lines for select to authenticated using (public.jobs_can_edit(org_id));
-- No insert or update policies: invoices are written through the functions below, which keep the number, the lines and the total in step.

-- 5. Save an invoice and its lines in one go. Creating or changing one needs Business Pro. A paid or voided invoice is locked.
create or replace function public.invoice_save(p_org uuid, p_id uuid, p_client uuid, p_job uuid, p_issue date, p_due date, p_currency text, p_tax numeric, p_discount numeric, p_notes text, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_sub numeric; v_total numeric; v_status text; l jsonb; i int := 0;
begin
  if not public.jobs_can_edit(p_org) then raise exception 'not_allowed'; end if;
  if not public.leave_feature_on(p_org, 'invoicing') then raise exception 'plan_feature'; end if;
  if not public.jobs_client_ok(p_org, p_client) then raise exception 'not_allowed'; end if;
  if p_job is not null and not exists (select 1 from public.jobs where id = p_job and org_id = p_org) then raise exception 'not_allowed'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'no_lines'; end if;
  select coalesce(sum(round((x->>'qty')::numeric * (x->>'unit_price')::numeric, 2)), 0) into v_sub from jsonb_array_elements(p_lines) x;
  v_total := round(greatest(v_sub - coalesce(p_discount, 0), 0) * (1 + coalesce(p_tax, 0) / 100), 2);
  if v_id is null then
    perform pg_advisory_xact_lock(hashtext(p_org::text));
    insert into public.invoices (org_id, number, client_id, job_id, issue_date, due_date, currency, tax_pct, discount, notes, total)
      values (p_org, coalesce((select max(number) from public.invoices where org_id = p_org), 0) + 1, p_client, p_job, coalesce(p_issue, current_date), p_due, upper(p_currency), coalesce(p_tax, 0), coalesce(p_discount, 0), nullif(btrim(p_notes), ''), v_total)
      returning id into v_id;
  else
    select status into v_status from public.invoices where id = v_id and org_id = p_org;
    if v_status is null then raise exception 'not_allowed'; end if;
    if v_status in ('paid', 'void') then raise exception 'invoice_locked'; end if;
    update public.invoices set client_id = p_client, job_id = p_job, issue_date = coalesce(p_issue, issue_date), due_date = p_due, currency = upper(p_currency),
      tax_pct = coalesce(p_tax, 0), discount = coalesce(p_discount, 0), notes = nullif(btrim(p_notes), ''), total = v_total where id = v_id;
    delete from public.invoice_lines where invoice_id = v_id;
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    insert into public.invoice_lines (invoice_id, org_id, kind, description, qty, unit_price, sort)
      values (v_id, p_org, coalesce(l->>'kind', 'other'), l->>'description', (l->>'qty')::numeric, (l->>'unit_price')::numeric, i);
  end loop;
  return v_id;
end $$;

-- 6. Sent, back to draft, or void (a void invoice keeps its number). A paid one is changed with invoice_unpay.
create or replace function public.invoice_set_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  if p_status not in ('draft', 'sent', 'void') then raise exception 'bad_status'; end if;
  select * into inv from public.invoices where id = p_id;
  if not found or not public.jobs_can_edit(inv.org_id) then raise exception 'not_allowed'; end if;
  if inv.status = 'paid' then raise exception 'invoice_locked'; end if;
  update public.invoices set status = p_status where id = p_id;
end $$;

-- 7. Paid: when, how, and a note (a transfer reference, "cash at the door"). The invoice becomes a receipt.
create or replace function public.invoice_pay(p_id uuid, p_on date, p_method text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_id;
  if not found or not public.jobs_can_edit(inv.org_id) then raise exception 'not_allowed'; end if;
  if inv.status = 'void' then raise exception 'invoice_locked'; end if;
  if p_method not in ('cash', 'transfer', 'card', 'other') then raise exception 'bad_method'; end if;
  update public.invoices set status = 'paid', paid_on = coalesce(p_on, current_date), paid_method = p_method, paid_note = nullif(btrim(p_note), '') where id = p_id;
end $$;
create or replace function public.invoice_unpay(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_id;
  if not found or not public.jobs_can_edit(inv.org_id) then raise exception 'not_allowed'; end if;
  update public.invoices set status = 'sent', paid_on = null, paid_method = null, paid_note = null where id = p_id and status = 'paid';
end $$;

revoke all on function public.jobs_set_profile(uuid, text, text, text, text, text), public.invoice_save(uuid, uuid, uuid, uuid, date, date, text, numeric, numeric, text, jsonb),
  public.invoice_set_status(uuid, text), public.invoice_pay(uuid, date, text, text), public.invoice_unpay(uuid) from public, anon;
grant execute on function public.jobs_set_profile(uuid, text, text, text, text, text), public.invoice_save(uuid, uuid, uuid, uuid, date, date, text, numeric, numeric, text, jsonb),
  public.invoice_set_status(uuid, text), public.invoice_pay(uuid, date, text, text), public.invoice_unpay(uuid) to authenticated;
