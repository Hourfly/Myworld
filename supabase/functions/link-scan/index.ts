import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const url = Deno.env.get("SUPABASE_URL")!;
const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

async function approvePaidCase(caseId: string, ownerId: string, provider: string, reference: string) {
  const { data: row, error } = await admin.from("link_scan_cases")
    .select("id,owner_id,face_scan_photo_path,face_scan_submitted_at,admin_review_status")
    .eq("id", caseId).eq("owner_id", ownerId).maybeSingle();
  if (error) throw error;
  if (!row || !row.face_scan_photo_path || !row.face_scan_submitted_at) throw new Error("Applicant scan record could not be confirmed.");
  if (row.admin_review_status === "REJECTED") throw new Error("This applicant link was rejected and cannot be auto-approved.");
  if (row.admin_review_status !== "APPROVED") {
    const approvedAt = new Date().toISOString();
    const { error: updateError } = await admin.from("link_scan_cases").update({
      admin_review_status: "APPROVED", admin_reviewed_at: approvedAt, admin_reviewed_by: null,
      admin_review_note: "Employer-paid automatic link approval. Biometric identity match has not been independently verified.",
      updated_at: approvedAt
    }).eq("id", caseId).eq("owner_id", ownerId);
    if (updateError) throw updateError;
    const { error: auditError } = await admin.from("link_scan_audit").insert({
      case_id: caseId, owner_id: ownerId, event_type: "EMPLOYER_PAID_AUTO_APPROVED",
      event_detail: { provider, reference, amount_kobo: 70000, biometric_identity_verified: false }
    });
    if (auditError) console.error("Link Scan paid approval audit failed:", auditError.message);
  }
}

