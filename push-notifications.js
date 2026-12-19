(function(){
'use strict';
const API=window.MYWORLD_CONFIG?.API||'https://wjffjcaloydlkcuxychf.supabase.co';
const KEY=window.MYWORLD_CONFIG?.KEY||'';
const STORE='sb-wjffjcaloydlkcuxychf-auth-token';
const $=id=>document.getElementById(id);
const button=$('pushNotificationsButton'),status=$('pushNotificationsStatus');
function session(){try{return JSON.parse(localStorage.getItem(STORE)||'null')}catch{return null}}
function say(message){if(status)status.textContent=message}
function authHeaders(token){return {apikey:KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'}}
async function call(action,extra={},token){
 const r=await fetch(API+'/functions/v1/push-subscriptions',{method:'POST',headers:authHeaders(token),body:JSON.stringify({action,...extra})});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||d.message||'Notification settings could not be updated.');return d;
}
function decodeKey(value){const s=value.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0))}
async function currentSubscription(){if(!('serviceWorker'in navigator)||!('PushManager'in window))return null;const reg=await navigator.serviceWorker.getRegistration('/');return reg?reg.pushManager.getSubscription():null}
async function refresh(){
 if(!button)return;
 if(!('Notification'in window)||!('serviceWorker'in navigator)||!('PushManager'in window)){button.disabled=true;button.textContent='Notifications not supported';say('This browser does not support web push notifications. Update your browser or use a supported browser.');return}
 try{const sub=await currentSubscription();button.textContent=sub?'Turn off phone notifications':'Enable phone notifications';if(Notification.permission==='denied')say('Notifications are blocked in your browser settings. Allow them there, then return to MyWorld.');else if(sub)say('Phone notifications are enabled on this device.');}
 catch(_){}
}
async function toggle(){
 const s=session(),token=s?.access_token;
 if(!token){say('Please sign in to enable MyWorld phone notifications.');return}
 if(!window.isSecureContext){say('Phone notifications require a secure HTTPS connection.');return}
 const ios=/iphone|ipad|ipod/i.test(navigator.userAgent),standalone=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone;
 if(ios&&!standalone){say('On iPhone or iPad, first add MyWorld to your Home Screen, open it from there, then enable notifications.');return}
 button.disabled=true;
 try{
  let reg=await navigator.serviceWorker.register('/service-worker.js');reg=await navigator.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  if(sub){
   await call('unsubscribe',{endpoint:sub.endpoint},token);await sub.unsubscribe();
   say('Phone notifications are now turned off on this device.');button.textContent='Enable phone notifications';return;
  }
  let permission=Notification.permission;
  if(permission==='default')permission=await Notification.requestPermission();
  if(permission!=='granted'){say(permission==='denied'?'Notifications were blocked. Enable them in your phone browser settings.':'Notification permission was not granted.');return}
  const key=await call('public-key',{},token);
  sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeKey(key.publicKey)});
  await call('subscribe',{subscription:sub.toJSON()},token);
  say('Success! MyWorld can now send important updates to this phone, even when the site is closed.');button.textContent='Turn off phone notifications';
 }catch(e){say(e.message||'Could not enable notifications. Please try again.')}
 finally{button.disabled=false}
}
if(button)button.addEventListener('click',toggle);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh,{once:true});else refresh();
})();
