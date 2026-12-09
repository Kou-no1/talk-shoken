'use strict';
// Cache only the versioned static shell. Never cache user data, API responses, or arbitrary requests.
const VERSION='5.1.0',SCOPE=self.registration.scope,PREFIX='talk-shoken-shell:'+SCOPE+':',CACHE=PREFIX+VERSION;
const FILES=['index.html','core.js','backup.js','app.js','pwa.js','manifest.webmanifest','icons/icon-48.png','icons/icon-192.png','icons/icon-512.png','guide.html','guide.js'];
const urls=FILES.map(p=>new URL(p,SCOPE).href),index=urls[0],basePath=new URL(SCOPE).pathname;
const allowed=new Set(urls);
self.addEventListener('install',event=>{event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));})());});
// Do not skip waiting or forcibly reload a teacher's in-progress work.
self.addEventListener('activate',event=>{event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);})());});
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET')return;
  const u=new URL(req.url);if(u.origin!==new URL(SCOPE).origin)return;
  const navigation=req.mode==='navigate'&&(u.pathname===basePath||u.pathname===basePath+'index.html');
  const target=navigation?index:allowed.has(u.href)?u.href:null;
  if(!target)return;
  event.respondWith((async()=>{const cache=await caches.open(CACHE);const hit=await cache.match(target);return hit||fetch(req);})());
});
