# 1link Ads — implementation blueprint

## Confirmed product decisions
- Public profile URLs use the existing MyWorld host, with a standalone public experience and no MyWorld logo, navigation, product names, or internal controls.
- Enrollment is NGN 8,000, payable from MyWorld Wallet or Paystack.
- Job application fees are external employer-configured instructions/links; MyWorld does not collect them.
- Only administrators create ratings; maximum six rating records per employer profile.
- A paid profile remains inactive until an administrator approves it.
- The public profile shows the linked Job Offer company logo, recruiter photo, blue verification mark, admin ratings, approved vacancies, and contact-channel icons.

## Existing Supabase foundation (reuse; do not duplicate)
- `public.link_ads_profiles`: employer/recruiter identity, public slug, Job Offer company/profile foreign keys, social links, verification payment and status.
- `public.link_ads_vacancies`: job cards, location, description, employment details, external application fee metadata, approval state.
- `public.link_ads_assessments`: administrator rating dimensions and descriptions.
- `public.link_ads_audit`: enrollment, moderation and profile history.
- `public.link_ads_complaints`: public reporting.
- `public.job_offer_companies` and `public.job_offer_profiles`: existing company identity and logo sources.
- Existing Paystack handler already has a LINK ADS verification initializer; the existing wallet RPC also charges the legacy amount.

## Required corrections and extensions
1. Change the LINK ADS enrollment charge consistently from NGN 5,000 to NGN 8,000 in the Paystack initializer, wallet debit routine, payment notification, metadata and receipts. Do not change unrelated payment paths.
2. Require successful enrollment payment before an enrollment can enter the administrator approval queue.
3. Tighten `link_ads_public_profile`: return data only when the profile is approved and not suspended/cancelled; exclude registration/licence identifiers, private document paths, owner IDs, internal notes and payment metadata from public output.
4. Add optional family-status data and a distinct public trust statement if the existing verification statement is not appropriate for that purpose.
5. Add click-event storage for profile visits and job-card clicks, with privacy-minimizing visitor identifiers; distinguish profile visits from application clicks.
6. Enforce the six-rating maximum server-side, not only in the UI.
7. Add an explicit cancelled/disabled link state and preserve history rather than deleting profile records.
8. Keep administrator-only personal enrollment and record it in the audit history.
9. Use server-verified payment state, server-side authorization, RLS, and private document storage. Never trust a client-supplied payment-success flag or user-editable metadata for administrator authorization.

## Customer room branches
- Enroll My Profile
- Job Poster
- Cancel / Turn Off Link
- My Links
- Tracking
- Profile Settings

## Administrator room branches
- Enrollment & Customers (approve, reject, request information, suspend)
- Review & Rating (up to six admin assessments)
- Personal Enrollment (admin only)
- History (profiles, links, moderation and payment events)
- Analytics & Reports

## Public experience
- Clean employer-branded profile, with no MyWorld branding or controls.
- Company logo and recruiter image; blue verified badge only after approval.
- Ratings and descriptions from administrator assessments.
- Only approved, open job cards.
- External application fee disclosures and employer-provided instructions.
- Communication platforms shown as recognizable inline SVG icons; destinations remain hidden until a visitor selects a channel.
- A visitor chooses a channel and is redirected to the employer's supplied destination. The page must not claim that external platforms automatically submit applications.

## Rollout and protection
- Work on the dedicated `feature/1link-ads-rebuild` branch.
- Do not alter existing Job Offer flows, company records, wallet balances, payment records or other rooms.
- Add new code in isolated files and make only the smallest required home-room/admin navigation changes.
- Validate payment idempotency, approval gating, public data minimization, RLS, cancellation, rating limits, click tracking, mobile layout, light/dark themes and existing shared navigation before production deployment.
