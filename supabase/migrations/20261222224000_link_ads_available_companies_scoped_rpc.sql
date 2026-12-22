drop function if exists public.link_ads_available_companies();

create function public.link_ads_available_companies()
returns table (
  id uuid,
  company_name text,
  employer_name text,
  city text,
  company_logo_url text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $function$
  select
    c.id,
    c.company_name,
    c.employer_name,
    c.city,
    (
      select p.company_logo_url
      from public.job_offer_profiles p
      where p.company_id = c.id
      order by p.updated_at desc nulls last
      limit 1
    ) as company_logo_url
  from public.job_offer_companies c
  where c.status = 'approved'
    and (
      c.user_id = auth.uid()
      or lower(coalesce(auth.jwt()->>'email','')) = 'ugohjeremiah16@gmail.com'
    )
  order by c.company_name asc;
$function$;

revoke all on function public.link_ads_available_companies() from public, anon, authenticated;
grant execute on function public.link_ads_available_companies() to authenticated;