alter table public.fly_abroad_tracking
  add column if not exists origin_lat double precision,
  add column if not exists origin_lng double precision,
  add column if not exists destination_lat double precision,
  add column if not exists destination_lng double precision;
alter table public.fly_abroad_tracking
  add constraint fly_abroad_tracking_origin_lat_range check (origin_lat is null or origin_lat between -90 and 90),
  add constraint fly_abroad_tracking_origin_lng_range check (origin_lng is null or origin_lng between -180 and 180),
  add constraint fly_abroad_tracking_destination_lat_range check (destination_lat is null or destination_lat between -90 and 90),
  add constraint fly_abroad_tracking_destination_lng_range check (destination_lng is null or destination_lng between -180 and 180);
