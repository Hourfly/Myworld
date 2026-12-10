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
