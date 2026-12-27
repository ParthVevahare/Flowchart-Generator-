/* Opt-in workspace cache. Only cache the build's public first-party files.
   Requests to analytics, the library, sign-in and unrelated sites pass through. */
importScripts('./offline-files.js');
const prefix='flowchart-shell-'+self.registration.scope+'-';
const cacheName=prefix+self.SHELL.version;
const home=new URL('index.html',self.registration.scope).href;
const urls=self.SHELL.files.map(path=>new URL(path,self.registration.scope).href);
const allowed=new Set(urls);
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    await cache.addAll(urls.map(url=>new Request(url,{cache:'reload',credentials:'omit'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const r=event.request;
  if(r.method!=='GET')return;
  const url=new URL(r.url);
  if(url.origin!==self.location.origin)return;
  const page=url.origin+url.pathname;
  const target=r.mode==='navigate'&&(page===home||page===self.registration.scope)?home:r.url;
  if(!allowed.has(target))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    // Versioned modules are immutable. HTML stays network-first so an online
    // visit can pick up changes before the next worker has finished installing.
    if(r.mode!=='navigate'&&url.searchParams.has('v')){
      const cached=await cache.match(target);
      if(cached)return cached;
    }
    try{
      const response=await fetch(r);
      if(response.ok||response.status<500)return response;
    }catch{}
    return (await cache.match(target))||Response.error();
  })());
});
