-- MyWorld I/N Invite & Earn: isolated, additive foundation.
-- No existing MyWorld tables, wallets, payment functions, or shipment workflows are modified.

create table if not exists public.in_affiliates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  referral_code text not null unique,
  contract_version text not null default '2026-12-14-v1',
  contract_accepted_at timestamptz not null default now(),
  contract_status text not null default 'active' check (contract_status in ('active','suspended','closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.in_contract_acceptances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  contract_version text not null,
  accepted_at timestamptz not null default now(),
  unique(user_id, contract_version)
);

create table if not exists public.in_referral_milestones (
  id bigint generated always as identity primary key,
  referral_target integer not null unique check (referral_target > 0),
  cumulative_reward_usd numeric(12,2) not null check (cumulative_reward_usd >= 0),
  active boolean not null default true
);

insert into public.in_referral_milestones(referral_target,cumulative_reward_usd)
values (10,40),(25,150),(50,300),(100,500),(250,900),(500,1200),(1000,2000),(2500,4000),(5000,7500)
on conflict (referral_target) do update set cumulative_reward_usd=excluded.cumulative_reward_usd;

create table if not exists public.in_referrals (
  id uuid primary key default gen_random_uuid(),
  affiliate_user_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  referral_code text not null,
  status text not null default 'registered' check (status in ('registered','verified','qualified','rejected')),
  qualifying_reference text,
  verified_at timestamptz,
  qualified_at timestamptz,
  created_at timestamptz not null default now(),
  check (affiliate_user_id <> referred_user_id)
);
create index if not exists in_referrals_affiliate_status_idx on public.in_referrals(affiliate_user_id,status);

create table if not exists public.in_reward_campaigns (
  id uuid primary key default gen_random_uuid(),
  campaign_type text not null check (campaign_type in ('daily','gold_mining','diamond_mining','task','bonus')),
  title text not null,
  description text not null default '',
  reward_usd numeric(12,2) not null default 0 check (reward_usd >= 0),
  budget_usd numeric(14,2) not null default 0 check (budget_usd >= 0),
  spent_usd numeric(14,2) not null default 0 check (spent_usd >= 0 and spent_usd <= budget_usd),
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default false,
  eligibility jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index if not exists in_reward_campaigns_active_idx on public.in_reward_campaigns(active,campaign_type);

create table if not exists public.in_earning_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('referral_milestone','daily_reward','gold_mining','diamond_mining','task','bonus','withdrawal_reversal','admin_adjustment')),
  source_id text not null,
  idempotency_key text not null unique,
  amount_usd numeric(12,2) not null,
  status text not null default 'pending' check (status in ('pending','cleared','reversed')),
  description text not null default '',
  created_at timestamptz not null default now(),
  cleared_at timestamptz
);
create index if not exists in_earning_ledger_user_status_idx on public.in_earning_ledger(user_id,status,created_at desc);

create table if not exists public.in_daily_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid not null references public.in_reward_campaigns(id),
  claim_day date not null default (timezone('utc',now()))::date,
  ledger_id uuid references public.in_earning_ledger(id),
  created_at timestamptz not null default now(),
  unique(user_id,campaign_id,claim_day)
);

create table if not exists public.in_mining_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset text not null check (asset in ('gold','diamond')),
  campaign_id uuid references public.in_reward_campaigns(id),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active','collected','expired','cancelled')),
  units_awarded numeric(18,6) not null default 0 check (units_awarded >= 0),
  ledger_id uuid references public.in_earning_ledger(id),
  created_at timestamptz not null default now(),
  check (ends_at > started_at)
);
create index if not exists in_mining_sessions_user_idx on public.in_mining_sessions(user_id,status,ends_at);

