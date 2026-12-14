-- Fly Abroad Paystack settlement. Only a verified server-side payment can create a booking.
CREATE OR REPLACE FUNCTION private.fly_abroad_create_booking_from_paystack(p_user_id uuid, p_payload jsonb, p_request_key uuid, p_payment_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
AS $function$
declare
  v_payment public.payment_transactions%rowtype;
  v_fee bigint;
  v_flight_type text := coalesce(p_payload->>'flight_type','normal');
  v_tracking_number text;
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
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_user_id is null or p_request_key is null or coalesce(p_payment_reference,'') = '' then
    raise exception 'Payment and booking references are required';
  end if;

  select * into v_payment
  from public.payment_transactions
  where reference=p_payment_reference and user_id=p_user_id
  for update;
  if not found or v_payment.provider <> 'paystack' or v_payment.status <> 'success'
     or v_payment.currency <> 'NGN'
     or v_payment.metadata->>'purpose' <> 'fly_abroad_booking'
     or v_payment.metadata->>'request_key' <> p_request_key::text then
    raise exception 'A verified Fly Abroad Paystack payment is required';
  end if;
  if v_payment.metadata->'booking_payload' is distinct from p_payload then
    raise exception 'The booking details do not match the verified payment';
  end if;

  select id into v_booking_id
  from public.fly_abroad_bookings
  where user_id=p_user_id and request_key=p_request_key;
  if v_booking_id is not null then
    return (select jsonb_build_object('booking_id',id,'booking_reference',booking_reference,
      'tracking_number',(select tracking_number from public.fly_abroad_tracking where booking_id=id),
      'amount_kobo',amount_kobo,'status',status,'payment_reference',payment_reference)
      from public.fly_abroad_bookings where id=v_booking_id);
  end if;

  v_fee := case when v_flight_type='premium' then 500000 else 340000 end;
  if v_flight_type not in ('normal','premium') or v_payment.amount_kobo <> v_fee
     or (v_payment.metadata->>'amount_kobo')::bigint <> v_fee then
    raise exception 'The verified payment amount does not match this flight package';
  end if;
  if coalesce(length(trim(p_payload->>'full_name')),0) < 3
     or coalesce(length(trim(p_payload->>'nationality')),0) < 2
     or coalesce(length(trim(p_payload->>'origin_city')),0) < 2
     or coalesce(length(trim(p_payload->>'destination_city')),0) < 2
     or coalesce(length(trim(p_payload->>'origin_country')),0) < 2
     or coalesce(length(trim(p_payload->>'destination_country')),0) < 2 then
    raise exception 'Complete the required passenger and journey details';
  end if;
  if (p_payload->>'departure_at')::timestamptz <= now() then
    raise exception 'Departure must be in the future';
  end if;
  if p_payload->>'trip_type' not in ('one_way','return') then
    raise exception 'Choose a valid trip type';
  end if;
  if p_payload->>'trip_type'='return'
     and (p_payload->>'return_at')::timestamptz <= (p_payload->>'departure_at')::timestamptz then
    raise exception 'Return date must follow departure';
  end if;
  if p_payload->>'trip_type'='one_way' and nullif(p_payload->>'return_at','') is not null then
    raise exception 'One-way journeys cannot include a return date';
  end if;
  if not exists(select 1 from public.fly_abroad_airlines where id=v_airline and active=true) then
    raise exception 'Select an active simulation airline';
  end if;
  if not exists(select 1 from public.fly_abroad_aircraft where id=v_aircraft and airline_id=v_airline and active=true) then
    raise exception 'Select an active aircraft for this airline';
  end if;
  if not exists(select 1 from public.fly_abroad_pilots where id=v_pilot and active=true and is_simulation=true) then
    raise exception 'Select an active simulation pilot';
  end if;

  v_booking_ref := 'MWF-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.fly_abroad_bookings(
    user_id,request_key,booking_reference,passenger_data,airline_id,aircraft_id,pilot_id,
    origin_country,origin_city,destination_country,destination_city,departure_at,return_at,
    trip_type,flight_type,cabin_class,baggage_count,special_requirements,amount_kobo,payment_reference
  ) values (
    p_user_id,p_request_key,v_booking_ref,
    jsonb_build_object('full_name',trim(p_payload->>'full_name'),
      'date_of_birth',p_payload->>'date_of_birth','nationality',trim(p_payload->>'nationality'),
      'photo_path',p_payload->>'photo_path'),
    v_airline,v_aircraft,v_pilot,trim(p_payload->>'origin_country'),trim(p_payload->>'origin_city'),
    trim(p_payload->>'destination_country'),trim(p_payload->>'destination_city'),
    (p_payload->>'departure_at')::timestamptz,
    case when p_payload->>'trip_type'='return' then (p_payload->>'return_at')::timestamptz else null end,
    p_payload->>'trip_type',v_flight_type,coalesce(p_payload->>'cabin_class','economy'),
    greatest(0,least(10,coalesce((p_payload->>'baggage_count')::integer,1))),
    left(coalesce(p_payload->>'special_requirements',''),1000),v_fee,p_payment_reference
  ) returning id into v_booking_id;

  insert into public.fly_abroad_tracking(booking_id,status,eta)
  values(v_booking_id,'scheduled',(p_payload->>'departure_at')::timestamptz)
  returning tracking_number into v_tracking_number;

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
   jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,
    'tracking_number',v_tracking_number,'passenger_name',trim(p_payload->>'full_name'),
    'date_of_birth',p_payload->>'date_of_birth','nationality',trim(p_payload->>'nationality'),
    'origin_country',trim(p_payload->>'origin_country'),'origin_city',trim(p_payload->>'origin_city'),
    'destination_country',trim(p_payload->>'destination_country'),'destination_city',trim(p_payload->>'destination_city'),
    'departure_at',p_payload->>'departure_at','return_at',p_payload->>'return_at','trip_type',p_payload->>'trip_type',
    'cabin_class',p_payload->>'cabin_class','airline_name',v_airline_name,'airline_color',v_airline_color,
    'aircraft_model',v_aircraft_name,'pilot_name',v_pilot_name,'flight_number',v_flight_no,'seat',v_seat,
    'baggage_count',coalesce((p_payload->>'baggage_count')::integer,1))),
  (v_booking_id,'simulation_boarding_pass','SIM-BP-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
   jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,
    'tracking_number',v_tracking_number,'passenger_name',trim(p_payload->>'full_name'),
    'origin_city',trim(p_payload->>'origin_city'),'destination_city',trim(p_payload->>'destination_city'),
    'departure_at',p_payload->>'departure_at','airline_name',v_airline_name,'airline_color',v_airline_color,
    'aircraft_model',v_aircraft_name,'flight_number',v_flight_no,'seat',v_seat,
    'cabin_class',p_payload->>'cabin_class','gate','SIM-GATE')),
  (v_booking_id,'simulation_ticket','SIM-TK-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
   jsonb_build_object('simulation_notice','SIMULATION ONLY — NOT VALID FOR TRAVEL','booking_reference',v_booking_ref,
    'tracking_number',v_tracking_number,'passenger_name',trim(p_payload->>'full_name'),
    'origin_city',trim(p_payload->>'origin_city'),'destination_city',trim(p_payload->>'destination_city'),
    'departure_at',p_payload->>'departure_at','airline_name',v_airline_name,'airline_color',v_airline_color,
    'aircraft_model',v_aircraft_name,'flight_number',v_flight_no,'seat',v_seat,
    'cabin_class',p_payload->>'cabin_class'));

  return jsonb_build_object('booking_id',v_booking_id,'booking_reference',v_booking_ref,
    'tracking_number',v_tracking_number,'flight_type',v_flight_type,'amount_kobo',v_fee,
    'status','confirmed','payment_reference',p_payment_reference);
end;
$function$


-- Service-role-only public RPC wrapper used by the Paystack Edge Function.
grant usage on schema private to service_role;
create or replace function public.fly_abroad_create_booking_from_paystack(p_user_id uuid,p_payload jsonb,p_request_key uuid,p_payment_reference text)
returns jsonb language sql security invoker set search_path = pg_catalog, public, private, auth, pg_temp
as $wrapper$ select private.fly_abroad_create_booking_from_paystack(p_user_id,p_payload,p_request_key,p_payment_reference); $wrapper$;
revoke all on function public.fly_abroad_create_booking_from_paystack(uuid,jsonb,uuid,text) from public, anon, authenticated;
grant execute on function public.fly_abroad_create_booking_from_paystack(uuid,jsonb,uuid,text) to service_role;
update public.fly_abroad_settings set enabled=true,normal_fee_kobo=340000,premium_fee_kobo=500000,updated_at=now() where id='global';
