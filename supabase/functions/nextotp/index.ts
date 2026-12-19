import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(v:unknown,s=200)=>new Response(JSON.stringify(v),{status:s,headers:cors});
const OWNER="ugohjeremiah16@gmail.com";
const ref=()=>"MWNEXT_"+crypto.randomUUID().replaceAll("-","");
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,anon=Deno.env.get("SUPABASE_ANON_KEY")!,service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return json({error:"Sign in to continue."},401);
  const userClient=createClient(url,anon,{global:{headers:{Authorization:"Bearer "+token}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await userClient.auth.getUser(token),user=auth.user;
  if(authError||!user)return json({error:"Your session is invalid. Sign in again."},401);
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const body=await req.json(),action=String(body.action||"");
  const isAdmin=String(user.email||"").trim().toLowerCase()===OWNER;
  if(action.startsWith("admin-")&&!isAdmin)return json({error:"Administrator access denied."},403);
  if(action==="catalog"){
   await admin.from("nextotp_inventory").update({status:"available",reserved_by:null,reserved_until:null,updated_at:new Date().toISOString()}).eq("status","reserved").lt("reserved_until",new Date().toISOString());
   const [c,n]=await Promise.all([
    admin.from("nextotp_carriers").select("id,country_code,country_name,carrier_name,logo_url").eq("active",true).order("country_name").order("carrier_name"),
    admin.from("nextotp_inventory").select("id,phone_number,country_code,country_name,carrier_id,price_kobo").eq("status","available").eq("free_eligible",false).order("created_at",{ascending:false})
   ]);
   if(c.error||n.error)throw c.error||n.error;
   return json({carriers:c.data||[],numbers:n.data||[]});
  }
  if(action==="my-numbers"){
   const {data,error}=await admin.from("nextotp_assignments").select("id,display_name,amount_kobo,payment_method,payment_reference,status,created_at,number:nextotp_inventory(phone_number,country_code,country_name,carrier:nextotp_carriers(carrier_name,logo_url))").eq("user_id",user.id).order("created_at",{ascending:false});
   if(error)throw error;return json({assignments:data||[]});
  }
  if(action==="free-claim"){
   const displayName=String(body.display_name||user.user_metadata?.full_name||user.email?.split("@")[0]||"MyWorld Member").trim().slice(0,60);
   const {data,error}=await userClient.rpc("nextotp_claim_free_number",{p_display_name:displayName});
   if(error)return json({error:error.message||"Free number could not be assigned."},409);
   const createdAt=new Date(user.created_at||Date.now()),unlockAt=new Date(createdAt.getTime()+10*24*60*60*1000);
   return json({...data,free:true,unlock_at:unlockAt.toISOString(),messages_locked:Date.now()<unlockAt.getTime()});
  }
  if(action==="burn-number"){
   const assignmentId=String(body.assignment_id||"");
   if(!/^[0-9a-f-]{36}$/i.test(assignmentId))return json({error:"Choose one of your assigned numbers."},400);
   const {data,error}=await userClient.rpc("nextotp_burn_number",{p_assignment_id:assignmentId});
   if(error)return json({error:error.message||"Number could not be burned."},409);
   return json(data);
  }
  if(action==="wallet-purchase"){
   const numberId=String(body.number_id||""),displayName=String(body.display_name||"").trim();
   if(!/^[0-9a-f-]{36}$/i.test(numberId))return json({error:"Select an available number."},400);
   const {data,error}=await userClient.rpc("nextotp_wallet_purchase",{p_number_id:numberId,p_display_name:displayName,p_reference:ref()});
   if(error)return json({error:String(error.message||"Wallet purchase failed.").replace(/^.*?: /,"")},400);
   return json({success:true,purchase:data});
  }
  if(action==="paystack-initialize"){
   const secret=Deno.env.get("PAYSTACK_SECRET_KEY"),numberId=String(body.number_id||""),displayName=String(body.display_name||"").trim();
   if(!secret)return json({error:"Paystack is not configured on the server."},503);
   if(!user.email)return json({error:"Add an email address to your MyWorld account before checkout."},400);
   if(!/^[0-9a-f-]{36}$/i.test(numberId)||displayName.length<2||displayName.length>60)return json({error:"Select a number and enter a display name."},400);
   const {data:num,error:numError}=await admin.from("nextotp_inventory").select("id,price_kobo,status").eq("id",numberId).maybeSingle();
   if(numError)throw numError;if(!num||num.status!=="available")return json({error:"This number has just been taken. Refresh the list."},409);
   const {data:reserved,error:reserveError}=await admin.from("nextotp_inventory").update({status:"reserved",reserved_by:user.id,reserved_until:new Date(Date.now()+20*60*1000).toISOString(),updated_at:new Date().toISOString()}).eq("id",numberId).eq("status","available").select("id").maybeSingle();
   if(reserveError)throw reserveError;if(!reserved)return json({error:"This number has just been taken. Refresh the list."},409);
   const reference=ref();
   const {error:insertError}=await admin.from("payment_transactions").insert({user_id:user.id,provider:"paystack",reference,amount_kobo:num.price_kobo,currency:"NGN",status:"pending",metadata:{purpose:"nextotp_number",number_id:numberId,display_name:displayName,environment:secret.startsWith("sk_test_")?"test":"live"}});
   if(insertError){await admin.from("nextotp_inventory").update({status:"available",reserved_by:null,reserved_until:null}).eq("id",numberId).eq("reserved_by",user.id);throw insertError;}
   const response=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,amount:num.price_kobo,currency:"NGN",reference,metadata:{user_id:user.id,purpose:"nextotp_number",number_id:numberId}})});
   const gateway=await response.json();
   if(!response.ok||!gateway.status||!gateway.data?.authorization_url){
    await admin.from("payment_transactions").update({status:"failed",gateway_response:String(gateway.message||"Paystack initialization failed")}).eq("reference",reference);
    await admin.from("nextotp_inventory").update({status:"available",reserved_by:null,reserved_until:null}).eq("id",numberId).eq("reserved_by",user.id);
    return json({error:gateway.message||"Paystack could not initialize checkout."},502);
   }
   return json({authorization_url:gateway.data.authorization_url,reference,amount_kobo:num.price_kobo});
  }
  if(action==="paystack-verify"){
   const secret=Deno.env.get("PAYSTACK_SECRET_KEY"),reference=String(body.reference||"");
   if(!secret||reference.length<8||reference.length>100)return json({error:"Invalid payment reference."},400);
   const {data:payment,error:pe}=await admin.from("payment_transactions").select("user_id,amount_kobo,status,metadata").eq("reference",reference).eq("user_id",user.id).maybeSingle();
   if(pe)throw pe;if(!payment||payment.metadata?.purpose!=="nextotp_number")return json({error:"NextOTP payment record not found."},404);
   if(payment.status==="success"){
    const {data:existing}=await admin.from("nextotp_assignments").select("id").eq("payment_reference",reference).maybeSingle();
    if(existing)return json({success:true,already_completed:true});
   }
   const vr=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+secret}});
   const vd=await vr.json();
   if(!vr.ok||!vd.status||vd.data?.status!=="success"||vd.data?.currency!=="NGN"||Number(vd.data?.amount)!==Number(payment.amount_kobo))return json({error:"Paystack has not confirmed the exact payment yet."},409);
   const {error:up}=await admin.from("payment_transactions").update({status:"success",channel:vd.data.channel||null,gateway_response:vd.data.gateway_response||null,paid_at:vd.data.paid_at||new Date().toISOString()}).eq("reference",reference).eq("user_id",user.id).eq("status","pending");
   if(up)throw up;
   const {data:done,error:doneError}=await userClient.rpc("nextotp_complete_paystack",{p_number_id:payment.metadata.number_id,p_display_name:payment.metadata.display_name,p_reference:reference});
   if(doneError)return json({error:"Payment is confirmed but number assignment needs administrator attention. Contact MyWorld support with reference "+reference+"."},409);
   return json({success:true,purchase:done});
  }
  if(action==="admin-summary"){
   const [inv,owners,carriers,msgs]=await Promise.all([
    admin.from("nextotp_inventory").select("id,status,phone_number,country_name,price_kobo,free_eligible,created_at,carrier:nextotp_carriers(carrier_name,logo_url)").order("created_at",{ascending:false}),
    admin.from("nextotp_assignments").select("id,user_id,display_name,amount_kobo,payment_method,payment_reference,status,created_at,number:nextotp_inventory(phone_number,country_name,carrier:nextotp_carriers(carrier_name))").order("created_at",{ascending:false}),
    admin.from("nextotp_carriers").select("*").order("country_name").order("carrier_name"),
    admin.from("nextotp_messages").select("id,assignment_id,body,message_kind,service_label,created_at,scheduled_for,delivered_at,read_at").order("created_at",{ascending:false}).limit(100)
   ]);
   if(inv.error||owners.error||carriers.error||msgs.error)throw inv.error||owners.error||carriers.error||msgs.error;
   const ids=[...new Set((owners.data||[]).map((x:any)=>x.user_id))];
   const profiles=ids.length?await admin.from("profiles").select("id,full_name,phone").in("id",ids):{data:[],error:null};
   if(profiles.error)throw profiles.error;
   const profileMap=new Map((profiles.data||[]).map((p:any)=>[p.id,p]));
   const assignments=await Promise.all((owners.data||[]).map(async(x:any)=>{const {data:account}=await admin.auth.admin.getUserById(x.user_id);return {...x,profile:profileMap.get(x.user_id)||null,email:account?.user?.email||null}}));
   return json({inventory:inv.data||[],assignments,carriers:carriers.data||[],messages:msgs.data||[]});
  }
  if(action==="admin-add-carrier"){
   const countryCode=String(body.country_code||"").trim().toUpperCase(),countryName=String(body.country_name||"").trim(),carrierName=String(body.carrier_name||"").trim(),logo=String(body.logo_url||"").trim();
   if(!/^[A-Z]{2}$/.test(countryCode)||countryName.length<2||countryName.length>80||carrierName.length<2||carrierName.length>100)return json({error:"Enter a valid country code, country and carrier name."},400);
   if(logo&&!/^https:\/\//i.test(logo))return json({error:"Carrier logo must use a secure HTTPS URL."},400);
   const {data,error}=await admin.from("nextotp_carriers").upsert({country_code:countryCode,country_name:countryName,carrier_name:carrierName,logo_url:logo||null,active:true},{onConflict:"country_code,carrier_name"}).select().single();
   if(error)throw error;return json({carrier:data});
  }
  if(action==="admin-add-number"){
   const phone=String(body.phone_number||"").trim(),countryCode=String(body.country_code||"").trim().toUpperCase(),carrierId=String(body.carrier_id||""),isFree=body.free_eligible===true,price=isFree?0:Math.round(Number(body.price_naira)*100);
   if(!/^\+[1-9][0-9]{6,14}$/.test(phone))return json({error:"Enter a real number in international format, starting with + and country code."},400);
   if(!/^[A-Z]{2}$/.test(countryCode)||!/^[0-9a-f-]{36}$/i.test(carrierId)||!Number.isSafeInteger(price)||(isFree?price!==0:price<10000)||price>100000000)return json({error:isFree?"Free-pool numbers do not require a selling amount.":"Choose a carrier and enter a valid paid-number price (minimum ₦100)."},400);
   const {data:carrier,error:ce}=await admin.from("nextotp_carriers").select("id,country_code,country_name").eq("id",carrierId).eq("active",true).maybeSingle();
   if(ce)throw ce;if(!carrier||carrier.country_code!==countryCode)return json({error:"The selected carrier does not match the chosen country."},400);
   const {data,error}=await admin.from("nextotp_inventory").insert({phone_number:phone,country_code:carrier.country_code,country_name:carrier.country_name,carrier_id:carrier.id,price_kobo:price,free_eligible:body.free_eligible===true,created_by:user.id}).select().single();
   if(error){if(error.code==="23505")return json({error:"That number is already in inventory."},409);throw error;}return json({number:data});
  }
  if(action==="admin-set-number-price"){
   const id=String(body.number_id||""),price=Math.round(Number(body.price_naira)*100);
   if(!/^[0-9a-f-]{36}$/i.test(id)||!Number.isSafeInteger(price)||price<10000||price>100000000)return json({error:"Enter a valid paid-number price (minimum ₦100)."},400);
   const {data,error}=await admin.from("nextotp_inventory").update({price_kobo:price,updated_at:new Date().toISOString()}).eq("id",id).eq("free_eligible",false).eq("status","available").select("id,price_kobo").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Only available paid numbers can have their price changed."},409);return json({number:data});
  }
  if(action==="admin-set-free-eligibility"){
   const id=String(body.number_id||""),enabled=body.enabled===true;
   if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"Choose a valid inventory number."},400);
   const {data:current,error:currentError}=await admin.from("nextotp_inventory").select("price_kobo").eq("id",id).eq("status","available").maybeSingle();
   if(currentError)throw currentError;if(!current)return json({error:"Only available, unassigned numbers can be changed in the free signup pool."},409);
   const nextPrice=enabled?0:Math.max(Number(current.price_kobo)||0,450000);
   const {data,error}=await admin.from("nextotp_inventory").update({free_eligible:enabled,price_kobo:nextPrice,updated_at:new Date().toISOString()}).eq("id",id).eq("status","available").select("id,free_eligible,price_kobo").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Only available, unassigned numbers can be changed in the free signup pool."},409);return json({number:data});
  }
  if(action==="admin-set-number-status"){
   const id=String(body.number_id||""),status=String(body.status||"");
   if(!/^[0-9a-f-]{36}$/i.test(id)||!["available","suspended"].includes(status))return json({error:"Invalid inventory update."},400);
   const {data,error}=await admin.from("nextotp_inventory").update({status,updated_at:new Date().toISOString()}).eq("id",id).in("status",["available","suspended"]).select().maybeSingle();
   if(error)throw error;if(!data)return json({error:"Only unassigned inventory can be changed."},409);return json({number:data});
  }
  if(action==="admin-delete-number"){
   const id=String(body.number_id||"");
   const {data,error}=await admin.from("nextotp_inventory").delete().eq("id",id).eq("status","available").select("id").maybeSingle();
   if(error)throw error;if(!data)return json({error:"Only unassigned available numbers can be removed."},409);return json({success:true});
  }

  if(action==="my-messages"){
   const assignmentId=String(body.assignment_id||"");
   if(!/^[0-9a-f-]{36}$/i.test(assignmentId))return json({error:"Choose one of your assigned numbers."},400);
   const {data:assignment,error:ae}=await admin.from("nextotp_assignments").select("id,payment_method,status").eq("id",assignmentId).eq("user_id",user.id).maybeSingle();
   if(ae)throw ae;if(!assignment)return json({error:"That number is not assigned to your account."},403);
   if(assignment.status!=="active")return json({error:"This number has been burned and is no longer active."},409);
   const now=new Date().toISOString();
   if(assignment.payment_method==="free"){
    const accountCreated=new Date(user.created_at||Date.now());
    const unlockAt=new Date(accountCreated.getTime()+10*24*60*60*1000);
    const {data:referralCount,error:referralError}=await admin.rpc("nextotp_referral_count",{p_user_id:user.id});
    if(referralError)throw referralError;
    const referrals=Number(referralCount||0);
    const daysElapsed=Date.now()>=unlockAt.getTime();
    if(!daysElapsed||referrals<10)return json({locked:true,unlock_at:unlockAt.toISOString(),days_required:10,days_elapsed:Math.max(0,Math.floor((Date.now()-accountCreated.getTime())/86400000)),referrals_required:10,referrals_count:referrals,days_complete:daysElapsed,message:"Free-number messages unlock after 10 full days in MyWorld AND 10 valid invited sign-ups."});
   }
   const {error:releaseError}=await admin.from("nextotp_messages").update({delivered_at:now}).eq("assignment_id",assignmentId).is("delivered_at",null).lte("scheduled_for",now);
   if(releaseError)throw releaseError;
   const {data,error}=await admin.from("nextotp_messages").select("id,body,message_kind,service_label,created_at,scheduled_for,delivered_at,read_at").eq("assignment_id",assignmentId).not("delivered_at","is",null).order("delivered_at",{ascending:false}).limit(100);
   if(error)throw error;
   const unread=(data||[]).filter((m:any)=>!m.read_at).map((m:any)=>m.id);
   if(unread.length){const {error:readError}=await admin.from("nextotp_messages").update({read_at:now}).in("id",unread).eq("assignment_id",assignmentId);if(readError)throw readError;}
   return json({messages:data||[]});
  }
  if(action==="admin-schedule-message"){
   const assignmentId=String(body.assignment_id||""),service=String(body.service_label||"").trim(),kind=String(body.message_kind||"service_notice"),message=String(body.body||"").trim(),when=body.scheduled_for?new Date(body.scheduled_for):new Date();
   const allowed=["WhatsApp service notice","Google Voice service notice","Telegram service notice","Instagram service notice","Facebook service notice","Other service notice","MyWorld verification"];
   if(!/^[0-9a-f-]{36}$/i.test(assignmentId)||!allowed.includes(service))return json({error:"Choose a valid customer number and service label."},400);
   if(!["service_notice","myworld_code"].includes(kind))return json({error:"Only MyWorld-generated verification codes and service notices can be delivered."},400);
   if((service==="MyWorld verification")!==(kind==="myworld_code"))return json({error:"Choose the matching message type for this service label."},400);
   if(kind==="service_notice"&&(/\\b(?:otp|one[- ]time password|verification code|security code|login code)\\b/i.test(message)||/\\b\\d{4,8}\\b/.test(message)))return json({error:"Third-party login and verification codes cannot be forwarded. Use this centre for non-sensitive service notices or MyWorld-generated verification messages only."},400);
   if(message.length<2||message.length>2000)return json({error:"Enter a message between 2 and 2,000 characters."},400);
   if(Number.isNaN(when.getTime())||when.getTime()<Date.now()-60000||when.getTime()>Date.now()+90*24*60*60*1000)return json({error:"Choose a delivery time from now through the next 90 days."},400);
   const {data:assignment,error:ae}=await admin.from("nextotp_assignments").select("id,status,payment_method,user_id").eq("id",assignmentId).maybeSingle();
   if(ae)throw ae;if(!assignment||assignment.status!=="active")return json({error:"The selected number assignment is not active."},409);
   let freeEligible=true,unlockAt:Date|null=null,referrals=10;
   if(assignment.payment_method==="free"){
    const {data:account,error:accountError}=await admin.auth.admin.getUserById(assignment.user_id);
    if(accountError)throw accountError;
    unlockAt=new Date(new Date(account.user.created_at).getTime()+10*24*60*60*1000);
    const {data:referralCount,error:referralError}=await admin.rpc("nextotp_referral_count",{p_user_id:assignment.user_id});
    if(referralError)throw referralError;
    referrals=Number(referralCount||0);
    freeEligible=Date.now()>=unlockAt.getTime()&&referrals>=10;
   }
   const due=when.getTime()<=Date.now()+30000,now=new Date().toISOString();
   const deliverNow=due&&freeEligible;
   const {data,error}=await admin.from("nextotp_messages").insert({assignment_id:assignmentId,sender:"admin",body:message,message_kind:kind,service_label:service,created_by:user.id,scheduled_for:deliverNow?null:when.toISOString(),delivered_at:deliverNow?now:null}).select("id,assignment_id,body,message_kind,service_label,created_at,scheduled_for,delivered_at").single();
   if(error)throw error;return json({message:data,scheduled:!deliverNow,free_number_wait:!freeEligible,unlock_at:unlockAt?.toISOString()||null,referrals_count:referrals,referrals_required:10});
  }
  return json({error:"Unknown NextOTP action."},400);
 }catch(e){console.error("NextOTP request failed",e);return json({error:e instanceof Error?e.message:"NextOTP request failed."},500)}
});