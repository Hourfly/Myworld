-- 1link Ads: enrollment security, public profile minimisation, ratings and analytics.
alter table public.link_ads_profiles
  add column if not exists family_status text,
  add column if not exists trust_statement text,
  add column if not exists role_category text,
  add column if not exists cancelled_at timestamptz,
  add column if not exists link_enabled boolean not null default true,
  add column if not exists enrollment_source text not null default 'customer';

alter table public.link_ads_profiles drop constraint if exists link_ads_profiles_status_check;
alter table public.link_ads_profiles add constraint link_ads_profiles_status_check
 check (status = any(array['submitted','pending','more_info_required','approved','rejected','suspended','cancelled']));

create table if not exists public.link_ads_clicks (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.link_ads_profiles(id) on delete cascade,
  vacancy_id uuid references public.link_ads_vacancies(id) on delete set null,
  event_type text not null check (event_type in ('profile_view','job_click','channel_click')),
  visitor_hash text, channel text, created_at timestamptz not null default now()
);
create index if not exists link_ads_clicks_profile_created_idx on public.link_ads_clicks(profile_id,created_at desc);
create index if not exists link_ads_clicks_vacancy_created_idx on public.link_ads_clicks(vacancy_id,created_at desc);
alter table public.link_ads_clicks enable row level security;
drop policy if exists link_ads_clicks_owner_read on public.link_ads_clicks;
create policy link_ads_clicks_owner_read on public.link_ads_clicks for select to authenticated
using (exists(select 1 from public.link_ads_profiles p where p.id=profile_id and p.owner_id=auth.uid())
   or (auth.jwt()->>'email')='ugohjeremiah16@gmail.com');
drop policy if exists link_ads_clicks_admin_read on public.link_ads_clicks;
create policy link_ads_clicks_admin_read on public.link_ads_clicks for all to authenticated
using ((auth.jwt()->>'email')='ugohjeremiah16@gmail.com')
with check ((auth.jwt()->>'email')='ugohjeremiah16@gmail.com');

create or replace function public.link_ads_protect_owner_fields()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_admin boolean := (auth.jwt()->>'email')='ugohjeremiah16@gmail.com';
begin
 if v_admin or auth.role()='service_role' then return new; end if;
 if current_setting('app.link_ads_payment',true)='verified' then
   if tg_op='UPDATE' then
     new.status:=old.status; new.admin_note:=old.admin_note; new.verification_statement:=old.verification_statement;
     new.public_slug:=old.public_slug; new.enrollment_source:=old.enrollment_source;
     new.link_enabled:=old.link_enabled; new.cancelled_at:=old.cancelled_at;
   end if;
   return new;
 end if;
 if current_setting('app.link_ads_cancel',true)='verified' and tg_op='UPDATE' then
   new.status:='cancelled'; new.link_enabled:=false; new.cancelled_at:=now();
   new.admin_note:=old.admin_note; new.verification_statement:=old.verification_statement;
   new.public_slug:=old.public_slug; new.enrollment_source:=old.enrollment_source;
   new.verification_payment_status:=old.verification_payment_status;
   new.verification_payment_method:=old.verification_payment_method;
   new.verification_payment_reference:=old.verification_payment_reference;
   new.verification_paid_at:=old.verification_paid_at;
   return new;
 end if;
 if tg_op='INSERT' then
   new.status:='pending'; new.verification_payment_status:='unpaid';
   new.verification_payment_method:=null; new.verification_payment_reference:=null;
   new.verification_paid_at:=null; new.admin_note:=null; new.verification_statement:=null;
   new.enrollment_source:='customer'; new.link_enabled:=false; new.cancelled_at:=null;
 else
   if new.owner_id is distinct from old.owner_id then raise exception 'Profile ownership cannot be changed.'; end if;
   new.status:=old.status; new.verification_payment_status:=old.verification_payment_status;
   new.verification_payment_method:=old.verification_payment_method;
   new.verification_payment_reference:=old.verification_payment_reference;
   new.verification_paid_at:=old.verification_paid_at; new.admin_note:=old.admin_note;
   new.verification_statement:=old.verification_statement; new.public_slug:=old.public_slug;
   new.enrollment_source:=old.enrollment_source; new.link_enabled:=old.link_enabled;
   new.cancelled_at:=old.cancelled_at;
 end if;
 return new;
end $$;
drop trigger if exists link_ads_profile_protect_owner_fields on public.link_ads_profiles;
create trigger link_ads_profile_protect_owner_fields before insert or update on public.link_ads_profiles
for each row execute function public.link_ads_protect_owner_fields();

