import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });
const enc = new TextEncoder();
const toHex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomRef = () => "MW_" + crypto.randomUUID().replaceAll("-", "");

async function hmacSha512(secret: string, payload: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(payload))));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}


async function finalizeLoveBoxPayment(admin: any, payment: any, transaction: any) {
  const orderId = String(payment?.metadata?.order_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) throw new Error("LoveBox order reference is invalid.");
  const { data: order, error: orderError } = await admin.from("lovebox_orders")
    .select("id,order_number,buyer_id,total_kobo,payment_status,status")
    .eq("id", orderId).eq("buyer_id", payment.user_id).maybeSingle();
  if (orderError) throw orderError;
  if (!order) throw new Error("The LoveBox order linked to this payment could not be found.");
  if (Number(order.total_kobo) !== Number(transaction.amount) || transaction.currency !== "NGN") {
    throw new Error("The confirmed payment amount does not match the LoveBox order total.");
  }
  if (order.payment_status !== "paid") {
    if (order.status !== "awaiting_payment") throw new Error("This LoveBox order is not awaiting payment.");
    const { data: changed, error: updateOrderError } = await admin.from("lovebox_orders")
      .update({ payment_status: "paid", payment_method: "paystack", status: "processing", updated_at: new Date().toISOString() })
      .eq("id", order.id).eq("buyer_id", payment.user_id).eq("payment_status", "unpaid")
      .eq("status", "awaiting_payment").select("id").maybeSingle();
    if (updateOrderError) throw updateOrderError;
    if (!changed) {
      const { data: fresh } = await admin.from("lovebox_orders").select("payment_status").eq("id", order.id).maybeSingle();
      if (fresh?.payment_status !== "paid") throw new Error("LoveBox payment could not be applied to the order.");
    }
  }
  const { error: paymentUpdateError } = await admin.from("payment_transactions").update({
    status: "success", channel: transaction.channel || null,
    gateway_response: transaction.gateway_response || null,
    paid_at: transaction.paid_at || new Date().toISOString(),
  }).eq("reference", payment.reference).eq("user_id", payment.user_id);
  if (paymentUpdateError) throw paymentUpdateError;

  await admin.from("user_notifications").upsert({
    user_id: payment.user_id, event_key: "lovebox_paid_" + order.id, type: "admin_message",
    title: "LoveBox payment successful",
    body: "Your payment for LoveBox order " + order.order_number + " is confirmed. Our team will begin preparing your gift.",
    data: { order_id: order.id, order_number: order.order_number, reference: payment.reference },
  }, { onConflict: "user_id,event_key", ignoreDuplicates: true });

  const { data: owners } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const owner = owners?.users?.find((x: any) => (x.email || "").toLowerCase() === "ugohjeremiah16@gmail.com");
  if (owner) await admin.from("user_notifications").upsert({
    user_id: owner.id, event_key: "lovebox_paid_" + order.id + "_admin", type: "admin_message",
    title: "LoveBox order paid",
    body: "A customer paid for LoveBox order " + order.order_number + ". The order is ready for fulfilment.",
    data: { order_id: order.id, order_number: order.order_number, buyer_id: payment.user_id, reference: payment.reference },
  }, { onConflict: "user_id,event_key", ignoreDuplicates: true });
  return { order_id: order.id, order_number: order.order_number, paid: true };
}


async function completeFlyAbroadBooking(admin: any, userId: string, reference: string, transaction: any) {
  const { data: payment, error: paymentError } = await admin.from("payment_transactions")
    .select("user_id,provider,reference,amount_kobo,currency,status,metadata")
    .eq("reference", reference).eq("user_id", userId).maybeSingle();
  if (paymentError) throw paymentError;
  if (!payment || payment.provider !== "paystack" || payment.currency !== "NGN" ||
      payment.metadata?.purpose !== "fly_abroad_booking") throw new Error("Fly Abroad payment record is invalid.");
  if (Number(transaction.amount) !== Number(payment.amount_kobo) || transaction.currency !== "NGN" ||
      transaction.status !== "success") throw new Error("The confirmed payment amount does not match this booking.");
  const { data: account, error: accountError } = await admin.auth.admin.getUserById(userId);
  if (accountError) throw accountError;
  if (transaction.customer?.email && account?.user?.email &&
      transaction.customer.email.toLowerCase() !== account.user.email.toLowerCase()) {
    throw new Error("The Paystack customer does not match the booking account.");
  }
  if (payment.status !== "success") {
    const { data: changed, error: updateError } = await admin.from("payment_transactions").update({
      status: "success", channel: transaction.channel || null,
      gateway_response: transaction.gateway_response || null,
      paid_at: transaction.paid_at || new Date().toISOString(),
    }).eq("reference", reference).eq("user_id", userId).eq("status", "pending").select("reference").maybeSingle();
    if (updateError) throw updateError;
    if (!changed) {
      const { data: fresh, error: freshError } = await admin.from("payment_transactions")
        .select("status").eq("reference", reference).eq("user_id", userId).maybeSingle();
      if (freshError || fresh?.status !== "success") throw new Error("The payment could not be marked as successful.");
    }
  } else if (payment.status !== "success") {
    throw new Error("This payment is not eligible for booking.");
  }
  const { data: booking, error: bookingError } = await admin.rpc("fly_abroad_create_booking_from_paystack", {
    p_user_id: userId,
    p_payload: payment.metadata.booking_payload,
    p_request_key: payment.metadata.request_key,
    p_payment_reference: reference,
  });
  if (bookingError) throw bookingError;
  const { error: notificationError } = await admin.from("user_notifications").upsert({
    user_id: userId, event_key: "fly_abroad_booking_" + booking.booking_id,
    type: "admin_message", title: "Fly Abroad journey created",
    body: "Your Fly Abroad simulation payment is confirmed. Your journey " + booking.booking_reference + " is ready.",
    data: { booking_id: booking.booking_id, booking_reference: booking.booking_reference,
      tracking_number: booking.tracking_number, payment_reference: reference },
  }, { onConflict: "user_id,event_key", ignoreDuplicates: true });
  if (notificationError) console.error("Fly Abroad notification error:", notificationError.message);
  return booking;
}


