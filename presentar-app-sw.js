'use strict';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
// No fetch handler: this worker never caches authenticated pages or contact data.
self.addEventListener('push',event=>{
 let message={};try{message=event.data?.json()||{}}catch{}
 let url=new URL('/app.html?section=agenda',self.location.origin);
 try{const candidate=new URL(message.url,self.location.origin);if(candidate.origin===self.location.origin&&candidate.pathname==='/app.html')url=candidate}catch{}
 const title=typeof message.title==='string'?message.title.slice(0,100):'PresentAR · Recordatorio';
 const body=typeof message.body==='string'?message.body.slice(0,250):'Tenés una próxima acción. Abrí tu agenda para verla.';
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/assets/presentar-icon-192.png',badge:'/assets/presentar-badge-96.png',tag:typeof message.tag==='string'?message.tag.slice(0,100):'presentar-reminder',renotify:false,data:{url:url.href}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  let target=new URL('/app.html?section=agenda',self.location.origin);
  try{const candidate=new URL(event.notification.data?.url,self.location.origin);if(candidate.origin===self.location.origin&&candidate.pathname==='/app.html')target=candidate}catch{}
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of windows){const u=new URL(client.url);if(u.origin===self.location.origin&&u.pathname==='/app.html'){await client.navigate(target.href);return client.focus()}}
  return self.clients.openWindow(target.href);
 })());
});
