create or replace function public.link_ads_notify_admin_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_admin uuid;
begin
  if new.verification_payment_status = 'paid'
     and old.verification_payment_status is distinct from 'paid' then
    select id into v_admin
    from auth.users
    where lower(email) = 'ugohjeremiah16@gmail.com';

    if v_admin is not null then
      insert into public.user_notifications(
        user_id, event_key, type, title, body, data
      )
      values (
        v_admin,
        'link_ads_verification_paid_' || new.id::text,
        'admin_message',
        '1link Ads enrollment payment received',
        'A customer paid the ₦8,000 1link Ads enrollment fee. Review the profile and payment in the administrator workspace.',
        jsonb_build_object(
          'room', 'link_ads_poster',
          'profile_id', new.id,
          'owner_id', new.owner_id,
          'payment_reference', new.verification_payment_reference,
          'method', new.verification_payment_method,
          'amount_kobo', 800000
        )
      )
      on conflict (user_id, event_key) do nothing;
    end if;
  end if;
  return new;
end
$function$;