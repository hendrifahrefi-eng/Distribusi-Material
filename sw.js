const V='ujicoba-v12',SHELL=['./','index.html','manifest.webmanifest','ocr-v6.js','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('ujicoba-')&&x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);if(r.method!=='GET')return;
 if((u.hostname==='cdn.jsdelivr.net'&&/onnxruntime/.test(u.pathname))||(u.hostname==='huggingface.co'&&/PP-OCRv6_tiny/.test(u.pathname)))return e.respondWith(caches.open('distribusi-ocr').then(c=>c.match(r).then(m=>m||fetch(r).then(x=>{if(x.ok)c.put(r,x.clone());return x}))));
 if(u.origin!==location.origin&&!['cdnjs.cloudflare.com','www.gstatic.com'].includes(u.hostname))return;
 e.respondWith(fetch(r).then(x=>{if(x.ok||x.type==='opaque'){const c=x.clone();caches.open(V).then(h=>h.put(r,c))}return x}).catch(()=>caches.match(r,{ignoreSearch:r.mode==='navigate'}).then(m=>m||(r.mode==='navigate'?caches.match('index.html'):Response.error()))))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(l=>l[0]?l[0].focus():clients.openWindow('./')))});
