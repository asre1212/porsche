import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = fileURLToPath(new URL("../public/", import.meta.url));
async function list(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map((e) =>
      e.isDirectory() ? list(path.join(dir, e.name)) : [path.join(dir, e.name)],
    ),
  );
  return groups.flat();
}
const files = (await list(root))
  .map((f) => path.relative(root, f))
  .filter((f) => f !== "sw.js")
  .sort();
const hash = createHash("sha256");
const integrity = {};
hash.update(await readFile(fileURLToPath(import.meta.url)));
for (const file of files) {
  hash.update(file);
  const bytes = await readFile(path.join(root, file));
  hash.update(bytes);
  integrity["./" + file] =
    "sha256-" + createHash("sha256").update(bytes).digest("base64");
}
const version = hash.digest("hex").slice(0, 15);
const prefix = "apex-ledger:"; // Keep unrelated apps on the same Pages origin isolated.
await writeFile(
  path.join(root, "sw.js"),
  `const prefix=${JSON.stringify(prefix)}+self.registration.scope+':';
const cacheName=prefix+${JSON.stringify(version)};
const assets=${JSON.stringify(integrity)};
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
});\n`,
);
console.log("Offline bundle " + version + " · " + files.length + " files");
