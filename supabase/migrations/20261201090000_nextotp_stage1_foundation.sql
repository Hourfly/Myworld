-- NextOTP Stage 1: supplier onboarding, provider catalog, inventory and pricing foundation.
-- Additive migration: does not alter existing MyWorld feature tables.

create schema if not exists private;

create or replace function private.nextotp_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'ugohjeremiah16@gmail.com';
$$;

revoke all on function private.nextotp_is_admin() from public;
grant usage on schema private to authenticated;
grant execute on function private.nextotp_is_admin() to authenticated;

create table if not exists public.nh_suppliers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 100),
  business_name text check (business_name is null or char_length(business_name) <= 150),
  country_iso2 char(2) not null check (country_iso2 ~ '^[A-Z]{2}$'),
  supplier_type text not null check (supplier_type in ('independent','wholesale')),
  connection_preference text not null check (connection_preference in ('api','gateway','both')),
  application_notes text not null default '' check (char_length(application_notes) <= 2000),
  application_status text not null default 'pending' check (application_status in ('pending','approved','rejected','suspended')),
  verification_status text not null default 'unverified' check (verification_status in ('unverified','in_review','verified','failed')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nh_provider_catalog (
  id uuid primary key default gen_random_uuid(),
  provider_key text not null unique check (provider_key ~ '^[a-z0-9][a-z0-9_-]{1,60}$'),
  display_name text not null check (char_length(display_name) between 2 and 100),
  provider_type text not null default 'wholesale' check (provider_type in ('wholesale','gateway')),
  supported_countries text[] not null default '{}',
  supported_capabilities text[] not null default '{sms}',
  supports_resale boolean not null default false,
  resale_terms_url text,
  is_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (supported_capabilities <@ array['sms','voice','mms']::text[])
);

create table if not exists public.nh_supplier_connections (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.nh_suppliers(id) on delete cascade,
  provider_id uuid references public.nh_provider_catalog(id) on delete restrict,
  connection_type text not null check (connection_type in ('api','gateway')),
  connection_name text not null check (char_length(connection_name) between 2 and 100),
  connection_status text not null default 'pending' check (connection_status in ('pending','testing','connected','failed','suspended')),
  secret_reference text,
  public_config jsonb not null default '{}'::jsonb,
  last_health_check timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(public_config) = 'object')
);

create table if not exists public.nh_virtual_numbers (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.nh_suppliers(id) on delete restrict,
  connection_id uuid references public.nh_supplier_connections(id) on delete restrict,
  source_type text not null check (source_type in ('independent','wholesale')),
  phone_number text not null check (phone_number ~ '^\+[1-9][0-9]{6,14}$'),
  country_iso2 char(2) not null check (country_iso2 ~ '^[A-Z]{2}$'),
  capabilities text[] not null default '{sms}',
  rental_options_minutes integer[] not null default '{60,1440,10080}',
  provider_number_reference text,
  inventory_status text not null default 'pending' check (inventory_status in ('pending','approved','available','reserved','rented','suspended','unavailable')),
  admin_review_note text check (admin_review_note is null or char_length(admin_review_note) <= 1000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (phone_number),
  check (capabilities <@ array['sms','voice','mms']::text[]),
  check (cardinality(rental_options_minutes) between 1 and 12),
  check (0 < all(rental_options_minutes))
);

create table if not exists public.nh_number_pricing (
  id uuid primary key default gen_random_uuid(),
  number_id uuid not null unique references public.nh_virtual_numbers(id) on delete cascade,
  supplier_price_minor bigint not null check (supplier_price_minor >= 0),
  customer_price_minor bigint check (customer_price_minor is null or customer_price_minor > 0),
  currency char(3) not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  commission_mode text not null default 'percentage' check (commission_mode in ('percentage','fixed','combined')),
  commission_value numeric(12,4) not null default 0 check (commission_value >= 0 and commission_value <= 100),
  commission_fixed_minor bigint not null default 0 check (commission_fixed_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.nh_module_settings (
  setting_key text primary key check (setting_key ~ '^[a-z][a-z0-9_]{1,80}$'),
  setting_value jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(setting_value) in ('object','array','string','number','boolean'))
);

create table if not exists public.nh_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 2 and 100),
  target_type text not null check (char_length(target_type) between 2 and 80),
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (jsonb_typeof(details) = 'object')
);

