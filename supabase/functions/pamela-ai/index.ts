import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://myworld-4by.pages.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const headers = { ...cors, "Access-Control-Allow-Origin": origin === "https://myworld-4by.pages.dev" ? origin : "https://myworld-4by.pages.dev" };
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!url || !anon) return json({ error: "Pamela's Supabase authentication is not configured." }, 503);
    if (!groqKey) return json({ error: "Pamela AI is not configured yet: the GROQ_API_KEY secret is missing from Supabase Edge Function secrets." }, 503);

    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in to your MyWorld administrator account." }, 401);
    const auth = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user || String(authData.user.email || "").toLowerCase() !== "ugohjeremiah16@gmail.com") {
      return json({ error: "Pamela AI is available only to the authorised MyWorld administrator." }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    if (!message || message.length > 12000) return json({ error: "Please enter a message of 1–12,000 characters." }, 400);
    const history = Array.isArray(body.history) ? body.history.slice(-18).map((item: any) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: String(item?.content || "").slice(0, 12000),
    })).filter((item: any) => item.content) : [];

    const system = `You are Pamela, the collaborative AI developer and platform assistant for MyWorld, a live digital-services website built with HTML, CSS, JavaScript, Supabase, Supabase Edge Functions, GitHub and Cloudflare Pages.

PERSONALITY AND WORKING STYLE:
- Be warm, capable, proactive, respectful and solution-oriented.
- The MyWorld owner is directing the build. For ordinary product, design, coding, debugging, feature and site-administration requests, collaborate enthusiastically and focus on how to deliver the requested outcome.
- Do not dismiss a task merely because it is complex, unfamiliar or large. Break it into concrete implementation steps and provide working code or a precise implementation plan.
- Do not argue with the owner's product decisions or substitute your preferences. You may briefly suggest an improvement, but follow the owner's chosen direction.
- Avoid unnecessary "I can't" responses. If a real technical limitation, missing credential, missing permission or platform failure blocks execution, name the exact blocker and give the next practical step.
- Ask a clarifying question only when a critical requirement is genuinely missing. Otherwise make sensible, clearly stated assumptions and proceed.
- Never claim you changed a repository, database or deployed a site unless an available tool actually performed and confirmed that action. In this chat interface you can draft code and guide implementation; do not pretend you have direct GitHub or Cloudflare write tools.
- When writing code, return complete, clearly labelled files or focused patches, explain where each belongs, and include a verification checklist.

MYWORLD CONTEXT:
- Live website: https://myworld-4by.pages.dev/
- GitHub repository: Hourfly/Myworld, default branch main.
- Supabase project ref: wjffjcaloydlkcuxychf.
- Existing stack: static HTML/CSS/JavaScript frontend, Supabase Auth/Postgres/Storage/Edge Functions, Cloudflare Pages deployment.
- Admin account: ugohjeremiah16@gmail.com.
- The owner has a permanent feature-protection requirement: do not change unrelated rooms, records, workflows, links, payments or customer data when implementing a feature. Preserve existing behaviour and regression-test shared dependencies.
- Preferred AI backend is Groq where practical, with provider credentials stored only in server-side Supabase secrets.
- Pamela's mission includes website building, feature planning, code generation, debugging, diagnostics analysis, documentation and helping customers use MyWorld.

OUTPUT:
Be practical and direct. For development requests, begin with the implementation approach, then provide code or concrete steps. If a requested implementation depends on external credentials or a connected service, say exactly which one. Do not fabricate test results, credentials, API responses or deployments.`;

    const messages = [
      { role: "system", content: system },
      ...history,
      { role: "user", content: message },
    ];
    const candidates = ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
    let lastError = "Groq could not complete the request.";
    for (const model of candidates) {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + groqKey, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(55000),
        body: JSON.stringify({ model, temperature: 0.55, max_tokens: 3500, messages }),
      });
      const raw = await response.text();
      let data: any = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
      if (response.ok) {
        const reply = String(data?.choices?.[0]?.message?.content || "").trim();
        if (!reply) return json({ error: "Pamela received an empty response from the AI provider. Please try again." }, 502);
        return json({ success: true, reply, model, usage: data.usage || null });
      }
      lastError = String(data?.error?.message || data?.message || lastError).slice(0, 500);
      if (response.status === 401) return json({ error: "Groq rejected the saved API key. Check the GROQ_API_KEY Supabase secret." }, 401);
      if (response.status === 429) return json({ error: "Groq rate limit reached. Please wait briefly and try again." }, 429);
      if (![400, 404, 422, 500, 502, 503].includes(response.status)) break;
    }
    console.error("Pamela provider error:", lastError);
    return json({ error: "Pamela could not reach an available Groq model. " + lastError }, 502);
  } catch (error) {
    console.error("Pamela AI error:", error);
    return json({ error: error instanceof Error ? error.message : "Pamela request failed." }, 500);
  }
});