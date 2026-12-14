import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "I/N service configuration is incomplete." }, 500);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Please sign in to MyWorld." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your MyWorld session is invalid. Sign in again." }, 401);
  const userId = authData.user.id;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const action = String(body.action || "");

  try {
    if (action === "join") {
      const version = String(body.contract_version || "2026-12-14-v1").slice(0, 60);
      const { data: existing } = await admin.from("in_affiliates").select("*").eq("user_id", userId).maybeSingle();
      let affiliate = existing;
      if (!affiliate) {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code = "";
        for (let i = 0; i < 9; i++) code += chars[Math.floor(Math.random() * chars.length)];
        const { data, error } = await admin.from("in_affiliates").insert({
          user_id: userId, referral_code: code, contract_version: version, contract_accepted_at: new Date().toISOString()
        }).select("*").single();
        if (error) throw error;
        affiliate = data;
      } else if (affiliate.contract_status !== "active") {
        return json({ error: "Your affiliate agreement is not currently active. Contact MyWorld support." }, 403);
      }
      const { error: acceptanceError } = await admin.from("in_contract_acceptances").upsert(
        { user_id: userId, contract_version: version, accepted_at: new Date().toISOString() },
        { onConflict: "user_id,contract_version", ignoreDuplicates: true }
      );
      if (acceptanceError) throw acceptanceError;
      await admin.from("in_mining_inventory").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
      await admin.from("in_audit_logs").insert({ actor_user_id: userId, action: "affiliate_contract_accepted", entity_type: "affiliate", entity_id: userId, details: { version } });
      return json({ success: true, affiliate });
    }

    if (action === "attribute_referral") {
      const code = String(body.referral_code || "").trim().toUpperCase();
      if (!/^[A-Z0-9]{9}$/.test(code)) return json({ error: "That invitation code is not valid." }, 400);
      const { data: owner, error: ownerError } = await admin.from("in_affiliates").select("user_id,referral_code,contract_status").eq("referral_code", code).maybeSingle();
      if (ownerError) throw ownerError;
      if (!owner || owner.contract_status !== "active") return json({ error: "This invitation link is unavailable." }, 404);
      if (owner.user_id === userId) return json({ error: "You cannot use your own invitation link." }, 400);
      const { data: prior } = await admin.from("in_referrals").select("id").eq("referred_user_id", userId).maybeSingle();
      if (prior) return json({ success: true, already_attributed: true });
      const { error } = await admin.from("in_referrals").insert({ affiliate_user_id: owner.user_id, referred_user_id: userId, referral_code: code, status: "registered" });
      if (error && error.code !== "23505") throw error;
      return json({ success: true, status: "registered" });
    }

    if (action === "start_mining") {
      const asset = String(body.asset || "");
      if (!["gold", "diamond"].includes(asset)) return json({ error: "Choose gold or diamond mining." }, 400);
      const { data: affiliate } = await admin.from("in_affiliates").select("contract_status").eq("user_id", userId).maybeSingle();
      if (!affiliate || affiliate.contract_status !== "active") return json({ error: "Accept the I/N affiliate agreement before mining." }, 403);
      const campaignType = asset === "gold" ? "gold_mining" : "diamond_mining";
      const now = new Date().toISOString();
      const { data: campaigns, error: campaignError } = await admin.from("in_reward_campaigns").select("*").eq("campaign_type", campaignType).eq("active", true).lte("starts_at", now).or("ends_at.is.null,ends_at.gt." + now).order("created_at", { ascending: false }).limit(10);
      if (campaignError) throw campaignError;
      const campaign = (campaigns || []).find(c => Number(c.budget_usd) > Number(c.spent_usd));
      if (!campaign) return json({ error: "There is no funded " + asset + " mining campaign available right now." }, 409);
      const hours = Math.min(168, Math.max(1, Number(campaign.eligibility?.duration_hours || 24)));
      const ends = new Date(Date.now() + hours * 3600000).toISOString();
      const { data: session, error } = await admin.from("in_mining_sessions").insert({ user_id: userId, asset, campaign_id: campaign.id, ends_at: ends }).select("*").single();
      if (error) throw error;
      return json({ success: true, session });
    }

    if (action === "request_withdrawal") {
      const amount = Number(body.amount_usd);
      const method = String(body.method || "");
      const currency = String(body.currency || "NGN").toUpperCase();
      const destination = body.destination && typeof body.destination === "object" ? body.destination as Record<string, unknown> : {};
      const allowedMethods = ["bank_transfer", "opay", "palmpay", "kuda", "moniepoint", "bitcoin", "trust_wallet", "other"];
      if (!Number.isFinite(amount) || amount < 200) return json({ error: "The minimum withdrawal is $200." }, 400);
      if (!allowedMethods.includes(method)) return json({ error: "Choose a supported payout method." }, 400);
      if (!String(destination.label || "").trim() || !String(destination.address || "").trim()) return json({ error: "Enter your payout label and destination." }, 400);
      const { data: affiliate } = await admin.from("in_affiliates").select("contract_status").eq("user_id", userId).maybeSingle();
      if (!affiliate || affiliate.contract_status !== "active") return json({ error: "An active I/N agreement is required." }, 403);
      const { data: ledger, error: ledgerError } = await admin.from("in_earning_ledger").select("amount_usd,status").eq("user_id", userId);
      if (ledgerError) throw ledgerError;
      const cleared = (ledger || []).filter(x => x.status === "cleared").reduce((sum, x) => sum + Number(x.amount_usd), 0);
      const { data: requests, error: requestsError } = await admin.from("in_withdrawal_requests").select("amount_usd,status").eq("user_id", userId).in("status", ["pending", "under_review", "processing"]);
      if (requestsError) throw requestsError;
      const reserved = (requests || []).reduce((sum, x) => sum + Number(x.amount_usd), 0);
      const available = Math.max(0, cleared - reserved);
      if (amount > available) return json({ error: "Your cleared withdrawable balance is " + available.toFixed(2) + " USD. Pending rewards do not count." }, 409);
      let rate = 1;
      if (currency !== "USD") {
        const { data: fx, error: fxError } = await admin.from("in_exchange_rates").select("usd_to_local,valid_until").eq("currency_code", currency).maybeSingle();
        if (fxError) throw fxError;
        if (!fx || (fx.valid_until && new Date(fx.valid_until).getTime() < Date.now())) return json({ error: "A current verified " + currency + " payout rate is not configured yet. Please try another supported currency or contact support." }, 409);
        rate = Number(fx.usd_to_local);
      }
      const { data: payout, error: payoutError } = await admin.from("in_payout_accounts").insert({
        user_id: userId, method, country_code: currency === "NGN" ? "NG" : String(body.country_code || "NG"),
        currency_code: currency, account_label: String(destination.label).slice(0,100),
        destination: { address: String(destination.address).slice(0,500) }
      }).select("id").single();
      if (payoutError) throw payoutError;
      const quotedAmount = Number((amount * rate).toFixed(2));
      const { data: request, error: requestError } = await admin.from("in_withdrawal_requests").insert({
        user_id: userId, payout_account_id: payout.id, amount_usd: amount,
        quoted_currency: currency, quoted_rate: rate, quoted_amount: quotedAmount,
        status: "pending"
      }).select("*").single();
      if (requestError) throw requestError;
      await admin.from("in_audit_logs").insert({ actor_user_id: userId, action: "withdrawal_requested", entity_type: "withdrawal", entity_id: request.id, details: { amount_usd: amount, currency, method } });
      return json({ success: true, request, message: "Withdrawal request received. It is pending verification and has not been paid yet." });
    }

    return json({ error: "Unsupported I/N action." }, 400);
  } catch (error) {
    console.error("I/N request failed", error);
    return json({ error: error instanceof Error ? error.message : "I/N service error." }, 500);
  }
});
