alter table public.nextotp_messages
  drop constraint if exists nextotp_messages_message_kind_check;

alter table public.nextotp_messages
  add constraint nextotp_messages_message_kind_check
  check (message_kind = any (array['service'::text, 'notice'::text, 'service_notice'::text, 'myworld_code'::text]));
