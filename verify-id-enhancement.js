(function(){
'use strict';
if(window.__verifyIdWorkspaceV2)return;window.__verifyIdWorkspaceV2=true;
const root=document.getElementById('view-verify-id');if(!root)return;
const shell=root.querySelector('.vid-shell');if(!shell)return;
const style=document.createElement('style');
style.textContent=`
#view-verify-id .vid-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin:0 0 4px}
#view-verify-id .vid-tab{display:flex;align-items:center;justify-content:center;gap:6px;min-height:42px;padding:8px 5px;border:1px solid var(--line);border-radius:11px;background:var(--card);color:var(--muted);font-size:11px;font-weight:800}
#view-verify-id .vid-tab svg{width:17px;height:17px;flex:none}
#view-verify-id .vid-tab.active{color:var(--text);border-color:#6889df;background:color-mix(in srgb,var(--card) 86%,#6889df 14%)}
#view-verify-id .vid-pane[hidden]{display:none!important}
#view-verify-id .vid-report-open{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;margin-top:12px;padding:12px;border:0;border-radius:12px;background:linear-gradient(100deg,#526fe0,#258f9b);color:#fff;font-weight:850}
#vidResultDialog{position:fixed;inset:0;z-index:2147483000;display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:16px;background:#050a16d9}
#vidResultDialog.open{display:flex}
#vidResultDialog .vid-report{width:min(760px,100%);margin:auto;padding:24px;border:1px solid #d9e1ee;border-radius:20px;background:#fff;color:#172033;box-shadow:0 24px 80px #0008;font-family:Inter,Arial,sans-serif}
#vidResultDialog .vid-report-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;border-bottom:1px solid #e1e7f0;padding-bottom:16px}
#vidResultDialog h2{margin:0;font-size:23px;letter-spacing:-.6px}
#vidResultDialog p{line-height:1.55}
#vidResultDialog .vid-report-kicker{font-size:10px;font-weight:900;letter-spacing:1.6px;color:#526fe0}
#vidResultDialog .vid-report-status{display:inline-flex;align-items:center;gap:7px;margin:16px 0;padding:9px 12px;border-radius:30px;background:#eaf7f0;color:#14734a;font-size:11px;font-weight:900}
#vidResultDialog .vid-report-status.pending{background:#fff5df;color:#91600b}
#vidResultDialog .vid-report-status.declined{background:#fff0f0;color:#a32d35}
#vidResultDialog .vid-report-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:14px 0}
#vidResultDialog .vid-report-field{padding:12px;border:1px solid #e1e7f0;border-radius:11px;min-width:0}
#vidResultDialog .vid-report-field small{display:block;margin-bottom:5px;color:#65718a;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.6px}
#vidResultDialog .vid-report-field strong{display:block;overflow-wrap:anywhere;font-size:13px}
#vidResultDialog .vid-report-checks{display:grid;gap:9px;padding:14px;border:1px solid #e1e7f0;border-radius:12px}
#vidResultDialog .vid-report-check{display:flex;align-items:flex-start;gap:9px;font-size:12px;line-height:1.45}
#vidResultDialog .vid-report-check svg{width:17px;height:17px;flex:none;color:#17845c}
#vidResultDialog .vid-report-note{margin-top:14px;padding:12px;border-radius:11px;background:#f2f5fa;color:#536078;font-size:11px;line-height:1.5}
#vidResultDialog .vid-report-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:17px}
#vidResultDialog .vid-report-actions button{flex:1 1 145px;min-height:42px;border:0;border-radius:10px;background:#253b78;color:#fff;font-weight:800}
#vidResultDialog .vid-report-actions button.secondary{border:1px solid #d5ddec;background:#fff;color:#25324a}
#vidResultDialog .vid-report-close{border:1px solid #d5ddec;border-radius:10px;background:#fff;color:#25324a;padding:8px 12px}
#view-verify-id .vid-document-types{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
#view-verify-id .vid-document-type{padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--page);font-size:12px}
#view-verify-id .vid-document-type strong{display:block;margin-bottom:4px}
@media(max-width:480px){#view-verify-id .vid-tab{font-size:9px;gap:3px;flex-direction:column;min-height:54px}#vidResultDialog{padding:8px}#vidResultDialog .vid-report{padding:16px}#vidResultDialog .vid-report-grid{grid-template-columns:1fr}}
@media print{body>*{visibility:hidden!important}#vidResultDialog,#vidResultDialog *{visibility:visible!important}#vidResultDialog{position:absolute;inset:0;display:block!important;padding:0;background:#fff}#vidResultDialog .vid-report{width:100%;border:0;box-shadow:none}#vidResultDialog .vid-report-actions,#vidResultDialog .vid-report-close{display:none!important}}
`;
document.head.appendChild(style);
const icons={
 overview:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/></svg>',
 submit:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4m-4 4 4-4 4 4"/><path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>',
 applications:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h8l4 4v14H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
 card:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><circle cx="8" cy="10" r="2"/><path d="M5 16c.5-1.7 1.5-2.5 3-2.5s2.5.8 3 2.5m3-6h4m-4 4h4"/></svg>'
};
const panels=[...shell.children].filter(n=>n.classList.contains('vid-hero')||n.classList.contains('vid-card'));
const hero=panels[0],examples=panels[1],form=shell.querySelector('#verifyIdForm'),statusCard=shell.querySelector('#vidCurrentStatus')?.closest('.vid-card');
if(!hero||!form||!statusCard)return;
hero.querySelector('.eyebrow').textContent='IDENTITY & DOCUMENT SECURITY';
hero.querySelector('p:last-child').textContent='Submit your own identity document for a private review. Your information is accessible only to you and authorised reviewers.';
hero.querySelector('h1').textContent='Verify ID';
if(examples){const types=document.createElement('div');types.className='vid-document-types';types.innerHTML='<div class="vid-document-type"><strong>National identity card</strong>National ID / identity number card</div><div class="vid-document-type"><strong>International passport</strong>Passport photo and details page</div><div class="vid-document-type"><strong>Driver licence</strong>Current driving licence</div><div class="vid-document-type"><strong>Voter card</strong>Voter identification document</div><div class="vid-document-type"><strong>Residence permit</strong>Residence / immigration card</div><div class="vid-document-type"><strong>Other supported ID</strong>Subject to reviewer acceptance</div>';const old=examples.querySelector('.vid-grid');if(old)old.replaceWith(types);const h=examples.querySelector('h2');if(h)h.textContent='Supported document categories';}
const tabs=document.createElement('nav');tabs.className='vid-tabs';tabs.setAttribute('aria-label','Verify ID sections');
const tabDefs=[['overview','Overview',icons.overview],['submit','Submit documents',icons.submit],['applications','My applications',icons.applications],['card','Card information',icons.card]];
tabDefs.forEach(([id,label,icon],i)=>{const b=document.createElement('button');b.type='button';b.className='vid-tab'+(i===0?' active':'');b.dataset.vidTab=id;b.innerHTML=icon+'<span>'+label+'</span>';tabs.appendChild(b)});
shell.insertBefore(tabs,hero);
function wrapPane(node,id){const pane=document.createElement('div');pane.className='vid-pane';pane.dataset.vidPane=id;node.parentNode.insertBefore(pane,node);pane.appendChild(node);return pane}
const overview=wrapPane(hero,'overview');if(examples)overview.appendChild(examples);
const submit=wrapPane(form,'submit');
const applications=wrapPane(statusCard,'applications');
const cardPane=document.createElement('section');cardPane.className='vid-pane vid-card';cardPane.dataset.vidPane='card';cardPane.hidden=true;cardPane.innerHTML='<h2>Card information & validity</h2><p class="muted">Choose the document category that matches the card you submitted. The result displays the document name and the expiry date you provided. Issuer authenticity is confirmed only when an authorised issuer check has actually been completed.</p><div class="vid-document-types"><div class="vid-document-type"><strong>National ID</strong>Identity document category</div><div class="vid-document-type"><strong>International passport</strong>Passport details and expiry</div><div class="vid-document-type"><strong>Driver licence</strong>Licence class and expiry</div><div class="vid-document-type"><strong>Voter card</strong>Voter identification details</div><div class="vid-document-type"><strong>Residence permit</strong>Residency document validity</div><div class="vid-document-type"><strong>Other</strong>Other supported identity document</div></div><p class="muted" style="margin-top:12px">Only genuine document details should be submitted. Do not upload a card belonging to another person.</p>';
shell.appendChild(cardPane);
function activate(id){tabs.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.vidTab===id));shell.querySelectorAll('[data-vid-pane]').forEach(p=>p.hidden=p.dataset.vidPane!==id);if(id==='applications')window.__vidEnhanceResult?.();}
tabs.addEventListener('click',e=>{const b=e.target.closest('[data-vid-tab]');if(b)activate(b.dataset.vidTab)});
activate('overview');
const dialog=document.createElement('div');dialog.id='vidResultDialog';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Identity document review result');document.body.appendChild(dialog);
let latestRow=null;
const esc=s=>String(s??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tick='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 12 4 4L19 6"/></svg>';
function reportHTML(r){const approved=r.status==='approved',declined=r.status==='declined',status=approved?'DOCUMENT REVIEW APPROVED':declined?'DOCUMENT REVIEW NOT APPROVED':'REVIEW IN PROGRESS';const date=r.created_at?new Date(r.created_at).toLocaleDateString():'—';const valid=r.expiry_date?new Date(r.expiry_date+'T00:00:00').toLocaleDateString():'Not supplied';const ref=r.submission_reference||r.id||'Pending';const checks=approved?['Applicant details recorded for this submission.','Submitted document image reviewed by an authorised reviewer.','Review decision and reference recorded.']:declined?['Applicant details recorded for this submission.','Reviewer recorded a decision and any available explanation.']:['Applicant details received.','Document image stored in the private review queue.','Awaiting an authorised reviewer decision.'];return '<div class="vid-report"><div class="vid-report-head"><div><div class="vid-report-kicker">IDENTITY & DOCUMENT SECURITY REVIEW</div><h2>Verification result</h2><p style="margin:6px 0 0;color:#65718a;font-size:11px">Private document review record</p></div><button class="vid-report-close" data-vid-close type="button">Close</button></div><div class="vid-report-status '+(declined?'declined':approved?'':'pending')+'">'+(approved?tick:'')+status+'</div><div class="vid-report-grid"><div class="vid-report-field"><small>Full name</small><strong>'+esc(r.full_name)+'</strong></div><div class="vid-report-field"><small>Document type</small><strong>'+esc(r.document_type)+'</strong></div><div class="vid-report-field"><small>Document expiry</small><strong>'+esc(valid)+'</strong></div><div class="vid-report-field"><small>Review date / submitted</small><strong>'+esc(date)+'</strong></div><div class="vid-report-field"><small>Reference number</small><strong>'+esc(ref)+'</strong></div><div class="vid-report-field"><small>Applicant age</small><strong>'+esc(r.age)+'</strong></div></div><h3 style="font-size:14px;margin:18px 0 9px">Review checkpoints</h3><div class="vid-report-checks">'+checks.map(x=>'<div class="vid-report-check">'+tick+'<span>'+esc(x)+'</span></div>').join('')+'</div>'+(r.review_note?'<div class="vid-report-note"><strong>Reviewer note:</strong> '+esc(r.review_note)+'</div>':'')+'<div class="vid-report-note">This report records the document review status shown above. It is not a government security clearance or proof of issuer database authentication unless a separate authorised issuer check is explicitly documented. A paid service or priority payment does not itself establish identity or document authenticity.</div><div class="vid-report-actions"><button type="button" data-vid-png>Save as image</button><button type="button" data-vid-pdf>Download / print PDF</button><button type="button" class="secondary" data-vid-screen>Full-screen view</button></div></div>'}
function openReport(){if(!latestRow)return;dialog.innerHTML=reportHTML(latestRow);dialog.classList.add('open')}
function enhance(){const status=shell.querySelector('#vidCurrentStatus');if(!status||!latestRow)return;let b=status.querySelector('[data-vid-open-result]');if(!b){b=document.createElement('button');b.type='button';b.className='vid-report-open';b.dataset.vidOpenResult='1';b.innerHTML='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/></svg> Open full verification result';status.appendChild(b);b.addEventListener('click',openReport)}} 
window.__vidEnhanceResult=enhance;
const originalFetch=window.fetch.bind(window);
window.fetch=function(input,init){const url=typeof input==='string'?input:input?.url||'';const p=originalFetch(input,init);if(url.includes('/rest/v1/verify_id_submissions?'))p.then(async response=>{try{const data=await response.clone().json();if(Array.isArray(data)&&data[0]){latestRow=data[0];enhance();}}catch(_){}}).catch(()=>{});return p};
shell.addEventListener('click',e=>{if(e.target.closest('[data-vid-open-result]'))openReport()});
dialog.addEventListener('click',async e=>{if(e.target===dialog||e.target.closest('[data-vid-close]')){dialog.classList.remove('open');return}if(e.target.closest('[data-vid-screen]')){dialog.querySelector('.vid-report').requestFullscreen?.().catch(()=>{});return}if(e.target.closest('[data-vid-pdf]')){window.print();return}if(e.target.closest('[data-vid-png]')){const r=latestRow;if(!r)return;const lines=[['IDENTITY & DOCUMENT SECURITY REVIEW',''],['Verification result',r.status==='approved'?'DOCUMENT REVIEW APPROVED':r.status==='declined'?'DOCUMENT REVIEW NOT APPROVED':'REVIEW IN PROGRESS'],['Full name',r.full_name],['Document type',r.document_type],['Expiry date',r.expiry_date],['Submitted',r.created_at?new Date(r.created_at).toLocaleDateString():'—'],['Reference',r.submission_reference||r.id],['Age',r.age],['Reviewer note',r.review_note||'—'],['Notice','This report reflects the recorded review status only. It is not government security clearance or issuer authentication unless separately documented.']];const c=document.createElement('canvas'),ctx=c.getContext('2d');c.width=1400;c.height=1000;ctx.fillStyle='#ffffff';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#526fe0';ctx.fillRect(70,70,1260,8);let y=140;ctx.fillStyle='#172033';ctx.font='bold 38px Arial';ctx.fillText(lines[0][0],80,y);y+=75;lines.slice(1).forEach(([k,v])=>{ctx.fillStyle='#65718a';ctx.font='bold 20px Arial';ctx.fillText(String(k).toUpperCase(),85,y);ctx.fillStyle='#172033';ctx.font='26px Arial';const value=String(v??'—');const words=value.split(' ');let line='';for(const w of words){const test=line?line+' '+w:w;if(ctx.measureText(test).width>1150){ctx.fillText(line,85,y+34);y+=34;line=w}else line=test}ctx.fillText(line,85,y+34);y+=86});ctx.fillStyle='#65718a';ctx.font='16px Arial';ctx.fillText('Private document review record',85,950);const a=document.createElement('a');a.download='identity-verification-result.png';a.href=c.toDataURL('image/png');a.click();}});
const statusObserver=new MutationObserver(()=>enhance());const st=shell.querySelector('#vidCurrentStatus');if(st)statusObserver.observe(st,{childList:true,subtree:true});
document.addEventListener('keydown',e=>{if(e.key==='Escape')dialog.classList.remove('open')});
const observer=new MutationObserver(()=>{if(root.classList.contains('active'))enhance()});observer.observe(root,{attributes:true,attributeFilter:['class']});
})();