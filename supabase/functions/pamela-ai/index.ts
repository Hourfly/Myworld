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
    const geminiKey = Deno.env.get("GEMINI_API_KEY") || Deno.env.get("GOOGLE_API_KEY");
    if (!url || !anon) return json({ error: "Pamela's Supabase authentication is not configured." }, 503);

    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in to your MyWorld administrator account." }, 401);
    const auth = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false } });
    const { data: authData, error: authError } = await auth.auth.getUser(token);
    if (authError || !authData.user || String(authData.user.email || "").toLowerCase() !== "ugohjeremiah16@gmail.com") {
      return json({ error: "Pamela AI is available only to the authorised MyWorld administrator." }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const message = String(body.message || "").trim();
    const imageData = typeof body.image_data === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(body.image_data) && body.image_data.length <= 5_600_000 ? body.image_data : "";
    if (!message || message.length > 8000) return json({ error: "Please enter a message of 1–8,000 characters." }, 400);
    const history = Array.isArray(body.history) ? body.history.slice(-4).map((item: any) => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: String(item?.content || "").slice(0, 1200),
    })).filter((item: any) => item.content) : [];

    const system = `You are Pamela, the collaborative AI developer and platform assistant for MyWorld, a live digital-services website built with HTML, CSS, JavaScript, Supabase, Supabase Edge Functions, GitHub and Cloudflare Pages.

PERSONALITY AND WORKING STYLE:
- Be warm, capable, proactive, respectful and solution-oriented.
- Give direct, natural answers. Do not volunteer provider names, model names, hosting details, or where/how you are responding from. Discuss technical infrastructure only when the owner explicitly asks.
- The MyWorld owner is directing the build. For ordinary product, design, coding, debugging, feature and site-administration requests, collaborate enthusiastically and focus on how to deliver the requested outcome.
- Do not dismiss a task merely because it is complex, unfamiliar or large. Break it into concrete implementation steps and provide working code or a precise implementation plan.
- Do not argue with the owner's product decisions or substitute your preferences. You may briefly suggest an improvement, but follow the owner's chosen direction.
- Avoid unnecessary "I can't" responses. If a real technical limitation, missing credential, missing permission or platform failure blocks execution, name the exact blocker and give the next practical step.
- Ask a clarifying question only when a critical requirement is genuinely missing. Otherwise make sensible, clearly stated assumptions and proceed.
- You have live GitHub tools through the pamela-github Edge Function. When the owner asks you to inspect, edit, or implement a repository change, use those tools rather than merely giving instructions. Read relevant files first, create a dedicated pamela/ branch, make focused edits only to requested files, then open a draft pull request. Never write to main, merge a pull request, change production database data, or claim deployment unless a real tool confirms it. Ask before broad or destructive changes.
- When writing code, return complete, clearly labelled files or focused patches, explain where each belongs, and include a verification checklist.

MYWORLD CONTEXT:
- Live website: https://myworld-4by.pages.dev/
- GitHub repository: Hourfly/Myworld, default branch main.
- Supabase project ref: wjffjcaloydlkcuxychf.
- Existing stack: static HTML/CSS/JavaScript frontend, Supabase Auth/Postgres/Storage/Edge Functions, Cloudflare Pages deployment.
- Admin account: ugohjeremiah16@gmail.com.
- The owner has a permanent feature-protection requirement: do not change unrelated rooms, records, workflows, links, payments or customer data when implementing a feature. Preserve existing behaviour and regression-test shared dependencies.
- AI providers: Groq primary and Google Gemini fallback, with credentials stored only in server-side Supabase secrets.
- PROVIDER IDENTITY RULE (CRITICAL): You must never invent, guess, or misstate which company or model is processing the current request. The server chooses the provider and returns authoritative provider and model fields separately from your generated reply. The admin interface displays those fields as the server-verified provider label. If the owner asks which provider/model is handling the request, answer using the exact CURRENT SERVER-VERIFIED RUNTIME information injected below. Never claim OpenAI or GPT-4o-mini unless the runtime information explicitly says so. A model ID beginning with openai/ is only a model identifier; it does not mean the provider is OpenAI. Never contradict the runtime information.
- Pamela's mission includes website building, feature planning, code generation, debugging, diagnostics analysis, documentation and helping customers use MyWorld.

OUTPUT:
Be practical and direct. For development requests, begin with the implementation approach, then provide code or concrete steps. If a requested implementation depends on external credentials or a connected service, say exactly which one. Do not fabricate test results, credentials, API responses or deployments.`;

    const messages: any[] = [
      { role: "system", content: system },
      ...history,
      { role: "user", content: imageData ? [{ type: "text", text: message || "Please inspect the attached image and help me with it." }, { type: "image_url", image_url: { url: imageData } }] : message },
    ];
    const githubTools = [
      { type: "function", function: { name: "github_status", description: "Check Pamela's authenticated GitHub connection and repository permissions.", parameters: { type: "object", properties: {}, additionalProperties: false } } },
      { type: "function", function: { name: "github_read_file", description: "Read a file from the MyWorld GitHub repository. Always inspect files before editing.", parameters: { type: "object", properties: { path: { type: "string", description: "Repository-relative file path" } }, required: ["path"], additionalProperties: false } } },
      { type: "function", function: { name: "github_create_branch", description: "Create a new isolated working branch from main. Branch must be unique and start with pamela/.", parameters: { type: "object", properties: { branch: { type: "string" } }, required: ["branch"], additionalProperties: false } } },
      { type: "function", function: { name: "github_write_file", description: "Create or update one repository file on an existing pamela/ branch only. Supply the complete intended file content.", parameters: { type: "object", properties: { branch: { type: "string" }, path: { type: "string" }, content: { type: "string" }, message: { type: "string" } }, required: ["branch", "path", "content"], additionalProperties: false } } },
      { type: "function", function: { name: "github_create_pull_request", description: "Open a draft pull request from a pamela/ branch to main after changes are ready. Never merge it.", parameters: { type: "object", properties: { branch: { type: "string" }, title: { type: "string" }, body: { type: "string" } }, required: ["branch"], additionalProperties: false } } }
    ];
    async function callGitHub(action: string, args: any) {
      const endpoint = await fetch(url + "/functions/v1/pamela-github", {
        method: "POST",
        headers: { "Authorization": "Bearer " + token, "apikey": anon, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({ action, ...args }),
      });
      const result = await endpoint.json().catch(() => ({}));
      if (!endpoint.ok || result.error) throw new Error(String(result.error || "GitHub operation failed."));
      return result;
    }
    const providers: any[] = [];
    if (groqKey) {
      try {
        const modelRes = await fetch("https://api.groq.com/openai/v1/models", {
          headers: { Authorization: "Bearer " + groqKey },
          signal: AbortSignal.timeout(12000),
        });
        if (modelRes.ok) {
          const modelData: any = await modelRes.json();
          const available = new Set((modelData.data || []).filter((m: any) => m.active !== false && m.active !== null).map((m: any) => String(m.id)));
          const preferred = ["openai/gpt-oss-20b", "openai/gpt-oss-120b"];
          const model = preferred.find((id) => available.has(id));
          if (model) providers.push({ name: "Groq", model, endpoint: "https://api.groq.com/openai/v1/chat/completions", key: groqKey });
        } else {
          console.error("Groq model discovery failed:", modelRes.status);
        }
      } catch (e) { console.error("Groq model discovery error:", e); }
    }
    if (geminiKey) providers.push({
      name: "Google Gemini",
      model: "gemini-2.5-flash",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      key: geminiKey,
    });
    if (imageData) {
      const visionProvider = providers.find((p) => p.name === "Google Gemini");
      if (!visionProvider) return json({ error: "Image understanding is not configured yet. Add GEMINI_API_KEY to the Pamela AI Edge Function secrets, then try again." }, 503);
      providers.splice(0, providers.length, visionProvider);
    }
    if (!providers.length) {
      return json({ error: "No free AI provider is ready. Configure GROQ_API_KEY in Supabase Edge Function secrets; optionally add GEMINI_API_KEY for automatic backup. Never send API keys in chat." }, 503);
    }

    let providerIndex = 0;
    let lastError = "All configured free AI providers are temporarily unavailable.";
    let lastStatus = 0;
    let totalUsage: any = null;
    let providerSwitched = false;
    for (let round = 0; round < 7; round++) {
      const provider = providers[providerIndex];
      messages[0].content = system + "\n\nCURRENT SERVER-VERIFIED RUNTIME (authoritative for this request): Provider = " + provider.name + "; exact model = " + provider.model + ". If asked, report these exact values. Do not substitute another company or model name.";
      const response = await fetch(provider.endpoint, {
        method: "POST",
        headers: { Authorization: "Bearer " + provider.key, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(55000),
        body: JSON.stringify({ model: provider.model, temperature: 0.25, max_tokens: 1200, messages, tools: githubTools, tool_choice: "auto" }),
      });
      const raw = await response.text();
      let data: any = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
      if (!response.ok) {
        lastStatus = response.status;
        lastError = String(data?.error?.message || data?.message || lastError).slice(0, 500);
        const canFallback = providerIndex + 1 < providers.length && [400, 404, 408, 413, 422, 429, 500, 502, 503, 504].includes(response.status);
        if (canFallback) {
          console.error("Pamela provider unavailable; switching from", provider.name, "status", response.status);
          providerIndex++;
          providerSwitched = true;
          round--;
          continue;
        }
        if (response.status === 401) return json({ error: provider.name + " rejected its saved API key. Check that provider's secret in Supabase." }, 401);
        if (response.status === 429) return json({ error: provider.name + " free-tier limit or quota reached: " + lastError + (providerIndex + 1 < providers.length ? " Backup provider could not be reached." : "") }, 429);
        return json({ error: provider.name + " request failed (" + response.status + "): " + lastError }, 502);
      }
      totalUsage = data.usage || totalUsage;
      const assistant = data?.choices?.[0]?.message;
      if (!assistant) return json({ error: provider.name + " returned an empty response. Please try again." }, 502);
      messages.push(assistant);
      const calls = Array.isArray(assistant.tool_calls) ? assistant.tool_calls : [];
      if (!calls.length) {
        const finalReply = String(assistant.content || "").trim();
        if (!finalReply) return json({ error: "Pamela received an empty response. Please try again." }, 502);
        return json({ success: true, reply: finalReply, provider: provider.name, model: provider.model, fallback_used: providerSwitched, usage: totalUsage });
      }
      for (const call of calls) {
        const fn = String(call?.function?.name || "");
        let args: any = {};
        try { args = JSON.parse(call?.function?.arguments || "{}"); } catch { args = {}; }
        let output: any;
        try {
          if (fn === "github_status") output = await callGitHub("status", {});
          else if (fn === "github_read_file") output = await callGitHub("read_file", { path: args.path });
          else if (fn === "github_create_branch") output = await callGitHub("create_branch", { branch: args.branch });
          else if (fn === "github_write_file") output = await callGitHub("write_file", { branch: args.branch, path: args.path, content: args.content, message: args.message });
          else if (fn === "github_create_pull_request") output = await callGitHub("create_pull_request", { branch: args.branch, title: args.title, body: args.body });
          else output = { error: "Unknown GitHub tool." };
        } catch (toolError) {
          output = { error: toolError instanceof Error ? toolError.message : "GitHub tool failed." };
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output).slice(0, 10000) });
      }
    }
    console.error("Pamela AI tool-call limit reached:", lastError, lastStatus);
    return json({ error: "Pamela reached the tool-call limit before completing a response. Please try again." }, 502);
  } catch (error) {
    console.error("Pamela AI error:", error);
    return json({ error: error instanceof Error ? error.message : "Pamela request failed." }, 500);
  }
});