'use strict';
const prefix='nuro-spikes:'+self.registration.scope+':';
const cacheName=prefix+'867fa62c7f5cba551085';
const files=["./pyar.webp", "./inner-beauty.webp", "./free-the-mind.webp", "./the-shield.webp", "./the-golden-spiral.webp", "./trash-or-treasure.webp", "./the-three-ring-circus.webp", "./illusions.webp", "./the-purple-portal.webp", "./the-symbiotic-mind.webp", "./the-revisitation.webp", "./nuro.webp", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./manifest.webmanifest", "./index.html"];
const urls=new Set(files.map(path=>new URL(path,self.registration.scope).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files.map(path=>new Request(path,{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  const url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin)return;
  if(req.mode==='navigate')url.search='';
  url.hash='';
  const path=url.href===self.registration.scope?new URL('index.html',self.registration.scope).href:url.href;
  if(!urls.has(path))return;
  event.respondWith(caches.open(cacheName).then(cache=>cache.match(path)).then(hit=>hit||fetch(req)));
});
