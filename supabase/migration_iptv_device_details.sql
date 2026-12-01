-- Migration: IPTV in the client's Subscriptions card. Run in the Supabase SQL Editor (safe to run more than once).
-- Needs migration_iptv_customers.sql first.
-- 1. A company name (Admin > IPTV Clients) shown to clients as "From <company>". Blank means "From your provider".
-- 2. A signed-in client now also sees the MAC address and the portal of their own box. The public share link never does.
--    Order number, donation reference, device ID, location and notes stay hidden from clients.

alter table public.app_settings add column if not exists iptv_company text
  check (iptv_company is null or char_length(iptv_company) <= 60);

drop function if exists public.iptv_customer_view(public.iptv_customers);
drop function if exists public.iptv_subscription_shape(public.iptv_clients);

create or replace function public.iptv_subscription_shape(s public.iptv_clients, p_device boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'plan', s.plan,
    'model', s.model,
    'frequency', s.frequency,
    'date_subscribed', s.date_subscribed,
    'expire_date', s.expire_date,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('renewed_on', r.renewed_on, 'frequency', r.frequency, 'expires_after', r.expires_after) order by r.renewed_on desc, r.created_at desc)
      from public.iptv_renewals r where r.client_id = s.id), '[]'::jsonb)
  ) || case when p_device then jsonb_build_object('mac', s.mac, 'portal', s.portal) else '{}'::jsonb end
$$;

-- owner_name is now the company name, or "your provider" when none is set
create or replace function public.iptv_customer_view(c public.iptv_customers, p_device boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'first_name', split_part(c.name, ' ', 1),
    'owner_name', (select coalesce(nullif(btrim(a.iptv_company), ''), 'your provider') from public.app_settings a limit 1),
    'owner_contact', (select a.iptv_contact from public.app_settings a limit 1),
    'subscriptions', coalesce((select jsonb_agg(public.iptv_subscription_shape(s, p_device) order by s.expire_date, s.created_at) from public.iptv_clients s where s.customer_id = c.id), '[]'::jsonb)
  )
$$;

-- A signed-in client: every record linked to their login, with the details of their own box
create or replace function public.my_iptv_subscriptions()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if coalesce((select a.client_links_disabled from public.app_settings a limit 1), false) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.iptv_customer_view(c, true) order by c.created_at) from public.iptv_customers c where c.client_user_id = auth.uid()), '[]'::jsonb);
end;
$$;

revoke all on function public.iptv_subscription_shape(public.iptv_clients, boolean) from public, anon, authenticated;
revoke all on function public.iptv_customer_view(public.iptv_customers, boolean) from public, anon, authenticated;
revoke all on function public.my_iptv_subscriptions() from public, anon;
grant execute on function public.iptv_subscription_shape(public.iptv_clients, boolean) to service_role;
grant execute on function public.iptv_customer_view(public.iptv_customers, boolean) to service_role;
grant execute on function public.my_iptv_subscriptions() to authenticated;

notify pgrst, 'reload schema';
