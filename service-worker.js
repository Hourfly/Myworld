const CACHE='myworld-pwa-v9';
const APP_SHELL=['/','/index.html','/auth.html','/chat-studio.html','/manifest.webmanifest','/push-notifications.js','/assets/myworld-logo.svg','/assets/myworld-rabbit-icon.svg','/browser-compat.css','/browser-compat.js'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(APP_SHELL)));self.skipWaiting()});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))));self.clients.claim()});
self.addEventListener('fetch',event=>{const request=event.request;if(request.method!=='GET')return;const url=new URL(request.url);if(url.origin!==self.location.origin)return;event.respondWith(fetch(request).then(response=>{if(response.ok&&request.destination!=='document'&&url.pathname.startsWith('/assets/')){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>caches.match(request).then(cached=>cached||caches.match('/auth.html'))))});
self.addEventListener('push',event=>{
 let data={};try{data=event.data?event.data.json():{}}catch(_){}
 const title=String(data.title||'MyWorld update');
 const options={body:String(data.body||'You have a new update. Open MyWorld to view it securely.'),icon:'/assets/myworld-rabbit-icon.svg',badge:'/assets/myworld-rabbit-icon.svg',tag:String(data.tag||'myworld-update'),renotify:false,data:{url:'/index.html#notifications'}};
 event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL('/index.html#notifications',self.location.origin).href;
 event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
  for(const client of clients){if('focus'in client){if('navigate'in client)await client.navigate(target);return client.focus()}}
  if(self.clients.openWindow)return self.clients.openWindow(target);
 }));
});
