create table if not exists public.job_offer_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  employer_name text not null check (char_length(employer_name) between 2 and 100),
  city text not null check (char_length(city) between 2 and 100),
  company_name text not null check (char_length(company_name) between 2 and 120),
  company_logo_url text,
  employee_name text not null check (char_length(employee_name) between 2 and 100),
  job_title text not null check (char_length(job_title) between 2 and 100),
  department text,
  employer_message text,
  plan text not null default 'free' check (plan in ('free','premium')),
  premium_paid_at timestamptz,
  record_badge boolean not null default false,
  public_token text not null unique default encode(gen_random_bytes(24),'hex'),
  status text not null default 'published' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists job_offer_profiles_owner_idx on public.job_offer_profiles(owner_id,created_at desc);
create index if not exists job_offer_profiles_token_idx on public.job_offer_profiles(public_token);
create table if not exists public.job_offer_messages (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.job_offer_profiles(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  sender_name text not null check (char_length(sender_name) between 2 and 100),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists job_offer_messages_owner_idx on public.job_offer_messages(owner_id,created_at desc);
alter table public.job_offer_profiles enable row level security;
alter table public.job_offer_messages enable row level security;
revoke all on public.job_offer_profiles,public.job_offer_messages from anon,authenticated;
grant select,insert,update,delete on public.job_offer_profiles,public.job_offer_messages to service_role;

create or replace function public.job_offer_wallet_purchase(p_user_id uuid,p_profile_id uuid,p_reference text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_balance bigint; v_profile public.job_offer_profiles%rowtype;
begin
 if coalesce(auth.role(),'') <> 'service_role' then raise exception 'Service role required'; end if;
 if p_user_id is null or p_profile_id is null or p_reference is null then raise exception 'Missing purchase details'; end if;
 select * into v_profile from public.job_offer_profiles where id=p_profile_id and owner_id=p_user_id for update;
 if not found then raise exception 'Job Offer profile not found'; end if;
 if v_profile.plan='premium' and v_profile.premium_paid_at is not null then return jsonb_build_object('success',true,'already_paid',true); end if;
 select balance_kobo into v_balance from public.wallets where user_id=p_user_id and currency='NGN' for update;
 if not found then raise exception 'MyWorld Wallet was not found'; end if;
 if v_balance < 630000 then raise exception 'Insufficient wallet balance'; end if;
 update public.wallets set balance_kobo=balance_kobo-630000,updated_at=now() where user_id=p_user_id and currency='NGN' returning balance_kobo into v_balance;
 update public.job_offer_profiles set plan='premium',premium_paid_at=now(),record_badge=true,updated_at=now() where id=p_profile_id and owner_id=p_user_id;
 insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
 values(p_user_id,'wallet_purchase',p_reference,630000,'NGN','success','myworld_wallet','Job Offer Premium paid from MyWorld Wallet',now(),jsonb_build_object('purpose','job_offer_premium','profile_id',p_profile_id,'payment_method','wallet_balance'));
 return jsonb_build_object('success',true,'balance_kobo',v_balance,'amount_kobo',630000);
end $$;
revoke all on function public.job_offer_wallet_purchase(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.job_offer_wallet_purchase(uuid,uuid,text) to service_role;

 
create table if not exists public.job_offer_employer_access(
 user_id uuid primary key references auth.users(id) on delete cascade,
 employer_name text not null,
 city text not null,
 company_name text not null,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 requested_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id)
);
alter table public.job_offer_employer_access enable row level security;
revoke all on public.job_offer_employer_access from anon,authenticated;
grant select,insert,update,delete on public.job_offer_employer_access to service_role;
