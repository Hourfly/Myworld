create table if not exists public.link_scan_applicant_reviews (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null unique references public.link_scan_cases(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  review_text text not null check (char_length(review_text) between 5 and 1200),
  created_at timestamptz not null default now()
);
alter table public.link_scan_applicant_reviews enable row level security;
revoke all on public.link_scan_applicant_reviews from anon, authenticated;
