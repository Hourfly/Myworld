/* MyWorld homepage additions: categorized Coming Soon cards and I/N entry.
 * Additive only: leaves all existing rooms and services in place.
 */
(function () {
  'use strict';
  const pendingReferral = new URLSearchParams(location.search).get('ref');
  if (pendingReferral && /^[A-Za-z0-9_-]{4,32}$/.test(pendingReferral)) {
    try { localStorage.setItem('mw_pending_referral_code', pendingReferral); } catch (_) {}
  }
  const grid = document.getElementById('roomGrid');
  if (!grid || document.getElementById('mw-coming-soon-categories')) return;
  const invite = document.createElement('a');
  invite.className = 'room searchable';
  invite.href = '/invite-earn.html';
  invite.dataset.search = 'invite earn affiliate referral rewards gold diamond mining daily tasks withdraw';
  invite.innerHTML = '<span class="room-icon" style="color:#e8bd68;background:rgba(232,189,104,.13)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 8v6m-3-3h6"/></svg></span><h3>I/N · Invite & Earn</h3><p>Affiliate rewards, daily campaigns & mining</p><span class="status-tag">OPEN ROOM</span>';
  grid.insertBefore(invite, grid.firstChild);
  const count = document.getElementById('roomCount');
  if (count) count.textContent = grid.querySelectorAll('.searchable').length + ' experiences';
  const icon = (paths) => '<span class="room-icon ' + paths[0] + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[1] + '</svg></span>';
  const groups = [
    {title:'Business & Communication',label:'Business',cards:[
      ['Company Support Mail','Permanent company mailboxes and temporary disposable aliases.','company support mail email inbox aliases temporary disposable mailbox admin support','teal','<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/>'],
      ['Email Generator','Email address generation and alias tools.','email generator address alias mail','purple','<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/><path d="M17 3v4M15 5h4"/>']
    ]},
    {title:'Generators & Utilities',label:'Utilities',cards:[
      ['Name Generator','Generate name ideas for profiles, projects and brands.','name generator names profile project brand','blue','<circle cx="9" cy="8" r="3"/><path d="M3 20c.7-3.4 2.7-5 6-5s5.3 1.6 6 5M18 8v6M15 11h6"/>'],
      ['Number Generator','Generate random numbers and clearly labelled test data.','number generator random test sample numbers','orange','<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h.01M12 7h.01M16 7h.01M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01"/>']
    ]},
    {title:'Finance & Payments',label:'Finance',cards:[
      ['Cash App','Cash App information and supported service integrations.','cash app finance payments wallet','green','<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M15.5 8.5c-.7-.8-1.6-1.2-3-1.2-1.7 0-2.8.8-2.8 2s1.1 1.8 2.8 2.2 2.8 1 2.8 2.4-1.2 2.4-3 2.4c-1.3 0-2.5-.5-3.3-1.4M12.5 5.5v13"/>']
    ]},
    {title:'Shopping & Global Trade',label:'Shopping',cards:[
      ['Alibaba','Global supplier discovery and trade tools.','alibaba global shopping suppliers wholesale trade','orange','<path d="M3 4h2l2 11h10l3-8H6"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/>']
    ]},
    {title:'Documents & Productivity',label:'Documents',cards:[
      ['PDF Format','PDF creation, conversion and document utilities.','pdf format document convert merge compress','pink','<path d="M6 2.8h8l4 4V21H6z"/><path d="M14 3v5h5M8.5 15h7M8.5 18h5"/>']
    ]}
  ];
  const wrapper=document.createElement('div');wrapper.id='mw-coming-soon-categories';wrapper.style.display='contents';
  let html='';
  groups.forEach(group=>{html+='<div class="section-heading mw-coming-soon-heading" style="grid-column:1/-1;margin:12px 0 2px"><h2>'+group.title+'</h2><span>'+group.label+'</span></div>';group.cards.forEach(card=>{html+='<a class="room searchable coming-soon-room mw-new-coming-soon" data-coming-soon href="#projects" data-search="'+card[2]+'" aria-label="'+card[0]+', coming soon">'+icon([card[3],card[4]])+'<h3>'+card[0]+'</h3><p>'+card[1]+'</p><span class="status-tag">COMING SOON</span></a>';});});
  wrapper.innerHTML=html;const empty=document.getElementById('noResults');grid.insertBefore(wrapper,empty||null);
  if(typeof window.updateComingSoonRoomAccess==='function')window.updateComingSoonRoomAccess();
})();
