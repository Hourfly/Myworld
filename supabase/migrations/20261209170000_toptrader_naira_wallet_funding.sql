create table if not exists private.learn_trading_wallet_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_kobo bigint not null check (amount_kobo >= 10000),
  ngn_per_usd numeric(18,6) not null check (ngn_per_usd > 0),
  amount_usd numeric(18,2) not null check (amount_usd >= 1),
  expires_at timestamptz not null default now() + interval '5 minutes',
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists learn_trading_wallet_quotes_user_idx on private.learn_trading_wallet_quotes(user_id,created_at desc);
alter table private.learn_trading_wallet_quotes enable row level security;
revoke all on private.learn_trading_wallet_quotes from anon,authenticated;

create or replace function public.myworld_learn_trading_wallet_fund(
 p_action text,p_user_id uuid,p_amount_kobo bigint default null,p_ngn_per_usd numeric default null,
 p_quote_id uuid default null,p_limit_usd numeric default 5000
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 v_quote private.learn_trading_wallet_quotes%rowtype;
 v_wallet_balance bigint;
 v_balance numeric(18,2);
 v_reserved numeric(18,2):=0;
 v_reference text;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service role required'; end if;
 if p_user_id is null then raise exception 'User required'; end if;
 if p_limit_usd is null or p_limit_usd<1 or p_limit_usd>1000000 then raise exception 'Invalid virtual funds limit'; end if;
 insert into private.learn_trading_accounts(user_id) values(p_user_id) on conflict(user_id) do nothing;
 perform pg_advisory_xact_lock(hashtext(p_user_id::text));
 if p_action='quote' then
  if p_amount_kobo is null or p_amount_kobo<10000 or p_amount_kobo>100000000000 then raise exception 'Enter an amount from ₦100 to ₦1,000,000,000.'; end if;
  if p_ngn_per_usd is null or p_ngn_per_usd<=0 or p_ngn_per_usd>10000000 then raise exception 'A valid USD/NGN rate is required.'; end if;
  select balance_usd into v_balance from private.learn_trading_accounts where user_id=p_user_id for update;
  v_quote.amount_usd:=round((p_amount_kobo::numeric/100)/p_ngn_per_usd,2);
  if v_quote.amount_usd<1 then raise exception 'This amount converts to less than $1. Increase the naira amount.'; end if;
  select coalesce(sum((metadata->>'virtual_usd')::numeric),0) into v_reserved from public.payment_transactions
   where user_id=p_user_id and status='pending' and metadata->>'purpose'='learn_trading_virtual_funds'
   and created_at>=now()-interval '24 hours';
  if coalesce(v_balance,0)+v_reserved+v_quote.amount_usd>p_limit_usd then raise exception 'This top-up exceeds your current virtual funds limit, including pending Paystack purchases.'; end if;
  insert into private.learn_trading_wallet_quotes(user_id,amount_kobo,ngn_per_usd,amount_usd)
   values(p_user_id,p_amount_kobo,p_ngn_per_usd,v_quote.amount_usd) returning * into v_quote;
  return jsonb_build_object('quote_id',v_quote.id,'amount_kobo',v_quote.amount_kobo,'amount_naira',v_quote.amount_kobo::numeric/100,
   'ngn_per_usd',v_quote.ngn_per_usd,'amount_usd',v_quote.amount_usd,'expires_at',v_quote.expires_at);
 elsif p_action='fund' then
  if p_quote_id is null then raise exception 'A valid funding quote is required.'; end if;
  select * into v_quote from private.learn_trading_wallet_quotes where id=p_quote_id and user_id=p_user_id
   and consumed_at is null and expires_at>now() for update;
  if not found then raise exception 'This funding quote has expired or has already been used. Please request a new quote.'; end if;
  insert into public.wallets(user_id,balance_kobo,currency) values(p_user_id,0,'NGN') on conflict(user_id) do nothing;
  select balance_kobo into v_wallet_balance from public.wallets where user_id=p_user_id for update;
  select balance_usd into v_balance from private.learn_trading_accounts where user_id=p_user_id for update;
  select coalesce(sum((metadata->>'virtual_usd')::numeric),0) into v_reserved from public.payment_transactions
   where user_id=p_user_id and status='pending' and metadata->>'purpose'='learn_trading_virtual_funds'
   and created_at>=now()-interval '24 hours';
  if coalesce(v_balance,0)+v_reserved+v_quote.amount_usd>p_limit_usd then raise exception 'This top-up exceeds your current virtual funds limit, including pending Paystack purchases.'; end if;
  if coalesce(v_wallet_balance,0)<v_quote.amount_kobo then raise exception 'Insufficient MyWorld wallet balance. Top up your MyWorld wallet or choose Paystack.'; end if;
  update public.wallets set balance_kobo=balance_kobo-v_quote.amount_kobo,updated_at=now() where user_id=p_user_id;
  update private.learn_trading_accounts set balance_usd=balance_usd+v_quote.amount_usd,total_purchased_usd=total_purchased_usd+v_quote.amount_usd,updated_at=now()
   where user_id=p_user_id returning balance_usd into v_balance;
  v_reference:='MWTW-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,20));
  insert into private.learn_trading_ledger(user_id,entry_type,amount_usd,balance_after_usd,reference,metadata)
   values(p_user_id,'purchase',v_quote.amount_usd,v_balance,v_reference,jsonb_build_object('source','myworld_wallet','quote_id',v_quote.id,'amount_kobo',v_quote.amount_kobo,'ngn_per_usd',v_quote.ngn_per_usd));
  insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
   values(p_user_id,'wallet_purchase',v_reference,v_quote.amount_kobo,'NGN','success','myworld_wallet','Internal MyWorld wallet to Toptrader Binance conversion',now(),
    jsonb_build_object('purpose','learn_trading_wallet_funds','virtual_usd',v_quote.amount_usd,'ngn_per_usd',v_quote.ngn_per_usd,'quote_id',v_quote.id,'source','myworld_wallet'));
  update private.learn_trading_wallet_quotes set consumed_at=now() where id=v_quote.id;
  return jsonb_build_object('success',true,'reference',v_reference,'amount_kobo',v_quote.amount_kobo,'amount_naira',v_quote.amount_kobo::numeric/100,
   'ngn_per_usd',v_quote.ngn_per_usd,'credited_usd',v_quote.amount_usd,'balance_usd',v_balance,'wallet_balance_kobo',v_wallet_balance-v_quote.amount_kobo);
 else raise exception 'Unknown Toptrader wallet funding action.';
 end if;
end;
$function$;
revoke all on function public.myworld_learn_trading_wallet_fund(text,uuid,bigint,numeric,uuid,numeric) from public,anon,authenticated;
grant execute on function public.myworld_learn_trading_wallet_fund(text,uuid,bigint,numeric,uuid,numeric) to service_role;
