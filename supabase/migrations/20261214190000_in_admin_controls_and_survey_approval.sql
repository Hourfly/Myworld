-- I/N admin operations, funded campaign controls, survey questionnaires and atomic approvals.
create table if not exists public.in_admin_users (user_id uuid primary key references auth.users(id) on delete cascade,role text not null default 'owner' check(role in ('owner','manager','reviewer')),created_at timestamptz not null default now());
alter table public.in_tasks add column if not exists questions jsonb not null default '[]'::jsonb;
alter table public.in_tasks add column if not exists spent_usd numeric(14,2) not null default 0;
do $$ begin if not exists(select 1 from pg_constraint where conname='in_tasks_spent_budget_check') then alter table public.in_tasks add constraint in_tasks_spent_budget_check check(spent_usd>=0 and spent_usd<=budget_usd); end if; end $$;
alter table public.in_admin_users enable row level security;
create policy "in_admin_users_read_self" on public.in_admin_users for select to authenticated using(user_id=(select auth.uid()));
create table if not exists public.in_reward_funding_events(id uuid primary key default gen_random_uuid(),admin_user_id uuid not null references auth.users(id),budget_name text not null,amount_usd numeric(14,2) not null check(amount_usd>0),funding_reference text not null,confirmation text not null,created_at timestamptz not null default now());
alter table public.in_reward_funding_events enable row level security;
revoke all on public.in_reward_funding_events from anon,authenticated;
revoke all on public.in_admin_users from anon,authenticated;
grant select on public.in_admin_users to authenticated;
create or replace function private.in_admin_create_task(p_admin uuid,p_title text,p_description text,p_type text,p_reward numeric,p_budget numeric,p_questions jsonb,p_starts timestamptz,p_ends timestamptz) returns uuid language plpgsql security definer set search_path=public,private,pg_temp as $$
declare v_id uuid;
begin
 if not exists(select 1 from public.in_admin_users where user_id=p_admin and role in ('owner','manager')) then raise exception 'Admin permission required'; end if;
 if p_type not in ('survey','microtask','social','sponsored','challenge') then raise exception 'Invalid task type'; end if;
 if p_reward<=0 or p_budget<p_reward then raise exception 'Task budget must cover at least one full reward'; end if;
 if p_type='survey' and p_reward<10 then raise exception 'Every survey must pay at least $10'; end if;
 if p_title is null or length(trim(p_title))<5 then raise exception 'Enter a task title'; end if;
 if jsonb_typeof(coalesce(p_questions,'[]'::jsonb))<>'array' or jsonb_array_length(coalesce(p_questions,'[]'::jsonb))<1 or jsonb_array_length(p_questions)>25 then raise exception 'Add between 1 and 25 survey questions'; end if;
 insert into public.in_tasks(title,description,task_type,reward_usd,budget_usd,questions,active,verification_mode,starts_at,ends_at) values(left(trim(p_title),160),left(coalesce(p_description,''),3000),p_type,p_reward,p_budget,p_questions,true,'admin_review',coalesce(p_starts,now()),p_ends) returning id into v_id;
 insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(p_admin,'task_published','task',v_id::text,jsonb_build_object('task_type',p_type,'reward_usd',p_reward,'budget_usd',p_budget));
 return v_id;
end $$;
create or replace function private.in_admin_review_submission(p_admin uuid,p_submission uuid,p_approve boolean,p_note text default '') returns jsonb language plpgsql security definer set search_path=public,private,pg_temp as $$
declare s public.in_task_submissions%rowtype; t public.in_tasks%rowtype; v_ledger uuid;
begin
 if not exists(select 1 from public.in_admin_users where user_id=p_admin and role in ('owner','manager','reviewer')) then raise exception 'Admin permission required'; end if;
 select * into s from public.in_task_submissions where id=p_submission for update; if not found or s.status<>'submitted' then raise exception 'Submission is unavailable or already reviewed'; end if;
 select * into t from public.in_tasks where id=s.task_id for update;
 if not p_approve then update public.in_task_submissions set status='rejected',reviewed_at=now() where id=s.id; insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(p_admin,'task_submission_rejected','task_submission',s.id::text,jsonb_build_object('note',left(coalesce(p_note,''),500))); return jsonb_build_object('success',true,'status','rejected'); end if;
 if t.spent_usd+t.reward_usd>t.budget_usd then raise exception 'This task reward reserve is exhausted'; end if;
 insert into public.in_earning_ledger(user_id,source_type,source_id,idempotency_key,amount_usd,status,description,cleared_at) values(s.user_id,'task',s.id::text,'task-approved:'||s.id::text,t.reward_usd,'cleared',t.title,now()) returning id into v_ledger;
 update public.in_tasks set spent_usd=spent_usd+t.reward_usd where id=t.id; update public.in_task_submissions set status='approved',reviewed_at=now(),ledger_id=v_ledger where id=s.id;
 insert into public.in_audit_logs(actor_user_id,action,entity_type,entity_id,details) values(p_admin,'task_submission_approved','task_submission',s.id::text,jsonb_build_object('reward_usd',t.reward_usd,'ledger_id',v_ledger));
 return jsonb_build_object('success',true,'status','approved','reward_usd',t.reward_usd,'ledger_id',v_ledger);
end $$;
revoke all on function private.in_admin_create_task(uuid,text,text,text,numeric,numeric,jsonb,timestamptz,timestamptz) from public,anon,authenticated;
revoke all on function private.in_admin_review_submission(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function private.in_admin_create_task(uuid,text,text,text,numeric,numeric,jsonb,timestamptz,timestamptz) to service_role;
grant execute on function private.in_admin_review_submission(uuid,uuid,boolean,text) to service_role;
