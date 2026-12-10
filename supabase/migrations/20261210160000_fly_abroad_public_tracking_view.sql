-- Public tracking projection exposes only fictional flight movement fields, never passenger identity or documents.
create or replace view public.fly_abroad_public_tracking
with (security_barrier=true)
as
select t.tracking_number,
       b.origin_city,b.origin_country,b.destination_city,b.destination_country,
       t.origin_lat,t.origin_lng,t.destination_lat,t.destination_lng,
       t.progress_percent,t.status,t.eta,t.updated_at
from public.fly_abroad_tracking t
join public.fly_abroad_bookings b on b.id=t.booking_id
where b.status <> 'cancelled';
grant select on public.fly_abroad_public_tracking to anon, authenticated;
