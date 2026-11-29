-- SpiderWEB studio: project storage, managed hosting, visitor messaging and assistant settings.
-- The same schema was applied to the connected MyWorld database before this migration was committed.

create table if not exists public.spiderweb_sites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 100),
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  description text not null default '' check (char_length(description) <= 4000),
  logo_url text,
  theme jsonb not null default '{"primary":"#243b53","accent":"#c7a76c","background":"#f7f5f0","surface":"#ffffff","text":"#17212b"}'::jsonb,
  sections jsonb not null default '["about","services","gallery","contact"]'::jsonb,
  contact_address text,
  whatsapp_enabled boolean not null default false,
  whatsapp_number text,
  whatsapp_message text not null default '',
  whatsapp_button_text text not null default 'Chat on WhatsApp',
  status text not null default 'draft' check (status in ('draft','published','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint spiderweb_whatsapp_number_check check (whatsapp_number is null or whatsapp_number ~ '^\+?[0-9]{8,15}$')
);
alter table public.spiderweb_sites add column if not exists url_style text not null default 'path' check (url_style in ('path','subdomain'));

create table if not exists public.spiderweb_hosting_subscriptions (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.spiderweb_sites(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  plan_months integer not null check (plan_months in (3,6,9,12)),
  amount_kobo bigint not null check (amount_kobo > 0),
  payment_method text not null check (payment_method in ('wallet','paystack')),
  payment_reference text unique,
  status text not null default 'pending' check (status in ('pending','active','expired','cancelled')),
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.spiderweb_conversations (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.spiderweb_sites(id) on delete cascade,
  visitor_token_hash text not null,
  visitor_name text not null default 'Website visitor' check (char_length(visitor_name) between 1 and 100),
  visitor_email text,
  status text not null default 'open' check (status in ('open','closed')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(site_id, visitor_token_hash)
);

create table if not exists public.spiderweb_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.spiderweb_conversations(id) on delete cascade,
  sender_role text not null check (sender_role in ('visitor','owner','bot')),
  sender_user_id uuid references auth.users(id) on delete set null,
  body text not null check (char_length(body) between 1 and 4000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.spiderweb_bot_settings (
  site_id uuid primary key references public.spiderweb_sites(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  bot_name text not null default 'Website assistant' check (char_length(bot_name) between 2 and 60),
  welcome_message text not null default 'Hello! How can I help you today?' check (char_length(welcome_message) <= 1000),
  knowledge text not null default '' check (char_length(knowledge) <= 12000),
  updated_at timestamptz not null default now()
);

create index if not exists spiderweb_sites_owner_created_idx on public.spiderweb_sites(owner_id, created_at desc);
create index if not exists spiderweb_sites_slug_status_idx on public.spiderweb_sites(slug, status);
create index if not exists spiderweb_hosting_owner_status_idx on public.spiderweb_hosting_subscriptions(owner_id, status, expires_at desc);
create index if not exists spiderweb_hosting_site_status_idx on public.spiderweb_hosting_subscriptions(site_id, status, expires_at desc);
create index if not exists spiderweb_conversations_site_last_idx on public.spiderweb_conversations(site_id, last_message_at desc);
create index if not exists spiderweb_messages_conversation_created_idx on public.spiderweb_messages(conversation_id, created_at asc);

create or replace function public.spiderweb_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists spiderweb_sites_touch_updated_at on public.spiderweb_sites;
create trigger spiderweb_sites_touch_updated_at before update on public.spiderweb_sites for each row execute function public.spiderweb_touch_updated_at();
drop trigger if exists spiderweb_hosting_touch_updated_at on public.spiderweb_hosting_subscriptions;
create trigger spiderweb_hosting_touch_updated_at before update on public.spiderweb_hosting_subscriptions for each row execute function public.spiderweb_touch_updated_at();
drop trigger if exists spiderweb_bot_touch_updated_at on public.spiderweb_bot_settings;
create trigger spiderweb_bot_touch_updated_at before update on public.spiderweb_bot_settings for each row execute function public.spiderweb_touch_updated_at();

alter table public.spiderweb_sites enable row level security;
alter table public.spiderweb_hosting_subscriptions enable row level security;
alter table public.spiderweb_conversations enable row level security;
alter table public.spiderweb_messages enable row level security;
alter table public.spiderweb_bot_settings enable row level security;

drop policy if exists spiderweb_sites_owner_select on public.spiderweb_sites;
create policy spiderweb_sites_owner_select on public.spiderweb_sites for select to authenticated using (owner_id = (select auth.uid()));
drop policy if exists spiderweb_sites_owner_insert on public.spiderweb_sites;
create policy spiderweb_sites_owner_insert on public.spiderweb_sites for insert to authenticated with check (owner_id = (select auth.uid()));
drop policy if exists spiderweb_sites_owner_update on public.spiderweb_sites;
create policy spiderweb_sites_owner_update on public.spiderweb_sites for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists spiderweb_sites_owner_delete on public.spiderweb_sites;
create policy spiderweb_sites_owner_delete on public.spiderweb_sites for delete to authenticated using (owner_id = (select auth.uid()));

create schema if not exists private;
create or replace function private.spiderweb_has_active_hosting(p_site_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.spiderweb_hosting_subscriptions h
    where h.site_id = p_site_id and h.status = 'active' and h.expires_at > now());
$$;
grant usage on schema private to anon, authenticated;
revoke all on function private.spiderweb_has_active_hosting(uuid) from public;
grant execute on function private.spiderweb_has_active_hosting(uuid) to anon, authenticated;

drop policy if exists spiderweb_sites_public_published on public.spiderweb_sites;
create policy spiderweb_sites_public_published on public.spiderweb_sites for select to anon
using (status = 'published' and private.spiderweb_has_active_hosting(id));

drop policy if exists spiderweb_hosting_owner_select on public.spiderweb_hosting_subscriptions;
create policy spiderweb_hosting_owner_select on public.spiderweb_hosting_subscriptions for select to authenticated using (owner_id = (select auth.uid()));

drop policy if exists spiderweb_conversations_owner_select on public.spiderweb_conversations;
create policy spiderweb_conversations_owner_select on public.spiderweb_conversations for select to authenticated using (
  exists (select 1 from public.spiderweb_sites s where s.id = site_id and s.owner_id = (select auth.uid())));
drop policy if exists spiderweb_conversations_owner_update on public.spiderweb_conversations;
create policy spiderweb_conversations_owner_update on public.spiderweb_conversations for update to authenticated using (
  exists (select 1 from public.spiderweb_sites s where s.id = site_id and s.owner_id = (select auth.uid())))
with check (exists (select 1 from public.spiderweb_sites s where s.id = site_id and s.owner_id = (select auth.uid())));

drop policy if exists spiderweb_messages_owner_select on public.spiderweb_messages;
create policy spiderweb_messages_owner_select on public.spiderweb_messages for select to authenticated using (
  exists (select 1 from public.spiderweb_conversations c join public.spiderweb_sites s on s.id = c.site_id
    where c.id = conversation_id and s.owner_id = (select auth.uid())));

drop policy if exists spiderweb_bot_owner_all on public.spiderweb_bot_settings;
create policy spiderweb_bot_owner_all on public.spiderweb_bot_settings for all to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()) and exists (
  select 1 from public.spiderweb_sites s where s.id = site_id and s.owner_id = (select auth.uid())));

grant select, insert, update, delete on public.spiderweb_sites to authenticated;
grant select on public.spiderweb_sites to anon;
grant select on public.spiderweb_hosting_subscriptions to authenticated;
grant select, update on public.spiderweb_conversations to authenticated;
grant select on public.spiderweb_messages to authenticated;
grant select, insert, update, delete on public.spiderweb_bot_settings to authenticated;

-- Wallet debit and hosting activation run only from the server-side Edge Function.
create or replace function public.spiderweb_wallet_purchase(p_user_id uuid,p_site_id uuid,p_plan_months integer,p_reference text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_amount bigint; v_balance bigint; v_sub public.spiderweb_hosting_subscriptions%rowtype;
begin
  v_amount := case p_plan_months when 3 then 2500000 when 6 then 4500000 when 9 then 7200000 when 12 then 11000000 else null end;
  if v_amount is null then raise exception 'Invalid SpiderWEB hosting plan'; end if;
  if p_reference is null or length(p_reference) < 10 then raise exception 'Invalid payment reference'; end if;
  if exists(select 1 from public.payment_transactions t where t.reference = p_reference) then raise exception 'Payment reference already used'; end if;
  if not exists(select 1 from public.spiderweb_sites s where s.id = p_site_id and s.owner_id = p_user_id) then raise exception 'Website project not found'; end if;
  select w.balance_kobo into v_balance from public.wallets w where w.user_id = p_user_id for update;
  if not found then raise exception 'Wallet not found'; end if;
  if v_balance < v_amount then raise exception 'Insufficient wallet balance'; end if;
  update public.wallets set balance_kobo = balance_kobo - v_amount, updated_at = now() where user_id = p_user_id returning balance_kobo into v_balance;
  insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
  values(p_user_id,'admin',p_reference,v_amount,'NGN','success','spiderweb_wallet','SpiderWEB hosting paid from MyWorld wallet',now(),
    jsonb_build_object('purpose','spiderweb_hosting','site_id',p_site_id,'plan_months',p_plan_months));
  insert into public.spiderweb_hosting_subscriptions(site_id,owner_id,plan_months,amount_kobo,payment_method,payment_reference,status,starts_at,expires_at)
  values(p_site_id,p_user_id,p_plan_months,v_amount,'wallet',p_reference,'active',now(),now()+make_interval(months=>p_plan_months))
  returning * into v_sub;
  return jsonb_build_object('success',true,'balance_kobo',v_balance,'subscription_id',v_sub.id,'expires_at',v_sub.expires_at,'amount_kobo',v_amount);
end;
$$;
revoke all on function public.spiderweb_wallet_purchase(uuid,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.spiderweb_wallet_purchase(uuid,uuid,integer,text) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('spiderweb-assets','spiderweb-assets',true,5242880,array['image/png','image/jpeg','image/webp','image/svg+xml'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists spiderweb_assets_owner_insert on storage.objects;
create policy spiderweb_assets_owner_insert on storage.objects for insert to authenticated
with check(bucket_id='spiderweb-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists spiderweb_assets_owner_update on storage.objects;
create policy spiderweb_assets_owner_update on storage.objects for update to authenticated
using(bucket_id='spiderweb-assets' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check(bucket_id='spiderweb-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists spiderweb_assets_owner_delete on storage.objects;
create policy spiderweb_assets_owner_delete on storage.objects for delete to authenticated
using(bucket_id='spiderweb-assets' and (storage.foldername(name))[1]=(select auth.uid())::text);
