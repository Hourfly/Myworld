create or replace function private.in_admin_create_reward_campaign(p_admin uuid,p_type text,p_title text,p_description text,p_reward numeric,p_budget numeric,p_reference text,p_confirmation text,p_duration integer)
returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid; v_bucket text;
begin
 if not exists(select 1 from public.in_admin_users where user_id=p_admin and role in ('owner','manager')) then raise exception 'Admin permission required'; end if;
 if p_type not in ('daily','gold_mining','diamond_mining') then raise exception 'Invalid reward campaign type'; end if;
 if p_reward<=0 or p_budget<p_reward then raise exception 'Campaign budget must cover at least one reward'; end if;
 if coalesce(length(trim(p_reference)),0)<4 or coalesce(length(trim(p_confirmation)),0)<20 then raise exception 'A funding reference and explicit reserve confirmation are required'; end if;
 if p_type='daily' and p_reward>1 then raise exception 'Daily reward is capped at $1 per claim'; end if;
 if p_type='gold_mining' and p_reward>0.25 then raise exception 'Gold reward is capped at $0.25 per session'; end if;
 if p_type='diamond_mining' and p_reward>0.50 then raise exception 'Diamond reward is capped at $0.50 per session'; end if;
 v_bucket:=case p_type when 'daily' then 'I/N Daily Rewards' when 'gold_mining' then 'I/N Gold Mining' else 'I/N Diamond Mining' end;
 insert into public.in_reward_budgets(budget_name,allocated_usd,committed_usd,active) values(v_bucket,p_budget,0,true)
 on conflict(budget_name) do update set allocated_usd=public.in_reward_budgets.allocated_usd+excluded.allocated_usd,active=true,updated_at=now();
 insert into public.in_reward_funding_events(admin_user_id,budget_name,amount_usd,funding_reference,confirmation) values(p_admin,v_bucket,p_budget,left(trim(p_reference),160),left(trim(p_confirmation),1000));
 insert into public.in_reward_campaigns(campaign_type,title,description,reward_usd,budget_usd,active,eligibility,starts_at)
 values(p_type,left(trim(p_title),160),left(coalesce(p_description,''),1000),p_reward,p_budget,true,jsonb_build_object('duration_hours',greatest(1,least(168,p_duration)),'units_per_session',1),now()) returning id into v_id;
 insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(p_admin,'reward_campaign_activated','reward_campaign',v_id::text,jsonb_build_object('campaign_type',p_type,'reward_usd',p_reward,'budget_usd',p_budget,'funding_reference',left(trim(p_reference),160)));
 return v_id;
end $$;
revoke all on function private.in_admin_create_reward_campaign(uuid,text,text,text,numeric,numeric,text,text,integer) from public,anon,authenticated;
grant execute on function private.in_admin_create_reward_campaign(uuid,text,text,text,numeric,numeric,text,text,integer) to service_role;