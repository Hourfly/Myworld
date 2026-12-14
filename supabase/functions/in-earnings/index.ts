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
    const { data: adminRole } = await admin.from("in_admin_users").select("role").eq("user_id", userId).maybeSingle();
    const isAdmin = !!adminRole && ["owner","manager","reviewer"].includes(adminRole.role);

    if (action === "admin_workspace") {
      if (!isAdmin) return json({ error: "Admin access required." }, 403);
      const [pending, tasks, campaigns, budgets] = await Promise.all([
        admin.from("in_task_submissions").select("id,user_id,task_id,evidence,status,created_at").eq("status","submitted").order("created_at",{ascending:true}).limit(100),
        admin.from("in_tasks").select("id,title,task_type,reward_usd,budget_usd,spent_usd,active,created_at").order("created_at",{ascending:false}).limit(100),
        admin.from("in_reward_campaigns").select("id,title,campaign_type,reward_usd,budget_usd,spent_usd,active,starts_at,ends_at").order("created_at",{ascending:false}).limit(100),
        admin.from("in_reward_budgets").select("budget_name,allocated_usd,committed_usd,active").order("budget_name")
      ]);
      for (const x of [pending,tasks,campaigns,budgets]) if (x.error) throw x.error;
      return json({success:true,is_admin:true,role:adminRole.role,pending:pending.data,tasks:tasks.data,campaigns:campaigns.data,budgets:budgets.data});
    }
    if (action === "admin_create_task") {
      if (!isAdmin || !["owner","manager"].includes(adminRole.role)) return json({error:"Task publishing permission required."},403);
      const title=String(body.title||"").trim(), description=String(body.description||"").trim();
      const taskType=String(body.task_type||"survey"), reward=Number(body.reward_usd), budget=Number(body.budget_usd);
      const questions=Array.isArray(body.questions)?body.questions:[];
      if (questions.length<1 || questions.length>25 || questions.some(q=>typeof q!=="string"||!q.trim()||q.length>500)) return json({error:"Provide 1–25 valid survey questions."},400);
      if (taskType==="survey" && reward<10) return json({error:"Every survey must pay at least $10."},400);
      if(body.funding_confirmed!==true) return json({error:"Confirm that the survey reward reserve is actually available before publishing."},400);
      const {data,error}=await admin.rpc("in_admin_create_task",{p_admin:userId,p_title:title,p_description:description,p_type:taskType,p_reward:reward,p_budget:budget,p_questions:questions,p_starts:body.starts_at||new Date().toISOString(),p_ends:body.ends_at||null,p_funding_reference:String(body.funding_reference||""),p_confirmation:String(body.confirmation||"")});
      if(error) throw error;
      return json({success:true,task_id:data});
    }
    if (action === "admin_review_submission") {
      if (!isAdmin) return json({error:"Admin access required."},403);
      const submissionId=String(body.submission_id||"");
      if(!submissionId) return json({error:"Submission ID is required."},400);
      const {data,error}=await admin.rpc("in_admin_review_submission",{p_admin:userId,p_submission:submissionId,p_approve:body.approve===true,p_note:String(body.note||"")});
      if(error) throw error;
      return json({success:true,result:data});
    }
    if (action === "admin_create_reward_campaign") {
      if (!isAdmin || !["owner","manager"].includes(adminRole.role)) return json({error:"Campaign publishing permission required."},403);
      if (body.funding_confirmed !== true) return json({error:"Confirm that the reward reserve is actually available before activation."},400);
      const {data,error}=await admin.rpc("in_admin_create_reward_campaign",{p_admin:userId,p_type:String(body.campaign_type||""),p_title:String(body.title||""),p_description:String(body.description||""),p_reward:Number(body.reward_usd),p_budget:Number(body.budget_usd),p_reference:String(body.funding_reference||""),p_confirmation:String(body.confirmation||""),p_duration:Number(body.duration_hours||24)});
      if(error) throw error;
      return json({success:true,campaign_id:data});
    }
    if (action === "join") {
      if (body.contract_accepted !== true) return json({ error: "Please explicitly accept the I/N agreement before joining." }, 400);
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
      const { data: campaigns, error: campaignError } = await admin.from("in_reward_campaigns").select("*").eq("campaign_type", campaignType).eq("active", true).or("starts_at.is.null,starts_at.lte." + now).or("ends_at.is.null,ends_at.gt." + now).order("created_at", { ascending: false }).limit(10);
      if (campaignError) throw campaignError;
      const campaign = (campaigns || []).find(c => Number(c.budget_usd) - Number(c.spent_usd) >= Number(c.reward_usd) && Number(c.reward_usd) > 0);
      if (!campaign) return json({ error: "There is no funded " + asset + " mining campaign available right now." }, 409);
      const hours = Math.min(168, Math.max(1, Number(campaign.eligibility?.duration_hours || 24)));
      const ends = new Date(Date.now() + hours * 3600000).toISOString();
      const { data: session, error } = await admin.from("in_mining_sessions").insert({ user_id: userId, asset, campaign_id: campaign.id, ends_at: ends }).select("*").single();
      if (error) throw error;
      return json({ success: true, session });
    }

    if (action === "claim_daily") {
      const campaignId = String(body.campaign_id || "");
      if (!campaignId) return json({ error: "Choose a daily campaign." }, 400);
      const { data, error } = await admin.rpc("in_claim_daily_reward", { p_user_id: userId, p_campaign_id: campaignId });
      if (error) return json({ error: error.message }, 409);
      return json(data);
    }

    if (action === "collect_mining") {
      const sessionId = String(body.session_id || "");
      if (!sessionId) return json({ error: "Choose a mining session." }, 400);
      const { data, error } = await admin.rpc("in_collect_mining_session", { p_user_id: userId, p_session_id: sessionId });
      if (error) return json({ error: error.message }, 409);
      return json(data);
    }

    if (action === "submit_task") {
      const taskId = String(body.task_id || "");
      const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? body.answers as Record<string, unknown> : {};
      const keys = Object.keys(answers);
      if (!taskId || keys.length < 1 || keys.length > 25) return json({ error: "Please complete the task questions before submitting." }, 400);
      const cleanAnswers: Record<string,string> = {};
      for (const key of keys) {
        const value = String(answers[key] ?? "").trim();
        if (!value || value.length > 3000) return json({ error: "Each answer is required and must be under 3,000 characters." }, 400);
        cleanAnswers[key.slice(0,60)] = value;
      }
      const { data: member } = await admin.from("in_affiliates").select("contract_status").eq("user_id", userId).maybeSingle();
      if (!member || member.contract_status !== "active") return json({ error: "Accept the I/N agreement before submitting earning tasks." }, 403);
      const now = new Date().toISOString();
      const { data: task, error: taskError } = await admin.from("in_tasks").select("id,title,task_type,active,reward_usd,budget_usd,starts_at,ends_at").eq("id", taskId).maybeSingle();
      if (taskError) throw taskError;
      if (!task || !task.active || (task.starts_at && task.starts_at > now) || (task.ends_at && task.ends_at <= now)) return json({ error: "This survey or task is no longer available." }, 404);
      if (task.task_type === "survey" && (Number(task.reward_usd) < 10 || Number(task.budget_usd) < Number(task.reward_usd))) return json({ error: "This survey is not funded at the required minimum reward of $10." }, 409);
      const { data: existing } = await admin.from("in_task_submissions").select("id,status").eq("task_id", taskId).eq("user_id", userId).maybeSingle();
      if (existing) return json({ error: "You have already submitted this task. Current status: " + existing.status + "." }, 409);
      const { data: submission, error: submitError } = await admin.from("in_task_submissions").insert({ task_id: taskId, user_id: userId, evidence: { answers: cleanAnswers }, status: "submitted" }).select("id,status,created_at").single();
      if (submitError) throw submitError;
      await admin.from("in_audit_logs").insert({ actor_user_id: userId, action: "earning_task_submitted", entity_type: "task_submission", entity_id: submission.id, details: { task_id: taskId, task_type: task.task_type } });
      return json({ success: true, submission, message: "Your submission is awaiting review. Rewards are credited only after approval." });
    }

    if (action === "request_withdrawal") {
      const amount = Number(body.amount_usd);
      const method = String(body.method || "");
      const currency = String(body.currency || "NGN").toUpperCase();
      const destination = body.destination && typeof body.destination === "object" ? body.destination as Record<string, unknown> : {};
      const { data, error } = await admin.rpc("in_create_withdrawal", {
        p_user_id: userId,
        p_amount_usd: amount,
        p_method: method,
        p_currency: currency,
        p_country: String(body.country_code || (currency === "NGN" ? "NG" : "NG")),
        p_label: String(destination.label || ""),
        p_destination: String(destination.address || "")
      });
      if (error) return json({ error: error.message }, 409);
      return json({ success: true, request: data, message: "Withdrawal request received. It is pending verification and has not been paid yet." });
    }

    return json({ error: "Unsupported I/N action." }, 400);
  } catch (error) {
    console.error("I/N request failed", error);
    return json({ error: error instanceof Error ? error.message : "I/N service error." }, 500);
  }
});
