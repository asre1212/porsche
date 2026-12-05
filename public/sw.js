const prefix="apex-ledger:"+self.registration.scope+':';
const cacheName=prefix+"467977ee171a1bb";
const assets={"./app-update.js":"sha256-0KqSRCN7fC/hUU52YPqCj+IKvpO4xrfbPO/iCoAOIPI=","./app.js":"sha256-vGPix2fa58eNymE7qCAgfq6Itha7j0Cr+hF+IZCgDg8=","./assets/apple-touch-icon.png":"sha256-9yX6DsCm5RA3ut6Yj7QS2LRr9QNFXMooN//V/mDrJzg=","./assets/cover.webp":"sha256-09sRtWFNW2FRmwku1xDDoidhMhzYlk8PD7O6toqRWQ0=","./assets/icon-192.png":"sha256-/kQ0m8JfTTaxo08NUCCcHUbTN4shMDiICtc4KNe1Sck=","./assets/icon-512.png":"sha256-bciFHholb4UXAQLVbdKTM0UCOvSLYt5TM5sJK7jnVMc=","./assets/photo-credit.txt":"sha256-cfp3VRtmY+8t7aAKsA/4SnXiw2EhyRhrmp63gomKDPQ=","./data/CATALOG-LICENSE.txt":"sha256-KeM0PTHEQepM0H9o/ELZMfzeAcI3vBQWt8N+4P4J/0M=","./data/catalog.json":"sha256-Jz5M9I8I0MfwF7aaI+yoqyZVeiPLpf/ECZ5wP0VulJM=","./data/examples.json":"sha256-I51NaV+Q4r8TGK9HMkpvTfW8cKq+tRDJuDesMNVZryA=","./data/retail.json":"sha256-t3I3WGCNJneLCUUDGyJ8bmKgS4JC/lr8k1va4SinvQg=","./data/sales718.json":"sha256-xBghgqa3LC7+tyRBxcfrNlGBEgCRSCpNCoHSlB8yIVA=","./data/sales911.json":"sha256-0JuG8RY5+ejnH17TOFJZOT3JKvhsMOgkWHeCh9zJdeQ=","./data/validation.json":"sha256-OSCpZHv0mzUp0ZIjSuJb8t/fOpFW85Z8FVqaAJ6iUCE=","./finder-bookmark.js":"sha256-UA+pfsKASHda53QOL9UtVMEXn5Gt3NjSNXMO6rDTHi4=","./finder.js":"sha256-3rwO4umRaUXWvlMgus5VKphB81BczUmS9/y3uszvPSQ=","./index.html":"sha256-GdFqsvprPJdmilAn2nCz9rCERmxk5t8t6jPDSWjvO24=","./manifest.webmanifest":"sha256-Q8TH1skKcQIn8llo7P2GVOF/QT7gVBrT02ieGNV/yuk=","./market-data.js":"sha256-/7oEleaQ37LEgS7e1Hl+X7OjblAKuvTKIEBtFDJusnw=","./model-fit.js":"sha256-F8Vbvj78YrTAQ6zzMkVuFQfTHrDgHFSoUmUFt6xvPZQ=","./model.js":"sha256-9zYdSbQQbmf97ZNSNnb7oy/LEskCBjUO4U2AJ1HrXXc=","./style.css":"sha256-Ubd5o7j6zE9yQnN/1/xKX+BrtOUngVuUZINasFMZSCY="};
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
   const cache=await caches.open(cacheName);
   await cache.addAll(Object.entries(assets).map(([url,integrity])=>new Request(url,{cache:'reload',integrity})));
   await self.skipWaiting();
 })());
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
