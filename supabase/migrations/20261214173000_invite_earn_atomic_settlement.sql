-- I/N atomic reward and withdrawal settlement routines.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create or replace function private.in_claim_daily_reward(p_user_id uuid,p_campaign_id uuid)
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare c public.in_reward_campaigns%rowtype; v_day date := (timezone('utc',now()))::date; v_ledger_id uuid; v_amount numeric(12,2);
begin
  if p_user_id is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||p_campaign_id::text||v_day::text,0));
  select * into c from public.in_reward_campaigns where id=p_campaign_id and campaign_type='daily' for update;
  if not found or not c.active or (c.starts_at is not null and c.starts_at>now()) or (c.ends_at is not null and c.ends_at<=now()) then raise exception 'This daily campaign is not active'; end if;
  if not exists(select 1 from public.in_affiliates where user_id=p_user_id and contract_status='active') then raise exception 'Accept the I/N agreement first'; end if;
  if c.reward_usd<=0 then raise exception 'This campaign has no claimable reward'; end if;
  if c.spent_usd+c.reward_usd>c.budget_usd then raise exception 'This campaign reward budget has been exhausted'; end if;
  if exists(select 1 from public.in_daily_claims where user_id=p_user_id and campaign_id=p_campaign_id and claim_day=v_day) then raise exception 'You have already claimed this campaign today'; end if;
  v_amount:=c.reward_usd;
  insert into public.in_earning_ledger(user_id,source_type,source_id,idempotency_key,amount_usd,status,description,cleared_at)
  values(p_user_id,'daily_reward',p_campaign_id::text,'daily:'||p_user_id::text||':'||p_campaign_id::text||':'||v_day::text,v_amount,'cleared',c.title,now())
  returning id into v_ledger_id;
  insert into public.in_daily_claims(user_id,campaign_id,claim_day,ledger_id) values(p_user_id,p_campaign_id,v_day,v_ledger_id);
  update public.in_reward_campaigns set spent_usd=spent_usd+v_amount where id=p_campaign_id;
  return jsonb_build_object('success',true,'amount_usd',v_amount,'ledger_id',v_ledger_id);
end $$;

create or replace function private.in_create_withdrawal(
 p_user_id uuid,p_amount_usd numeric,p_method text,p_currency text,p_country text,p_label text,p_destination text
) returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_cleared numeric(14,2); v_reserved numeric(14,2); v_rate numeric(18,6):=1; v_payout_id uuid; v_request public.in_withdrawal_requests%rowtype;
begin
 if p_user_id is null then raise exception 'Authentication required'; end if;
 if p_amount_usd is null or p_amount_usd<200 then raise exception 'Minimum withdrawal is $200'; end if;
 if p_method not in ('bank_transfer','opay','palmpay','kuda','moniepoint','bitcoin','trust_wallet','other') then raise exception 'Unsupported payout method'; end if;
 if coalesce(trim(p_label),'')='' or coalesce(trim(p_destination),'')='' then raise exception 'Payout destination is required'; end if;
 if not exists(select 1 from public.in_affiliates where user_id=p_user_id and contract_status='active') then raise exception 'An active I/N agreement is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));
 select coalesce(sum(amount_usd),0) into v_cleared from public.in_earning_ledger where user_id=p_user_id and status='cleared';
 select coalesce(sum(amount_usd),0) into v_reserved from public.in_withdrawal_requests where user_id=p_user_id and status in ('pending','under_review','processing');
 if p_amount_usd>v_cleared-v_reserved then raise exception 'Insufficient cleared I/N balance'; end if;
 if upper(p_currency)<>'USD' then
   select usd_to_local into v_rate from public.in_exchange_rates where currency_code=upper(p_currency) and (valid_until is null or valid_until>now());
   if v_rate is null then raise exception 'A current verified exchange rate is not configured for this currency'; end if;
 end if;
 insert into public.in_payout_accounts(user_id,method,country_code,currency_code,account_label,destination)
 values(p_user_id,p_method,coalesce(nullif(p_country,''),'NG'),upper(p_currency),left(p_label,100),jsonb_build_object('address',left(p_destination,500)))
 returning id into v_payout_id;
 insert into public.in_withdrawal_requests(user_id,payout_account_id,amount_usd,quoted_currency,quoted_rate,quoted_amount,status)
 values(p_user_id,v_payout_id,p_amount_usd,upper(p_currency),v_rate,round(p_amount_usd*v_rate,2),'pending')
 returning * into v_request;
 insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details)
 values(p_user_id,'withdrawal_requested','withdrawal',v_request.id::text,jsonb_build_object('amount_usd',p_amount_usd,'currency',upper(p_currency),'method',p_method));
 return jsonb_build_object('success',true,'request_id',v_request.id,'amount_usd',v_request.amount_usd,'quoted_currency',v_request.quoted_currency,'quoted_amount',v_request.quoted_amount,'status',v_request.status);
