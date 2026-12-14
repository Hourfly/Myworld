create or replace function private.in_admin_create_task(p_admin uuid,p_title text,p_description text,p_type text,p_reward numeric,p_budget numeric,p_questions jsonb,p_starts timestamptz,p_ends timestamptz,p_funding_reference text,p_confirmation text)
returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid;
begin
 if not exists(select 1 from public.in_admin_users where user_id=p_admin and role in ('owner','manager')) then raise exception 'Admin permission required'; end if;
 if p_type not in ('survey','microtask','social','sponsored','challenge') then raise exception 'Invalid task type'; end if;
 if p_reward<=0 or p_budget<p_reward then raise exception 'Task budget must cover at least one full reward'; end if;
 if p_type='survey' and p_reward<10 then raise exception 'Every survey must pay at least $10'; end if;
 if coalesce(length(trim(p_funding_reference)),0)<4 or coalesce(length(trim(p_confirmation)),0)<20 then raise exception 'A funding reference and explicit reserve confirmation are required'; end if;
 if p_title is null or length(trim(p_title))<5 then raise exception 'Enter a task title'; end if;
 if jsonb_typeof(coalesce(p_questions,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(p_questions,'[]'::jsonb))<1 or jsonb_array_length(p_questions)>25 then raise exception 'Add between 1 and 25 survey questions'; end if;
 insert into public.in_reward_budgets(budget_name,allocated_usd,committed_usd,active) values('I/N Surveys',p_budget,0,true) on conflict(budget_name) do update set allocated_usd=public.in_reward_budgets.allocated_usd+excluded.allocated_usd,active=true,updated_at=now();
 insert into public.in_reward_funding_events(admin_user_id,budget_name,amount_usd,funding_reference,confirmation) values(p_admin,'I/N Surveys',p_budget,left(trim(p_funding_reference),160),left(trim(p_confirmation),1000));
 insert into public.in_tasks(title,description,task_type,reward_usd,budget_usd,questions,active,verification_mode,starts_at,ends_at) values(left(trim(p_title),160),left(coalesce(p_description,''),3000),p_type,p_reward,p_budget,p_questions,true,'admin_review',coalesce(p_starts,now()),p_ends) returning id into v_id;
 insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(p_admin,'task_published','task',v_id::text,jsonb_build_object('task_type',p_type,'reward_usd',p_reward,'budget_usd',p_budget,'funding_reference',left(trim(p_funding_reference),160)));
 return v_id;
end $$;
revoke all on function private.in_admin_create_task(uuid,text,text,text,numeric,numeric,jsonb,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function private.in_admin_create_task(uuid,text,text,text,numeric,numeric,jsonb,timestamptz,timestamptz,text,text) from public,anon,authenticated;
grant execute on function private.in_admin_create_task(uuid,text,text,text,numeric,numeric,jsonb,timestamptz,timestamptz,text,text) to service_role;