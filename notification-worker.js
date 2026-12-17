// Notification-only worker: deliberately no fetch handler or app-shell caching.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const all=await self.clients.matchAll({type:'window',includeUncontrolled:true});const existing=all.find(c=>c.url.startsWith(self.registration.scope));if(existing)return existing.focus();return self.clients.openWindow(self.registration.scope)})())});