async function applyProjectsPayment(admin: any, payment: any, transaction: any) {
  if (transaction?.status !== "success" || transaction.currency !== "NGN" ||
      Number(transaction.amount) !== Number(payment.amount_kobo)) {
    throw new Error("The confirmed Projects payment amount or currency does not match.");
  }
  const purpose = String(payment.metadata?.purpose || "");
  if (purpose === "link_ads_verification") {
    const profileId=String(payment.metadata?.profile_id||"");
    const {data:profile,error}=await admin.from("link_ads_profiles").select("id,owner_id,verification_payment_status").eq("id",profileId).eq("owner_id",payment.user_id).maybeSingle();
    if(error)throw error;if(!profile)throw new Error("The LINK ADS profile linked to this payment was not found.");
    const {error:updateError}=await admin.from("link_ads_profiles").update({verification_payment_status:"paid",verification_payment_method:"paystack",verification_payment_reference:payment.reference,verification_paid_at:transaction.paid_at||new Date().toISOString()}).eq("id",profileId).eq("owner_id",payment.user_id);
    if(updateError)throw updateError;
    await admin.from("payment_transactions").update({status:"success",channel:transaction.channel||null,gateway_response:transaction.gateway_response||null,paid_at:transaction.paid_at||new Date().toISOString()}).eq("reference",payment.reference);
    return {link_ads_verification_paid:true,profile_id:profileId};
  }
  if (purpose === "projects_poster_approval") {
    const tier = String(payment.metadata?.tier || "gold");
    if (!["gold","diamond","platinum"].includes(tier)) throw new Error("The selected poster tier is invalid.");
    const { data: changed, error } = await admin.from("projects_posters").update({
      status:"approved", tier, auto_approved:true, application_fee_kobo:Number(payment.amount_kobo),
      approved_at:new Date().toISOString(), approved_by:null, rejection_note:null, updated_at:new Date().toISOString()
    }).eq("user_id",payment.user_id).eq("status","pending").select("user_id").maybeSingle();
    if(error)throw error;
    if(!changed){
      const {data:existing,error:existingError}=await admin.from("projects_posters").select("status,tier").eq("user_id",payment.user_id).maybeSingle();
      if(existingError)throw existingError;
      if(existing?.status!=="approved")throw new Error("Your poster application is no longer pending.");
    }
    await admin.from("user_notifications").upsert({
      user_id:payment.user_id,event_key:"projects_poster_approved_"+payment.reference,type:"account",
      title:"Your MyWorld poster account is approved 🎉",
      body:"Your "+tier.charAt(0).toUpperCase()+tier.slice(1)+" poster account is active. You can now publish collections in Projects.",
      data:{room:"projects",tier,auto_approved:true,payment_reference:payment.reference}
    },{onConflict:"user_id,event_key",ignoreDuplicates:true});
    await admin.from("payment_transactions").update({status:"success",channel:transaction.channel||null,gateway_response:transaction.gateway_response||null,paid_at:transaction.paid_at||new Date().toISOString()}).eq("reference",payment.reference);
    return {poster_approved:true,tier};
  }
  if (purpose === "projects_download") {
    const {data:purchase,error}=await admin.from("projects_downloads").update({
      payment_status:"paid",download_consumed:false
    }).eq("payment_reference",payment.reference).eq("buyer_id",payment.user_id).eq("payment_status","pending")
      .select("id,post_id,poster_id").maybeSingle();
    if(error)throw error;
    if(!purchase){
      const {data:existing,error:existingError}=await admin.from("projects_downloads").select("id,payment_status")
        .eq("payment_reference",payment.reference).eq("buyer_id",payment.user_id).maybeSingle();
      if(existingError)throw existingError;
      if(existing?.payment_status!=="paid")throw new Error("The paid collection could not be matched to your purchase.");
    }
    await admin.from("payment_transactions").update({status:"success",channel:transaction.channel||null,gateway_response:transaction.gateway_response||null,paid_at:transaction.paid_at||new Date().toISOString()}).eq("reference",payment.reference);
    await admin.from("user_notifications").upsert({
      user_id:payment.user_id,event_key:"projects_download_paid_"+payment.reference,type:"account",
      title:"Collection payment successful 🎉",body:"Your payment is confirmed. Return to Projects and download your collection.",
      data:{room:"projects",post_id:payment.metadata?.post_id,payment_reference:payment.reference}
    },{onConflict:"user_id,event_key",ignoreDuplicates:true});
    return {download_paid:true,post_id:payment.metadata?.post_id};
  }
  throw new Error("Unknown Projects payment purpose.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    const publicKey = Deno.env.get("PAYSTACK_PUBLIC_KEY");
    if (!secret || !publicKey) return json({ error: "Paystack keys are not configured on the server." }, 503);

    const rawBody = await req.text();
    const isWebhook = req.headers.has("x-paystack-signature");

    if (isWebhook) {
      const signature = req.headers.get("x-paystack-signature") || "";
      const expected = await hmacSha512(secret, rawBody);
      if (!safeEqual(signature.toLowerCase(), expected)) return json({ error: "Invalid webhook signature." }, 401);

      const event = JSON.parse(rawBody);
      const data = event.data || {};
      if (["transfer.success","transfer.failed","transfer.reversed"].includes(String(event.event||""))) {
        const reference=String(data.reference||"");
        if(!reference)return json({received:true,ignored:true});
        const nextStatus=event.event==="transfer.success"?"paid":"failed";
        const {data:payout,error}=await createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}})
          .from("affiliate_payout_requests").update({status:nextStatus,paystack_transfer_code:data.transfer_code||null,updated_at:new Date().toISOString(),...(nextStatus==="paid"?{admin_note:"Paystack confirmed transfer success."}:{admin_note:"Paystack reported "+event.event+"; funds returned to affiliate available balance."})})
          .eq("paystack_reference",reference).in("status",["processing","approved"]).select("id,affiliate_user_id,amount_kobo").maybeSingle();
        if(error){console.error("Affiliate transfer webhook update failed:",error.message);return json({error:"Transfer status could not be updated."},500);}
        if(payout){
          const {error:notifyError}=await createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}})
            .from("user_notifications").insert({user_id:payout.affiliate_user_id,event_key:"affiliate_payout_"+payout.id+"_"+nextStatus,type:"admin_message",title:nextStatus==="paid"?"Affiliate withdrawal paid":"Affiliate transfer failed",body:nextStatus==="paid"?"Paystack confirmed your affiliate withdrawal.":"Paystack could not complete your transfer. The amount is available in your affiliate balance again.",data:{payout_id:payout.id,reference}});
          if(notifyError)console.error("Affiliate transfer notification failed:",notifyError.message);
        }
        return json({received:true,affiliate_transfer:nextStatus});
      }
      if (event.event !== "charge.success") return json({ received: true, ignored: true });
      const reference = String(data.reference || "");
      const amount = Number(data.amount);
      const currency = String(data.currency || "");
      if (!reference || !Number.isSafeInteger(amount) || amount <= 0 || currency !== "NGN" || data.status !== "success") {
        return json({ error: "Invalid successful payment payload." }, 400);
      }

      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
      const { data: paymentIntent, error: intentError } = await admin.from("payment_transactions")
        .select("user_id,metadata,reference,amount_kobo,status").eq("reference", reference).maybeSingle();
      if (intentError) {
        console.error("Paystack webhook intent lookup error:", intentError.message);
        return json({ error: "Payment could not be applied." }, 500);
      }

      if (String(paymentIntent?.metadata?.purpose || "").startsWith("projects_") || String(paymentIntent?.metadata?.purpose || "").startsWith("link_ads_")) {
        try {
          const result = await applyProjectsPayment(admin, paymentIntent, data);
          return json({ received:true, projects:result });
        } catch (error) {
          console.error("Projects Paystack webhook settlement failed:",error);
          return json({ error:"The confirmed Projects payment could not be applied." },500);
        }
      }

      if (paymentIntent?.metadata?.purpose === "fly_abroad_booking") {
        try {
          const booking = await completeFlyAbroadBooking(admin, paymentIntent.user_id, reference, data);
          return json({ received: true, fly_abroad_booking: booking.booking_reference, tracking_number: booking.tracking_number });
        } catch (error) {
          console.error("Fly Abroad Paystack webhook settlement failed:", error);
          return json({ error: "The confirmed Fly Abroad payment could not be applied to its booking." }, 500);
        }
      }

      if (paymentIntent?.metadata?.purpose === "newspaper_generation") {
        if (amount !== 250000 || currency !== "NGN") return json({ error: "The newspaper generation payment amount does not match." }, 400);
        const { error: updateError } = await admin.from("payment_transactions").update({
          status: "success", channel: data.channel || null, gateway_response: data.gateway_response || null,
          paid_at: data.paid_at || new Date().toISOString(),
        }).eq("reference", reference).eq("user_id", paymentIntent.user_id).eq("status", "pending");
        if (updateError) return json({ error: "Newspaper payment could not be recorded." }, 500);
        return json({ received: true, newspaper_generation_paid: true });
      }

      if (paymentIntent?.metadata?.purpose === "2nd_identity_generation") {
        if (amount !== 280000 || currency !== "NGN") return json({ error: "The confirmed 2ND Identity amount does not match the purchase." }, 400);
        const { error: updateError } = await admin.from("payment_transactions").update({
          status: "success", channel: data.channel || null, gateway_response: data.gateway_response || null,
          paid_at: data.paid_at || new Date().toISOString(),
        }).eq("reference", reference).eq("user_id", paymentIntent.user_id).eq("status", "pending");
        if (updateError) return json({ error: "2ND Identity payment could not be recorded." }, 500);
        return json({ received: true, second_identity_paid: true });
      }

      if (paymentIntent?.metadata?.purpose === "fundsflash_premium_receipt") {
        const { error: updateError } = await admin.from("payment_transactions").update({
          status: "success", channel: data.channel || null, gateway_response: data.gateway_response || null,
          paid_at: data.paid_at || new Date().toISOString(),
        }).eq("reference", reference).eq("user_id", paymentIntent.user_id);
        if (updateError) return json({ error: "Premium receipt purchase could not be recorded." }, 500);
        return json({ received: true, fundsflash_premium: true });
      }

      if (paymentIntent?.metadata?.purpose === "lovebox_order") {
        const { data: updatedOrder, error: orderError } = await admin.from("lovebox_orders")
          .select("id,order_number,buyer_id,total_kobo,payment_status,status")
          .eq("id", paymentIntent.metadata.order_id).eq("buyer_id", paymentIntent.user_id).maybeSingle();
        if (orderError) return json({ error: "LoveBox order lookup failed." }, 500);
        if (!updatedOrder) return json({ error: "LoveBox order was not found." }, 404);
        const { data: paymentRow, error: paymentRowError } = await admin.from("payment_transactions")
          .select("id,user_id,reference,amount_kobo,currency,status,metadata")
          .eq("reference", reference).eq("user_id", paymentIntent.user_id).maybeSingle();
        if (paymentRowError || !paymentRow) return json({ error: "LoveBox payment record was not found." }, 500);
        try {
          const result = await finalizeLoveBoxPayment(admin, paymentRow, data);
          return json({ received: true, lovebox_order: result.order_number, paid: true });
        } catch (err) {
          console.error("LoveBox Paystack webhook application failed:", err);
          return json({ error: "The confirmed LoveBox payment could not be applied." }, 500);
        }
      }

      if (paymentIntent?.metadata?.purpose === "social_market_purchase") {
        const { data: purchase, error: purchaseError } = await admin.rpc("myworld_social_market_action", {
          p_action: "paystack-purchase", p_user_id: paymentIntent.user_id,
          p_payload: { reference, channel: data.channel || null, gateway_response: data.gateway_response || null, paid_at: data.paid_at || new Date().toISOString() },
        });
        if (purchaseError) { console.error("My Social webhook purchase error:", purchaseError.message); return json({ error: "The paid My Social order could not be delivered automatically." }, 500); }
        const { error: buyerError } = await admin.from("user_notifications").insert({ user_id: paymentIntent.user_id, event_key: "social_purchase_" + purchase.purchase_id + "_buyer", type: "admin_message", title: "My Social purchase successful", body: "Your Paystack payment is confirmed. Open My Social → My Purchases to view your delivery details.", data: { purchase_id: purchase.purchase_id, listing_id: purchase.listing_id, reference } });
        if (buyerError && !String(buyerError.message || "").toLowerCase().includes("duplicate")) console.error("My Social buyer notification failed:", buyerError.message);
        const { data: owners } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const owner = owners?.users?.find((x:any) => (x.email || "").toLowerCase() === "ugohjeremiah16@gmail.com");
        if (owner) {
          const { error: adminError } = await admin.from("user_notifications").insert({ user_id: owner.id, event_key: "social_purchase_" + purchase.purchase_id + "_admin", type: "admin_message", title: "My Social marketplace sale", body: "A customer completed a My Social purchase.", data: { purchase_id: purchase.purchase_id, listing_id: purchase.listing_id, buyer_id: paymentIntent.user_id, reference } });
          if (adminError && !String(adminError.message || "").toLowerCase().includes("duplicate")) console.error("My Social admin notification failed:", adminError.message);
        }
        return json({ received: true, social_purchase: purchase.purchase_id });
      }

      if (paymentIntent?.metadata?.purpose === "learn_trading_virtual_funds") {
        const amountUsd = Number(paymentIntent.metadata.virtual_usd);
        const { data: membership } = await admin.from("user_memberships").select("plan_slug,expires_at,status").eq("user_id", paymentIntent.user_id).maybeSingle();
        const premium = !!membership && membership.status === "active" && (!membership.expires_at || new Date(membership.expires_at).getTime() > Date.now()) && ["gold","diamond","platinum","lifetime"].includes(membership.plan_slug);
        const { data: credited, error: creditError } = await admin.rpc("myworld_learn_trading_action", {
          p_action: "purchase", p_user_id: paymentIntent.user_id, p_amount_usd: amountUsd,
          p_reference: reference, p_limit_usd: Number(paymentIntent.metadata.virtual_funds_limit_usd) || 5000,
        });
        if (creditError) {
          console.error("Learn Trading virtual funds credit error:", creditError.message);
          return json({ error: "Virtual funds could not be applied." }, 500);
        }
        await admin.from("payment_transactions").update({ status: "success", channel: data.channel || null,
          gateway_response: data.gateway_response || null, paid_at: data.paid_at || new Date().toISOString() }).eq("reference", reference);
        const { error: affiliateError } = await admin.rpc("myworld_affiliate_record_purchase", {
          p_user_id: paymentIntent.user_id, p_reference: reference, p_amount_kobo: amount
        });
        if (affiliateError) console.error("Affiliate commission processing error:", affiliateError.message);
        return json({ received: true, virtual_funds: credited });
      }

      if (paymentIntent?.metadata?.purpose === "membership_purchase") {
        const { data: activated, error: activationError } = await admin.rpc("activate_membership_from_paystack", {
          p_reference: reference,
          p_amount_kobo: amount,
          p_channel: data.channel || null,
          p_gateway_response: data.gateway_response || null,
          p_paid_at: data.paid_at || new Date().toISOString(),
        });
        if (activationError) {
          console.error("Paystack membership activation error:", activationError.message);
          return json({ error: "Membership payment could not be applied." }, 500);
        }
        const { error: affiliateError } = await admin.rpc("myworld_affiliate_record_purchase", {
          p_user_id: paymentIntent.user_id, p_reference: reference, p_amount_kobo: amount
        });
        if (affiliateError) console.error("Affiliate commission processing error:", affiliateError.message);
        return json({ received: true, membership: activated });
      }

      const { data: credited, error } = await admin.rpc("credit_wallet_from_paystack", {
        p_reference: reference,
        p_amount_kobo: amount,
        p_channel: data.channel || null,
        p_gateway_response: data.gateway_response || null,
        p_paid_at: data.paid_at || new Date().toISOString(),
      });
      if (error) {
        console.error("Paystack webhook credit error:", error.message);
        return json({ error: "Payment could not be applied." }, 500);
      }
      return json({ received: true, result: credited });
    }

    const authHeader = req.headers.get("authorization") || "";
    const accessToken = authHeader.replace(/^Bearer\s+/i, "");
    if (!accessToken) return json({ error: "Sign in before making a payment." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
    const user = userData?.user;
    if (userError || !user) return json({ error: "Your session is invalid or expired. Please sign in again." }, 401);

    const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const body = JSON.parse(rawBody || "{}");
    const action = String(body.action || "");


    if (action === "link-ads-verification-initialize") {
      const profileId=String(body.profile_id||"");
      if(!/^[0-9a-f-]{36}$/i.test(profileId))return json({error:"Choose a valid LINK ADS profile."},400);
      if(!user.email)return json({error:"Your MyWorld account needs an email address before checkout."},400);
      const {data:profile,error:profileError}=await admin.from("link_ads_profiles").select("id,status,verification_payment_status").eq("id",profileId).eq("owner_id",user.id).maybeSingle();
      if(profileError)throw profileError;
      if(!profile)return json({error:"Your LINK ADS profile was not found."},404);
      if(profile.verification_payment_status==="paid")return json({error:"Verification payment has already been received."},409);
      const amountKobo=500000,reference=randomRef();
      const {error:insertError}=await admin.from("payment_transactions").insert({user_id:user.id,provider:"paystack",reference,amount_kobo:amountKobo,currency:"NGN",status:"pending",metadata:{purpose:"link_ads_verification",profile_id:profileId,amount_kobo:amountKobo,environment:publicKey.startsWith("pk_test_")?"test":"live"}});
      if(insertError)throw insertError;
      await admin.from("link_ads_profiles").update({verification_payment_status:"pending",verification_payment_method:"paystack",verification_payment_reference:reference}).eq("id",profileId).eq("owner_id",user.id);
      let callbackUrl:string|undefined;try{const candidate=new URL(String(body.callback_url||""));const origin=req.headers.get("origin");if(candidate.protocol==="https:"&&origin&&candidate.origin===origin)callbackUrl=candidate.toString()}catch{}
      const gatewayResponse=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,amount:amountKobo,currency:"NGN",reference,...(callbackUrl?{callback_url:callbackUrl}:{}),metadata:{user_id:user.id,purpose:"link_ads_verification",profile_id:profileId}})});
      const gateway=await gatewayResponse.json();
      if(!gatewayResponse.ok||!gateway.status||!gateway.data?.authorization_url){await admin.from("payment_transactions").update({status:"failed",gateway_response:String(gateway.message||"Paystack initialization failed")}).eq("reference",reference);await admin.from("link_ads_profiles").update({verification_payment_status:"failed"}).eq("id",profileId).eq("owner_id",user.id);return json({error:gateway.message||"Paystack could not initialize verification payment."},502)}
      return json({authorization_url:gateway.data.authorization_url,reference,amount_kobo:amountKobo,currency:"NGN"});
    }

    if (action === "projects-approval-initialize") {
      const tier=String(body.tier||"gold");
      if(!["gold","diamond","platinum"].includes(tier))return json({error:"Choose a valid poster tier."},400);
      if(!user.email)return json({error:"Your MyWorld account needs an email address before checkout."},400);
      const {data:poster,error:posterError}=await admin.from("projects_posters").select("status,tier").eq("user_id",user.id).maybeSingle();
      if(posterError)throw posterError;
      if(!poster||poster.status!=="pending")return json({error:"Submit a poster application first. Only pending applications can use automatic approval."},409);
      const {data:settings,error:settingsError}=await admin.from("projects_settings").select("auto_approval_fee_kobo").eq("id",true).single();
      if(settingsError)throw settingsError;
      const amountKobo=Number(settings.auto_approval_fee_kobo);
      const reference=randomRef();
      const {error:insertError}=await admin.from("payment_transactions").insert({
        user_id:user.id,provider:"paystack",reference,amount_kobo:amountKobo,currency:"NGN",status:"pending",
        metadata:{purpose:"projects_poster_approval",tier,amount_kobo:amountKobo,environment:publicKey.startsWith("pk_test_")?"test":"live"}
      });
      if(insertError)throw insertError;
      let callbackUrl:string|undefined;
      try{const candidate=new URL(String(body.callback_url||""));const origin=req.headers.get("origin");if(candidate.protocol==="https:"&&origin&&candidate.origin===origin)callbackUrl=candidate.toString()}catch{}
      const gatewayResponse=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,amount:amountKobo,currency:"NGN",reference,...(callbackUrl?{callback_url:callbackUrl}:{}),metadata:{user_id:user.id,purpose:"projects_poster_approval",tier}})});
      const gateway=await gatewayResponse.json();
      if(!gatewayResponse.ok||!gateway.status||!gateway.data?.authorization_url){await admin.from("payment_transactions").update({status:"failed",gateway_response:String(gateway.message||"Paystack initialization failed")}).eq("reference",reference);return json({error:gateway.message||"Paystack could not initialize poster approval."},502)}
      return json({authorization_url:gateway.data.authorization_url,reference,amount_kobo:amountKobo,currency:"NGN",tier,environment:publicKey.startsWith("pk_test_")?"test":"live"});
    }

    if (action === "projects-download-initialize") {
      const postId=String(body.post_id||"");
      if(!/^[0-9a-f-]{36}$/i.test(postId))return json({error:"Choose a valid collection."},400);
      if(!user.email)return json({error:"Your MyWorld account needs an email address before checkout."},400);
      const {data:post,error:postError}=await admin.from("projects_posts").select("id,poster_id,title,is_paid,price_kobo,status").eq("id",postId).eq("status","published").maybeSingle();
      if(postError)throw postError;if(!post)return json({error:"This collection is not available."},404);
      if(!post.is_paid)return json({free:true,post_id:post.id});
      const amountKobo=Number(post.price_kobo);if(!Number.isSafeInteger(amountKobo)||amountKobo<100)return json({error:"This collection has an invalid price."},409);
      const reference=randomRef();
      const {error:insertError}=await admin.from("payment_transactions").insert({user_id:user.id,provider:"paystack",reference,amount_kobo:amountKobo,currency:"NGN",status:"pending",metadata:{purpose:"projects_download",post_id:post.id,poster_id:post.poster_id,amount_kobo:amountKobo,environment:publicKey.startsWith("pk_test_")?"test":"live"}});
      if(insertError)throw insertError;
      const {data:pendingPurchase,error:pendingError}=await admin.from("projects_downloads").select("id,payment_reference,payment_status").eq("post_id",post.id).eq("buyer_id",user.id).limit(1).maybeSingle();
      if(pendingError)throw pendingError;
      if(pendingPurchase){
        if(pendingPurchase.payment_status==="pending"&&pendingPurchase.payment_reference)await admin.from("payment_transactions").update({status:"failed",gateway_response:"Replaced by a newer Projects download checkout."}).eq("reference",pendingPurchase.payment_reference).eq("status","pending");
        const {error:replaceError}=await admin.from("projects_downloads").update({payment_reference:reference,amount_kobo:amountKobo,poster_id:post.poster_id,payment_status:"pending",settlement_status:"pending",download_consumed:false}).eq("id",pendingPurchase.id);
        if(replaceError)throw replaceError;
      }else{
        const {error:purchaseError}=await admin.from("projects_downloads").insert({post_id:post.id,buyer_id:user.id,poster_id:post.poster_id,amount_kobo:amountKobo,payment_reference:reference,payment_status:"pending",settlement_status:"pending"});
        if(purchaseError)throw purchaseError;
      }
      let callbackUrl:string|undefined;
      try{const candidate=new URL(String(body.callback_url||""));const origin=req.headers.get("origin");if(candidate.protocol==="https:"&&origin&&candidate.origin===origin)callbackUrl=candidate.toString()}catch{}
      const gatewayResponse=await fetch("https://api.paystack.co/transaction/initialize",{method:"POST",headers:{Authorization:"Bearer "+secret,"Content-Type":"application/json"},body:JSON.stringify({email:user.email,amount:amountKobo,currency:"NGN",reference,...(callbackUrl?{callback_url:callbackUrl}:{}),metadata:{user_id:user.id,purpose:"projects_download",post_id:post.id}})});
      const gateway=await gatewayResponse.json();
      if(!gatewayResponse.ok||!gateway.status||!gateway.data?.authorization_url){await admin.from("payment_transactions").update({status:"failed",gateway_response:String(gateway.message||"Paystack initialization failed")}).eq("reference",reference);await admin.from("projects_downloads").update({payment_status:"failed"}).eq("payment_reference",reference);return json({error:gateway.message||"Paystack could not initialize this download payment."},502)}
      return json({authorization_url:gateway.data.authorization_url,reference,amount_kobo:amountKobo,currency:"NGN",title:post.title,environment:publicKey.startsWith("pk_test_")?"test":"live"});
    }

    if (action === "fly-abroad-initialize") {
      const payload = body.payload;
      const requestKey = String(body.request_key || "");
      if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
          !/^[0-9a-f-]{36}$/i.test(requestKey)) return json({ error: "Complete the booking details and try again." }, 400);
      if (!user.email) return json({ error: "Your MyWorld account needs an email address before checkout." }, 400);
      const flightType = String(payload.flight_type || "normal");
      if (!["normal", "premium"].includes(flightType)) return json({ error: "Choose a valid flight package." }, 400);
      const { data: settings, error: settingsError } = await admin.from("fly_abroad_settings")
        .select("enabled,normal_fee_kobo,premium_fee_kobo").eq("id", "global").single();
      if (settingsError) throw settingsError;
      if (!settings.enabled) return json({ error: "Fly Abroad bookings are temporarily unavailable." }, 409);
      const amountKobo = Number(flightType === "premium" ? settings.premium_fee_kobo : settings.normal_fee_kobo);
      if (!Number.isSafeInteger(amountKobo) || amountKobo < 10000) return json({ error: "The selected package price is not configured." }, 409);
      const required = ["full_name","nationality","origin_country","origin_city","destination_country","destination_city","departure_at","airline_id","aircraft_id","pilot_id"];
      if (required.some((key) => !String(payload[key] || "").trim())) return json({ error: "Complete all required passenger and journey details." }, 400);
      const departure = new Date(String(payload.departure_at));
      if (!Number.isFinite(departure.getTime()) || departure.getTime() <= Date.now()) return json({ error: "Choose a future departure date and time." }, 400);
      if (payload.trip_type === "return") {
        const ret = new Date(String(payload.return_at || ""));
        if (!Number.isFinite(ret.getTime()) || ret <= departure) return json({ error: "Return date must be after departure." }, 400);
      } else if (payload.trip_type !== "one_way") return json({ error: "Choose a valid trip type." }, 400);
      if (payload.photo_path && !String(payload.photo_path).startsWith(user.id + "/")) return json({ error: "Passenger photo does not belong to this account." }, 400);
      const [airline, aircraft, pilot] = await Promise.all([
        admin.from("fly_abroad_airlines").select("id").eq("id", payload.airline_id).eq("active", true).maybeSingle(),
        admin.from("fly_abroad_aircraft").select("id").eq("id", payload.aircraft_id).eq("airline_id", payload.airline_id).eq("active", true).maybeSingle(),
        admin.from("fly_abroad_pilots").select("id").eq("id", payload.pilot_id).eq("active", true).eq("is_simulation", true).maybeSingle(),
      ]);
      if (airline.error || aircraft.error || pilot.error) throw airline.error || aircraft.error || pilot.error;
      if (!airline.data || !aircraft.data || !pilot.data) return json({ error: "Choose an active airline, matching aircraft and fictional pilot." }, 400);
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo,
        currency: "NGN", status: "pending",
        metadata: { purpose: "fly_abroad_booking", request_key: requestKey,
          booking_payload: payload, amount_kobo: amountKobo, flight_type: flightType,
          environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "fly_abroad_booking", request_key: requestKey } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this booking payment." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo,
        currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "lovebox-initialize") {
      const orderId = String(body.order_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Choose a valid LoveBox order." }, 400);
      if (!user.email) return json({ error: "Your account needs an email address before checkout." }, 400);
      const { data: order, error: orderError } = await admin.from("lovebox_orders")
        .select("id,order_number,buyer_id,total_kobo,payment_status,status")
        .eq("id", orderId).eq("buyer_id", user.id).maybeSingle();
      if (orderError) throw orderError;
      if (!order) return json({ error: "LoveBox order not found." }, 404);
      if (order.payment_status === "paid") return json({ error: "This LoveBox order has already been paid." }, 409);
      if (order.status !== "awaiting_payment") return json({ error: "Your delivery quote is not ready yet. Please wait for LoveBox to confirm shipping." }, 409);
      const amountKobo = Number(order.total_kobo);
      if (!Number.isSafeInteger(amountKobo) || amountKobo < 10000 || amountKobo > 1000000000000) return json({ error: "The confirmed order total must be at least ₦100 and within the supported limit." }, 400);
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo, currency: "NGN",
        status: "pending", metadata: { purpose: "lovebox_order", order_id: order.id, order_number: order.order_number, environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "myworld_lovebox_order", order_id: order.id, order_number: order.order_number } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this LoveBox payment." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo, currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "lovebox-wallet-pay") {
      const orderId = String(body.order_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Choose a valid LoveBox order." }, 400);
      const { data: result, error: payError } = await userClient.rpc("lovebox_pay_with_wallet", { p_order_id: orderId });
      if (payError) return json({ error: String(payError.message || "Wallet payment failed.").replace(/^.*?: /, "") }, 400);
      return json({ success: true, ...result });
    }

    if (action === "initialize") {
      const amountNaira = Number(body.amount_naira);
      if (!Number.isFinite(amountNaira) || amountNaira < 100 || amountNaira > 10000000 || Math.round(amountNaira * 100) !== amountNaira * 100) {
        return json({ error: "Enter an amount between ₦100 and ₦10,000,000, with up to 2 decimal places." }, 400);
      }
      if (!user.email) return json({ error: "Your account needs an email address before wallet funding." }, 400);

      const amountKobo = Math.round(amountNaira * 100);
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id,
        reference,
        amount_kobo: amountKobo,
        currency: "NGN",
        status: "pending",
        metadata: { purpose: "wallet_funding", environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;

      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) {
          callbackUrl = candidate.toString();
        }
      } catch {
        // An invalid or untrusted callback URL is ignored; the webhook remains authoritative.
      }

      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email,
          amount: amountKobo,
          currency: "NGN",
          reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "myworld_wallet_funding" },
        }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this payment." }, 502);
      }
      return json({
        authorization_url: gateway.data.authorization_url,
        reference,
        access_code: gateway.data.access_code,
        public_key: publicKey,
        amount_kobo: amountKobo,
        currency: "NGN",
        environment: publicKey.startsWith("pk_test_") ? "test" : "live",
      });
    }

    if (action === "fundsflash-premium-status") {
      const { data: entitlement, error: entitlementError } = await admin.from("user_feature_entitlements")
        .select("status,payment_reference,granted_at").eq("user_id", user.id)
        .eq("feature_key", "fundsflash_premium_receipt").maybeSingle();
      if (entitlementError) throw entitlementError;
      return json({ premium_unlocked: entitlement?.status === "active", reference: entitlement?.payment_reference || null, granted_at: entitlement?.granted_at || null });
    }

    if (action === "fundsflash-premium-wallet-purchase") {
      const reference = randomRef();
      const { data: purchase, error: purchaseError } = await admin.rpc("myworld_fundsflash_premium_wallet_purchase", {
        p_user_id: user.id, p_reference: reference,
      });
      if (purchaseError) {
        const message = String(purchaseError.message || "Wallet purchase failed.");
        return json({ error: message.replace(/^.*?: /, "") }, 400);
      }
      return json({ premium_unlocked: true, reference, balance_kobo: purchase?.balance_kobo ?? null });
    }

    if (action === "2nd-identity-save") {
      const reference = String(body.reference || "").trim();
      const profile = body.profile;
      if (!reference || reference.length > 100 || !profile || typeof profile !== "object" || Array.isArray(profile)) {
        return json({ error: "A valid payment reference and profile are required." }, 400);
      }
      const fields = Array.isArray(profile.fields) ? profile.fields : [];
      if (typeof profile.name !== "string" || profile.name.length < 2 || profile.name.length > 160 ||
          fields.length < 5 || fields.length > 40 ||
          fields.some((item: any) => !Array.isArray(item) || item.length !== 2 ||
            typeof item[0] !== "string" || typeof item[1] !== "string" ||
            item[0].length > 80 || item[1].length > 2000)) {
        return json({ error: "The generated profile format is invalid." }, 400);
      }
      if (new TextEncoder().encode(JSON.stringify(profile)).length > 20000) {
        return json({ error: "This profile is too large to save." }, 413);
      }
      const { data: payment, error: paymentError } = await admin.from("payment_transactions")
        .select("user_id,amount_kobo,currency,status,metadata")
        .eq("reference", reference).eq("user_id", user.id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || payment.metadata?.purpose !== "2nd_identity_generation" ||
          Number(payment.amount_kobo) !== 280000 || payment.currency !== "NGN" || payment.status !== "success") {
        return json({ error: "A confirmed ₦2,800 2ND Identity payment is required before this profile can be saved." }, 403);
      }
      const { data: existing, error: existingError } = await admin.from("second_identity_profiles")
        .select("id,profile,created_at,payment_reference")
        .eq("user_id", user.id).eq("payment_reference", reference).maybeSingle();
      if (existingError) throw existingError;
      if (existing) return json({ saved: true, profile: existing, already_saved: true });
      const { data: saved, error: saveError } = await admin.from("second_identity_profiles")
        .insert({ user_id: user.id, payment_reference: reference, profile })
        .select("id,profile,created_at,payment_reference").single();
      if (saveError) throw saveError;
      return json({ saved: true, profile: saved });
    }

    if (action === "2nd-identity-history") {
      const { data: profiles, error: historyError } = await admin.from("second_identity_profiles")
        .select("id,profile,created_at,payment_reference")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (historyError) throw historyError;
      return json({ profiles: profiles || [] });
    }

    if (action === "2nd-identity-delete") {
      const id = String(body.id || "").trim();
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Choose a valid saved profile." }, 400);
      const { data: removed, error: deleteError } = await admin.from("second_identity_profiles")
        .delete().eq("id", id).eq("user_id", user.id).select("id").maybeSingle();
      if (deleteError) throw deleteError;
      if (!removed) return json({ error: "Saved profile was not found." }, 404);
      return json({ deleted: true, id });
    }

    if (action === "2nd-identity-wallet-purchase") {
      const reference = randomRef();
      const { data: purchase, error: purchaseError } = await admin.rpc("myworld_2nd_identity_wallet_purchase", {
        p_user_id: user.id, p_reference: reference,
      });
      if (purchaseError) {
        const message = String(purchaseError.message || "Wallet purchase failed.");
        return json({ error: message.replace(/^.*?: /, "") }, 400);
      }
      return json({ success: true, paid: true, reference, amount_kobo: 280000,
        balance_kobo: purchase?.balance_kobo ?? null, already_paid: purchase?.already_paid ?? false });
    }

    if (action === "2nd-identity-initialize") {
      if (!user.email) return json({ error: "Your account needs an email address before checkout." }, 400);
      const amountKobo = 280000;
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo, currency: "NGN",
        status: "pending", metadata: { purpose: "2nd_identity_generation", environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "myworld_2nd_identity_generation" } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize 2ND Identity checkout." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo, currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "fundsflash-premium-initialize") {
      if (!user.email) return json({ error: "Your account needs an email address before checkout." }, 400);
      const amountKobo = 300000;
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo, currency: "NGN",
        status: "pending", metadata: { purpose: "fundsflash_premium_receipt", environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "myworld_fundsflash_premium_receipt" } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize premium checkout." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo, currency: "NGN" });
    }

    if (action === "newspaper-initialize") {
      if (!user.email) return json({ error: "Your account needs an email address before checkout." }, 400);
      const reference = randomRef();
      const amountKobo = 250000;
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo, currency: "NGN",
        status: "pending", metadata: { purpose: "newspaper_generation", environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, purpose: "myworld_newspaper_generation" } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize newspaper generation." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo, currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "social-initialize") {
      const listingId = String(body.listing_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(listingId)) return json({ error: "Choose a valid My Social listing." }, 400);
      if (!user.email) return json({ error: "Your account needs an email address before checkout." }, 400);
      const { data: listing, error: listingError } = await admin.rpc("myworld_social_market_action", {
        p_action: "detail", p_user_id: user.id, p_payload: { id: listingId },
      });
      if (listingError) {
        if (String(listingError.message || "").toLowerCase().includes("no longer available")) return json({ error: "This listing is no longer available." }, 409);
        throw listingError;
      }
      if (!listing?.price_kobo) return json({ error: "This listing is no longer available." }, 409);
      const amountKobo = Number(listing.price_kobo);
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: amountKobo, currency: "NGN",
        status: "pending", metadata: { purpose: "social_market_purchase", listing_id: listingId, environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try { const candidate = new URL(String(body.callback_url || "")); const requestOrigin = req.headers.get("origin"); if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString(); } catch {}
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}), metadata: { user_id: user.id, purpose: "myworld_social_market_purchase", listing_id: listingId } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this purchase." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo, currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "virtual-funds-initialize") {
      const amountUsd = Number(body.amount_usd);
      if (!Number.isFinite(amountUsd) || amountUsd < 1 || amountUsd > 1000000 || Math.round(amountUsd * 100) !== amountUsd * 100) {
        return json({ error: "Enter a virtual USD amount from $1 to $1,000,000, with up to 2 decimal places." }, 400);
      }
      if (!user.email) return json({ error: "Your account needs an email address before purchasing virtual funds." }, 400);
      const { data: membership } = await admin.from("user_memberships").select("plan_slug,expires_at,status").eq("user_id", user.id).maybeSingle();
      const premium = !!membership && membership.status === "active" && (!membership.expires_at || new Date(membership.expires_at).getTime() > Date.now()) && ["gold","diamond","platinum","lifetime"].includes(membership.plan_slug);
      const limitUsd = premium ? 1000000 : 5000;
      const { data: portfolio, error: portfolioError } = await admin.rpc("myworld_learn_trading_action", { p_action: "portfolio", p_user_id: user.id });
      if (portfolioError) throw portfolioError;
      const { data: pendingPayments, error: pendingError } = await admin.from("payment_transactions").select("metadata")
        .eq("user_id", user.id).eq("status", "pending")
        .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
      if (pendingError) throw pendingError;
      const reservedUsd = (pendingPayments || []).reduce((sum, row) =>
        sum + (row.metadata?.purpose === "learn_trading_virtual_funds" ? Number(row.metadata.virtual_usd || 0) : 0), 0);
      if (Number(portfolio?.balance_usd || 0) + reservedUsd + amountUsd > limitUsd) return json({ error: "This purchase exceeds your current virtual funds limit of $" + limitUsd.toLocaleString("en-US") + ", including pending purchases." }, 400);
      // Toptrader virtual USD uses a fixed promotional conversion rate, not a real FX rate.
      const ngnPerUsd = 300;
      const amountKobo = Math.round(amountUsd * ngnPerUsd * 100);
      if (!Number.isSafeInteger(amountKobo) || amountKobo < 10000 || amountKobo > 1000000000000) return json({ error: "Calculated payment amount is outside the supported range." }, 400);
      const reference = randomRef();
      const metadata = { purpose: "learn_trading_virtual_funds", virtual_usd: amountUsd, ngn_per_usd: ngnPerUsd,
        fx_updated_at: fx?.time_last_update_utc || null, membership_tier: premium ? membership.plan_slug : "free", virtual_funds_limit_usd: limitUsd,
        environment: publicKey.startsWith("pk_test_") ? "test" : "live" };
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, reference, amount_kobo: amountKobo, currency: "NGN", status: "pending", metadata,
      });
      if (insertError) throw insertError;
      let callbackUrl;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch { /* Ignore untrusted callback URLs. */ }
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({ email: user.email, amount: amountKobo, currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, myworld_purpose: "learn_trading_virtual_funds", virtual_usd: amountUsd } }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this payment." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: amountKobo,
        amount_naira: amountKobo / 100, virtual_usd: amountUsd, ngn_per_usd: ngnPerUsd, currency: "NGN",
        public_key: publicKey, environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    if (action === "membership-initialize") {
      const planSlug = String(body.plan_slug || "").trim().toLowerCase();
      const { data: plan, error: planError } = await admin.from("membership_plans")
        .select("slug,name,price_kobo,duration_months,is_lifetime")
        .eq("slug", planSlug).eq("is_available", true).maybeSingle();
      if (planError) throw planError;
      if (!plan) return json({ error: "That membership plan is not available." }, 404);
      if (!user.email) return json({ error: "Your account needs an email address before purchasing membership." }, 400);
      const { data: currentMembership, error: membershipError } = await admin.from("user_memberships")
        .select("plan_slug,expires_at,status").eq("user_id", user.id).maybeSingle();
      if (membershipError) throw membershipError;
      if (currentMembership?.plan_slug === "lifetime" &&
          (!currentMembership.expires_at || new Date(currentMembership.expires_at).getTime() > Date.now())) {
        return json({ error: "Your account already has Lifetime membership." }, 409);
      }
      const reference = randomRef();
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, reference, amount_kobo: Number(plan.price_kobo), currency: "NGN",
        status: "pending",
        metadata: { purpose: "membership_purchase", plan_slug: plan.slug, plan_name: plan.name,
          environment: publicKey.startsWith("pk_test_") ? "test" : "live" },
      });
      if (insertError) throw insertError;
      let callbackUrl: string | undefined;
      try {
        const candidate = new URL(String(body.callback_url || ""));
        const requestOrigin = req.headers.get("origin");
        if (candidate.protocol === "https:" && requestOrigin && candidate.origin === requestOrigin) callbackUrl = candidate.toString();
      } catch { /* Ignore untrusted callback URLs. */ }
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email, amount: Number(plan.price_kobo), currency: "NGN", reference,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { user_id: user.id, myworld_purpose: "membership_purchase", plan_slug: plan.slug },
        }),
      });
      const gateway = await gatewayResponse.json();
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({
          status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed"),
        }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not initialize this membership payment." }, 502);
      }
      return json({
        authorization_url: gateway.data.authorization_url, reference,
        amount_kobo: Number(plan.price_kobo), currency: "NGN",
        environment: publicKey.startsWith("pk_test_") ? "test" : "live",
        plan: { slug: plan.slug, name: plan.name, duration_months: plan.duration_months, is_lifetime: plan.is_lifetime },
      });
    }

    if (action === "membership-verify") body.action = "verify";

    if (action === "verify" || action === "membership-verify") {
      const reference = String(body.reference || "").trim();
      if (!reference || reference.length > 100) return json({ error: "A valid payment reference is required." }, 400);

      const { data: payment, error: paymentError } = await admin.from("payment_transactions")
        .select("id,user_id,reference,amount_kobo,currency,status,metadata")
        .eq("reference", reference).eq("user_id", user.id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment) return json({ error: "Payment reference not found for this account." }, 404);

      if (String(payment.metadata?.purpose || "").startsWith("projects_") || String(payment.metadata?.purpose || "").startsWith("link_ads_")) {
        let transaction:any={amount:Number(payment.amount_kobo),currency:"NGN",status:"success",paid_at:new Date().toISOString()};
        if(payment.status!=="success"){
          const verifyResponse=await fetch("https://api.paystack.co/transaction/verify/"+encodeURIComponent(reference),{headers:{Authorization:"Bearer "+secret}});
          const verification=await verifyResponse.json();transaction=verification.data;
          if(!verifyResponse.ok||!verification.status||transaction?.status!=="success")return json({verified:false,status:transaction?.status||"pending",message:verification.message||"Payment has not been confirmed yet."},409);
          if(Number(transaction.amount)!==Number(payment.amount_kobo)||transaction.currency!=="NGN"||(transaction.customer?.email&&transaction.customer.email.toLowerCase()!==user.email?.toLowerCase()))return json({error:"The confirmed payment details do not match this Projects purchase."},409);
        }
        const result=await applyProjectsPayment(admin,payment,transaction);
        return json({verified:true,reference,projects:result});
      }

      if (payment.metadata?.purpose === "fly_abroad_booking") {
        if (payment.status === "success") {
          const existingTransaction = { amount: Number(payment.amount_kobo), currency: "NGN", status: "success" };
          const booking = await completeFlyAbroadBooking(admin, user.id, reference, existingTransaction);
          return json({ verified: true, reference, booking });
        }
        if (payment.status !== "pending") return json({ verified: false, status: payment.status, message: "This payment is no longer pending." }, 409);
        const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
          headers: { Authorization: "Bearer " + secret },
        });
        const verification = await verifyResponse.json();
        const transaction = verification.data;
        if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") {
          return json({ verified: false, status: transaction?.status || "pending", message: verification.message || "Payment has not been confirmed yet." }, 409);
        }
        const booking = await completeFlyAbroadBooking(admin, user.id, reference, transaction);
        return json({ verified: true, reference, booking });
      }

      if (payment.metadata?.purpose === "newspaper_generation") {
        if (Number(payment.amount_kobo) !== 250000 || payment.currency !== "NGN") return json({ error: "The newspaper generation payment amount is invalid." }, 409);
        if (payment.status === "success") return json({ verified: true, newspaper_generation_unlocked: true, reference });
        const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: "Bearer " + secret } });
        const verification = await verifyResponse.json();
        const transaction = verification.data;
        if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") {
          return json({ verified: false, status: transaction?.status || "pending", message: verification.message || "Payment has not been confirmed yet." }, 409);
        }
        if (Number(transaction.amount) !== 250000 || transaction.currency !== "NGN" ||
            (transaction.customer?.email && transaction.customer.email.toLowerCase() !== user.email?.toLowerCase())) {
          return json({ error: "The confirmed payment details do not match this newspaper purchase." }, 409);
        }
        const { error: updateError } = await admin.from("payment_transactions").update({
          status: "success", channel: transaction.channel || null, gateway_response: transaction.gateway_response || null,
          paid_at: transaction.paid_at || new Date().toISOString(),
        }).eq("reference", reference).eq("user_id", user.id).eq("status", "pending");
        if (updateError) throw updateError;
        return json({ verified: true, newspaper_generation_unlocked: true, reference });
      }

      if (payment.metadata?.purpose === "2nd_identity_generation") {
        if (Number(payment.amount_kobo) !== 280000 || payment.currency !== "NGN") return json({ error: "The 2ND Identity payment amount is invalid." }, 409);
        if (payment.status === "success") return json({ verified: true, second_identity_unlocked: true, reference });
        const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${secret}` } });
        const verification = await verifyResponse.json();
        const transaction = verification.data;
        if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") {
          return json({ verified: false, status: transaction?.status || "pending", message: verification.message || "Payment has not been confirmed yet." }, 409);
        }
        if (Number(transaction.amount) !== 280000 || transaction.currency !== "NGN" ||
            (transaction.customer?.email && transaction.customer.email.toLowerCase() !== user.email?.toLowerCase())) {
          return json({ error: "The confirmed payment details do not match this 2ND Identity purchase." }, 409);
        }
        const { error: updateError } = await admin.from("payment_transactions").update({
          status: "success", channel: transaction.channel || null, gateway_response: transaction.gateway_response || null,
          paid_at: transaction.paid_at || new Date().toISOString(),
        }).eq("reference", reference).eq("user_id", user.id).eq("status", "pending");
        if (updateError) throw updateError;
        return json({ verified: true, second_identity_unlocked: true, reference });
      }

      if (payment.metadata?.purpose === "fundsflash_premium_receipt") {
        if (payment.status === "success") return json({ verified: true, premium_unlocked: true, reference });
        const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { Authorization: `Bearer ${secret}` } });
        const verification = await verifyResponse.json();
        const transaction = verification.data;
        if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") return json({ verified: false, status: transaction?.status || "pending", message: verification.message || "Payment has not been confirmed yet." }, 409);
        if (Number(transaction.amount) !== Number(payment.amount_kobo) || transaction.currency !== "NGN" || (transaction.customer?.email && transaction.customer.email.toLowerCase() !== user.email?.toLowerCase())) return json({ error: "The confirmed payment details do not match this premium purchase." }, 409);
        const { error: updateError } = await admin.from("payment_transactions").update({ status: "success", channel: transaction.channel || null, gateway_response: transaction.gateway_response || null, paid_at: transaction.paid_at || new Date().toISOString() }).eq("reference", reference).eq("user_id", user.id);
        if (updateError) throw updateError;
        return json({ verified: true, premium_unlocked: true, reference });
      }

      if (payment.metadata?.purpose === "lovebox_order" && payment.status === "success") {
        const { data: order } = await admin.from("lovebox_orders").select("id,order_number,payment_status")
          .eq("id", payment.metadata.order_id).eq("buyer_id", user.id).maybeSingle();
        return json({ verified: order?.payment_status === "paid", reference, order_number: order?.order_number || null });
      }
      if (payment.status === "success" && payment.metadata?.purpose === "social_market_purchase") {
        const { data: purchase, error: purchaseError } = await admin.rpc("myworld_social_market_action", { p_action: "paystack-purchase", p_user_id: user.id, p_payload: { reference } });
        if (purchaseError) throw purchaseError;
        return json({ verified: true, reference, purchase, already_purchased: true });
      }
      if (payment.status === "success") return json({ verified: true, already_credited: payment.metadata?.purpose !== "membership_purchase", already_activated: payment.metadata?.purpose === "membership_purchase", reference });

      const verifyResponse = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secret}` },
      });
      const verification = await verifyResponse.json();
      const transaction = verification.data;
      if (!verifyResponse.ok || !verification.status || transaction?.status !== "success") {
        return json({ verified: false, status: transaction?.status || "pending", message: verification.message || "Payment has not been confirmed yet." }, 409);
      }
      if (Number(transaction.amount) !== Number(payment.amount_kobo) || transaction.currency !== "NGN") {
        return json({ error: "The confirmed amount or currency does not match this payment." }, 409);
      }
      if (transaction.customer?.email && transaction.customer.email.toLowerCase() !== user.email?.toLowerCase()) {
        return json({ error: "The Paystack customer does not match this account." }, 409);
      }

      if (payment.metadata?.purpose === "lovebox_order") {
        const result = await finalizeLoveBoxPayment(admin, payment, transaction);
        return json({ verified: true, reference, lovebox_order: result.order_number, paid: true });
      }

      if (payment.metadata?.purpose === "social_market_purchase") {
        const { data: purchase, error: purchaseError } = await admin.rpc("myworld_social_market_action", {
          p_action: "paystack-purchase", p_user_id: user.id,
          p_payload: { reference, channel: transaction.channel || null, gateway_response: transaction.gateway_response || null, paid_at: transaction.paid_at || new Date().toISOString() },
        });
        if (purchaseError) throw purchaseError;
        const note = { user_id: user.id, event_key: "social_purchase_" + purchase.purchase_id + "_buyer", type: "admin_message", title: "My Social purchase successful", body: "Your Paystack payment is confirmed. Open My Social → My Purchases to view your delivery details.", data: { purchase_id: purchase.purchase_id, listing_id: purchase.listing_id, reference } };
        const { error: notificationError } = await admin.from("user_notifications").insert(note);
        if (notificationError && !String(notificationError.message || "").toLowerCase().includes("duplicate")) console.error("My Social buyer notification failed:", notificationError.message);
        const { data: owners } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const owner = owners?.users?.find((x:any) => (x.email || "").toLowerCase() === "ugohjeremiah16@gmail.com");
        if (owner) {
          const { error: adminNotificationError } = await admin.from("user_notifications").insert({ user_id: owner.id, event_key: "social_purchase_" + purchase.purchase_id + "_admin", type: "admin_message", title: "My Social marketplace sale", body: (user.email || user.id) + " completed a My Social purchase.", data: { purchase_id: purchase.purchase_id, listing_id: purchase.listing_id, buyer_id: user.id, reference } });
          if (adminNotificationError && !String(adminNotificationError.message || "").toLowerCase().includes("duplicate")) console.error("My Social admin notification failed:", adminNotificationError.message);
        }
        return json({ verified: true, reference, purchase });
      }

      if (payment.metadata?.purpose === "learn_trading_virtual_funds") {
        const amountUsd = Number(payment.metadata.virtual_usd);
        const { data: membership } = await admin.from("user_memberships").select("plan_slug,expires_at,status").eq("user_id", user.id).maybeSingle();
        const premium = !!membership && membership.status === "active" && (!membership.expires_at || new Date(membership.expires_at).getTime() > Date.now()) && ["gold","diamond","platinum","lifetime"].includes(membership.plan_slug);
        const { data: credited, error: creditError } = await admin.rpc("myworld_learn_trading_action", {
          p_action: "purchase", p_user_id: user.id, p_amount_usd: amountUsd, p_reference: reference,
          p_limit_usd: Number(payment.metadata.virtual_funds_limit_usd) || 5000,
        });
        if (creditError) throw creditError;
        await admin.from("payment_transactions").update({ status: "success", channel: transaction.channel || null,
          gateway_response: transaction.gateway_response || null, paid_at: transaction.paid_at || new Date().toISOString() }).eq("reference", reference);
        const {error:affiliateError}=await admin.rpc("myworld_affiliate_record_purchase",{p_user_id:user.id,p_reference:reference,p_amount_kobo:Number(transaction.amount)});
        if(affiliateError)console.error("Affiliate commission processing error:",affiliateError.message);
        return json({ verified: true, reference, virtual_funds: credited });
      }

      if (payment.metadata?.purpose === "membership_purchase") {
        const { data: activated, error: activationError } = await admin.rpc("activate_membership_from_paystack", {
          p_reference: reference, p_amount_kobo: Number(transaction.amount),
          p_channel: transaction.channel || null, p_gateway_response: transaction.gateway_response || null,
          p_paid_at: transaction.paid_at || new Date().toISOString(),
        });
        if (activationError) throw activationError;
        const {error:affiliateError}=await admin.rpc("myworld_affiliate_record_purchase",{p_user_id:user.id,p_reference:reference,p_amount_kobo:Number(transaction.amount)});
        if(affiliateError)console.error("Affiliate commission processing error:",affiliateError.message);
        return json({ verified: true, membership: activated, reference });
      }

      const { data: credited, error: creditError } = await admin.rpc("credit_wallet_from_paystack", {
        p_reference: reference,
        p_amount_kobo: Number(transaction.amount),
        p_channel: transaction.channel || null,
        p_gateway_response: transaction.gateway_response || null,
        p_paid_at: transaction.paid_at || new Date().toISOString(),
      });
      if (creditError) throw creditError;
      return json({ verified: true, reference, result: credited });
    }

    if (action === "public-config") {
      return json({ public_key: publicKey, currency: "NGN", environment: publicKey.startsWith("pk_test_") ? "test" : "live" });
    }

    return json({ error: "Unknown payment action." }, 400);
  } catch (error) {
    console.error("Paystack service error:", error);
    return json({ error: error instanceof Error ? error.message : "Payment service error." }, 500);
  }
});