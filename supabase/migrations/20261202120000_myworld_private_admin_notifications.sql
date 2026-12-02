-- MyWorld notification isolation and centralized administrator event feed.
-- User inbox rows remain scoped to auth.uid(); the admin event stream lives in private.
create table if not exists private.admin_notifications (
  id uuid primary key default gen_random_uuid(),
  event_key text unique,
  category text not null default 'activity',
  title text not null,
  body text not null,
  target_user_id uuid references auth.users(id) on delete set null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists admin_notifications_created_at_idx on private.admin_notifications(created_at desc);
create index if not exists admin_notifications_unread_idx on private.admin_notifications(created_at desc) where read_at is null;
alter table private.admin_notifications enable row level security;
alter table private.admin_notifications force row level security;
revoke all on private.admin_notifications from public,anon,authenticated;

alter table public.user_notifications enable row level security;
alter table public.user_notifications force row level security;
revoke all on public.user_notifications from anon;
revoke insert,delete,truncate,references,trigger on public.user_notifications from authenticated;
revoke update on public.user_notifications from authenticated;
grant select on public.user_notifications to authenticated;
grant update(read_at) on public.user_notifications to authenticated;

create or replace function private.notify_admin_event(p_event_key text,p_category text,p_title text,p_body text,p_target_user_id uuid,p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare v_email text;v_profile jsonb:='{}'::jsonb;v_meta jsonb:='{}'::jsonb;
begin
 if p_target_user_id is not null then
  select lower(email),coalesce(raw_user_meta_data,'{}'::jsonb) into v_email,v_meta from auth.users where id=p_target_user_id;
  select jsonb_strip_nulls(jsonb_build_object('full_name',nullif(full_name,''),'phone',nullif(phone,'')))
    into v_profile from public.profiles where id=p_target_user_id;
 end if;
 insert into private.admin_notifications(event_key,category,title,body,target_user_id,data)
 values(left(p_event_key,240),left(p_category,40),left(p_title,160),left(p_body,1000),p_target_user_id,
  coalesce(p_data,'{}'::jsonb)
  ||case when v_email is null then '{}'::jsonb else jsonb_build_object('user_email',v_email) end
  ||coalesce(v_profile,'{}'::jsonb)
  ||case when coalesce(v_profile->>'full_name','')='' and coalesce(v_meta->>'full_name',v_meta->>'name','')<>'' then jsonb_build_object('full_name',coalesce(v_meta->>'full_name',v_meta->>'name')) else '{}'::jsonb end)
 on conflict(event_key) do nothing;
end $$;

create or replace function private.notify_user_event(p_user_id uuid,p_event_key text,p_type text,p_title text,p_body text,p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_user_id is null then return; end if;
 insert into public.user_notifications(user_id,event_key,type,title,body,data)
 values(p_user_id,left(p_event_key,240),left(p_type,60),left(p_title,160),left(p_body,1000),coalesce(p_data,'{}'::jsonb))
 on conflict(user_id,event_key) do nothing;
end $$;

create or replace function private.on_myworld_signup_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_name text;
begin
 v_name:=coalesce(nullif(new.raw_user_meta_data->>'full_name',''),nullif(new.raw_user_meta_data->>'name',''),split_part(new.email,'@',1),'New user');
 perform private.notify_admin_event('signup:'||new.id::text,'account','New MyWorld account registered',v_name||' created a MyWorld account.',new.id,
  jsonb_build_object('user_id',new.id,'user_email',lower(new.email),'full_name',v_name,'source','auth.users'));
 perform private.notify_user_event(new.id,'welcome:'||new.id::text,'account','Welcome to MyWorld',
  'Your MyWorld account is ready. Your notifications and account activity are private to you.',jsonb_build_object('event','welcome'));
 return new;
end $$;
drop trigger if exists myworld_admin_signup_notification on auth.users;
create trigger myworld_admin_signup_notification after insert on auth.users for each row execute function private.on_myworld_signup_notification();

create or replace function private.on_fundsflash_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('fundsflash:'||new.id::text||':submitted','approval','New FundsFlash request',
   initcap(replace(new.service_type,'_',' '))||' request for '||new.amount::text||' '||new.currency||' is awaiting review.',new.owner_id,
   jsonb_build_object('request_id',new.id,'service_type',new.service_type,'amount',new.amount,'currency',new.currency,'status',new.status,'destination_type',new.destination_type,'recipient_email',new.recipient_email,'review_path','#menu-fundsflash'));
  perform private.notify_user_event(new.owner_id,'fundsflash:'||new.id::text||':submitted','fundsflash','FundsFlash request received',
   'Your request has been submitted and is pending MyWorld review.',jsonb_build_object('request_id',new.id,'status',new.status));
 elsif old.status is distinct from new.status then
  perform private.notify_user_event(new.owner_id,'fundsflash:'||new.id::text||':'||new.status,'fundsflash',
   case new.status when 'approved' then 'FundsFlash request approved' when 'declined' then 'FundsFlash request declined' when 'fulfilled' then 'FundsFlash request fulfilled' else 'FundsFlash request updated' end,
   case new.status when 'approved' then 'Your request was approved and is awaiting manual transfer.' when 'declined' then 'Your request was declined. Check the admin note for details.' when 'fulfilled' then 'Your requested transfer has been marked fulfilled.' else 'Your request status is now '||new.status||'.' end,
   jsonb_build_object('request_id',new.id,'status',new.status,'admin_note',new.admin_note));
  perform private.notify_admin_event('fundsflash:'||new.id::text||':'||new.status,'approval','FundsFlash request '||new.status,
   'A FundsFlash request changed to '||new.status||'.',new.owner_id,
   jsonb_build_object('request_id',new.id,'service_type',new.service_type,'amount',new.amount,'currency',new.currency,'status',new.status,'review_path','#menu-fundsflash'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_fundsflash_notifications on public.fundsflash_requests;
create trigger myworld_fundsflash_notifications after insert or update of status on public.fundsflash_requests for each row execute function private.on_fundsflash_notification();

create or replace function private.on_withdrawal_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('withdrawal:'||new.id::text||':submitted','approval','New withdrawal request',
   'A user requested a withdrawal of '||to_char(new.amount_kobo::numeric/100,'FM999G999G999G990D00')||' NGN.',new.user_id,
   jsonb_build_object('request_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status,'review_path','#menu-admin'));
  perform private.notify_user_event(new.user_id,'withdrawal:'||new.id::text||':submitted','withdrawal','Withdrawal request submitted',
   'Your withdrawal request is pending administrator review.',jsonb_build_object('request_id',new.id,'status',new.status,'amount_kobo',new.amount_kobo));
 elsif old.status is distinct from new.status then
  perform private.notify_user_event(new.user_id,'withdrawal:'||new.id::text||':'||new.status,'withdrawal','Withdrawal '||initcap(new.status),
   case new.status when 'approved' then 'Your withdrawal request was approved.' when 'rejected' then 'Your withdrawal request was rejected. Reason: '||coalesce(nullif(new.admin_note,''),'Please contact support.') when 'paid' then 'Your withdrawal has been paid.' else 'Your withdrawal status changed to '||new.status||'.' end,
   jsonb_build_object('request_id',new.id,'status',new.status,'amount_kobo',new.amount_kobo,'admin_note',new.admin_note,'payout_reference',new.payout_reference));
  perform private.notify_admin_event('withdrawal:'||new.id::text||':'||new.status,'approval','Withdrawal request '||new.status,
   'A withdrawal request changed to '||new.status||'.',new.user_id,jsonb_build_object('request_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_withdrawal_notifications on private.withdrawal_requests;
create trigger myworld_withdrawal_notifications after insert or update of status on private.withdrawal_requests for each row execute function private.on_withdrawal_notification();

create or replace function private.on_admin_application_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('admin-application:'||new.id::text||':submitted','account','New admin application',
   new.full_name||' applied for '||new.requested_role||'.',new.user_id,
   jsonb_build_object('application_id',new.id,'full_name',new.full_name,'requested_role',new.requested_role,'status',new.status,'review_path','#menu-admin'));
  perform private.notify_user_event(new.user_id,'admin-application:'||new.id::text||':submitted','account','Admin application submitted',
   'Your administrator application has been received and is pending review.',jsonb_build_object('application_id',new.id,'status',new.status));
 elsif old.status is distinct from new.status then
  perform private.notify_user_event(new.user_id,'admin-application:'||new.id::text||':'||new.status,'account','Admin application '||new.status,
   'Your administrator application was '||new.status||'.'||case when coalesce(new.admin_note,'')<>'' then ' Note: '||new.admin_note else '' end,
   jsonb_build_object('application_id',new.id,'status',new.status,'admin_note',new.admin_note));
  perform private.notify_admin_event('admin-application:'||new.id::text||':'||new.status,'account','Admin application '||new.status,
   'An administrator application changed to '||new.status||'.',new.user_id,
   jsonb_build_object('application_id',new.id,'full_name',new.full_name,'requested_role',new.requested_role,'status',new.status,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_admin_application_notifications on private.admin_applications;
create trigger myworld_admin_application_notifications after insert or update of status on private.admin_applications for each row execute function private.on_admin_application_notification();

create or replace function private.on_support_ticket_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('support-ticket:'||new.id::text||':opened','support','New support ticket',new.subject||' · '||new.category,new.user_id,
   jsonb_build_object('ticket_id',new.id,'subject',new.subject,'category',new.category,'status',new.status,'review_path','#menu-admin'));
 elsif old.status is distinct from new.status or old.admin_reply is distinct from new.admin_reply then
  perform private.notify_user_event(new.user_id,'support-ticket:'||new.id::text||':updated:'||coalesce(new.updated_at::text,now()::text),'support','Support ticket updated',
   'Your support ticket "'||new.subject||'" has an update.',jsonb_build_object('ticket_id',new.id,'status',new.status,'admin_reply',new.admin_reply));
 end if;
 return new;
end $$;
drop trigger if exists myworld_support_ticket_notifications on private.support_tickets;
create trigger myworld_support_ticket_notifications after insert or update of status,admin_reply on private.support_tickets for each row execute function private.on_support_ticket_notification();

create or replace function private.on_gift_submission_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('gift-submission:'||new.id::text||':submitted','approval','New gift card submission',
   new.brand||' gift card submission for '||new.denomination::text||' '||new.currency||' awaits review.',new.user_id,
   jsonb_build_object('submission_id',new.id,'brand',new.brand,'denomination',new.denomination,'currency',new.currency,'status',new.status,'review_path','#menu-admin'));
  perform private.notify_user_event(new.user_id,'gift-submission:'||new.id::text||':submitted','gift_card','Gift card submission received',
   'Your gift card submission is awaiting review.',jsonb_build_object('submission_id',new.id,'status',new.status));
 elsif old.status is distinct from new.status then
  perform private.notify_user_event(new.user_id,'gift-submission:'||new.id::text||':'||new.status,'gift_card','Gift card submission '||new.status,
   'Your gift card submission status is now '||new.status||'.'||case when coalesce(new.admin_note,'')<>'' then ' Note: '||new.admin_note else '' end,
   jsonb_build_object('submission_id',new.id,'status',new.status,'admin_note',new.admin_note,'quote_kobo',new.quote_kobo));
  perform private.notify_admin_event('gift-submission:'||new.id::text||':'||new.status,'approval','Gift card submission '||new.status,
   'A gift card submission changed to '||new.status||'.',new.user_id,
   jsonb_build_object('submission_id',new.id,'brand',new.brand,'denomination',new.denomination,'currency',new.currency,'status',new.status,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_gift_submission_notifications on private.gift_card_submissions;
create trigger myworld_gift_submission_notifications after insert or update of status on private.gift_card_submissions for each row execute function private.on_gift_submission_notification();

create or replace function private.on_affiliate_payout_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  perform private.notify_admin_event('affiliate-payout:'||new.id::text||':submitted','approval','New affiliate payout request',
   'An affiliate requested '||to_char(new.amount_kobo::numeric/100,'FM999G999G999G990D00')||' NGN.',new.affiliate_user_id,
   jsonb_build_object('payout_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status,'review_path','#menu-admin'));
  perform private.notify_user_event(new.affiliate_user_id,'affiliate-payout:'||new.id::text||':submitted','affiliate','Affiliate payout requested',
   'Your affiliate payout request is pending review.',jsonb_build_object('payout_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status));
 elsif old.status is distinct from new.status then
  perform private.notify_user_event(new.affiliate_user_id,'affiliate-payout:'||new.id::text||':'||new.status,'affiliate','Affiliate payout '||new.status,
   case new.status when 'rejected' then 'Your affiliate payout was rejected. Reason: '||coalesce(nullif(new.admin_note,''),'Please contact support.') when 'paid' then 'Your affiliate payout has been completed.' when 'success' then 'Your affiliate payout has been completed.' else 'Your affiliate payout status is now '||new.status||'.' end,
   jsonb_build_object('payout_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status,'admin_note',new.admin_note));
  perform private.notify_admin_event('affiliate-payout:'||new.id::text||':'||new.status,'approval','Affiliate payout '||new.status,
   'An affiliate payout request changed to '||new.status||'.',new.affiliate_user_id,
   jsonb_build_object('payout_id',new.id,'amount_kobo',new.amount_kobo,'status',new.status,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_affiliate_payout_notifications on public.affiliate_payout_requests;
create trigger myworld_affiliate_payout_notifications after insert or update of status on public.affiliate_payout_requests for each row execute function private.on_affiliate_payout_notification();

create or replace function private.on_payment_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='success' and (tg_op='INSERT' or old.status is distinct from 'success') then
  perform private.notify_admin_event('payment:'||new.reference||':success','payment','Successful MyWorld payment',
   'A payment of '||to_char(new.amount_kobo::numeric/100,'FM999G999G999G990D00')||' '||new.currency||' was recorded ('||new.provider||').',new.user_id,
   jsonb_build_object('transaction_id',new.id,'reference',new.reference,'amount_kobo',new.amount_kobo,'currency',new.currency,'provider',new.provider,'channel',new.channel,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_payment_admin_notification on public.payment_transactions;
create trigger myworld_payment_admin_notification after insert or update of status on public.payment_transactions for each row execute function private.on_payment_admin_notification();

create or replace function public.notify_wallet_topup_success()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='success' and (tg_op='INSERT' or old.status is distinct from 'success') and coalesce(new.metadata->>'purpose','')='wallet_funding' then
  insert into public.user_notifications(user_id,event_key,type,title,body,data)
  values(new.user_id,'payment:'||new.reference||':success','wallet_topup','Wallet top-up successful',
   'Your MyWorld wallet has been credited successfully.',jsonb_build_object('reference',new.reference,'amount_kobo',new.amount_kobo,'currency',new.currency))
  on conflict(user_id,event_key) do nothing;
 end if;
 return new;
end $$;

create or replace function private.on_shipment_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.notify_admin_event('shipment:'||new.id::text||':created','job','New shipment created',
  coalesce(nullif(new.title,''),new.tracking_code)||' · '||new.origin||' → '||new.destination,new.owner_id,
  jsonb_build_object('shipment_id',new.id,'tracking_code',new.tracking_code,'status',new.status,'origin',new.origin,'destination',new.destination,'review_path','#tracking'));
 return new;
end $$;
drop trigger if exists myworld_shipment_admin_notification on public.shipments;
create trigger myworld_shipment_admin_notification after insert on public.shipments for each row execute function private.on_shipment_admin_notification();

create or replace function private.on_spiderweb_site_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.notify_admin_event('spiderweb-site:'||new.id::text||':created','job','New SpiderWEB website project',
  'A user created a website project: '||new.name||'.',new.owner_id,
  jsonb_build_object('site_id',new.id,'site_name',new.name,'slug',new.slug,'status',new.status,'review_path','#menu-admin'));
 return new;
end $$;
drop trigger if exists myworld_spiderweb_site_admin_notification on public.spiderweb_sites;
create trigger myworld_spiderweb_site_admin_notification after insert on public.spiderweb_sites for each row execute function private.on_spiderweb_site_admin_notification();

create or replace function private.on_spiderweb_message_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_owner uuid;v_site uuid;
begin
 if new.sender_role='visitor' then
  select s.owner_id,s.id into v_owner,v_site from public.spiderweb_conversations c join public.spiderweb_sites s on s.id=c.site_id where c.id=new.conversation_id;
  perform private.notify_admin_event('spiderweb-message:'||new.id::text||':visitor','message','New SpiderWEB visitor message',left(new.body,240),v_owner,
   jsonb_build_object('message_id',new.id,'conversation_id',new.conversation_id,'site_id',v_site,'review_path','#menu-admin'));
  perform private.notify_user_event(v_owner,'spiderweb-message:'||new.id::text||':visitor','spiderweb','New website enquiry',
   'A visitor sent a message through your SpiderWEB website.',jsonb_build_object('conversation_id',new.conversation_id,'site_id',v_site));
 end if;
 return new;
end $$;
drop trigger if exists myworld_spiderweb_message_admin_notification on public.spiderweb_messages;
create trigger myworld_spiderweb_message_admin_notification after insert on public.spiderweb_messages for each row execute function private.on_spiderweb_message_admin_notification();

create or replace function private.on_membership_notification()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_key text;
begin
 v_key:='membership:'||new.user_id::text||':'||coalesce(new.updated_at::text,new.created_at::text);
 perform private.notify_user_event(new.user_id,v_key,'membership','MyWorld membership updated',
  'Your membership is now '||new.status||' ('||new.plan_slug||').',jsonb_build_object('plan_slug',new.plan_slug,'status',new.status,'expires_at',new.expires_at));
 if tg_op='INSERT' or old.plan_slug is distinct from new.plan_slug or old.status is distinct from new.status then
  perform private.notify_admin_event(v_key,'membership','Membership account updated',
   'A user membership was created or changed: '||new.plan_slug||' ('||new.status||').',new.user_id,
   jsonb_build_object('plan_slug',new.plan_slug,'status',new.status,'expires_at',new.expires_at,'review_path','#menu-admin'));
 end if;
 return new;
end $$;
drop trigger if exists myworld_membership_notifications on public.user_memberships;
create trigger myworld_membership_notifications after insert or update of plan_slug,status on public.user_memberships for each row execute function private.on_membership_notification();

create or replace function private.on_social_purchase_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.notify_admin_event('social-purchase:'||new.id::text||':created','order','New My Social marketplace purchase',
  'A customer purchase was recorded for '||to_char(new.amount_kobo::numeric/100,'FM999G999G999G990D00')||' NGN.',new.buyer_id,
  jsonb_build_object('purchase_id',new.id,'listing_id',new.listing_id,'seller_id',new.seller_id,'amount_kobo',new.amount_kobo,'payment_method',new.payment_method,'review_path','#menu-admin'));
 perform private.notify_user_event(new.buyer_id,'social-purchase:'||new.id::text||':created','order','My Social purchase received',
  'Your My Social purchase has been received and is being processed.',jsonb_build_object('purchase_id',new.id,'amount_kobo',new.amount_kobo));
 if new.seller_id is not null then perform private.notify_user_event(new.seller_id,'social-sale:'||new.id::text||':created','order','New My Social sale',
  'An item from your My Social listing has been purchased.',jsonb_build_object('purchase_id',new.id,'amount_kobo',new.amount_kobo)); end if;
 return new;
end $$;
drop trigger if exists myworld_social_purchase_notifications on private.social_market_purchases;
create trigger myworld_social_purchase_notifications after insert on private.social_market_purchases for each row execute function private.on_social_purchase_notification();

create or replace function private.on_wallet_transfer_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.notify_admin_event('wallet-transfer:'||new.id::text||':created','payment','MyWorld wallet transfer',
  'An internal wallet transfer of '||to_char(new.amount_kobo::numeric/100,'FM999G999G999G990D00')||' NGN was completed.',new.sender_id,
  jsonb_build_object('transfer_id',new.id,'reference',new.reference,'sender_id',new.sender_id,'receiver_id',new.receiver_id,'amount_kobo',new.amount_kobo,'review_path','#menu-admin'));
 return new;
end $$;
drop trigger if exists myworld_wallet_transfer_admin_notification on private.wallet_transfers;
create trigger myworld_wallet_transfer_admin_notification after insert on private.wallet_transfers for each row execute function private.on_wallet_transfer_admin_notification();

create or replace function private.on_demo_trade_admin_notification()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.notify_admin_event('demo-trade:'||new.id::text||':created','activity','Learn Trading practice activity',
  'A user placed a virtual '||upper(new.side)||' order for '||new.symbol||'.',new.user_id,
  jsonb_build_object('order_id',new.id,'symbol',new.symbol,'side',new.side,'quantity',new.quantity,'total_kobo',new.total_kobo,'virtual_funds',true,'review_path','#menu-admin'));
 return new;
end $$;
drop trigger if exists myworld_demo_trade_admin_notification on private.demo_trading_orders;
create trigger myworld_demo_trade_admin_notification after insert on private.demo_trading_orders for each row execute function private.on_demo_trade_admin_notification();

create or replace function private.admin_get_notifications(p_limit integer default 50)
returns table(id uuid,event_key text,category text,title text,body text,target_user_id uuid,data jsonb,read_at timestamptz,created_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if lower(coalesce(auth.jwt()->>'email',''))<>'ugohjeremiah16@gmail.com' then raise exception 'Not authorized'; end if;
 return query select n.id,n.event_key,n.category,n.title,n.body,n.target_user_id,n.data,n.read_at,n.created_at
 from private.admin_notifications n order by n.created_at desc limit greatest(1,least(coalesce(p_limit,50),100));
end $$;
create or replace function private.admin_mark_notification_read(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if lower(coalesce(auth.jwt()->>'email',''))<>'ugohjeremiah16@gmail.com' then raise exception 'Not authorized'; end if;
 update private.admin_notifications set read_at=coalesce(read_at,now()) where id=p_id;
 return found;
end $$;
create or replace function public.admin_get_my_notifications(p_limit integer default 50)
returns table(id uuid,event_key text,category text,title text,body text,target_user_id uuid,data jsonb,read_at timestamptz,created_at timestamptz)
language sql security definer set search_path='' as $$ select * from private.admin_get_notifications(p_limit) $$;
create or replace function public.admin_mark_my_notification_read(p_id uuid)
returns boolean language sql security definer set search_path='' as $$ select private.admin_mark_notification_read(p_id) $$;
revoke all on function private.admin_get_notifications(integer) from public,anon;
revoke all on function private.admin_mark_notification_read(uuid) from public,anon;
revoke all on function public.admin_get_my_notifications(integer) from public,anon;
revoke all on function public.admin_mark_my_notification_read(uuid) from public,anon;
grant execute on function public.admin_get_my_notifications(integer) to authenticated;
grant execute on function public.admin_mark_my_notification_read(uuid) to authenticated;
