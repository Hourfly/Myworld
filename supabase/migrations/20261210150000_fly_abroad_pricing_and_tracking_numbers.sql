-- Fly Abroad: fixed normal/premium simulation pricing and generated tracking IDs.
alter table public.fly_abroad_settings
  add column if not exists normal_fee_kobo bigint not null default 340000 check (normal_fee_kobo >= 0),
  add column if not exists premium_fee_kobo bigint not null default 500000 check (premium_fee_kobo >= 0);
update public.fly_abroad_settings set normal_fee_kobo=340000,premium_fee_kobo=500000 where id='global';

alter table public.fly_abroad_bookings
  add column if not exists flight_type text not null default 'normal'
  check (flight_type in ('normal','premium'));

create sequence if not exists public.fly_abroad_tracking_number_seq start with 122;
alter table public.fly_abroad_tracking
  add column if not exists tracking_number text;
update public.fly_abroad_tracking
set tracking_number='MW-'||nextval('public.fly_abroad_tracking_number_seq')::text
where tracking_number is null;
alter table public.fly_abroad_tracking
  alter column tracking_number set default ('MW-'||nextval('public.fly_abroad_tracking_number_seq')::text),
  alter column tracking_number set not null;
create unique index if not exists fly_abroad_tracking_number_uidx on public.fly_abroad_tracking(tracking_number);

-- Wallet RPC replacement is applied in the migration history and charges by flight_type.

-- Keep the privileged wallet mutation in the non-exposed private schema.
create schema if not exists private;
create or replace function private.fly_abroad_create_booking(p_payload jsonb, p_request_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_fee bigint;
  v_flight_type text := coalesce(p_payload->>'flight_type','normal');
  v_tracking_number text;
  v_balance bigint;
  v_reference text;
  v_booking_ref text;
  v_booking_id uuid;
  v_flight_no text;
  v_seat text;
  v_airline_name text;
  v_airline_color text;
  v_aircraft_name text;
  v_pilot_name text;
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
  select case when v_flight_type='premium' then premium_fee_kobo else normal_fee_kobo end
    into v_fee from public.fly_abroad_settings where id='global' and enabled=true;
  if v_flight_type not in ('normal','premium') then raise exception 'Choose a valid flight type'; end if;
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
    origin_country,origin_city,destination_country,destination_city,departure_at,return_at,trip_type,flight_type,cabin_class,baggage_count,
    special_requirements,amount_kobo,payment_reference)
  values(v_user,p_request_key,v_booking_ref,
    jsonb_build_object('full_name',trim(p_payload->>'full_name'),'date_of_birth',p_payload->>'date_of_birth',
      'nationality',trim(p_payload->>'nationality'),'photo_path',p_payload->>'photo_path'),
    v_airline,v_aircraft,v_pilot,trim(p_payload->>'origin_country'),trim(p_payload->>'origin_city'),
    trim(p_payload->>'destination_country'),trim(p_payload->>'destination_city'),
    (p_payload->>'departure_at')::timestamptz,
    case when p_payload->>'trip_type'='return' then (p_payload->>'return_at')::timestamptz else null end,
    p_payload->>'trip_type',v_flight_type,coalesce(p_payload->>'cabin_class','economy'),
    greatest(0,least(10,coalesce((p_payload->>'baggage_count')::integer,1))),
    left(coalesce(p_payload->>'special_requirements',''),1000),v_fee,v_reference)
  returning id into v_booking_id;
  insert into public.fly_abroad_tracking(booking_id,status,eta) values(v_booking_id,'scheduled',(p_payload->>'departure_at')::timestamptz) returning tracking_number into v_tracking_number;
  select a.name,a.brand_color,c.model,p.display_name
    into v_airline_name,v_airline_color,v_aircraft_name,v_pilot_name
    from public.fly_abroad_airlines a
    join public.fly_abroad_aircraft c on c.id=v_aircraft
    join public.fly_abroad_pilots p on p.id=v_pilot
   where a.id=v_airline;
  v_flight_no := 'SIM' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,5));
  v_seat := (floor(random()*25)::int+1)::text || chr(65+floor(random()*6)::int);
  insert into public.fly_abroad_documents(booking_id,document_type,document_number,document_data)
  values
  (v_booking_id,'itinerary','SIM-IT-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
    jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,'tracking_number',v_tracking_number,
      'passenger_name',trim(p_payload->>'full_name'),'date_of_birth',p_payload->>'date_of_birth',
      'nationality',trim(p_payload->>'nationality'),'origin_country',trim(p_payload->>'origin_country'),
      'origin_city',trim(p_payload->>'origin_city'),'destination_country',trim(p_payload->>'destination_country'),
      'destination_city',trim(p_payload->>'destination_city'),'departure_at',p_payload->>'departure_at',
      'return_at',p_payload->>'return_at','trip_type',p_payload->>'trip_type','cabin_class',p_payload->>'cabin_class',
      'airline_name',v_airline_name,'airline_color',v_airline_color,'aircraft_model',v_aircraft_name,
      'pilot_name',v_pilot_name,'flight_number',v_flight_no,'seat',v_seat,'baggage_count',coalesce((p_payload->>'baggage_count')::integer,1))),
  (v_booking_id,'simulation_boarding_pass','SIM-BP-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
    jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,
      'passenger_name',trim(p_payload->>'full_name'),'origin_city',trim(p_payload->>'origin_city'),
      'destination_city',trim(p_payload->>'destination_city'),'departure_at',p_payload->>'departure_at',
      'airline_name',v_airline_name,'airline_color',v_airline_color,'aircraft_model',v_aircraft_name,
      'flight_number',v_flight_no,'seat',v_seat,'cabin_class',p_payload->>'cabin_class','gate','SIM-GATE')),
  (v_booking_id,'simulation_ticket','SIM-TK-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
    jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,
      'passenger_name',trim(p_payload->>'full_name'),'origin_city',trim(p_payload->>'origin_city'),
      'destination_city',trim(p_payload->>'destination_city'),'departure_at',p_payload->>'departure_at',
      'airline_name',v_airline_name,'airline_color',v_airline_color,'aircraft_model',v_aircraft_name,
      'flight_number',v_flight_no,'seat',v_seat,'cabin_class',p_payload->>'cabin_class'));
  return jsonb_build_object('booking_id',v_booking_id,'booking_reference',v_booking_ref,'tracking_number',v_tracking_number,'flight_type',v_flight_type,'amount_kobo',v_fee,'status','confirmed','payment_reference',v_reference);
end;
$$;
revoke all on function private.fly_abroad_create_booking(jsonb,uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.fly_abroad_create_booking(jsonb,uuid) to authenticated;

-- Public RPC is invoker-only and delegates to the private transaction function.
create or replace function public.fly_abroad_create_booking(p_payload jsonb, p_request_key uuid)
returns jsonb
language sql
security invoker
set search_path = pg_catalog, public, private, auth, pg_temp
as $wrapper$
  select private.fly_abroad_create_booking(p_payload, p_request_key);
$wrapper$;
revoke all on function public.fly_abroad_create_booking(jsonb,uuid) from public, anon;
grant execute on function public.fly_abroad_create_booking(jsonb,uuid) to authenticated;
