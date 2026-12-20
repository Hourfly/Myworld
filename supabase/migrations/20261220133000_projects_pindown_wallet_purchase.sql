-- Atomic MyWorld wallet payment for PINSDOWN paid collection downloads.
-- Called only by the authenticated projects-marketplace Edge Function using service_role.
create or replace function public.projects_pay_with_wallet(p_user_id uuid, p_post_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_post public.projects_posts%rowtype;
  v_balance bigint;
  v_existing public.projects_downloads%rowtype;
  v_reference text := 'PRJW_' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,24));
begin
  if p_user_id is null or p_post_id is null then raise exception 'A signed-in user and collection are required.'; end if;
  select * into v_post from public.projects_posts where id=p_post_id and status='published' for update;
  if not found then raise exception 'This collection is no longer available.'; end if;
  if not v_post.is_paid or coalesce(v_post.price_kobo,0)<10000 then raise exception 'This collection does not have a valid paid price.'; end if;
  select * into v_existing from public.projects_downloads where post_id=p_post_id and buyer_id=p_user_id for update;
  if found and v_existing.payment_status='paid' then
    return jsonb_build_object('paid',true,'already_paid',true,'post_id',p_post_id,'reference',v_existing.payment_reference);
  end if;
  insert into public.wallets(user_id,balance_kobo,currency) values(p_user_id,0,'NGN') on conflict(user_id) do nothing;
  select balance_kobo into v_balance from public.wallets where user_id=p_user_id and currency='NGN' for update;
  if coalesce(v_balance,0)<v_post.price_kobo then raise exception 'Insufficient MyWorld Wallet balance. Add funds or choose Paystack.'; end if;
  update public.wallets set balance_kobo=balance_kobo-v_post.price_kobo,updated_at=now() where user_id=p_user_id and currency='NGN';
  insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
  values(p_user_id,'wallet_purchase',v_reference,v_post.price_kobo,'NGN','success','myworld_wallet','PINSDOWN collection paid from MyWorld Wallet',now(),
    jsonb_build_object('purpose','projects_download','post_id',p_post_id,'poster_id',v_post.poster_id,'payment_method','wallet'));
  if v_existing.id is null then
    insert into public.projects_downloads(post_id,buyer_id,poster_id,amount_kobo,payment_reference,payment_status,settlement_status)
    values(p_post_id,p_user_id,v_post.poster_id,v_post.price_kobo,v_reference,'paid','pending');
  else
    update public.projects_downloads set poster_id=v_post.poster_id,amount_kobo=v_post.price_kobo,
      payment_reference=v_reference,payment_status='paid'
    where id=v_existing.id and payment_status<>'paid';
  end if;
  insert into public.user_notifications(user_id,event_key,type,title,body,data)
  values(p_user_id,'projects_download_paid_'||v_reference,'account','PINSDOWN payment successful 🎉',
    'Your MyWorld Wallet payment is confirmed. Your collection is ready to download.',
    jsonb_build_object('room','projects','post_id',p_post_id,'payment_reference',v_reference,'payment_method','wallet'))
  on conflict(user_id,event_key) do nothing;
  return jsonb_build_object('paid',true,'already_paid',false,'post_id',p_post_id,'reference',v_reference,'balance_kobo',v_balance-v_post.price_kobo);
end;
$$;

revoke all on function public.projects_pay_with_wallet(uuid,uuid) from public, anon, authenticated;
grant execute on function public.projects_pay_with_wallet(uuid,uuid) to service_role;
