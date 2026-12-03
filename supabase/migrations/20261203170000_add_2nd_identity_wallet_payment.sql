create or replace function public.myworld_2nd_identity_wallet_purchase(p_user_id uuid, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_balance bigint;
  v_existing public.payment_transactions%rowtype;
  v_amount constant bigint := 280000;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_user_id is null then raise exception 'Sign in to purchase a generation.'; end if;
  if p_reference is null or length(trim(p_reference)) < 12 or length(p_reference) > 100 then
    raise exception 'Invalid 2ND Identity payment reference.';
  end if;

  select * into v_existing from public.payment_transactions where reference = p_reference;
  if found then
    if v_existing.user_id <> p_user_id
       or v_existing.provider <> 'wallet_purchase'
       or v_existing.status <> 'success'
       or v_existing.amount_kobo <> v_amount
       or v_existing.metadata->>'purpose' <> '2nd_identity_generation'
       or v_existing.metadata->>'payment_method' <> 'wallet_balance' then
      raise exception 'This payment reference has already been used.';
    end if;
    select balance_kobo into v_balance from public.wallets where user_id = p_user_id and currency = 'NGN';
    return jsonb_build_object('success',true,'already_paid',true,'reference',p_reference,'balance_kobo',v_balance);
  end if;

  select balance_kobo into v_balance
  from public.wallets
  where user_id = p_user_id and currency = 'NGN'
  for update;
  if not found then raise exception 'MyWorld Wallet was not found.'; end if;
  if v_balance < v_amount then
    raise exception 'Insufficient MyWorld Wallet balance. Add funds or choose Paystack.';
  end if;

  update public.wallets
  set balance_kobo = balance_kobo - v_amount, updated_at = now()
  where user_id = p_user_id and currency = 'NGN'
  returning balance_kobo into v_balance;

  insert into public.payment_transactions
    (user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
  values
    (p_user_id,'wallet_purchase',p_reference,v_amount,'NGN','success','myworld_wallet',
     '2ND Identity generation paid from MyWorld Wallet',now(),
     jsonb_build_object('purpose','2nd_identity_generation','payment_method','wallet_balance'));

  return jsonb_build_object('success',true,'reference',p_reference,'amount_kobo',v_amount,'balance_kobo',v_balance);
end;
$function$;

revoke all on function public.myworld_2nd_identity_wallet_purchase(uuid,text) from public, anon, authenticated;
grant execute on function public.myworld_2nd_identity_wallet_purchase(uuid,text) to service_role;