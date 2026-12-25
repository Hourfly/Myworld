(() => {
  const cfg = window.MYWORLD_CONFIG || {};
  const apiBase = cfg.API || (typeof API !== "undefined" ? API : "https://wjffjcaloydlkcuxychf.supabase.co");
  const apiKey = cfg.KEY || (typeof KEY !== "undefined" ? KEY : "sb_publishable_sFkmhaGDNPfyyMMs5tiagQ_RBCZAOUB");
  const root = (target, selector) => target.querySelector(selector);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money = k => new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN",maximumFractionDigits:0}).format((Number(k)||0)/100);
  const date = v => v ? new Date(v).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"}) : "—";
  const siteUrl = slug => new URL("/site.html?slug="+encodeURIComponent(slug),location.origin).href;
  function accessToken(){
    const session = typeof getStoredSession === "function" ? getStoredSession() : null;
    return session?.access_token || (typeof token !== "undefined" ? token : "");
  }
  async function request(action, extra = {}) {
    const access = accessToken();
    if (!access) throw new Error("Please sign in again with the MyWorld administrator account.");
    const response = await fetch(apiBase + "/functions/v1/spiderweb", {
      method:"POST",
      headers:{apikey:apiKey,Authorization:"Bearer "+access,"Content-Type":"application/json"},
      body:JSON.stringify({action,...extra})
    });
    const data = await response.json().catch(()=>({}));
    if (!response.ok) throw new Error(data.error || "SpiderWEB administration request failed.");
    return data;
  }
  const css = `
  <style id="spiderweb-admin-style">
  .swa{display:grid;gap:15px;color:var(--text);min-width:0}
  .swa-hero{padding:20px;border-radius:20px;background:radial-gradient(circle at 90% 0,#8d7cff66,transparent 35%),linear-gradient(125deg,#10172d,#26335b 60%,#176b68);color:#fff;position:relative;overflow:hidden}
  .swa-hero small{font-size:9px;letter-spacing:1.8px;font-weight:900;color:#d4ceff}.swa-hero h2{font-size:clamp(22px,5vw,30px);margin:8px 0 5px;color:#fff}.swa-hero p{font-size:11px;line-height:1.6;color:#e0e6ff;margin:0;max-width:650px}
  .swa-topline{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .swa-health{display:inline-flex;align-items:center;gap:7px;padding:7px 10px;border-radius:30px;background:#e9f8f1;color:#087a55;font-size:10px;font-weight:850}
  .swa-dot{width:7px;height:7px;border-radius:50%;background:#0da978;box-shadow:0 0 0 4px #0da97820}
  .swa-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
  .swa-tab{border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:12px;padding:11px 8px;font-size:10px;font-weight:850;cursor:pointer}
  .swa-tab.active{background:linear-gradient(120deg,#6655dc,#398b9a);border-color:transparent;color:#fff}
  .swa-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
  .swa-stat{background:var(--card);border:1px solid var(--line);border-radius:15px;padding:13px;min-width:0}
  .swa-stat small{display:block;color:var(--muted);font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.7px}
  .swa-stat strong{display:block;font-size:23px;line-height:1.2;margin-top:7px;overflow-wrap:anywhere}
  .swa-panel{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:14px;min-width:0}
  .swa-panel h3{font-size:13px;margin:0 0 5px}.swa-muted{color:var(--muted);font-size:10px;line-height:1.6}
  .swa-actions{display:flex;gap:7px;flex-wrap:wrap}
  .swa-btn{border:1px solid var(--line);border-radius:10px;background:var(--card);color:var(--text);padding:9px 12px;font-size:10px;font-weight:850;cursor:pointer}
  .swa-btn.primary{background:#6556d9;border-color:#6556d9;color:#fff}
  .swa-btn:disabled{opacity:.55;cursor:wait}
  .swa-list{display:grid;gap:9px}
  .swa-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;border:1px solid var(--line);border-radius:13px;padding:11px;background:var(--card)}
  .swa-row b{display:block;font-size:11px;overflow-wrap:anywhere}.swa-row small{display:block;color:var(--muted);font-size:9px;margin-top:4px;line-height:1.5;overflow-wrap:anywhere}
  .swa-badge{display:inline-block;border-radius:30px;padding:5px 8px;font-size:8px;font-weight:900;background:#f1edff;color:#6652d5;white-space:nowrap}
  .swa-badge.live{background:#e8f7ef;color:#087a55}.swa-badge.warn{background:#fff3df;color:#94600a}
  .swa-table-wrap{overflow:auto;border:1px solid var(--line);border-radius:13px}
  .swa-table{width:100%;border-collapse:collapse;min-width:590px;font-size:10px}
  .swa-table th,.swa-table td{padding:10px;text-align:left;border-bottom:1px solid var(--line);vertical-align:top}
  .swa-table th{color:var(--muted);font-size:8px;letter-spacing:.7px;text-transform:uppercase;background:var(--page)}
  .swa-table tr:last-child td{border-bottom:0}
  .swa-link{color:#7e70f0;text-decoration:underline;font-size:10px;overflow-wrap:anywhere}
  .swa-inbox{display:grid;grid-template-columns:minmax(145px,.8fr) minmax(0,1.5fr);gap:9px;min-height:330px}
  .swa-convs{border:1px solid var(--line);border-radius:13px;overflow:auto;max-height:440px}
  .swa-conv{width:100%;display:block;text-align:left;border:0;border-bottom:1px solid var(--line);background:var(--card);color:var(--text);padding:10px;cursor:pointer}
  .swa-conv.active{background:color-mix(in srgb,var(--card) 75%,#7666e9 25%)}
  .swa-conv b{display:block;font-size:10px}.swa-conv small{display:block;font-size:8px;color:var(--muted);margin-top:4px}
  .swa-chat{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:13px;overflow:hidden;min-width:0}
  .swa-chat-head{padding:10px;border-bottom:1px solid var(--line);font-size:10px;font-weight:850}
  .swa-chat-messages{display:flex;flex-direction:column;gap:7px;padding:10px;overflow:auto;min-height:220px;max-height:350px;background:var(--page)}
  .swa-bubble{align-self:flex-start;max-width:88%;padding:9px 10px;border-radius:12px;background:var(--card);border:1px solid var(--line);font-size:10px;line-height:1.5;overflow-wrap:anywhere}
  .swa-bubble.owner{align-self:flex-end;background:#e9e7ff;color:#30275f;border-color:#d8d3ff}
  .swa-bubble small{display:block;margin-top:4px;font-size:8px;opacity:.7}
  .swa-compose{display:flex;gap:7px;padding:9px;border-top:1px solid var(--line)}
  .swa-compose input{flex:1;min-width:0;border:1px solid var(--line);border-radius:9px;padding:10px;background:var(--page);color:var(--text);font:inherit;font-size:10px}
  .swa-status{font-size:10px;color:var(--muted);min-height:15px}
  @media(max-width:540px){.swa-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.swa-nav{grid-template-columns:repeat(2,minmax(0,1fr))}.swa-inbox{grid-template-columns:1fr}.swa-convs{max-height:170px}.swa-stat strong{font-size:20px}}
  </style>`;
  window.renderSpiderWebAdmin = function(target, head) {
    target.innerHTML = head + css + '<div class="swa"><section class="swa-hero"><small>MYWORLD · PRIVATE ADMIN OPERATIONS</small><h2>SpiderWEB Control Room</h2><p>Monitor generated websites, hosting subscriptions, visitor conversations and AI generation health from one connected workspace.</p></section><div class="swa-topline"><span class="swa-health"><i class="swa-dot"></i> Supabase backend connected</span><button class="swa-btn" id="swaRefresh">↻ Refresh workspace</button></div><nav class="swa-nav" id="swaNav"><button class="swa-tab active" data-tab="overview">◫ Overview</button><button class="swa-tab" data-tab="sites">▣ Websites</button><button class="swa-tab" data-tab="hosting">◷ Hosting & payments</button><button class="swa-tab" data-tab="inbox">✉ Customer inbox</button><button class="swa-tab" data-tab="ai">✦ AI health</button><button class="swa-tab" data-tab="settings">⚙ Configuration</button></nav><div id="swaContent"><div class="swa-panel swa-muted">Connecting to SpiderWEB administration…</div></div></div>';
    let currentTab="overview", conversations=[], selectedConversation=null;
    const content=root(target,"#swaContent");
    async function loadOverview(){
      content.innerHTML='<div class="swa-panel swa-muted">Loading live SpiderWEB metrics…</div>';
      try{
        const d=await request("admin-overview"),s=d.stats||{};
        content.innerHTML='<div class="swa-grid">'+[
          ["Websites",s.sites],["Published",s.published],["Active hosting",s.active_hosting],
          ["Subscriptions",s.subscriptions],["Conversations",s.conversations],["Messages",s.messages]
        ].map(x=>'<article class="swa-stat"><small>'+x[0]+'</small><strong>'+Number(x[1]||0).toLocaleString("en-NG")+'</strong></article>').join("")+'</div><section class="swa-panel"><h3>Service connection</h3><p class="swa-muted">SpiderWEB Edge Function is active. Website records, hosting, messages and AI configuration are being read from the live MyWorld Supabase project.</p><div class="swa-actions"><span class="swa-badge live">DATABASE CONNECTED</span><span class="swa-badge '+(d.ai_configured?"live":"warn")+'">'+(d.ai_configured?"GROQ KEY CONFIGURED":"GROQ KEY MISSING")+'</span></div></section><section class="swa-panel"><h3>Operations shortcuts</h3><p class="swa-muted">Open a dedicated section to review customer websites, hosting records, messages or AI provider status.</p><div class="swa-actions"><button class="swa-btn primary" data-shortcut="sites">Manage websites</button><button class="swa-btn" data-shortcut="hosting">Review hosting</button><button class="swa-btn" data-shortcut="inbox">Open customer inbox</button></div></section>';
        content.querySelectorAll("[data-shortcut]").forEach(b=>b.onclick=()=>showTab(b.dataset.shortcut));
      }catch(e){content.innerHTML='<section class="swa-panel"><h3>Connection needs attention</h3><p class="swa-muted">'+esc(e.message)+'</p><button class="swa-btn primary" id="swaRetry">Try again</button></section>';root(content,"#swaRetry").onclick=loadOverview}
    }
    async function loadSites(){
      content.innerHTML='<div class="swa-panel swa-muted">Loading website projects…</div>';
      try{
        const d=await request("admin-sites"),rows=d.sites||[];
        content.innerHTML='<section class="swa-panel"><div class="swa-topline"><div><h3>All generated websites</h3><p class="swa-muted">'+rows.length+' latest projects · newest first</p></div><button class="swa-btn" id="swaSitesRefresh">↻ Refresh</button></div><div class="swa-table-wrap" style="margin-top:12px"><table class="swa-table"><thead><tr><th>Website</th><th>Owner ID</th><th>Publication</th><th>Hosting</th><th>Visitor chats</th><th>Created</th></tr></thead><tbody>'+(rows.length?rows.map(x=>{
          const hs=(x.spiderweb_hosting_subscriptions||[]).filter(y=>y.status==="active"&&y.expires_at&&new Date(y.expires_at)>new Date()).sort((a,b)=>new Date(b.expires_at)-new Date(a.expires_at))[0];
          return '<tr><td><b>'+esc(x.name)+'</b><small style="display:block;color:var(--muted)">'+esc(x.slug)+'</small><a class="swa-link" href="'+esc(siteUrl(x.slug))+'" target="_blank" rel="noopener">Open site link ↗</a></td><td>'+esc(x.owner_id)+'</td><td><span class="swa-badge '+(x.status==="published"?"live":"warn")+'">'+esc(x.status)+'</span></td><td>'+ (hs?'<span class="swa-badge live">ACTIVE</span><small style="display:block">'+date(hs.expires_at)+'</small>':'<span class="swa-badge warn">INACTIVE</span>')+'</td><td>'+Number(x.conversation_count||0)+'</td><td>'+date(x.created_at)+'</td></tr>';
        }).join(""):'<tr><td colspan="6">No website projects have been created yet.</td></tr>')+'</tbody></table></div></section>';
        root(content,"#swaSitesRefresh").onclick=loadSites;
      }catch(e){content.innerHTML='<section class="swa-panel"><h3>Could not load websites</h3><p class="swa-muted">'+esc(e.message)+'</p><button class="swa-btn" id="swaRetry">Retry</button></section>';root(content,"#swaRetry").onclick=loadSites}
    }
    async function loadHosting(){
      content.innerHTML='<div class="swa-panel swa-muted">Loading hosting and payment records…</div>';
      try{
        const d=await request("admin-hosting"),rows=d.subscriptions||[];
        content.innerHTML='<section class="swa-panel"><div class="swa-topline"><div><h3>Hosting subscriptions</h3><p class="swa-muted">'+rows.length+' recent subscription records</p></div><button class="swa-btn" id="swaHostingRefresh">↻ Refresh</button></div><div class="swa-list" style="margin-top:12px">'+(rows.length?rows.map(x=>'<article class="swa-row"><div><b>'+esc(x.spiderweb_sites?.name||"Website")+' · '+Number(x.plan_months)+' months</b><small>'+esc(x.spiderweb_sites?.slug||"")+' · '+esc(x.payment_method)+' · '+esc(x.payment_reference||"No reference")+'<br>Created '+date(x.created_at)+' · Expires '+date(x.expires_at)+'</small></div><div style="text-align:right"><span class="swa-badge '+(x.status==="active"&&x.expires_at&&new Date(x.expires_at)>new Date()?"live":"warn")+'">'+esc(x.status)+'</span><b style="display:block;font-size:11px;margin-top:6px">'+money(x.amount_kobo)+'</b></div></article>').join(""):'<div class="swa-muted">No hosting subscriptions found.</div>')+'</div></section>';
        root(content,"#swaHostingRefresh").onclick=loadHosting;
      }catch(e){content.innerHTML='<section class="swa-panel"><h3>Could not load hosting</h3><p class="swa-muted">'+esc(e.message)+'</p><button class="swa-btn" id="swaRetry">Retry</button></section>';root(content,"#swaRetry").onclick=loadHosting}
    }
    async function loadInbox(){
      content.innerHTML='<div class="swa-panel swa-muted">Loading website conversations…</div>';
      try{
        const d=await request("admin-conversations");conversations=d.conversations||[];
        content.innerHTML='<section class="swa-panel"><div class="swa-topline"><div><h3>Website visitor inbox</h3><p class="swa-muted">'+conversations.length+' recent conversations across all SpiderWEB sites</p></div><button class="swa-btn" id="swaInboxRefresh">↻ Refresh</button></div><div class="swa-inbox" style="margin-top:12px"><div class="swa-convs">'+(conversations.length?conversations.map(c=>'<button class="swa-conv" data-conversation="'+esc(c.id)+'"><b>'+esc(c.visitor_name||"Website visitor")+'</b><small>'+esc(c.spiderweb_sites?.name||"Website")+' · '+date(c.last_message_at)+'</small></button>').join(""):'<div class="swa-muted" style="padding:12px">No visitor conversations yet.</div>')+'</div><div class="swa-chat"><div class="swa-chat-head" id="swaChatHead">Select a visitor conversation</div><div class="swa-chat-messages" id="swaChatMessages"><p class="swa-muted">Choose a conversation on the left to read and reply.</p></div><form class="swa-compose" id="swaCompose"><input name="message" maxlength="4000" placeholder="Write an administrator reply…" required><button class="swa-btn primary">Send</button></form></div></div><div class="swa-status" id="swaInboxStatus"></div></section>';
        root(content,"#swaInboxRefresh").onclick=loadInbox;
        content.querySelectorAll("[data-conversation]").forEach(b=>b.onclick=()=>openConversation(b.dataset.conversation,b));
        root(content,"#swaCompose").onsubmit=async e=>{
          e.preventDefault();const input=e.target.elements.message;if(!selectedConversation||!input.value.trim())return;
          const btn=e.target.querySelector("button");btn.disabled=true;
          try{await request("admin-reply",{conversation_id:selectedConversation,message:input.value.trim()});input.value="";await openConversation(selectedConversation,content.querySelector('[data-conversation="'+selectedConversation+'"]'))}
          catch(err){root(content,"#swaInboxStatus").textContent=err.message}finally{btn.disabled=false}
        };
      }catch(e){content.innerHTML='<section class="swa-panel"><h3>Could not load inbox</h3><p class="swa-muted">'+esc(e.message)+'</p><button class="swa-btn" id="swaRetry">Retry</button></section>';root(content,"#swaRetry").onclick=loadInbox}
    }
    async function openConversation(id,button){
      selectedConversation=id;content.querySelectorAll(".swa-conv").forEach(x=>x.classList.toggle("active",x===button));
      const messages=root(content,"#swaChatMessages");messages.innerHTML='<p class="swa-muted">Loading messages…</p>';
      try{
        const d=await request("admin-messages",{conversation_id:id}),c=d.conversation||{};
        root(content,"#swaChatHead").textContent=(c.visitor_name||"Visitor")+" · "+(c.spiderweb_sites?.name||"Website");
        messages.innerHTML=(d.messages||[]).map(m=>'<div class="swa-bubble '+(m.sender_role==="owner"?"owner":"")+'">'+esc(m.body)+'<small>'+esc(m.sender_role)+" · "+date(m.created_at)+'</small></div>').join("")||'<p class="swa-muted">No messages in this conversation yet.</p>';
        messages.scrollTop=messages.scrollHeight;
      }catch(e){messages.innerHTML='<p class="swa-muted">'+esc(e.message)+'</p>'}
    }
    async function loadAI(){
      content.innerHTML='<div class="swa-panel swa-muted">Checking Groq AI provider connection…</div>';
      try{
        const d=await request("admin-ai-status");
        content.innerHTML='<section class="swa-panel"><div class="swa-topline"><div><h3>SpiderWEB AI provider</h3><p class="swa-muted">Groq API connectivity check · credentials remain server-side</p></div><span class="swa-badge '+(d.reachable?"live":"warn")+'">'+(d.reachable?"REACHABLE":"NOT REACHABLE")+'</span></div><p class="swa-muted" style="margin-top:12px">'+esc(d.message||"")+'</p><div class="swa-grid"><article class="swa-stat"><small>Secret configured</small><strong style="font-size:18px">'+(d.configured?"Yes":"No")+'</strong></article><article class="swa-stat"><small>API reachable</small><strong style="font-size:18px">'+(d.reachable?"Yes":"No")+'</strong></article><article class="swa-stat"><small>HTTP status</small><strong style="font-size:18px">'+esc(d.status|| (d.reachable?"200":"—"))+'</strong></article></div><h3 style="margin:15px 0 8px">Available compatible models</h3><div class="swa-list">'+((d.models||[]).length?d.models.map(m=>'<div class="swa-row"><b>'+esc(m)+'</b><span class="swa-badge live">AVAILABLE</span></div>').join(""):'<div class="swa-muted">No compatible model IDs were returned.</div>')+'</div><div class="swa-actions" style="margin-top:12px"><button class="swa-btn primary" id="swaAIRefresh">Run connection test again</button></div></section>';
        root(content,"#swaAIRefresh").onclick=loadAI;
      }catch(e){content.innerHTML='<section class="swa-panel"><h3>AI health check failed</h3><p class="swa-muted">'+esc(e.message)+'</p><button class="swa-btn" id="swaRetry">Retry</button></section>';root(content,"#swaRetry").onclick=loadAI}
    }
    function loadSettings(){
      content.innerHTML='<section class="swa-panel"><h3>SpiderWEB service configuration</h3><p class="swa-muted">The live Edge Function is connected to the MyWorld Supabase project. AI credentials are stored as server-side function secrets and are never displayed in this workspace.</p><div class="swa-list"><div class="swa-row"><div><b>Supabase project</b><small>wjffjcaloydlkcuxychf · MyWorld · eu-west-1</small></div><span class="swa-badge live">ACTIVE</span></div><div class="swa-row"><div><b>Edge Function</b><small>/functions/v1/spiderweb</small></div><span class="swa-badge live">VERSION 18</span></div><div class="swa-row"><div><b>Administrator access</b><small>Verified inside the Edge Function against the authorised MyWorld administrator account.</small></div><span class="swa-badge live">PROTECTED</span></div><div class="swa-row"><div><b>Public website renderer</b><small>/site.html?slug=website-address</small></div><span class="swa-badge live">CONNECTED</span></div></div><p class="swa-muted" style="margin-top:12px">This room is intentionally operational and read-focused for website and hosting records. Customer projects and payment history are not deleted or rewritten by these controls.</p></section>';
    }
    async function showTab(tab){
      currentTab=tab;target.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
      if(tab==="overview")return loadOverview();if(tab==="sites")return loadSites();if(tab==="hosting")return loadHosting();if(tab==="inbox")return loadInbox();if(tab==="ai")return loadAI();loadSettings();
    }
    root(target,"#swaNav").onclick=e=>{const b=e.target.closest("[data-tab]");if(b)showTab(b.dataset.tab)};
    root(target,"#swaRefresh").onclick=()=>showTab(currentTab);
    showTab("overview");
  };
})();