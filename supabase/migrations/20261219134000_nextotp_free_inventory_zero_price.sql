alter table public.nextotp_inventory
  drop constraint if exists nextotp_inventory_price_kobo_check;
alter table public.nextotp_inventory
  add constraint nextotp_inventory_price_kobo_check
  check (
    (free_eligible = true and price_kobo >= 0)
    or
    (free_eligible = false and price_kobo > 0)
  );
update public.nextotp_inventory
set price_kobo = 0, updated_at = now()
where free_eligible = true and status = 'available';
