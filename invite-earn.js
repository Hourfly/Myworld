(() => {
'use strict';
const SUPABASE_URL='https://wjffjcaloydlkcuxychf.supabase.co';
const SUPABASE_KEY='sb_publishable_sFkmhaGDNPfyyMMs5tiagQ_RBCZAOUB';
const CONTRACT_VERSION='2026-12-14-v1';
const $=id=>document.getElementById(id);
const money=n=>'$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const client=window.supabase?.createClient?window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY):null;
let user=null,affiliate=null,referralUrl='';
const setStatus=(id,msg)=>{if($(id))$(id).textContent=msg};
const syncTheme=()=>{let t='dark';try{t=localStorage.getItem('myworld-theme')||'dark'}catch(_){}document.documentElement.dataset.theme=t==='light'?'light':'dark';const m=document.querySelector('meta[name="theme-color"]');if(m)m.content=t==='light'?'#f3f6fb':'#0a1020'};
syncTheme();window.addEventListener('storage',e=>{if(e.key==='myworld-theme')syncTheme()});window.addEventListener('myworld:themechange',syncTheme);
const room=name=>{document.querySelectorAll('[data-room-panel]').forEach(x=>x.classList.toggle('active',x.dataset.roomPanel===name));document.querySelectorAll('[data-room]').forEach(x=>x.classList.toggle('active',x.dataset.room===name));history.replaceState(null,'',location.pathname+'#'+name);window.scrollTo({top:0,behavior:'smooth'});};
document.querySelectorAll('[data-room]').forEach(b=>b.addEventListener('click',()=>room(b.dataset.room)));
document.querySelectorAll('[data-open-room]').forEach(b=>b.addEventListener('click',()=>room(b.dataset.openRoom)));
const call=async(action,payload={})=>{
 if(!client)throw new Error('The secure MyWorld service could not initialize.');
 const {data:{session}}=await client.auth.getSession();
 if(!session?.access_token)throw new Error('Please sign in to MyWorld first, then reopen I/N.');
 const res=await fetch(SUPABASE_URL+'/functions/v1/in-earnings',{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+session.access_token},body:JSON.stringify({action,...payload})});
 const body=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(body.error||'I/N request failed ('+res.status+').');
 return body;
};
const read=async()=>{
 if(!client)return;
 const {data:{session}}=await client.auth.getSession();
 if(!session?.user){$('memberStatus').textContent='Sign in required';setStatus('dailyCampaigns','Sign in to view eligible campaigns.');return}
 user=session.user;
 const {data:a,error}=await client.from('in_affiliates').select('*').eq('user_id',user.id).maybeSingle();
 if(error)throw error;affiliate=a;
 if(affiliate){$('memberStatus').textContent='Active affiliate';$('contractState').textContent='Accepted '+new Date(affiliate.contract_accepted_at).toLocaleDateString()+' · no fixed expiry';$('acceptContractButton').disabled=true;$('acceptContractButton').textContent='Agreement accepted';}
 const [ledger,inventory,refs,milestones,campaigns,sessions,withdrawals]=await Promise.all([
  client.from('in_earning_ledger').select('amount_usd,status,description,created_at,source_type').eq('user_id',user.id).order('created_at',{ascending:false}).limit(30),
  client.from('in_mining_inventory').select('*').eq('user_id',user.id).maybeSingle(),
  client.from('in_referrals').select('status').eq('affiliate_user_id',user.id),
  client.from('in_referral_milestones').select('*').eq('active',true).order('referral_target'),
  client.from('in_reward_campaigns').select('*').eq('active',true).order('created_at',{ascending:false}),
  client.from('in_mining_sessions').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(10),
  client.from('in_withdrawal_requests').select('*').eq('user_id',user.id).order('created_at',{ascending:false}).limit(10)
 ]);
 [ledger,inventory,refs,milestones,campaigns,sessions,withdrawals].forEach(x=>{if(x.error)throw x.error});
 const rows=ledger.data||[],cleared=rows.filter(x=>x.status==='cleared').reduce((s,x)=>s+Number(x.amount_usd),0),pending=rows.filter(x=>x.status==='pending').reduce((s,x)=>s+Number(x.amount_usd),0);
 $('clearedBalance').textContent=money(cleared);$('pendingBalance').textContent=money(pending);
 $('goldBalance').textContent=Number(inventory.data?.gold_units||0).toLocaleString()+' G';$('diamondBalance').textContent=Number(inventory.data?.diamond_units||0).toLocaleString()+' ◆';
 const qualified=(refs.data||[]).filter(x=>x.status==='qualified').length;$('referralCount').textContent=qualified+' qualified';
 $('milestoneList').innerHTML=(milestones.data||[]).map(m=>'<div class="list-item"><div><strong>'+Number(m.referral_target).toLocaleString()+' qualified referrals</strong><small>Cumulative reward '+money(m.cumulative_reward_usd)+'</small></div><span class="pill">'+(qualified>=m.referral_target?'Achieved':Math.max(0,m.referral_target-qualified)+' to go')+'</span></div>').join('')||'<div class="list-item"><strong>No milestones configured.</strong></div>';
 $('dailyCampaigns').innerHTML=(campaigns.data||[]).filter(c=>c.campaign_type==='daily'&&(!c.starts_at||new Date(c.starts_at)<=new Date())&&(!c.ends_at||new Date(c.ends_at)>new Date())&&Number(c.reward_usd)>0&&Number(c.spent_usd)+Number(c.reward_usd)<=Number(c.budget_usd)).map(c=>'<div class="list-item"><div><strong>'+esc(c.title)+'</strong><small>'+esc(c.description)+' · '+money(c.reward_usd)+'</small></div><button class="btn" data-claim-campaign="'+c.id+'">Claim</button></div>').join('')||'<div class="list-item"><strong>No active daily campaign.</strong><small>Check again when MyWorld publishes a funded campaign.</small></div>';
 $('miningSessions').innerHTML=(sessions.data||[]).map(s=>'<div class="list-item"><div><strong>'+esc(s.asset.toUpperCase())+' session</strong><small>'+esc(s.status)+' · ends '+new Date(s.ends_at).toLocaleString()+'</small></div>'+(s.status==='active'&&new Date(s.ends_at).getTime()<=Date.now()?'<button class="btn" data-collect-session="'+s.id+'">Collect</button>':'<span class="pill">'+(s.status==='active'?'In progress':Number(s.units_awarded||0)+' units')+'</span>')+'</div>').join('')||'<div class="list-item"><strong>No mining sessions yet.</strong></div>';
 $('dailyCampaigns').querySelectorAll('[data-claim-campaign]').forEach(b=>b.addEventListener('click',async()=>{b.disabled=true;try{await call('claim_daily',{campaign_id:b.dataset.claimCampaign});setStatus('contractStatus','Daily reward claimed successfully.');await read()}catch(e){setStatus('contractStatus',e.message);b.disabled=false}}));
 $('miningSessions').querySelectorAll('[data-collect-session]').forEach(b=>b.addEventListener('click',async()=>{b.disabled=true;try{const r=await call('collect_mining',{session_id:b.dataset.collectSession});setStatus('contractStatus','Collected '+r.units_awarded+' '+r.asset+' units.');await read()}catch(e){setStatus('contractStatus',e.message);b.disabled=false}}));
 const myTaskSubmissions=await client.from('in_task_submissions').select('id,status,created_at,task_id').eq('user_id',user.id).order('created_at',{ascending:false}).limit(20);
 if(myTaskSubmissions.error)throw myTaskSubmissions.error;
 $('myTaskSubmissions').innerHTML=(myTaskSubmissions.data||[]).map(s=>'<div class="list-item"><div><strong>Survey / task submission</strong><small>'+new Date(s.created_at).toLocaleString()+'</small></div><span class="pill">'+esc(s.status)+'</span></div>').join('')||'<div class="list-item"><strong>No submissions yet.</strong><small>Your completed surveys will appear here.</small></div>';
 const taskResult=await client.from('in_tasks').select('id,title,description,task_type,reward_usd,budget_usd,completion_url,starts_at,ends_at,created_at,questions').eq('active',true).or('starts_at.is.null,starts_at.lte.'+new Date().toISOString()).or('ends_at.is.null,ends_at.gt.'+new Date().toISOString()).order('created_at',{ascending:false});
 if(taskResult.error)throw taskResult.error;
 const availableTasks=(taskResult.data||[]).filter(t=>t.task_type!=='survey'||(Number(t.reward_usd)>=10&&Number(t.budget_usd)>=Number(t.reward_usd)));
 $('taskList').innerHTML=availableTasks.map(t=>'<div class="survey-card"><h4>'+esc(t.title)+'</h4><p>'+esc(t.description)+'</p><div class="survey-meta"><span class="pill">'+esc(t.task_type)+'</span><span class="pill">Reward '+money(t.reward_usd)+'</span><span class="pill">Review required</span></div><button class="btn" data-open-task="'+t.id+'">'+(t.task_type==='survey'?'Take survey':'Open task')+'</button></div>').join('')||'<div class="list-item"><strong>No active surveys or tasks right now.</strong><small>New opportunities will appear when MyWorld publishes them.</small></div>';
 $('surveyWorkspace').innerHTML='';
 $('taskList').querySelectorAll('[data-open-task]').forEach(btn=>btn.addEventListener('click',()=>{
 const task=availableTasks.find(t=>t.id===btn.dataset.openTask);if(!task)return;
 const questions=Array.isArray(task.questions)?task.questions:[];
 $('surveyWorkspace').innerHTML='<div class="panel"><div class="row between"><h3>'+esc(task.title)+'</h3><span class="pill">'+money(task.reward_usd)+'</span></div><p class="muted">'+esc(task.description)+'</p><form id="surveySubmitForm">'+(questions.length?questions.map((q,i)=>'<div class="survey-question"><label for="surveyAnswer'+i+'">'+esc(typeof q==='string'?q:q.question||'Question '+(i+1))+'</label><textarea id="surveyAnswer'+i+'" name="q'+i+'" required maxlength="3000" placeholder="Your answer"></textarea></div>').join(''):'<div class="survey-question"><label for="surveyGeneralAnswer">Your response / completion details</label><textarea id="surveyGeneralAnswer" name="response" required maxlength="3000" placeholder="Enter your answers"></textarea></div>')+'<button class="btn" type="submit">Submit for review</button><p class="status" id="surveySubmitStatus" role="status"></p></form></div>';
 $('surveySubmitForm').addEventListener('submit',async ev=>{ev.preventDefault();const submit=ev.currentTarget.querySelector('button[type=submit]');submit.disabled=true;const answers={};new FormData(ev.currentTarget).forEach((v,k)=>answers[k]=String(v));try{await call('submit_task',{task_id:task.id,answers});$('surveySubmitStatus').textContent='Submitted. Your response is pending review; rewards are not credited until approved.';ev.currentTarget.reset()}catch(err){$('surveySubmitStatus').textContent=err.message}finally{submit.disabled=false}});
 $('surveyWorkspace').scrollIntoView({behavior:'smooth',block:'start'});
 }));
 $('ledgerList').innerHTML=rows.map(x=>'<div class="list-item"><div><strong>'+esc(x.description||x.source_type)+'</strong><small>'+new Date(x.created_at).toLocaleString()+' · '+esc(x.status)+'</small></div><strong>'+money(x.amount_usd)+'</strong></div>').join('')||'<div class="list-item"><strong>No earnings recorded yet.</strong></div>';
 $('withdrawalList').innerHTML=(withdrawals.data||[]).map(x=>'<div class="list-item"><div><strong>'+money(x.amount_usd)+' · '+esc(x.status)+'</strong><small>'+new Date(x.created_at).toLocaleString()+' · '+esc(x.quoted_currency)+'</small></div><span class="pill">Request</span></div>').join('')||'<div class="list-item"><strong>No withdrawal requests.</strong></div>';
 if(affiliate){referralUrl=location.origin+'/?ref='+encodeURIComponent(affiliate.referral_code);$('referralLink').value=referralUrl;if($('qrCode')&&window.QRCode){$('qrCode').innerHTML='';new QRCode($('qrCode'),{text:referralUrl,width:132,height:132});}}
 try{
  const aw=await call('admin_workspace');
  if(aw.is_admin){
   $('inAdminNav').hidden=false;
   $('inAdminPending').innerHTML=(aw.pending||[]).map(s=>'<div class="list-item"><div><strong>Submission '+esc(s.id.slice(0,8))+'</strong><small>User '+esc(s.user_id.slice(0,8))+' · '+new Date(s.created_at).toLocaleString()+'</small><p>'+esc(JSON.stringify(s.evidence?.answers||{}))+'</p></div><div><button class="btn" data-review="approve" data-id="'+s.id+'">Approve</button> <button class="btn ghost" data-review="reject" data-id="'+s.id+'">Reject</button></div></div>').join('')||'<div class="list-item"><strong>No pending submissions.</strong></div>';
   $('inAdminCampaigns').innerHTML=[...(aw.campaigns||[]).map(x=>'<div class="list-item"><div><strong>'+esc(x.title)+'</strong><small>'+esc(x.campaign_type)+' · '+money(x.spent_usd)+' spent of '+money(x.budget_usd)+' · '+(x.active?'Active':'Inactive')+'</small></div></div>'),...(aw.tasks||[]).map(x=>'<div class="list-item"><div><strong>'+esc(x.title)+'</strong><small>'+esc(x.task_type)+' · '+money(x.spent_usd)+' spent of '+money(x.budget_usd)+' · '+money(x.reward_usd)+' reward · '+(x.active?'Active':'Inactive')+'</small></div></div>')].join('')||'<div class="list-item">No campaigns or tasks yet.</div>';
   $('inAdminBudgets').innerHTML=(aw.budgets||[]).map(x=>'<div class="list-item"><div><strong>'+esc(x.budget_name)+'</strong><small>'+money(x.committed_usd)+' committed / '+money(x.allocated_usd)+' allocated · '+(x.active?'Active':'Inactive')+'</small></div></div>').join('')||'<div class="list-item">No budget buckets.</div>';
   $('inAdminPending').querySelectorAll('[data-review]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await call('admin_review_submission',{submission_id:b.dataset.id,approve:b.dataset.review==='approve'});setStatus('inAdminStatus','Submission '+b.dataset.review+'d.');await read()}catch(e){setStatus('inAdminStatus',e.message);b.disabled=false}});
   $('inAdminActivateCampaign').onclick=async()=>{try{if(!$('inAdminFundingConfirmed').checked)throw new Error('Confirm the campaign reserve is genuinely available.');const budget=Number($('inAdminCampaignBudget').value),reward=Number($('inAdminCampaignReward').value);if(!budget||budget<reward)throw new Error('Campaign budget must cover at least one reward.');await call('admin_create_reward_campaign',{campaign_type:$('inAdminCampaignType').value,title:$('inAdminCampaignTitle').value,description:$('inAdminCampaignDescription').value,reward_usd:reward,budget_usd:budget,duration_hours:Number($('inAdminCampaignDuration').value),funding_reference:$('inAdminFundingReference').value,confirmation:$('inAdminFundingConfirmation').value,funding_confirmed:true});setStatus('inAdminCampaignStatus','Funded campaign activated.');await read()}catch(e){setStatus('inAdminCampaignStatus',e.message)}};
   $('inAdminPublish').onclick=async()=>{const questions=$('inAdminQuestions').value.split(/\\r?\\n/).map(x=>x.trim()).filter(Boolean);try{const reward=Number($('inAdminReward').value),budget=Number($('inAdminBudget').value);if(reward<10)throw new Error('Survey reward must be at least $10.');if(budget<reward)throw new Error('Task budget must cover at least one response.');if(!$('inAdminSurveyFundingConfirmed').checked)throw new Error('Confirm the survey reserve is genuinely available.');await call('admin_create_task',{title:$('inAdminTitle').value,description:$('inAdminDescription').value,task_type:'survey',reward_usd:reward,budget_usd:budget,questions,funding_confirmed:true,funding_reference:$('inAdminSurveyFundingReference').value,confirmation:$('inAdminSurveyFundingConfirmation').value});setStatus('inAdminStatus','Survey published with a recorded reserve confirmation.');await read()}catch(e){setStatus('inAdminStatus',e.message)}};
  }
 }catch(e){if(!String(e.message||'').includes('Admin access required')){console.warn('I/N admin workspace unavailable',e.message)}}
};
$('joinProgram').addEventListener('click',()=>room('contract'));
$('acceptContractButton').addEventListener('click',async()=>{if(!$('acceptContract').checked){setStatus('contractStatus','Please tick the agreement box first.');return}try{const r=await call('join',{contract_version:CONTRACT_VERSION,contract_accepted:true});affiliate=r.affiliate;setStatus('contractStatus','Agreement accepted successfully.');await read()}catch(e){setStatus('contractStatus',e.message)}});
$('copyReferral').addEventListener('click',async()=>{if(!referralUrl)return setStatus('contractStatus','Join the programme first.');try{await navigator.clipboard.writeText(referralUrl);setStatus('contractStatus','Referral link copied.')}catch(e){$('referralLink').select();setStatus('contractStatus','Select and copy your referral link.')}});
$('shareReferral').addEventListener('click',async()=>{if(!referralUrl)return setStatus('contractStatus','Join the programme first.');const data={title:'Join me on MyWorld',text:'Explore MyWorld and its member services:',url:referralUrl};if(navigator.share){try{await navigator.share(data)}catch(_){}}else{await navigator.clipboard.writeText(referralUrl);setStatus('contractStatus','Referral link copied.')}});
$('shareSite').addEventListener('click',async()=>{const url=location.origin+'/?ref='+(affiliate?.referral_code||'');if(navigator.share){try{await navigator.share({title:'MyWorld',text:'Explore MyWorld with me.',url})}catch(_){}}else{try{await navigator.clipboard.writeText(url);alert('MyWorld link copied.')}catch(_){}}});
$('googleDiscover').href='https://www.google.com/search?q='+encodeURIComponent('MyWorld digital platform '+location.origin);
document.querySelectorAll('[data-mine]').forEach(b=>b.addEventListener('click',async()=>{try{await call('start_mining',{asset:b.dataset.mine});setStatus('contractStatus','Mining session started.');await read()}catch(e){setStatus('contractStatus',e.message)}}));
$('requestWithdrawal').addEventListener('click',async()=>{try{const amount=Number($('withdrawAmount').value);if(amount<200)throw new Error('The minimum withdrawal is $200.');const method=$('payoutMethod').value,currency=$('payoutCurrency').value;const destination={label:$('payoutLabel').value,address:$('payoutDestination').value};if(!destination.label||!destination.address)throw new Error('Enter a payout label and destination.');const r=await call('request_withdrawal',{amount_usd:amount,method,currency,destination});setStatus('withdrawStatus',r.message||'Withdrawal request submitted for review.');await read()}catch(e){setStatus('withdrawStatus',e.message)}});
(async()=>{try{await read();const ref=new URLSearchParams(location.search).get('ref');if(ref)localStorage.setItem('mw_pending_referral_code',ref);if(user&&localStorage.getItem('mw_pending_referral_code')){try{await call('attribute_referral',{referral_code:localStorage.getItem('mw_pending_referral_code')});localStorage.removeItem('mw_pending_referral_code')}catch(_){}}}catch(e){setStatus('contractStatus',e.message);setStatus('dailyCampaigns','Sign in to MyWorld to view your I/N account.')}})();
})();
