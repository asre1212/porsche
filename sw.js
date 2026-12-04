const prefix="apex-ledger:"+self.registration.scope+':';
const cacheName=prefix+"3385a64b1cb2487";
const files=["./app.js","./assets/apple-touch-icon.png","./assets/cover.webp","./assets/icon-192.png","./assets/icon-512.png","./assets/photo-credit.txt","./data/CATALOG-LICENSE.txt","./data/catalog.json","./data/examples.json","./data/retail.json","./data/sales718.json","./data/sales911.json","./data/validation.json","./finder.js","./index.html","./manifest.webmanifest","./market-data.js","./model-fit.js","./model.js","./style.css"];
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files.map(f=>new Request(f,{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('message',event=>{if(event.data==='activate-update')self.skipWaiting();});
self.addEventListener('fetch',event=>{
 const req=event.request;
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return;
 event.respondWith((async()=>{
   const cache=await caches.open(cacheName);
   const cached=await cache.match(req.mode==='navigate'?'./index.html':req,{ignoreSearch:true});
   return cached||fetch(req);
 })());
});