create index if not exists nh_suppliers_status_created_idx
  on public.nh_suppliers(application_status, created_at desc);
create index if not exists nh_connections_supplier_status_idx
  on public.nh_supplier_connections(supplier_id, connection_status);
create index if not exists nh_numbers_status_country_idx
  on public.nh_virtual_numbers(inventory_status, country_iso2, created_at desc);
create index if not exists nh_numbers_supplier_created_idx
  on public.nh_virtual_numbers(supplier_id, created_at desc);
create index if not exists nh_number_pricing_currency_idx
  on public.nh_number_pricing(currency, customer_price_minor);
create index if not exists nh_audit_created_idx
  on public.nh_admin_audit_logs(created_at desc);

create or replace function public.nh_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists nh_suppliers_touch_updated_at on public.nh_suppliers;
create trigger nh_suppliers_touch_updated_at before update on public.nh_suppliers
for each row execute function public.nh_touch_updated_at();

drop trigger if exists nh_provider_catalog_touch_updated_at on public.nh_provider_catalog;
create trigger nh_provider_catalog_touch_updated_at before update on public.nh_provider_catalog
for each row execute function public.nh_touch_updated_at();

drop trigger if exists nh_supplier_connections_touch_updated_at on public.nh_supplier_connections;
create trigger nh_supplier_connections_touch_updated_at before update on public.nh_supplier_connections
for each row execute function public.nh_touch_updated_at();

drop trigger if exists nh_virtual_numbers_touch_updated_at on public.nh_virtual_numbers;
create trigger nh_virtual_numbers_touch_updated_at before update on public.nh_virtual_numbers
for each row execute function public.nh_touch_updated_at();

drop trigger if exists nh_number_pricing_touch_updated_at on public.nh_number_pricing;
create trigger nh_number_pricing_touch_updated_at before update on public.nh_number_pricing
for each row execute function public.nh_touch_updated_at();

drop trigger if exists nh_module_settings_touch_updated_at on public.nh_module_settings;
create trigger nh_module_settings_touch_updated_at before update on public.nh_module_settings
for each row execute function public.nh_touch_updated_at();

alter table public.nh_suppliers enable row level security;
alter table public.nh_provider_catalog enable row level security;
alter table public.nh_supplier_connections enable row level security;
alter table public.nh_virtual_numbers enable row level security;
alter table public.nh_number_pricing enable row level security;
alter table public.nh_module_settings enable row level security;
alter table public.nh_admin_audit_logs enable row level security;

drop policy if exists nh_suppliers_owner_select on public.nh_suppliers;
create policy nh_suppliers_owner_select on public.nh_suppliers
for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists nh_suppliers_owner_apply on public.nh_suppliers;
create policy nh_suppliers_owner_apply on public.nh_suppliers
for insert to authenticated with check (
  user_id = (select auth.uid())
  and application_status = 'pending'
  and verification_status = 'unverified'
  and reviewed_by is null
  and reviewed_at is null
);

drop policy if exists nh_suppliers_admin_all on public.nh_suppliers;
create policy nh_suppliers_admin_all on public.nh_suppliers
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_provider_catalog_enabled_select on public.nh_provider_catalog;
create policy nh_provider_catalog_enabled_select on public.nh_provider_catalog
for select to authenticated using (is_enabled = true);

drop policy if exists nh_provider_catalog_admin_all on public.nh_provider_catalog;
create policy nh_provider_catalog_admin_all on public.nh_provider_catalog
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_connections_owner_select on public.nh_supplier_connections;
create policy nh_connections_owner_select on public.nh_supplier_connections
for select to authenticated using (
  exists (select 1 from public.nh_suppliers s where s.id = supplier_id and s.user_id = (select auth.uid()))
);

