-- Fly Abroad simulation foundation. Additive only; does not alter existing MyWorld tables.
create table public.fly_abroad_settings (
  id text primary key default 'global' check (id = 'global'),
  enabled boolean not null default false,
  simulation_fee_kobo bigint not null default 0 check (simulation_fee_kobo >= 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  updated_at timestamptz not null default now()
);
insert into public.fly_abroad_settings(id) values ('global') on conflict (id) do nothing;

create table public.fly_abroad_airlines (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  brand_color text not null default '#3157D5',
  logo_url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.fly_abroad_aircraft (
  id uuid primary key default gen_random_uuid(),
  airline_id uuid not null references public.fly_abroad_airlines(id) on delete cascade,
  model text not null,
  registration text not null,
  capacity integer not null default 180 check (capacity between 1 and 900),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.fly_abroad_pilots (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  profile_note text,
  avatar_url text,
  active boolean not null default true,
  is_simulation boolean not null default true check (is_simulation = true),
  created_at timestamptz not null default now()
);

create table public.fly_abroad_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_key uuid not null,
  booking_reference text not null unique,
  passenger_data jsonb not null default '{}'::jsonb,
  airline_id uuid not null references public.fly_abroad_airlines(id),
  aircraft_id uuid not null references public.fly_abroad_aircraft(id),
  pilot_id uuid not null references public.fly_abroad_pilots(id),
  origin_country text not null,
  origin_city text not null,
  destination_country text not null,
  destination_city text not null,
  departure_at timestamptz not null,
  return_at timestamptz,
  trip_type text not null check (trip_type in ('one_way','return')),
  cabin_class text not null default 'economy' check (cabin_class in ('economy','premium_economy','business','first')),
  baggage_count integer not null default 1 check (baggage_count between 0 and 10),
  special_requirements text,
  amount_kobo bigint not null check (amount_kobo > 0),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_reference text not null unique,
  status text not null default 'confirmed' check (status in ('confirmed','in_progress','completed','cancelled')),
  created_at timestamptz not null default now(),
  unique(user_id, request_key),
  check (return_at is null or return_at > departure_at),
  check ((trip_type = 'one_way' and return_at is null) or (trip_type = 'return' and return_at is not null))
);

create table public.fly_abroad_documents (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.fly_abroad_bookings(id) on delete cascade,
  document_type text not null check (document_type in ('itinerary','simulation_boarding_pass','simulation_ticket')),
  document_number text not null unique,
  document_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(booking_id, document_type)
);
create table public.fly_abroad_tracking (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null unique references public.fly_abroad_bookings(id) on delete cascade,
  progress_percent numeric not null default 0 check (progress_percent between 0 and 100),
  latitude numeric,
  longitude numeric,
  altitude_ft integer,
  speed_knots integer,
  status text not null default 'scheduled' check (status in ('scheduled','boarding','departed','in_flight','approaching','landed')),
  eta timestamptz,
  updated_at timestamptz not null default now()
);
create table public.fly_abroad_messages (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.fly_abroad_bookings(id) on delete cascade,
  sender_user_id uuid references auth.users(id) on delete set null,
  sender_role text not null check (sender_role in ('passenger','admin')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

alter table public.fly_abroad_settings enable row level security;
alter table public.fly_abroad_airlines enable row level security;
alter table public.fly_abroad_aircraft enable row level security;
alter table public.fly_abroad_pilots enable row level security;
alter table public.fly_abroad_bookings enable row level security;
alter table public.fly_abroad_documents enable row level security;
alter table public.fly_abroad_tracking enable row level security;
alter table public.fly_abroad_messages enable row level security;

create policy "Fly Abroad settings visible to signed-in users" on public.fly_abroad_settings for select to authenticated using (true);
create policy "Fly Abroad admins manage settings" on public.fly_abroad_settings for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Active Fly Abroad airlines visible" on public.fly_abroad_airlines for select to authenticated using (active or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Fly Abroad admins manage airlines" on public.fly_abroad_airlines for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Active Fly Abroad aircraft visible" on public.fly_abroad_aircraft for select to authenticated using (active or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Fly Abroad admins manage aircraft" on public.fly_abroad_aircraft for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Active Fly Abroad pilots visible" on public.fly_abroad_pilots for select to authenticated using (active or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Fly Abroad admins manage pilots" on public.fly_abroad_pilots for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Passengers read their Fly Abroad bookings" on public.fly_abroad_bookings for select to authenticated using (user_id = (select auth.uid()) or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Passengers read their Fly Abroad documents" on public.fly_abroad_documents for select to authenticated using (exists(select 1 from public.fly_abroad_bookings b where b.id = booking_id and (b.user_id = (select auth.uid()) or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com')));
create policy "Passengers read their Fly Abroad tracking" on public.fly_abroad_tracking for select to authenticated using (exists(select 1 from public.fly_abroad_bookings b where b.id = booking_id and (b.user_id = (select auth.uid()) or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com')));
create policy "Fly Abroad admins manage tracking" on public.fly_abroad_tracking for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');
create policy "Passengers read their Fly Abroad messages" on public.fly_abroad_messages for select to authenticated using (exists(select 1 from public.fly_abroad_bookings b where b.id = booking_id and (b.user_id = (select auth.uid()) or (select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com')));
create policy "Passengers send Fly Abroad messages" on public.fly_abroad_messages for insert to authenticated with check (sender_user_id = (select auth.uid()) and sender_role = 'passenger' and exists(select 1 from public.fly_abroad_bookings b where b.id = booking_id and b.user_id = (select auth.uid())));
create policy "Fly Abroad admins manage messages" on public.fly_abroad_messages for all to authenticated using ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com') with check ((select auth.jwt()->>'email') = 'ugohjeremiah16@gmail.com');

create or replace function public.fly_abroad_create_booking(p_payload jsonb, p_request_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_fee bigint;
  v_balance bigint;
  v_reference text;
  v_booking_ref text;
  v_booking_id uuid;
  v_airline uuid := (p_payload->>'airline_id')::uuid;
  v_aircraft uuid := (p_payload->>'aircraft_id')::uuid;
  v_pilot uuid := (p_payload->>'pilot_id')::uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if p_request_key is null then raise exception 'Request key required'; end if;
  select id into v_booking_id from public.fly_abroad_bookings where user_id=v_user and request_key=p_request_key;
  if v_booking_id is not null then
    return (select jsonb_build_object('booking_id',id,'booking_reference',booking_reference,'amount_kobo',amount_kobo,'status',status) from public.fly_abroad_bookings where id=v_booking_id);
  end if;
  select simulation_fee_kobo into v_fee from public.fly_abroad_settings where id='global' and enabled=true;
  if v_fee is null or v_fee <= 0 then raise exception 'Fly Abroad simulation bookings are not enabled yet'; end if;
  if coalesce(length(trim(p_payload->>'full_name')),0) < 3
     or coalesce(length(trim(p_payload->>'nationality')),0) < 2
     or coalesce(length(trim(p_payload->>'origin_city')),0) < 2
     or coalesce(length(trim(p_payload->>'destination_city')),0) < 2
     or coalesce(length(trim(p_payload->>'origin_country')),0) < 2
     or coalesce(length(trim(p_payload->>'destination_country')),0) < 2 then
    raise exception 'Complete the required passenger and journey details';
  end if;
  if (p_payload->>'departure_at')::timestamptz <= now() then raise exception 'Departure must be in the future'; end if;
  if p_payload->>'trip_type' = 'return' and (p_payload->>'return_at')::timestamptz <= (p_payload->>'departure_at')::timestamptz then raise exception 'Return date must follow departure'; end if;
  if not exists(select 1 from public.fly_abroad_airlines where id=v_airline and active=true) then raise exception 'Select an active simulation airline'; end if;
  if not exists(select 1 from public.fly_abroad_aircraft where id=v_aircraft and airline_id=v_airline and active=true) then raise exception 'Select an active aircraft for this airline'; end if;
  if not exists(select 1 from public.fly_abroad_pilots where id=v_pilot and active=true and is_simulation=true) then raise exception 'Select an active simulation pilot'; end if;
  update public.wallets set balance_kobo=balance_kobo-v_fee,updated_at=now()
    where user_id=v_user and currency='NGN' and balance_kobo>=v_fee returning balance_kobo into v_balance;
  if v_balance is null then raise exception 'Insufficient MyWorld wallet balance'; end if;
  v_reference := 'FLY-' || upper(replace(gen_random_uuid()::text,'-',''));
  v_booking_ref := 'MWF-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,paid_at,metadata)
  values(v_user,'wallet',v_reference,v_fee,'NGN','success','fly_abroad',now(),jsonb_build_object('service','fly_abroad','request_key',p_request_key));
  insert into public.fly_abroad_bookings(user_id,request_key,booking_reference,passenger_data,airline_id,aircraft_id,pilot_id,
    origin_country,origin_city,destination_country,destination_city,departure_at,return_at,trip_type,cabin_class,baggage_count,
    special_requirements,amount_kobo,payment_reference)
  values(v_user,p_request_key,v_booking_ref,
    jsonb_build_object('full_name',trim(p_payload->>'full_name'),'date_of_birth',p_payload->>'date_of_birth',
      'nationality',trim(p_payload->>'nationality'),'photo_path',p_payload->>'photo_path'),
    v_airline,v_aircraft,v_pilot,trim(p_payload->>'origin_country'),trim(p_payload->>'origin_city'),
    trim(p_payload->>'destination_country'),trim(p_payload->>'destination_city'),
    (p_payload->>'departure_at')::timestamptz,
    case when p_payload->>'trip_type'='return' then (p_payload->>'return_at')::timestamptz else null end,
    p_payload->>'trip_type',coalesce(p_payload->>'cabin_class','economy'),
    greatest(0,least(10,coalesce((p_payload->>'baggage_count')::integer,1))),
    left(coalesce(p_payload->>'special_requirements',''),1000),v_fee,v_reference)
  returning id into v_booking_id;
  insert into public.fly_abroad_tracking(booking_id,status,eta) values(v_booking_id,'scheduled',(p_payload->>'departure_at')::timestamptz);
  return jsonb_build_object('booking_id',v_booking_id,'booking_reference',v_booking_ref,'amount_kobo',v_fee,'status','confirmed','payment_reference',v_reference);
end;
$$;
revoke all on function public.fly_abroad_create_booking(jsonb,uuid) from public, anon;
grant execute on function public.fly_abroad_create_booking(jsonb,uuid) to authenticated;

insert into public.fly_abroad_airlines(name,slug,brand_color)
values ('BlueJet Airways','bluejet-airways','#2458D3'),('CloudWing Air','cloudwing-air','#0D8B91')
on conflict (slug) do nothing;
insert into public.fly_abroad_aircraft(airline_id,model,registration)
select a.id,x.model,x.registration from public.fly_abroad_airlines a
cross join (values ('Airbus A320','SIM-A320-01'),('Boeing 737-800','SIM-B738-02')) x(model,registration)
where a.slug in ('bluejet-airways','cloudwing-air') and not exists(select 1 from public.fly_abroad_aircraft c where c.airline_id=a.id and c.registration=x.registration);
insert into public.fly_abroad_pilots(display_name,profile_note)
select x.name,'Fictional pilot profile for Fly Abroad simulation only.'
from (values ('Captain Alex Morgan'),('Captain Daniel Rivers'),('Captain Sofia Bennett')) x(name)
where not exists(select 1 from public.fly_abroad_pilots p where p.display_name=x.name);


-- Private passenger photo storage. Files are isolated by authenticated user folder.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('fly-abroad-private','fly-abroad-private',false,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy "Fly Abroad passengers upload their own photo" on storage.objects
for insert to authenticated with check (bucket_id='fly-abroad-private' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Fly Abroad passengers read their own photo" on storage.objects
for select to authenticated using (bucket_id='fly-abroad-private' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select auth.jwt()->>'email')='ugohjeremiah16@gmail.com'));
