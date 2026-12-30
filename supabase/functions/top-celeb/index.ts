import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: cors });
const OWNER = "ugohjeremiah16@gmail.com";
const ref = () => "TC_" + crypto.randomUUID().replaceAll("-", "");
const clean = (v: unknown, max = 5000) => String(v ?? "").trim().slice(0, max);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const userClient = token ? createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } }) : null;
    const { data: authData } = userClient ? await userClient.auth.getUser(token) : { data: { user: null } };
    const user = authData?.user || null;
    const body = await req.json().catch(() => ({}));
    const action = clean(body.action, 60);
    const isAdmin = !!user?.email_confirmed_at && (user.email || "").toLowerCase() === OWNER;
    const requireUser = () => { if (!user) throw new Error("Sign in to continue."); };
    const requireAdmin = () => { requireUser(); if (!isAdmin) throw new Error("Administrator access denied."); };
    if (action === "admin-check") { requireAdmin(); return json({ admin: true }); }

    if (action === "public-list") {
      const { data, error } = await admin.from("top_celeb_templates")
        .select("id,name,profile_type,photo_url,description,price_kobo,content,created_at,available_from,available_until,top_celeb_categories(name,slug)")
        .eq("status", "active").order("created_at", { ascending: false });
      if (error) throw error;
      const today = new Date().toISOString().slice(0, 10);
      return json({ templates: (data || []).filter((t: any) => (!t.available_from || t.available_from <= today) && (!t.available_until || t.available_until >= today)) });
    }
    if (action === "admin-list") {
      requireAdmin();
      const [{ data: templates, error: te }, { data: categories, error: ce }, { data: instances, error: ie }] = await Promise.all([
        admin.from("top_celeb_templates").select("*,top_celeb_categories(name,slug)").order("created_at", { ascending: false }),
        admin.from("top_celeb_categories").select("*").order("name"),
        admin.from("top_celeb_instances").select("id,template_id,owner_id,public_slug,status,payment_reference,purchased_at,contacts,verification_stars,verification_status,boosted_until,supporters_count,boosted_likes_count,top_celeb_templates(name,profile_type)").order("purchased_at", { ascending: false }).limit(300),
      ]);
      if (te) throw te; if (ce) throw ce; if (ie) throw ie;
      const enriched = await Promise.all((instances || []).map(async (instance: any) => {
        const { data: account } = await admin.auth.admin.getUserById(instance.owner_id);
        return { ...instance, buyer_email: account?.user?.email || "" };
      }));
      return json({ templates: templates || [], categories: categories || [], instances: enriched });
    }
    if (action === "admin-save") {
      requireAdmin();
      const name = clean(body.name, 120), type = clean(body.profile_type, 30);
      const description = clean(body.description, 4000);
      const price = Number(body.price_kobo);
      const allowed = ["giveaway", "job", "marketplace", "marketing", "other"];
      if (name.length < 2 || !allowed.includes(type) || !Number.isSafeInteger(price) || price < 100) return json({ error: "Enter a name, valid profile type and price of at least ₦1." }, 400);
      const categoryName = clean(body.category, 80);
      if (!categoryName) return json({ error: "Choose or enter a category." }, 400);
      const slug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      const { data: category, error: catError } = await admin.from("top_celeb_categories").upsert({ name: categoryName, slug, is_active: true }, { onConflict: "slug" }).select("id").single();
      if (catError) throw catError;
      const payload = { category_id: category.id, name, profile_type: type, photo_url: clean(body.photo_url, 2000) || null, description, price_kobo: price, content: body.content && typeof body.content === "object" ? body.content : {}, status: clean(body.status, 20) === "active" ? "active" : "draft", max_purchases: body.max_purchases ? Number(body.max_purchases) : null, available_from: clean(body.available_from, 20) || null, available_until: clean(body.available_until, 20) || null, updated_at: new Date().toISOString() };
      let result;
      if (body.id) {
        const { data, error } = await admin.from("top_celeb_templates").update(payload).eq("id", body.id).select("id").single();
        if (error) throw error; result = data;
      } else {
        const { data, error } = await admin.from("top_celeb_templates").insert({ ...payload, created_by: user!.id }).select("id").single();
        if (error) throw error; result = data;
      }
      return json({ success: true, id: result.id });
    }
    if (action === "admin-status") {
      requireAdmin();
      const status = clean(body.status, 20);
      if (!["draft", "active", "suspended"].includes(status)) return json({ error: "Invalid profile status." }, 400);
      const { error } = await admin.from("top_celeb_templates").update({ status, updated_at: new Date().toISOString() }).eq("id", body.id);
      if (error) throw error;
      return json({ success: true });
    }
    if (action === "admin-boost-profile") {
      requireAdmin();
      const id = clean(body.instance_id, 60);
      const followers = Number(body.followers_count);
      const amount = followers * 500;
      const days = 30;
      if (!id || !Number.isSafeInteger(followers) || followers < 1 || followers > 100000) {
        return json({ error: "Select a customer profile and enter a follower amount from 1 to 100,000." }, 400);
      }
      const { data: instance, error: ie } = await admin.from("top_celeb_instances").select("id,owner_id,status,supporters_count").eq("id", id).maybeSingle();
      if (ie) throw ie;
      if (!instance || instance.status !== "active") return json({ error: "The customer profile link is unavailable or suspended." }, 404);
      const now = new Date();
      const { data: boost, error: be } = await admin.from("top_celeb_boosts").insert({
        instance_id: id, owner_id: instance.owner_id, amount_kobo: amount, supporters_count: followers, payment_reference: "ADMIN_APPROVED_" + crypto.randomUUID(),
        payment_verified: false, duration_days: days, starts_at: now.toISOString(),
        ends_at: new Date(now.getTime() + days * 86400000).toISOString(), status: "active", created_by: user!.id
      }).select("id,instance_id,amount_kobo,supporters_count,duration_days,starts_at,ends_at,status").single();
      if (be) throw be;
      const { error: ue } = await admin.from("top_celeb_instances").update({
        boosted_at: now.toISOString(), boosted_until: boost.ends_at, boosted_by: user!.id, supporters_count: Number(instance.supporters_count || 0) + followers, updated_at: now.toISOString()
      }).eq("id", id);
      if (ue) throw ue;
      return json({ success: true, boost, followers_count: Number(instance.supporters_count || 0) + followers, amount_naira: amount / 100 });
    }
    if (action === "admin-boost-likes") {
      requireAdmin();
      const id = clean(body.instance_id, 60), likes = Number(body.likes_count), amount = likes * 300;
      if (!id || !Number.isSafeInteger(likes) || likes < 1 || likes > 100000) return json({ error: "Select a customer profile and enter a like amount from 1 to 100,000." }, 400);
      const { data: instance, error: ie } = await admin.from("top_celeb_instances").select("id,status,boosted_likes_count").eq("id", id).maybeSingle();
      if (ie) throw ie;
      if (!instance || instance.status !== "active") return json({ error: "The customer profile link is unavailable or suspended." }, 404);
      const total = Number(instance.boosted_likes_count || 0) + likes;
      const { error: ue } = await admin.from("top_celeb_instances").update({ boosted_likes_count: total, updated_at: new Date().toISOString() }).eq("id", id);
      if (ue) throw ue;
      return json({ success: true, boosted_likes_count: total, amount_naira: amount / 100 });
    }
    if (action === "admin-instance-status") {
      requireAdmin();
      const status = clean(body.status, 20);
      if (!["active", "suspended", "banned"].includes(status)) return json({ error: "Invalid link status." }, 400);
      const { error } = await admin.from("top_celeb_instances").update({ status, updated_at: new Date().toISOString() }).eq("id", body.id);
      if (error) throw error;
      return json({ success: true });
    }
    if (action === "admin-verify-profile") {
      requireAdmin();
      const id = clean(body.id, 60);
      const decision = clean(body.decision, 20);
      if (!["approve", "reject", "revoke"].includes(decision)) return json({ error: "Choose approve, reject or revoke." }, 400);
      const update: any = { updated_at: new Date().toISOString() };
      if (decision === "approve") {
        const stars = Number(body.stars);
        if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json({ error: "Choose verification stars from 1 to 5." }, 400);
        update.verification_stars = stars;
        update.verification_status = "approved";
        update.verified_at = new Date().toISOString();
        update.verified_by = user!.id;
      } else {
        update.verification_status = decision === "reject" ? "rejected" : "unreviewed";
        update.verification_stars = null;
        update.verified_at = null;
        update.verified_by = null;
      }
      const { data, error } = await admin.from("top_celeb_instances").update(update).eq("id", id).select("id,verification_stars,verification_status").single();
      if (error) throw error;
      return json({ success: true, profile: data });
    }
    if (action === "wallet-buy") {
      requireUser();
      const { data, error } = await userClient!.rpc("top_celeb_wallet_purchase", { p_template_id: body.template_id, p_reference: ref() });
      if (error) throw error;
      return json(data);
    }
    if (action === "paystack-init") {
      requireUser();
      if (!user!.email) return json({ error: "Add an email address to your MyWorld account before checkout." }, 400);
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
      if (!secret) return json({ error: "Paystack is not configured on the server." }, 503);
      const { data: template, error: te } = await admin.from("top_celeb_templates").select("id,price_kobo,status,max_purchases,available_from,available_until").eq("id", body.template_id).eq("status", "active").maybeSingle();
      if (te) throw te;
      if (!template) return json({ error: "This profile is no longer available." }, 404);
      const today = new Date().toISOString().slice(0, 10);
      if (template.available_from && template.available_from > today) return json({ error: "This profile is not available yet." }, 409);
      if (template.available_until && template.available_until < today) return json({ error: "This profile offer has expired." }, 409);
      if (template.max_purchases && Number((await admin.from("top_celeb_instances").select("id", { count: "exact", head: true }).eq("template_id", template.id)).count || 0) >= template.max_purchases) return json({ error: "This profile has reached its purchase limit." }, 409);
      const reference = ref(), amount = Number(template.price_kobo);
      const { error: pe } = await admin.from("payment_transactions").insert({ user_id: user!.id, provider: "paystack", reference, amount_kobo: amount, currency: "NGN", status: "pending", metadata: { purpose: "top_celeb_purchase", template_id: template.id } });
      if (pe) throw pe;
      let callback: string | undefined;
      try { const u = new URL(clean(body.callback_url, 2000)); if (u.protocol === "https:" && u.origin === req.headers.get("origin")) callback = u.toString(); } catch {}
      const response = await fetch("https://api.paystack.co/transaction/initialize", { method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" }, body: JSON.stringify({ email: user!.email, amount, currency: "NGN", reference, ...(callback ? { callback_url: callback } : {}), metadata: { user_id: user!.id, purpose: "top_celeb_purchase", template_id: template.id } }) });
      const gateway = await response.json();
      if (!response.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: clean(gateway.message, 300) }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack checkout could not be started." }, 502);
      }
      return json({ authorization_url: gateway.data.authorization_url, reference });
    }
    if (action === "paystack-verify") {
      requireUser();
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
      if (!secret) return json({ error: "Paystack is not configured." }, 503);
      const reference = clean(body.reference, 100);
      const { data: payment, error: pe } = await admin.from("payment_transactions").select("*").eq("reference", reference).eq("user_id", user!.id).maybeSingle();
      if (pe) throw pe;
      if (!payment || payment.metadata?.purpose !== "top_celeb_purchase") return json({ error: "Top Celeb payment record was not found." }, 404);
      if (payment.status === "success") {
        const { data: existing } = await admin.from("top_celeb_instances").select("id,public_slug").eq("payment_reference", reference).maybeSingle();
        if (existing) return json({ verified: true, instance: existing });
      }
      const response = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), { headers: { Authorization: "Bearer " + secret } });
      const verification = await response.json(), tx = verification.data;
      if (!response.ok || !verification.status || tx?.status !== "success" || Number(tx.amount) !== Number(payment.amount_kobo) || tx.currency !== "NGN") return json({ verified: false, status: tx?.status || "pending", message: verification.message || "Payment has not been confirmed." }, 409);
      const { data: result, error: settleError } = await admin.rpc("top_celeb_paystack_settle", { p_user_id: user!.id, p_template_id: payment.metadata.template_id, p_reference: reference });
      if (settleError) throw settleError;
      return json({ verified: true, instance: result });
    }
    if (action === "save-instance") {
      requireUser();
      const id = clean(body.instance_id, 60);
      const contacts = Array.isArray(body.contacts) ? body.contacts.slice(0, 12).map((x: any) => ({ platform: clean(x.platform, 40), value: clean(x.value, 500) })).filter((x: any) => x.platform && x.value) : [];
      if (!contacts.length) return json({ error: "Add at least one contact channel." }, 400);
      for (const c of contacts) {
        if (/^(whatsapp|signal|zangi)$/i.test(c.platform) && !/^https:\/\//i.test(c.value) && !/^[+0-9][0-9\s()-]{5,24}$/.test(c.value)) return json({ error: "Enter a valid number or HTTPS link for " + c.platform + "." }, 400);
        if (/^gmail$/i.test(c.platform) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.value)) return json({ error: "Enter a valid Gmail address." }, 400);
      }
      const { data, error } = await admin.from("top_celeb_instances").update({ contacts, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", user!.id).eq("status", "active").select("public_slug").single();
      if (error) throw error;
      return json({ success: true, public_slug: data.public_slug });
    }
    if (action === "save-profile") {
      requireUser();
      const id = clean(body.instance_id, 60);
      const { data: owned, error: oe } = await admin.from("top_celeb_instances").select("id,custom_content").eq("id", id).eq("owner_id", user!.id).eq("status", "active").maybeSingle();
      if (oe) throw oe;
      if (!owned) return json({ error: "This private profile workspace is unavailable." }, 404);
      const current = owned.custom_content && typeof owned.custom_content === "object" ? owned.custom_content : {};
      const next = {
        display_name: clean(body.display_name, 120),
        display_description: clean(body.display_description, 1500),
        intro: clean(body.intro, 2000),
        photo_url: clean(body.photo_url, 2000),
        items: Array.isArray(body.items) ? body.items.slice(0, 40).map((x: any) => ({
          id: clean(x.id, 80) || crypto.randomUUID(), caption: clean(x.caption, 120),
          description: clean(x.description, 700), image_url: clean(x.image_url, 2000),
          price_naira: Math.max(0, Math.min(100000000, Number(x.price_naira) || 0)),
          category: clean(x.category, 50) || "General", cta_label: clean(x.cta_label, 30) || "GET IT"
        })).filter((x: any) => x.caption || x.description || x.image_url) : Array.isArray(current.items) ? current.items : []
      };
      const { error } = await admin.from("top_celeb_instances").update({ custom_content: next, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", user!.id);
      if (error) throw error;
      return json({ success: true, custom_content: next });
    }
    if (action === "my-instances") {
      requireUser();
      const { data, error } = await admin.from("top_celeb_instances").select("id,template_id,public_slug,contacts,custom_content,boosted_likes_count,status,purchased_at,top_celeb_templates(name,profile_type,photo_url,description,content)").eq("owner_id", user!.id).order("purchased_at", { ascending: false });
      if (error) throw error;
      return json({ instances: data || [] });
    }
    if (action === "public-profile") {
      const slug = clean(body.slug, 100);
      const { data, error } = await admin.from("top_celeb_instances").select("id,public_slug,contacts,status,verification_stars,verification_status,verified_at,boosted_until,supporters_count,boosted_likes_count,custom_content,top_celeb_templates(name,profile_type,photo_url,description,content,top_celeb_categories(name))").eq("public_slug", slug).maybeSingle();
      if (error) throw error;
      if (!data || data.status !== "active") return json({ error: "This profile link is unavailable." }, 404);
      const [{ count: followerCount, error: followerError }, { count: likeCount, error: likeError }] = await Promise.all([
        admin.from("top_celeb_follows").select("id", { count: "exact", head: true }).eq("instance_id", data.id),
        admin.from("top_celeb_likes").select("id", { count: "exact", head: true }).eq("instance_id", data.id)
      ]);
      if (followerError) throw followerError; if (likeError) throw likeError;
      const custom = data.custom_content && typeof data.custom_content === "object" ? data.custom_content : {};
      return json({ profile: data, custom_content: custom, organic_follower_count: followerCount || 0, follower_count: (followerCount || 0) + Number(data.supporters_count || 0), boosted_follower_count: Number(data.supporters_count || 0), organic_likes: likeCount || 0, boosted_likes: Number(data.boosted_likes_count || 0), likes: (likeCount || 0) + Number(data.boosted_likes_count || 0) });
    }
    if (action === "like") {
      const slug = clean(body.slug, 100), visitor = clean(body.visitor_key, 100);
      if (!user && !visitor) return json({ error: "Like identity is required." }, 400);
      const { data: instance, error: ie } = await admin.from("top_celeb_instances").select("id,status,boosted_likes_count").eq("public_slug", slug).eq("status", "active").maybeSingle();
      if (ie) throw ie; if (!instance) return json({ error: "Profile unavailable." }, 404);
      const row = { instance_id: instance.id, user_id: user?.id || null, visitor_key: user?.id ? null : visitor };
      const { error } = await admin.from("top_celeb_likes").upsert(row, { onConflict: user?.id ? "instance_id,user_id" : "instance_id,visitor_key", ignoreDuplicates: true });
      if (error) throw error;
      const { count, error: ce } = await admin.from("top_celeb_likes").select("id", { count: "exact", head: true }).eq("instance_id", instance.id);
      if (ce) throw ce;
      return json({ success: true, organic_likes: count || 0, boosted_likes: Number(instance.boosted_likes_count || 0), likes: (count || 0) + Number(instance.boosted_likes_count || 0) });
    }
    if (action === "follow") {
      const slug = clean(body.slug, 100), visitor = clean(body.visitor_key, 100);
      if (!visitor) return json({ error: "Follower identity is required." }, 400);
      const { data: instance, error: ie } = await admin.from("top_celeb_instances").select("id,status").eq("public_slug", slug).eq("status", "active").maybeSingle();
      if (ie) throw ie; if (!instance) return json({ error: "Profile unavailable." }, 404);
      const { error } = await admin.from("top_celeb_follows").upsert({ instance_id: instance.id, follower_user_id: user?.id || null, visitor_key: user?.id ? null : visitor }, { onConflict: user?.id ? "instance_id,follower_user_id" : "instance_id,visitor_key", ignoreDuplicates: true });
      if (error) throw error;
      const { count } = await admin.from("top_celeb_follows").select("id", { count: "exact", head: true }).eq("instance_id", instance.id);
      return json({ success: true, followers: count || 0 });
    }
    return json({ error: "Unknown Top Celeb action." }, 400);
  } catch (e) {
    console.error("Top Celeb service error:", e);
    return json({ error: e instanceof Error ? e.message : "Top Celeb request failed." }, 400);
  }
});

async function settlePaystack(admin: any, payment: any, tx: any) {
  if (tx.status !== "success" || tx.currency !== "NGN" || Number(tx.amount) !== Number(payment.amount_kobo)) throw new Error("Confirmed Paystack amount does not match.");
  const reference = String(payment.reference);
  const { data: existing } = await admin.from("top_celeb_instances").select("id,public_slug").eq("payment_reference", reference).maybeSingle();
  if (existing) return existing;
  const { error: updateError } = await admin.from("payment_transactions").update({ status: "success", channel: tx.channel || null, gateway_response: tx.gateway_response || null, paid_at: tx.paid_at || new Date().toISOString() }).eq("reference", reference).eq("user_id", payment.user_id).eq("status", "pending");
  if (updateError) throw updateError;
  const { data: template, error: te } = await admin.from("top_celeb_templates").select("id,status,max_purchases").eq("id", payment.metadata.template_id).maybeSingle();
  if (te) throw te;
  if (!template || template.status !== "active") throw new Error("The purchased profile has been suspended.");
  if (template.max_purchases) {
    const { count } = await admin.from("top_celeb_instances").select("id", { count: "exact", head: true }).eq("template_id", template.id);
    if ((count || 0) >= template.max_purchases) throw new Error("This profile has reached its purchase limit.");
  }
  const { data, error } = await admin.from("top_celeb_instances").insert({ template_id: template.id, owner_id: payment.user_id, public_slug: crypto.randomUUID().replaceAll("-", ""), payment_reference: reference }).select("id,public_slug").single();
  if (error) throw error;
  return data;
}