create or replace function public.link_ads_protect_vacancy_status()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_admin boolean := (auth.jwt()->>'email')='ugohjeremiah16@gmail.com';
begin
 if v_admin then return new; end if;
 if tg_op='INSERT' then new.status:='pending_review'; new.admin_note:=null;
 else new.status:=old.status; new.admin_note:=old.admin_note; end if;
 if not exists(select 1 from public.link_ads_profiles p where p.id=new.profile_id and p.owner_id=auth.uid()
   and p.status='approved' and p.verification_payment_status='paid' and p.link_enabled=true and p.cancelled_at is null) then
   raise exception 'Job posting is available only after your profile enrollment has been approved.';
 end if;
 return new;
end $$;
drop trigger if exists link_ads_vacancy_protect_status on public.link_ads_vacancies;
create trigger link_ads_vacancy_protect_status before insert or update on public.link_ads_vacancies
for each row execute function public.link_ads_protect_vacancy_status();

create or replace function public.link_ads_limit_admin_ratings()
returns trigger language plpgsql security invoker set search_path=public,pg_temp as $$
declare v_count integer;
begin
 if (auth.jwt()->>'email')<>'ugohjeremiah16@gmail.com' then raise exception 'Administrator access required.'; end if;
 perform 1 from public.link_ads_profiles where id=new.profile_id for update;
 select count(*) into v_count from public.link_ads_assessments where profile_id=new.profile_id;
 if v_count>=6 then raise exception 'This employer has reached the maximum of six administrator ratings.'; end if;
 return new;
end $$;
drop trigger if exists link_ads_assessment_max_six on public.link_ads_assessments;
create trigger link_ads_assessment_max_six before insert on public.link_ads_assessments
for each row execute function public.link_ads_limit_admin_ratings();

create or replace function public.link_ads_public_profile(p_slug text)
returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 select jsonb_build_object(
  'profile',jsonb_build_object('id',p.id,'public_slug',p.public_slug,'applicant_type',p.applicant_type,
   'full_name',p.full_name,'position_title',p.position_title,'role_category',p.role_category,
   'company_name',p.company_name,'company_logo_url',coalesce(jp.company_logo_url,p.company_logo_url,p.represented_company_logo_url),
   'profile_photo_url',p.profile_photo_url,'location',p.location,'country',p.country,
   'company_description',p.company_description,'recruitment_details',p.recruitment_details,
   'social_links',p.social_links,'status',p.status,'verification_statement',p.verification_statement,
   'trust_statement',p.trust_statement,'family_status',p.family_status),
  'ratings',coalesce((select jsonb_agg(jsonb_build_object('identity_rating',a.identity_rating,
   'company_rating',a.company_rating,'legitimacy_rating',a.legitimacy_rating,
   'reputation_rating',a.reputation_rating,'performance_rating',a.performance_rating,
   'identity_note',a.identity_note,'company_note',a.company_note,'legitimacy_note',a.legitimacy_note,
   'reputation_note',a.reputation_note,'performance_note',a.performance_note,'created_at',a.created_at)
   order by a.created_at desc) from public.link_ads_assessments a where a.profile_id=p.id),'[]'::jsonb),
  'vacancies',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'title',v.title,'location',v.location,
   'description',v.description,'salary_payment',v.salary_payment,'employment_type',v.employment_type,
   'benefits',v.benefits,'positions',v.positions,'qualifications',v.qualifications,
   'experience_required',v.experience_required,'deadline',v.deadline,'work_permit_requirements',v.work_permit_requirements,
   'work_mode',v.work_mode,'application_instructions',v.application_instructions,'image_url',v.image_url,
   'fee_type',v.fee_type,'fee_amount',v.fee_amount,'fee_currency',v.fee_currency,'fee_recipient',v.fee_recipient,
   'fee_purpose',v.fee_purpose,'refund_policy',v.refund_policy) order by v.created_at desc)
   from public.link_ads_vacancies v where v.profile_id=p.id and v.status='approved'
   and (v.deadline is null or v.deadline>=current_date)),'[]'::jsonb))
 from public.link_ads_profiles p
 left join lateral (select x.company_logo_url from public.job_offer_profiles x
   where x.company_id=p.job_offer_company_id order by x.updated_at desc nulls last limit 1) jp on true
 where p.public_slug=p_slug and p.status='approved' and p.link_enabled=true and p.cancelled_at is null limit 1
$$;
grant execute on function public.link_ads_public_profile(text) to anon,authenticated;