end $$;

create or replace function private.in_collect_mining_session(p_user_id uuid,p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare s public.in_mining_sessions%rowtype; c public.in_reward_campaigns%rowtype; v_units numeric(18,6); v_ledger_id uuid; v_reward numeric(12,2);
begin
 if p_user_id is null then raise exception 'Authentication required'; end if;
 select * into s from public.in_mining_sessions where id=p_session_id and user_id=p_user_id for update;
 if not found then raise exception 'Mining session not found'; end if;
 if s.status<>'active' then raise exception 'This mining session is not active'; end if;
 if s.ends_at>now() then raise exception 'Your mining session is still running'; end if;
 select * into c from public.in_reward_campaigns where id=s.campaign_id for update;
 if not found then raise exception 'Mining campaign no longer exists'; end if;
 v_units:=greatest(0,coalesce(nullif(c.eligibility->>'units_per_session','')::numeric,1));
 v_reward:=c.reward_usd;
 if v_reward>0 and c.spent_usd+v_reward>c.budget_usd then raise exception 'Mining reward budget has been exhausted'; end if;
 if v_reward>0 then
   insert into public.in_earning_ledger(user_id,source_type,source_id,idempotency_key,amount_usd,status,description,cleared_at)
   values(p_user_id,case when s.asset='gold' then 'gold_mining' else 'diamond_mining' end,s.id::text,'mine:'||s.id::text,v_reward,'cleared',initcap(s.asset)||' mining collection',now())
   returning id into v_ledger_id;
   update public.in_reward_campaigns set spent_usd=spent_usd+v_reward where id=c.id;
 end if;
 insert into public.in_mining_inventory(user_id,gold_units,diamond_units)
 values(p_user_id,case when s.asset='gold' then v_units else 0 end,case when s.asset='diamond' then v_units else 0 end)
 on conflict(user_id) do update set
 gold_units=public.in_mining_inventory.gold_units+excluded.gold_units,
 diamond_units=public.in_mining_inventory.diamond_units+excluded.diamond_units,
 updated_at=now();
 update public.in_mining_sessions set status='collected',units_awarded=v_units,ledger_id=v_ledger_id where id=s.id;
 return jsonb_build_object('success',true,'asset',s.asset,'units_awarded',v_units,'reward_usd',v_reward);
end $$;

revoke all on function private.in_claim_daily_reward(uuid,uuid) from public,anon,authenticated;
revoke all on function private.in_create_withdrawal(uuid,numeric,text,text,text,text,text) from public,anon,authenticated;
revoke all on function private.in_collect_mining_session(uuid,uuid) from public,anon,authenticated;
grant execute on function private.in_claim_daily_reward(uuid,uuid) to service_role;
grant execute on function private.in_create_withdrawal(uuid,numeric,text,text,text,text,text) to service_role;
grant execute on function private.in_collect_mining_session(uuid,uuid) to service_role;