drop policy if exists nh_connections_owner_insert on public.nh_supplier_connections;
create policy nh_connections_owner_insert on public.nh_supplier_connections
for insert to authenticated with check (
  connection_status = 'pending'
  and exists (select 1 from public.nh_suppliers s
    where s.id = supplier_id and s.user_id = (select auth.uid()) and s.application_status = 'approved')
);

drop policy if exists nh_connections_admin_all on public.nh_supplier_connections;
create policy nh_connections_admin_all on public.nh_supplier_connections
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_numbers_public_available_select on public.nh_virtual_numbers;
create policy nh_numbers_public_available_select on public.nh_virtual_numbers
for select to authenticated using (inventory_status = 'available');

drop policy if exists nh_numbers_owner_select on public.nh_virtual_numbers;
create policy nh_numbers_owner_select on public.nh_virtual_numbers
for select to authenticated using (
  exists (select 1 from public.nh_suppliers s where s.id = supplier_id and s.user_id = (select auth.uid()))
);

drop policy if exists nh_numbers_owner_insert on public.nh_virtual_numbers;
create policy nh_numbers_owner_insert on public.nh_virtual_numbers
for insert to authenticated with check (
  inventory_status = 'pending'
  and exists (select 1 from public.nh_suppliers s
    where s.id = supplier_id and s.user_id = (select auth.uid()) and s.application_status = 'approved')
);

drop policy if exists nh_numbers_admin_all on public.nh_virtual_numbers;
create policy nh_numbers_admin_all on public.nh_virtual_numbers
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_pricing_available_select on public.nh_number_pricing;
create policy nh_pricing_available_select on public.nh_number_pricing
for select to authenticated using (
  exists (select 1 from public.nh_virtual_numbers n where n.id = number_id and n.inventory_status = 'available')
);

drop policy if exists nh_pricing_owner_select on public.nh_number_pricing;
create policy nh_pricing_owner_select on public.nh_number_pricing
for select to authenticated using (
  exists (select 1 from public.nh_virtual_numbers n join public.nh_suppliers s on s.id = n.supplier_id
    where n.id = number_id and s.user_id = (select auth.uid()))
);

drop policy if exists nh_pricing_owner_insert on public.nh_number_pricing;
create policy nh_pricing_owner_insert on public.nh_number_pricing
for insert to authenticated with check (
  customer_price_minor is null
  and commission_mode = 'percentage'
  and commission_value = 0
  and commission_fixed_minor = 0
  and exists (select 1 from public.nh_virtual_numbers n join public.nh_suppliers s on s.id = n.supplier_id
    where n.id = number_id and n.inventory_status = 'pending' and s.user_id = (select auth.uid())
      and s.application_status = 'approved')
);

drop policy if exists nh_pricing_admin_all on public.nh_number_pricing;
create policy nh_pricing_admin_all on public.nh_number_pricing
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_settings_admin_all on public.nh_module_settings;
create policy nh_settings_admin_all on public.nh_module_settings
for all to authenticated
using ((select private.nextotp_is_admin()))
with check ((select private.nextotp_is_admin()));

drop policy if exists nh_audit_admin_select on public.nh_admin_audit_logs;
create policy nh_audit_admin_select on public.nh_admin_audit_logs
for select to authenticated using ((select private.nextotp_is_admin()));

grant select, insert, update on public.nh_suppliers to authenticated;
grant select, insert, update, delete on public.nh_provider_catalog to authenticated;
grant select, insert, update, delete on public.nh_supplier_connections to authenticated;
grant select, insert, update, delete on public.nh_virtual_numbers to authenticated;
grant select, insert, update, delete on public.nh_number_pricing to authenticated;
grant select, insert, update, delete on public.nh_module_settings to authenticated;
grant select on public.nh_admin_audit_logs to authenticated;

insert into public.nh_module_settings(setting_key, setting_value)
values
  ('supplier_approval_required', '{"enabled":true}'::jsonb),
  ('commission_default', '{"mode":"percentage","percentage":20,"fixed_minor":0,"currency":"NGN"}'::jsonb),
  ('automatic_settlement_enabled', '{"enabled":false}'::jsonb),
  ('marketplace_countries', '{"enabled":[]}'::jsonb)
on conflict (setting_key) do nothing;