async function tokenHash(token: string) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
async function ownerFrom(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  const jwt = auth.replace(/^Bearer\s+/i, "");
  if (!jwt) return null;
  const userClient = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await userClient.auth.getUser(jwt);
  return error ? null : data.user;
}
function safeCase(row: Record<string, unknown>) {
  return {
    id: row.id, verification_code: "LS-" + String(row.id || "").replace(/-/g, "").toUpperCase(), applicant_full_name: row.applicant_full_name,
    applicant_country: row.applicant_country, applicant_age: row.applicant_age,
    company_name_snapshot: row.company_name_snapshot,
    company_logo_snapshot: row.company_logo_snapshot,
    hiring_manager_snapshot: row.hiring_manager_snapshot,
    hiring_position_snapshot: row.hiring_position_snapshot,
    company_registration_number: row.company_registration_number,
    company_licence_number: row.company_licence_number, employer_whatsapp: row.employer_whatsapp,
    token_expires_at: row.token_expires_at, revoked_at: row.revoked_at,
    consent_at: row.consent_at, biometric_status: row.biometric_status, admin_review_status: row.admin_review_status || "PENDING", admin_reviewed_at: row.admin_reviewed_at, admin_review_note: row.admin_review_note,
    engine_name: "Manual Review", face_scan_submitted_at: row.face_scan_submitted_at, review_fee_status: row.review_fee_status || "UNPAID", review_fee_reference: row.review_fee_reference || null, review_fee_provider: row.review_fee_provider || null, review_fee_paid_at: row.review_fee_paid_at || null, scan_started_at: row.scan_started_at || null, completed_at: row.completed_at, created_at: row.created_at,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "public-case" || action === "face-submit" || action === "review-submit" || action === "scan-started") {
      const token = String(body.token || "");
      if (token.length < 32 || token.length > 128) return json({ error: "This link is unavailable." }, 404);
      const hash = await tokenHash(token);
      const { data: row, error } = await admin.from("link_scan_cases").select("*")
        .eq("token_hash", hash).is("revoked_at", null).maybeSingle();
      if (error || !row || (new Date(row.token_expires_at).getTime() <= Date.now() && !row.face_scan_submitted_at)) {
        return json({ error: "This link is unavailable or has expired." }, 404);
      }

      if (action === "scan-started") {
        if (row.face_scan_submitted_at) return json({ ok: true, already_completed: true });
        const { error: scanStartError } = await admin.from("link_scan_audit").insert({
          case_id: row.id, owner_id: row.owner_id, event_type: "SCAN_STARTED",
          event_detail: { source: "applicant_camera" }
        });
        if (scanStartError) throw scanStartError;
        return json({ ok: true, scan_started_at: new Date().toISOString() });
      }

      if (action === "review-submit") {
        if (row.admin_review_status !== "APPROVED") return json({ error: "You can leave a review after the verification review is approved." }, 409);
        const rating = Number(body.rating);
        const reviewText = String(body.review_text || "").trim();
        if (!Number.isInteger(rating) || rating < 1 || rating > 5 || reviewText.length < 5 || reviewText.length > 1200) {
          return json({ error: "Choose a rating and write a review between 5 and 1,200 characters." }, 400);
        }
        const { error: reviewError } = await admin.from("link_scan_applicant_reviews").insert({
          case_id: row.id, rating, review_text: reviewText
        });
        if (reviewError?.code === "23505") return json({ error: "A review has already been submitted for this application." }, 409);
        if (reviewError) throw reviewError;
        return json({ ok: true, message: "Thank you. Your review has been submitted." });
      }

      if (action === "face-submit") {
        if (body.consent_confirmed !== true) return json({ error: "Please provide explicit consent before submitting a face image." }, 400);
        if (row.admin_review_status === "APPROVED") return json({ error: "This profile has already been approved." }, 409);
        if (row.face_scan_photo_path) return json({ ok: true, review_status: row.admin_review_status || "PENDING", message: "Your face scan has already been received." });
        const photoData = String(body.face_photo_data || "");
        const photoMime = String(body.face_photo_mime || "");
        if (photoMime !== "image/jpeg" || !photoData || photoData.length > 5_000_000) {
          return json({ error: "Please submit a valid camera image." }, 400);
        }
        const photoBytes = Uint8Array.from(atob(photoData), c => c.charCodeAt(0));
        if (photoBytes.byteLength < 10_000 || photoBytes.byteLength > 3 * 1024 * 1024) {
          return json({ error: "The face scan image is invalid or too large. Please scan again." }, 400);
        }
        const scanPath = row.owner_id + "/face-scan-" + row.id + "-" + crypto.randomUUID() + ".jpg";
        const { error: uploadError } = await admin.storage.from("link-scan-private").upload(scanPath, photoBytes, {
          contentType: "image/jpeg", upsert: false
        });
        if (uploadError) throw uploadError;
        const submittedAt = new Date().toISOString();
        const { error: updateError } = await admin.from("link_scan_cases").update({
          face_scan_photo_path: scanPath, face_scan_submitted_at: submittedAt,
          consent_at: submittedAt, completed_at: submittedAt, admin_review_status: "PENDING", admin_reviewed_at: null,
          admin_reviewed_by: null, admin_review_note: null, biometric_status: "PENDING",
          engine_name: "Manual Review", updated_at: submittedAt
        }).eq("id", row.id).is("face_scan_photo_path", null);
        if (updateError) throw updateError;
        await admin.from("link_scan_audit").insert({
          case_id: row.id, owner_id: row.owner_id, event_type: "SCAN_COMPLETED",
          event_detail: { capture: "applicant_camera", review: "manual", submitted_at: submittedAt }
        });
        return json({ ok: true, review_status: "PENDING", face_scan_submitted_at: submittedAt });
      }

      const sign = async (path: string | null) => path
        ? (await admin.storage.from("link-scan-private").createSignedUrl(path, 180)).data?.signedUrl || null
        : null;
      const { data: applicantReview } = await admin.from("link_scan_applicant_reviews").select("rating,review_text,created_at").eq("case_id", row.id).maybeSingle();
      return json({ case: {
        applicant_review: applicantReview || null,
        applicant_full_name: row.applicant_full_name,
        applicant_country: row.applicant_country,
        applicant_age: row.applicant_age,
        reference: row.id,
        company_city: row.company_city_snapshot || null,
        hiring_manager: row.hiring_manager_snapshot,
        hiring_position: row.hiring_position_snapshot,
        company_registration_number: row.company_registration_number,
        company_licence_number: row.company_licence_number,
        employer_whatsapp: row.employer_whatsapp,
        created_at: row.created_at,
        company_name: row.company_name_snapshot,
        company_logo_url: row.company_logo_snapshot,
        applicant_photo_url: await sign(row.applicant_photo_path),
        face_scan_photo_url: await sign(row.face_scan_photo_path),
        face_scan_submitted_at: row.face_scan_submitted_at,
        review_status: row.admin_review_status || "PENDING",
        review_note: row.admin_review_note,
        admin_reviewed_at: row.admin_reviewed_at,
        expires_at: row.token_expires_at
      }});
    }

    const user = await ownerFrom(req);
    if (!user) return json({ error: "Please sign in to MyWorld first." }, 401);

    const ADMIN_EMAIL = "ugohjeremiah16@gmail.com";
    const isAdmin = String(user.email || "").toLowerCase() === ADMIN_EMAIL;
    if (action === "admin-list" || action === "admin-review" || action === "admin-find-report") {
      if (!isAdmin) return json({ error: "Administrator access required." }, 403);
      if (action === "admin-find-report") {
        const code = String(body.verification_code || "").trim().toUpperCase();
        if (!/^LS-[A-F0-9]{32}$/.test(code)) return json({ error: "Enter a valid Link Scan report code." }, 400);
        const caseId = code.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
        const { data: match, error: findError } = await admin.from("link_scan_cases").select("*").eq("id", caseId).maybeSingle();
        if (findError) throw findError;
        if (!match) return json({ error: "No applicant link matches this report code." }, 404);
        return json({ case: safeCase(match) });
      }
      if (action === "admin-list") {
        const { data, error } = await admin.from("link_scan_cases").select("id,applicant_full_name,applicant_country,applicant_age,company_name_snapshot,hiring_manager_snapshot,hiring_position_snapshot,company_registration_number,company_licence_number,applicant_photo_path,face_scan_photo_path,face_scan_submitted_at,admin_review_status,admin_reviewed_at,admin_review_note,consent_at,created_at,token_expires_at,revoked_at")
          .not("face_scan_submitted_at", "is", null).order("created_at", { ascending: false }).limit(200);
        if (error) throw error;
        const { data: feeRows, error: feeError } = await admin.from("payment_transactions")
          .select("reference,status,provider,paid_at,metadata").eq("metadata->>purpose", "link_scan_review_fee")
          .eq("status", "success").limit(2000);
        if (feeError) throw feeError;
        const fees = new Map<string, any>();
        for (const fee of feeRows || []) if (fee.metadata?.case_id) fees.set(String(fee.metadata.case_id), fee);
        const cases = [];
        for (const row of data || []) {
          const reference = row.applicant_photo_path ? await admin.storage.from("link-scan-private").createSignedUrl(row.applicant_photo_path, 180) : null;
          const face = row.face_scan_photo_path ? await admin.storage.from("link-scan-private").createSignedUrl(row.face_scan_photo_path, 180) : null;
          const fee = fees.get(row.id);
          cases.push({ ...row, applicant_photo_path: undefined, face_scan_photo_path: undefined,
            review_fee_status: fee ? "PAID" : "UNPAID", review_fee_provider: fee?.provider || null,
            review_fee_reference: fee?.reference || null, review_fee_paid_at: fee?.paid_at || null,
            applicant_photo_url: reference?.data?.signedUrl || null, face_scan_photo_url: face?.data?.signedUrl || null });
        }
        return json({ cases });
      }
      const caseId = String(body.case_id || "");
      const decision = String(body.decision || "").toUpperCase();
      if (!caseId || !["APPROVED", "REJECTED"].includes(decision)) return json({ error: "Choose approve or reject for a valid applicant record." }, 400);
      const { data: reviewed, error } = await admin.from("link_scan_cases").update({
        admin_review_status: decision,
        admin_reviewed_at: new Date().toISOString(),
        admin_reviewed_by: user.id,
        admin_review_note: String(body.review_note || "").trim().slice(0, 1000) || null,
        updated_at: new Date().toISOString()
      }).eq("id", caseId).not("face_scan_photo_path", "is", null).select("id,owner_id,applicant_full_name,admin_review_status").maybeSingle();
      if (error) throw error;
      if (!reviewed) return json({ error: "Applicant record not found." }, 404);
      const { error: auditError } = await admin.from("link_scan_audit").insert({
        case_id: reviewed.id, owner_id: reviewed.owner_id,
        event_type: decision === "APPROVED" ? "ADMIN_APPROVED" : "ADMIN_REJECTED",
        event_detail: { reviewed_by: user.id, decision }
      });
      if (auditError) console.error("Link Scan audit insert failed:", auditError.message);
      return json({ ok: true, review_status: decision, applicant_full_name: reviewed.applicant_full_name });
    }

    if (action === "review-fee-wallet") {
      const caseId = String(body.case_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(caseId)) return json({ error: "Choose a valid applicant link." }, 400);
      const reference = "LSW_" + crypto.randomUUID().replaceAll("-", "");
      const { data: purchase, error: purchaseError } = await admin.rpc("link_scan_review_wallet_purchase", {
        p_user_id: user.id, p_case_id: caseId, p_reference: reference
      });
      if (purchaseError) return json({ error: String(purchaseError.message || "Wallet payment failed.").replace(/^.*?: /, "") }, 400);
      return json({ success: true, paid: true, reference, amount_kobo: 70000, purchase });
    }

    if (action === "review-fee-paystack-init") {
      const caseId = String(body.case_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(caseId)) return json({ error: "Choose a valid applicant link." }, 400);
      if (!user.email) return json({ error: "Your MyWorld account needs an email address before checkout." }, 400);
      const { data: caseRow, error: caseError } = await admin.from("link_scan_cases")
        .select("id,face_scan_photo_path,face_scan_submitted_at,admin_review_status")
        .eq("id", caseId).eq("owner_id", user.id).maybeSingle();
      if (caseError) throw caseError;
      if (!caseRow) return json({ error: "Applicant link not found." }, 404);
      if (!caseRow.face_scan_photo_path || !caseRow.face_scan_submitted_at) return json({ error: "The applicant must submit a face scan before requesting expedited review." }, 409);
      if (["APPROVED", "REJECTED"].includes(caseRow.admin_review_status)) return json({ error: "This applicant link has already been reviewed." }, 409);
      const { data: paidRows, error: paidError } = await admin.from("payment_transactions")
        .select("reference").eq("user_id", user.id).eq("metadata->>purpose", "link_scan_review_fee")
        .eq("metadata->>case_id", caseId).eq("status", "success").limit(1);
      if (paidError) throw paidError;
      if (paidRows?.length) return json({ success: true, already_paid: true, paid: true });
      const { data: pendingRows, error: pendingError } = await admin.from("payment_transactions")
        .select("reference,metadata").eq("user_id", user.id).eq("metadata->>purpose", "link_scan_review_fee")
        .eq("metadata->>case_id", caseId).eq("status", "pending").order("created_at", { ascending: false }).limit(1);
      if (pendingError) throw pendingError;
      if (pendingRows?.length) {
        const existingUrl = String(pendingRows[0].metadata?.authorization_url || "");
        if (existingUrl) return json({ authorization_url: existingUrl, reference: pendingRows[0].reference, amount_kobo: 70000, currency: "NGN", resumed: true });
        return json({ error: "A Paystack checkout is already being prepared for this applicant. Please try again shortly." }, 409);
      }
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
      if (!secret) return json({ error: "Paystack is not configured. Please use MyWorld Wallet." }, 503);
      const reference = "LSRP_" + crypto.randomUUID().replaceAll("-", "");
      const { error: insertError } = await admin.from("payment_transactions").insert({
        user_id: user.id, provider: "paystack", reference, amount_kobo: 70000,
        currency: "NGN", status: "pending",
        metadata: { purpose: "link_scan_review_fee", case_id: caseId }
      });
      if (insertError) throw insertError;
      const gatewayResponse = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email, amount: 70000, currency: "NGN", reference,
          callback_url: "https://myworld-4by.pages.dev/link-scan.html?embedded=1&payment=verify&reference=" + encodeURIComponent(reference),
          metadata: { user_id: user.id, purpose: "link_scan_review_fee", case_id: caseId }
        })
      });
      const gateway = await gatewayResponse.json().catch(() => ({}));
      if (!gatewayResponse.ok || !gateway.status || !gateway.data?.authorization_url) {
        await admin.from("payment_transactions").update({ status: "failed", gateway_response: String(gateway.message || "Paystack initialization failed") }).eq("reference", reference);
        return json({ error: gateway.message || "Paystack could not start this payment." }, 502);
      }
      const { error: saveUrlError } = await admin.from("payment_transactions").update({
        metadata: { purpose: "link_scan_review_fee", case_id: caseId, authorization_url: gateway.data.authorization_url }
      }).eq("reference", reference).eq("user_id", user.id);
      if (saveUrlError) throw saveUrlError;
      return json({ authorization_url: gateway.data.authorization_url, reference, amount_kobo: 70000, currency: "NGN" });
    }

    if (action === "review-fee-paystack-verify") {
      const reference = String(body.reference || "").trim();
      if (!/^LSRP_[A-Za-z0-9_-]{20,80}$/.test(reference)) return json({ error: "Invalid Link Scan payment reference." }, 400);
      const { data: payment, error: paymentError } = await admin.from("payment_transactions")
        .select("user_id,provider,amount_kobo,currency,status,metadata")
        .eq("reference", reference).eq("user_id", user.id).maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment || payment.provider !== "paystack" || Number(payment.amount_kobo) !== 70000 ||
          payment.currency !== "NGN" || payment.metadata?.purpose !== "link_scan_review_fee") {
        return json({ error: "Payment reference does not match this Link Scan service." }, 403);
      }
      if (payment.status === "success") {\n        await approvePaidCase(String(payment.metadata?.case_id || ""), user.id, "paystack", reference);\n        return json({ success: true, paid: true, already_paid: true, reference, review_status: "APPROVED", approval_method: "EMPLOYER_PAID" });\n      }
      const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
      if (!secret) return json({ error: "Paystack verification is unavailable." }, 503);
      const verifyResponse = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference), {
        headers: { Authorization: "Bearer " + secret }
      });
      const verification = await verifyResponse.json().catch(() => ({}));
      if (!verifyResponse.ok || !verification.status || verification.data?.status !== "success" ||
          Number(verification.data?.amount) !== 70000 || verification.data?.currency !== "NGN") {
        return json({ error: "Paystack has not confirmed the ₦700 payment." }, 402);
      }
      const { data: caseRow, error: caseError } = await admin.from("link_scan_cases")
        .select("id,face_scan_photo_path,admin_review_status")
        .eq("id", payment.metadata.case_id).eq("owner_id", user.id).maybeSingle();
      if (caseError) throw caseError;
      if (!caseRow || !caseRow.face_scan_photo_path) return json({ error: "Applicant scan record could not be confirmed." }, 404);\n      if (caseRow.admin_review_status === "REJECTED") return json({ error: "This applicant link was rejected and cannot be auto-approved." }, 409);
      const { error: updateError } = await admin.from("payment_transactions").update({
        status: "success", channel: verification.data.channel || null,
        gateway_response: verification.data.gateway_response || "Paystack payment verified",
        paid_at: verification.data.paid_at || new Date().toISOString()
      }).eq("reference", reference).eq("user_id", user.id).eq("status", "pending");
      if (updateError) throw updateError;
      return json({ success: true, paid: true, reference, amount_kobo: 70000 });
    }

    if (action === "companies") {
      const { data, error } = await admin.from("job_offer_companies")
        .select("id,company_name,employer_name,city,status")
        .eq("user_id", user.id).eq("status", "approved").order("requested_at", { ascending: false });
      if (error) throw error;
      const companies = [];
      for (const company of data || []) {
        const { data: profile } = await admin.from("job_offer_profiles")
          .select("id,company_logo_url,employer_name,company_name")
          .eq("owner_id", user.id).eq("company_id", company.id).limit(1).maybeSingle();
        companies.push({ ...company, company_logo_url: profile?.company_logo_url || null, source_profile_id: profile?.id || null });
      }
      return json({ companies });
    }

    if (action === "create") {
      const companyId = String(body.company_id || "");
      const name = String(body.applicant_full_name || "").trim();
      const country = String(body.applicant_country || "").trim();
      const position = String(body.application_position || "").trim();
      const whatsapp = String(body.employer_whatsapp || "").replace(/[^0-9]/g, "");
      if (position.length < 2 || position.length > 160 || whatsapp.length < 8 || whatsapp.length > 15) return json({ error: "Enter the position applied for and a valid employer WhatsApp number with country code." }, 400);
      const age = Number(body.applicant_age);
      if (!companyId || name.length < 2 || name.length > 160 || country.length < 2 || country.length > 100 || !Number.isInteger(age) || age < 18 || age > 110) {
        return json({ error: "Enter a valid applicant name, country and age (18+), and select an approved company profile." }, 400);
      }
      const { data: company, error: companyError } = await admin.from("job_offer_companies")
        .select("id,user_id,company_name,employer_name,city,status").eq("id", companyId).eq("user_id", user.id).eq("status", "approved").maybeSingle();
      if (companyError || !company) return json({ error: "Approved employer profile not found." }, 403);

      let sourceProfile = null;
      if (body.source_profile_id) {
        const { data } = await admin.from("job_offer_profiles").select("id,company_logo_url,employer_name,job_title")
          .eq("id", body.source_profile_id).eq("owner_id", user.id).eq("company_id", company.id).maybeSingle();
        sourceProfile = data;
      }
      const photoData = String(body.applicant_photo_data || "");
      const photoMime = String(body.applicant_photo_mime || "");
      const allowedMime = ["image/jpeg", "image/png", "image/webp"];
      if (!allowedMime.includes(photoMime) || !photoData || photoData.length > 7_000_000) {
        return json({ error: "A valid applicant photo (JPEG, PNG or WebP, max 5 MB) is required." }, 400);
      }
      const photoBytes = Uint8Array.from(atob(photoData), c => c.charCodeAt(0));
      if (photoBytes.byteLength > 5 * 1024 * 1024) return json({ error: "Applicant photo must be 5 MB or smaller." }, 400);
      const extension = photoMime === "image/jpeg" ? "jpg" : photoMime === "image/png" ? "png" : "webp";
      const photoPath = user.id + "/" + crypto.randomUUID() + "." + extension;
      const { error: photoError } = await admin.storage.from("link-scan-private").upload(photoPath, photoBytes, {
        contentType: photoMime, upsert: false
      });
      if (photoError) throw photoError;
      const token = randomToken();
      const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: created, error } = await admin.from("link_scan_cases").insert({
        owner_id: user.id, company_id: company.id, source_profile_id: sourceProfile?.id || null,
        applicant_full_name: name, applicant_country: country, applicant_age: age, applicant_photo_path: photoPath,
        engine_name: "Manual Review", biometric_status: "PENDING",
        company_name_snapshot: company.company_name,
        company_logo_snapshot: sourceProfile?.company_logo_url || null,
        hiring_manager_snapshot: sourceProfile?.employer_name || company.employer_name,
        hiring_position_snapshot: position,
        company_city_snapshot: company.city,
        employer_whatsapp: whatsapp,
        company_registration_number: String(body.company_registration_number || "").trim() || null,
        company_licence_number: String(body.company_licence_number || "").trim() || null,
        token_hash: await tokenHash(token), token_expires_at: expires
      }).select("id").single();
      if (error) throw error;
      await admin.from("link_scan_audit").insert({ case_id: created.id, owner_id: user.id, event_type: "CREATED" });
      return json({ case_id: created.id, token, expires_at: expires });
    }

    if (action === "list") {
      const { data, error } = await admin.from("link_scan_cases").select("*")
        .eq("owner_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      const { data: scanEvents, error: scanEventsError } = await admin.from("link_scan_audit")
        .select("case_id,event_type,created_at").eq("owner_id", user.id)
        .in("event_type", ["SCAN_STARTED", "SCAN_COMPLETED"]).order("created_at", { ascending: false }).limit(1000);
      if (scanEventsError) throw scanEventsError;
      const scanStarted = new Map<string, string>();
      for (const event of scanEvents || []) if (event.event_type === "SCAN_STARTED" && !scanStarted.has(event.case_id)) scanStarted.set(event.case_id, event.created_at);
      const { data: feeRows, error: feeError } = await admin.from("payment_transactions")
        .select("reference,status,provider,paid_at,metadata").eq("user_id", user.id)
        .eq("metadata->>purpose", "link_scan_review_fee").order("created_at", { ascending: false }).limit(500);
      if (feeError) throw feeError;
      const fees = new Map<string, any>();
      for (const fee of feeRows || []) {
        const caseId = String(fee.metadata?.case_id || "");
        if (caseId && !fees.has(caseId)) fees.set(caseId, fee);
      }
      return json({ cases: (data || []).map(row => {
        const fee = fees.get(row.id);
        return safeCase({ ...row, scan_started_at: scanStarted.get(row.id) || null,
          review_fee_status: fee?.status === "success" ? "PAID" : fee?.status?.toUpperCase() || "UNPAID",
          review_fee_reference: fee?.reference || null, review_fee_provider: fee?.provider || null,
          review_fee_paid_at: fee?.paid_at || null });
      }) });
    }

    if (action === "revoke") {
      const id = String(body.case_id || "");
      const { data, error } = await admin.from("link_scan_cases").update({
        revoked_at: new Date().toISOString(), updated_at: new Date().toISOString()
      }).eq("id", id).eq("owner_id", user.id).is("revoked_at", null).select("id").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Link not found or already revoked." }, 404);
      await admin.from("link_scan_audit").insert({ case_id: data.id, owner_id: user.id, event_type: "LINK_REVOKED" });
      return json({ ok: true });
    }

    if (action === "start-scan") {
      return json({ error: "CAMERA_CAPTURE_REQUIRED", message: "Use the applicant camera capture and submit the face scan for manual review." }, 409);
    }

    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("link-scan error", error);
    return json({ error: "Link Scan request failed. Please try again." }, 500);
  }
});