create table if not exists public.in_mining_inventory (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gold_units numeric(18,6) not null default 0 check (gold_units >= 0),
  diamond_units numeric(18,6) not null default 0 check (diamond_units >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.in_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  task_type text not null default 'sponsored' check (task_type in ('survey','microtask','social','sponsored','challenge')),
  reward_usd numeric(12,2) not null default 0 check (reward_usd >= 0),
  budget_usd numeric(14,2) not null default 0 check (budget_usd >= 0),
  active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  completion_url text,
  verification_mode text not null default 'manual' check (verification_mode in ('manual','provider_callback','admin_review')),
  created_at timestamptz not null default now()
);

create table if not exists public.in_task_submissions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.in_tasks(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  evidence jsonb not null default '{}'::jsonb,
  status text not null default 'submitted' check (status in ('submitted','approved','rejected')),
  ledger_id uuid references public.in_earning_ledger(id),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique(task_id,user_id)
);

create table if not exists public.in_payout_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  method text not null check (method in ('bank_transfer','opay','palmpay','kuda','moniepoint','bitcoin','trust_wallet','other')),
  country_code text not null default 'NG',
  currency_code text not null default 'NGN',
  account_label text not null,
  destination jsonb not null default '{}'::jsonb,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.in_withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payout_account_id uuid not null references public.in_payout_accounts(id),
  amount_usd numeric(12,2) not null check (amount_usd >= 200),
  quoted_currency text not null,
  quoted_rate numeric(18,6) not null check (quoted_rate > 0),
  quoted_amount numeric(18,2) not null check (quoted_amount > 0),
  fee_amount numeric(18,2) not null default 0 check (fee_amount >= 0),
  status text not null default 'pending' check (status in ('pending','under_review','processing','paid','failed','reversed','rejected')),
  provider_reference text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists in_withdrawals_user_idx on public.in_withdrawal_requests(user_id,created_at desc);

create table if not exists public.in_exchange_rates (
  currency_code text primary key,
  country_code text not null,
  usd_to_local numeric(18,6) not null check (usd_to_local > 0),
  source_label text not null,
  valid_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.in_reward_budgets (
  id uuid primary key default gen_random_uuid(),
  budget_name text not null unique,
  currency_code text not null default 'USD' check (currency_code='USD'),
  allocated_usd numeric(14,2) not null default 0 check (allocated_usd >= 0),
  committed_usd numeric(14,2) not null default 0 check (committed_usd >= 0 and committed_usd <= allocated_usd),
  active boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.in_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.in_affiliates enable row level security;
alter table public.in_contract_acceptances enable row level security;
alter table public.in_referral_milestones enable row level security;
alter table public.in_referrals enable row level security;
alter table public.in_reward_campaigns enable row level security;
alter table public.in_earning_ledger enable row level security;
alter table public.in_daily_claims enable row level security;
alter table public.in_mining_sessions enable row level security;
alter table public.in_mining_inventory enable row level security;
alter table public.in_tasks enable row level security;
alter table public.in_task_submissions enable row level security;
alter table public.in_payout_accounts enable row level security;
alter table public.in_withdrawal_requests enable row level security;
alter table public.in_exchange_rates enable row level security;
alter table public.in_reward_budgets enable row level security;
alter table public.in_audit_logs enable row level security;

create policy "in_affiliates_read_own" on public.in_affiliates for select to authenticated using (user_id=(select auth.uid()));
create policy "in_contract_acceptances_read_own" on public.in_contract_acceptances for select to authenticated using (user_id=(select auth.uid()));
create policy "in_milestones_read_active" on public.in_referral_milestones for select to authenticated using (active=true);
create policy "in_referrals_read_own" on public.in_referrals for select to authenticated using (affiliate_user_id=(select auth.uid()) or referred_user_id=(select auth.uid()));
create policy "in_campaigns_read_active" on public.in_reward_campaigns for select to authenticated using (active=true and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()));
create policy "in_ledger_read_own" on public.in_earning_ledger for select to authenticated using (user_id=(select auth.uid()));
create policy "in_daily_claims_read_own" on public.in_daily_claims for select to authenticated using (user_id=(select auth.uid()));
create policy "in_mining_sessions_read_own" on public.in_mining_sessions for select to authenticated using (user_id=(select auth.uid()));
create policy "in_mining_inventory_read_own" on public.in_mining_inventory for select to authenticated using (user_id=(select auth.uid()));
create policy "in_tasks_read_active" on public.in_tasks for select to authenticated using (active=true and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()));
create policy "in_task_submissions_read_own" on public.in_task_submissions for select to authenticated using (user_id=(select auth.uid()));
create policy "in_payout_accounts_read_own" on public.in_payout_accounts for select to authenticated using (user_id=(select auth.uid()));
create policy "in_payout_accounts_insert_own" on public.in_payout_accounts for insert to authenticated with check (user_id=(select auth.uid()));
create policy "in_payout_accounts_update_own" on public.in_payout_accounts for update to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy "in_withdrawals_read_own" on public.in_withdrawal_requests for select to authenticated using (user_id=(select auth.uid()));
create policy "in_exchange_rates_read" on public.in_exchange_rates for select to authenticated using (true);
-- No client write policies for ledgers, claims, mining, referrals, campaigns, budgets, tasks, or audits.
-- Those operations are intentionally reserved for authenticated server-side functions.
