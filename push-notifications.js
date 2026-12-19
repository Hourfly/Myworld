(function(){
'use strict';
const API=window.MYWORLD_CONFIG?.API||'https://wjffjcaloydlkcuxychf.supabase.co';
const KEY=window.MYWORLD_CONFIG?.KEY||'';
const STORE='sb-wjffjcaloydlkcuxychf-auth-token';
const $=id=>document.getElementById(id);
const button=$('pushNotificationsButton'),status=$('pushNotificationsStatus');
function readSession(){try{return JSON.parse(localStorage.getItem(STORE)||'null')}catch{return null}}
function say(message,kind='info'){if(status){status.textContent=message;status.dataset.state=kind}}
function paint(enabled,busy=false){if(!button)return;button.setAttribute('role','switch');button.setAttribute('aria-checked',String(!!enabled));button.dataset.enabled=String(!!enabled);button.textContent=busy?'Please wait…':(enabled?'Notifications ON · Tap to turn off':'Notifications OFF · Tap to turn on');button.disabled=!!busy}
function headers(token){return {apikey:KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
async function validSession(){
 let s=readSession();if(!s?.access_token)throw Error('You are signed out. Sign in to MyWorld, then try again.');
 const expired=s.expires_at&&Number(s.expires_at)<Date.now()/1000+60;
 if(expired){
  if(!s.refresh_token)throw Error('Your sign-in session has expired and cannot be renewed. Sign in again.');
  const r=await fetch(API+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.refresh_token})});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||!d.access_token)throw Error('Your sign-in session expired and MyWorld could not renew it. Sign in again, then retry.');
  s={...s,...d,expires_at:d.expires_at||Math.floor(Date.now()/1000)+(d.expires_in||3600)};
  localStorage.setItem(STORE,JSON.stringify(s));
 }
 return s;
}
async function call(action,extra={}){
 let s=await validSession();
 const send=()=>fetch(API+'/functions/v1/push-subscriptions',{method:'POST',headers:headers(s.access_token),body:JSON.stringify({action,...extra})});
 let r=await send(),d=await r.json().catch(()=>({}));
 if(r.status===401&&s.refresh_token){
  const refresh=await fetch(API+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.refresh_token})});
  const renewed=await refresh.json().catch(()=>({}));
  if(refresh.ok&&renewed.access_token){s={...s,...renewed,expires_at:renewed.expires_at||Math.floor(Date.now()/1000)+(renewed.expires_in||3600)};localStorage.setItem(STORE,JSON.stringify(s));r=await send();d=await r.json().catch(()=>({}));}
 }
 if(!r.ok)throw Error(d.error||d.message||(r.status===401?'Session expired. Sign in again.':'MyWorld could not save this notification setting (HTTP '+r.status+').'));
 return d;
}
function decodeKey(value){const s=value.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0))}
async function registration(){if(!('serviceWorker'in navigator)||!('PushManager'in window))return null;return navigator.serviceWorker.getRegistration('/')||null}
async function refresh(){
 if(!button)return;
 if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)){paint(false);button.disabled=true;say('Not supported: this browser does not support web push notifications. Try an updated browser.','error');return}
 try{const reg=await registration(),sub=reg?await reg.pushManager.getSubscription():null;paint(!!sub);if(Notification.permission==='denied')say('Permission blocked by your browser. Change MyWorld notification permission in browser settings, then try again.','error');else if(sub)say('Notifications are active on this device.','success');else say('Notifications are OFF. Turn them on to receive MyWorld updates.');}
 catch(e){paint(false);say('Could not check notification status: '+(e.message||'unknown error'),'error')}
}
async function toggle(){
 if(button.disabled)return;
 paint(button.getAttribute('aria-checked')==='true',true);
 try{
  if(!window.isSecureContext)throw Error('Notifications require a secure HTTPS connection.');
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent),standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone;
  if(ios&&!standalone)throw Error('On iPhone or iPad, add MyWorld to your Home Screen and open it there before enabling notifications.');
  await validSession();
  let reg=await registration(),sub=reg?await reg.pushManager.getSubscription():null;
  if(sub){
   await call('unsubscribe',{endpoint:sub.endpoint});await sub.unsubscribe();
   paint(false);say('Notifications are OFF on this device.','success');return;
  }
  reg=await navigator.serviceWorker.register('/service-worker.js');reg=await navigator.serviceWorker.ready;
  let permission=Notification.permission;if(permission==='default')permission=await Notification.requestPermission();
  if(permission!=='granted')throw Error(permission==='denied'?'Permission denied: allow notifications for MyWorld in your browser settings.':'You did not allow notifications. Nothing was enabled.');
  const key=await call('public-key');
  if(!key.publicKey)throw Error('MyWorld did not return a push encryption key. Please contact support.');
  sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(key.publicKey)});
  try{await call('subscribe',{subscription:sub.toJSON()})}catch(e){await sub.unsubscribe().catch(()=>{});throw e}
  paint(true);say('Notifications are ON. This device is subscribed to MyWorld updates.','success');
 }catch(e){
  const message=e?.message||'Unknown activation error. Please try again.';
  paint(false);say('NOT ENABLED — '+message,'error');
  console.error('[MyWorld notifications]',e);
 }finally{button.disabled=false}
}
if(button){button.addEventListener('click',toggle);refresh()}
})();