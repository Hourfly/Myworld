alter table public.link_ads_profiles
  add column if not exists job_offer_profile_id uuid
  references public.job_offer_profiles(id) on delete set null;

create index if not exists link_ads_profiles_job_offer_profile_idx
  on public.link_ads_profiles(job_offer_profile_id);

create or replace function public.link_ads_my_job_offer_profiles()
returns table (
  id uuid,
  employee_name text,
  employer_name text,
  city text,
  company_name text,
  company_logo_url text,
  employee_photo_url text,
  job_title text,
  department text,
  company_id uuid
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.employee_name, p.employer_name, p.city, p.company_name,
         p.company_logo_url, p.employee_photo_url, p.job_title, p.department,
         p.company_id
  from public.job_offer_profiles p
  join public.job_offer_companies c on c.id = p.company_id
  where auth.uid() is not null
    and p.owner_id = auth.uid()
    and c.user_id = auth.uid()
    and p.status = 'published'
    and p.employee_consent is true
  order by p.created_at desc;
$$;

revoke all on function public.link_ads_my_job_offer_profiles() from public, anon;
grant execute on function public.link_ads_my_job_offer_profiles() to authenticated;