create or replace function public.link_ads_record_click(p_slug text,p_event text default 'profile_view',
 p_vacancy uuid default null,p_visitor_hash text default null,p_channel text default null)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_profile uuid;
begin
 if p_event not in ('profile_view','job_click','channel_click') then return false; end if;
 select id into v_profile from public.link_ads_profiles where public_slug=p_slug
  and status='approved' and link_enabled=true and cancelled_at is null;
 if v_profile is null then return false; end if;
 if p_vacancy is not null and not exists(select 1 from public.link_ads_vacancies
   where id=p_vacancy and profile_id=v_profile and status='approved') then return false; end if;
 insert into public.link_ads_clicks(profile_id,vacancy_id,event_type,visitor_hash,channel)
 values(v_profile,p_vacancy,p_event,left(p_visitor_hash,128),left(p_channel,40));
 return true;
end $$;
grant execute on function public.link_ads_record_click(text,text,uuid,text,text) to anon,authenticated;

create or replace function public.link_ads_pay_verification_wallet(p_profile_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_profile public.link_ads_profiles%rowtype;
 v_balance bigint; v_ref text:='MW_LA_'||replace(gen_random_uuid()::text,'-','');
begin
 if v_uid is null then raise exception 'Please sign in again.'; end if;
 select * into v_profile from public.link_ads_profiles where id=p_profile_id and owner_id=v_uid for update;
 if not found then raise exception 'Your LINK ADS profile was not found.'; end if;
 if v_profile.verification_payment_status='paid' then return jsonb_build_object('success',true,'already_paid',true); end if;
 if v_profile.status='approved' then raise exception 'This profile is already approved.'; end if;
 perform set_config('app.link_ads_payment','verified',true);
 update public.wallets set balance_kobo=balance_kobo-800000,updated_at=now()
  where user_id=v_uid and balance_kobo>=800000 returning balance_kobo into v_balance;
 if not found then raise exception 'Insufficient MyWorld Wallet balance. Add funds or use Paystack.'; end if;
 update public.link_ads_profiles set verification_payment_status='paid',verification_payment_method='wallet',
  verification_payment_reference=v_ref,verification_paid_at=now() where id=p_profile_id and owner_id=v_uid;
 insert into public.payment_transactions(user_id,provider,reference,amount_kobo,currency,status,channel,gateway_response,paid_at,metadata)
  values(v_uid,'wallet',v_ref,800000,'NGN','success','wallet','1link Ads profile enrollment fee',now(),
   jsonb_build_object('purpose','link_ads_verification','profile_id',p_profile_id,'amount_kobo',800000));
 insert into public.link_ads_audit(profile_id,actor_id,action,details)
  values(p_profile_id,v_uid,'enrollment_payment_success',jsonb_build_object('method','wallet','amount_kobo',800000));
 return jsonb_build_object('success',true,'reference',v_ref,'balance_kobo',v_balance);
end $$;

create or replace function public.link_ads_cancel_my_link(p_profile_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=auth.uid();
begin
 if v_uid is null then raise exception 'Please sign in again.'; end if;
 perform set_config('app.link_ads_cancel','verified',true);
 update public.link_ads_profiles set link_enabled=false,cancelled_at=now(),status='cancelled',updated_at=now()
  where id=p_profile_id and owner_id=v_uid and status<>'cancelled';
 if not found then raise exception 'Profile not found or already cancelled.'; end if;
 insert into public.link_ads_audit(profile_id,actor_id,action,details)
  values(p_profile_id,v_uid,'customer_link_cancelled','{}'::jsonb);
 return jsonb_build_object('success',true);
end $$;
grant execute on function public.link_ads_cancel_my_link(uuid) to authenticated;

-- Public recruiter photographs; private company documents remain in link-ads-private.
insert into storage.buckets(id,name,public)
values('link-ads-media','link-ads-media',true)
on conflict(id) do update set public=true;
drop policy if exists link_ads_media_public_read on storage.objects;
create policy link_ads_media_public_read on storage.objects for select to anon,authenticated
using (bucket_id='link-ads-media');
drop policy if exists link_ads_media_owner_insert on storage.objects;
create policy link_ads_media_owner_insert on storage.objects for insert to authenticated
with check (bucket_id='link-ads-media' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists link_ads_media_owner_delete on storage.objects;
create policy link_ads_media_owner_delete on storage.objects for delete to authenticated
using (bucket_id='link-ads-media' and (storage.foldername(name))[1]=auth.uid()::text);
