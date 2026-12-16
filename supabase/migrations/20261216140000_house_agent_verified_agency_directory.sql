alter table public.house_agent_directory
  add column if not exists official_logo_url text,
  add column if not exists branch_address text,
  add column if not exists branch_phone text,
  add column if not exists verification_source_url text,
  add column if not exists is_verified boolean not null default false,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references auth.users(id);

create index if not exists house_agent_directory_country_verified_idx
  on public.house_agent_directory (country_code, is_verified, active, sort_order, agency_name);

comment on column public.house_agent_directory.is_verified is
  'Only records manually checked by a MyWorld administrator against an authoritative company or official branch source may be shown to applicants.';
comment on column public.house_agent_directory.verification_source_url is
  'Public official company branch page or authoritative business registration source used by an administrator to verify this listing.';
