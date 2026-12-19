-- Enforce the NextOTP free-message referral requirement using the existing
-- private affiliate referral ledger. Only the server-side service role may call it.
create or replace function public.nextotp_referral_count(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_user_id is null then raise exception 'User is required'; end if;
  select count(distinct referred_user_id)::integer into v_count
  from private.affiliate_referrals
  where affiliate_user_id = p_user_id
    and referred_user_id <> p_user_id;
  return coalesce(v_count, 0);
end;
$$;
revoke all on function public.nextotp_referral_count(uuid) from public, anon, authenticated;
grant execute on function public.nextotp_referral_count(uuid) to service_role;
