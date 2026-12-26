(()=>{if(window.__mwFlyAbroadShell)return;window.__mwFlyAbroadShell=true;
const path=location.pathname.split('/').pop()||'fly-abroad.html';
const links=[['fly-abroad.html','Booking.fly'],['fly-abroad-book.html','Book'],['fly-abroad-my-bookings.html','My journeys'],['fly-abroad-live-map.html','Flight map'],['fly-abroad-fleet.html','Fleet'],['fly-abroad-route-planner.html','Routes']];
const current=links.find(x=>x[0]===path);
const icon=(name)=>{const paths={
plane:'<circle cx="12" cy="12" r="10"/><path d="m3.4 13.1 17.2-5.4-6.2 12-2.1-6.1-8.9-.5Z"/><path d="m12.3 13.6 3.8-3.1"/>,
back:'<path d="m15 18-6-6 6-6"/><path d="M9 12h11"/>',
inbox:'<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="m4 6 8 7 8-7M3 14h5l2 3h4l2-3h5"/>',
home:'<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-7h6v7"/>',
grid:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
market:'<path d="M3 9h18l-1.5-5h-15L3 9Z"/><path d="M5 9v11h14V9M9 20v-6h6v6"/>',
settings:'<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 1.7-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.1h-2.4v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L8 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H6.7v-2.4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L8 8.6l1.7-1.7.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.1h2.4v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.7 1.7-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.1V14h-.1a1.7 1.7 0 0 0-1.6 1Z"/>'
};return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||'')+'</svg>'};
const logoDark='/assets/myworld-logo-dark.svg',logoLight='/assets/myworld-logo.svg';
const header=document.createElement('header');header.className='mw-room-header';
header.innerHTML='<div class="mw-room-head"><a class="mw-room-back" href="/" aria-label="Back to MyWorld">'+icon('back')+'</a><a href="fly-abroad.html" aria-label="Booking.fly"><img class="mw-room-logo" src="'+logoDark+'" data-dark="'+logoDark+'" data-light="'+logoLight+'" alt="MyWorld"></a><a class="mw-room-action" href="/#inbox" aria-label="MyWorld inbox">'+icon('inbox')+'</a><a class="mw-room-action" href="/" aria-label="MyWorld home">'+icon('home')+'</a></div><nav class="mw-room-subnav" aria-label="Fly Abroad sections">'+links.map(x=>'<a href="'+x[0]+'" '+(x[0]===path?'aria-current="page"':'')+'>'+x[1]+'</a>').join('')+'</nav>';
document.body.insertBefore(header,document.body.firstChild);
const disclaimer=document.createElement('div');disclaimer.className='mw-room-disclaimer';disclaimer.textContent='SIMULATION ONLY · NOT VALID FOR TRAVEL';header.after(disclaimer);
const nav=document.createElement('nav');nav.className='mw-site-bottom';nav.setAttribute('aria-label','MyWorld navigation');
nav.innerHTML='<a href="/#home">'+icon('home')+'<span>Home</span></a><a href="/#projects">'+icon('grid')+'<span>Projects</span></a><a href="/#inbox">'+icon('inbox')+'<span>Inbox</span></a><a href="/#marketplace">'+icon('market')+'<span>LoveBox</span></a><a href="/#settings">'+icon('settings')+'<span>Settings</span></a>';
document.body.appendChild(nav);
function theme(){const t=localStorage.getItem('myworld-theme')||'light';document.documentElement.dataset.theme=t;const img=header.querySelector('.mw-room-logo');if(img)img.src=t==='light'?img.dataset.light:img.dataset.dark}
theme();window.addEventListener('storage',e=>{if(e.key==='myworld-theme')theme()});
window.addEventListener('myworld:themechange',theme);
})();
