-- Expose narrowly granted RPC wrappers for the authenticated I/N Edge Function.
create or replace function public.in_claim_daily_reward(p_user_id uuid,p_campaign_id uuid)
returns jsonb language sql security invoker set search_path=public,private,pg_temp as $$
  select private.in_claim_daily_reward(p_user_id,p_campaign_id);
$$;
create or replace function public.in_create_withdrawal(p_user_id uuid,p_amount_usd numeric,p_method text,p_currency text,p_country text,p_label text,p_destination text)
returns jsonb language sql security invoker set search_path=public,private,pg_temp as $$
  select private.in_create_withdrawal(p_user_id,p_amount_usd,p_method,p_currency,p_country,p_label,p_destination);
$$;
create or replace function public.in_collect_mining_session(p_user_id uuid,p_session_id uuid)
returns jsonb language sql security invoker set search_path=public,private,pg_temp as $$
  select private.in_collect_mining_session(p_user_id,p_session_id);
$$;
revoke all on function public.in_claim_daily_reward(uuid,uuid) from public,anon,authenticated;
revoke all on function public.in_create_withdrawal(uuid,numeric,text,text,text,text,text) from public,anon,authenticated;
revoke all on function public.in_collect_mining_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.in_claim_daily_reward(uuid,uuid) to service_role;
grant execute on function public.in_create_withdrawal(uuid,numeric,text,text,text,text,text) to service_role;
grant execute on function public.in_collect_mining_session(uuid,uuid) to service_role;
