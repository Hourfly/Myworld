-- Booking.fly administration workflow
alter table public.fly_abroad_bookings
  add column if not exists admin_review_status text not null default 'pending',
  add column if not exists admin_note text,
  add column if not exists reschedule_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.fly_abroad_bookings'::regclass
      and conname='fly_abroad_bookings_admin_review_status_check'
  ) then
    alter table public.fly_abroad_bookings
      add constraint fly_abroad_bookings_admin_review_status_check
      check (admin_review_status in ('pending','approved','cancelled'));
  end if;
end $$;

create or replace function public.booking_fly_admin_manage_booking(
  p_booking_id uuid,
  p_action text,
  p_reason text default null,
  p_departure_at timestamptz default null,
  p_return_at timestamptz default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_booking public.fly_abroad_bookings%rowtype;
  v_title text;
  v_body text;
  v_event text;
begin
  if auth.uid() is null or lower(coalesce(auth.jwt()->>'email','')) <> 'ugohjeremiah16@gmail.com' then
    raise exception 'Administrator access required';
  end if;

  select * into v_booking
  from public.fly_abroad_bookings
  where id=p_booking_id
  for update;

  if not found then raise exception 'Booking not found'; end if;

  if p_action='approve' then
    update public.fly_abroad_bookings
      set admin_review_status='approved', status='confirmed',
          admin_note=nullif(left(trim(coalesce(p_reason,'')),500),'')
      where id=p_booking_id;
    v_title := 'Booking approved';
    v_body := 'Your Booking.fly journey '||v_booking.booking_reference||' has been approved. Your simulation documents are available in My journeys.';
  elsif p_action='cancel' then
    update public.fly_abroad_bookings
      set admin_review_status='cancelled', status='cancelled',
          admin_note=nullif(left(trim(coalesce(p_reason,'')),500),'')
      where id=p_booking_id;
    v_title := 'Booking cancelled';
    v_body := 'We are sorry. Your Booking.fly journey '||v_booking.booking_reference||' has been cancelled. Reason: '||coalesce(nullif(trim(p_reason),''),'Please contact MyWorld support for more information.');
  elsif p_action='reschedule' then
    if p_departure_at is null or p_departure_at <= now() then
      raise exception 'Choose a new departure date and time in the future';
    end if;
    if v_booking.trip_type='return' and (p_return_at is null or p_return_at <= p_departure_at) then
      raise exception 'The return date must be after the new departure date';
    end if;
    if v_booking.trip_type='one_way' and p_return_at is not null then
      raise exception 'A one-way journey cannot have a return date';
    end if;
    update public.fly_abroad_bookings
      set departure_at=p_departure_at, return_at=p_return_at,
          admin_review_status='approved', status='confirmed',
          reschedule_reason=nullif(left(trim(coalesce(p_reason,'')),500),'')
      where id=p_booking_id;
    update public.fly_abroad_tracking
      set eta=p_departure_at, updated_at=now()
      where booking_id=p_booking_id;
    update public.fly_abroad_documents
      set document_data = document_data || jsonb_build_object(
        'departure_at',p_departure_at,
        'return_at',p_return_at,
        'reschedule_reason',coalesce(nullif(trim(p_reason),''),'Schedule updated by Booking.fly operations')
      )
      where booking_id=p_booking_id;
    v_title := 'Your flight has been rescheduled';
    v_body := 'We are sorry for the change. Your Booking.fly journey '||v_booking.booking_reference||
      ' now departs '||to_char(p_departure_at at time zone 'UTC','DD Mon YYYY, HH24:MI')||
      ' UTC. Reason: '||coalesce(nullif(trim(p_reason),''),'Schedule adjustment by Booking.fly operations')||'. Please review your updated documents.';
  else
    raise exception 'Unsupported booking action';
  end if;

  v_event := 'bookingfly:'||p_booking_id::text||':'||p_action||':'||extract(epoch from clock_timestamp())::text;
  insert into public.user_notifications(user_id,event_key,type,title,body,data)
  values (
    v_booking.user_id,v_event,'account',v_title,v_body,
    jsonb_build_object('service','booking_fly','booking_id',p_booking_id,'booking_reference',v_booking.booking_reference,'action',p_action)
  );

  return jsonb_build_object('success',true,'booking_id',p_booking_id,'action',p_action);
end;
$$;

revoke all on function public.booking_fly_admin_manage_booking(uuid,text,text,timestamptz,timestamptz) from public;
grant execute on function public.booking_fly_admin_manage_booking(uuid,text,text,timestamptz,timestamptz) to authenticated;
