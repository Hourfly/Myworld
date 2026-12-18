-- Link Scan applicant detail and employer follow-up fields
alter table public.link_scan_cases
  add column if not exists employer_whatsapp text,
  add column if not exists company_city_snapshot text;

comment on column public.link_scan_cases.employer_whatsapp is
  'Employer-provided WhatsApp contact for applicant follow-up; not independently verified.';
comment on column public.link_scan_cases.company_city_snapshot is
  'Snapshot of the employer city at the time the verification link was generated.';
