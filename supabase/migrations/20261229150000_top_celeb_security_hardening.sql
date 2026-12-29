-- Top Celeb data is accessed only through the authenticated top-celeb Edge Function.
-- Keep RLS enabled and remove direct Data API table access from browser roles.
revoke all privileges on table
  public.top_celeb_categories,
  public.top_celeb_templates,
  public.top_celeb_instances,
  public.top_celeb_follows,
  public.top_celeb_boosts
from anon, authenticated;

-- Wallet purchases are authenticated-user operations; Paystack settlement is server-only.
revoke all on function public.top_celeb_wallet_purchase(uuid, text) from public, anon;
grant execute on function public.top_celeb_wallet_purchase(uuid, text) to authenticated;

revoke all on function public.top_celeb_paystack_settle(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.top_celeb_paystack_settle(uuid, uuid, text) to service_role;
