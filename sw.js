const VERSION = 'ujicoba-v11-ppocrv6';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'ocr-v6.js', 'icon-192.png', 'icon-512.png'];
const OCR_CACHE = 'distribusi-ocr-ppocrv6';

function isOcrAsset(url) {
  return /(?:esm\.sh|cdn\.jsdelivr\.net|paddle-model-ecology\.bj\.bcebos\.com|huggingface\.co|hf\.co)/i.test(url.hostname) &&
    /(?:paddleocr|paddle|PP-OCR|onnxruntime|opencv|clipper|js-yaml|\.wasm(?:$|\?)|\.onnx(?:$|\?)|\.tar(?:$|\?))/i.test(url.href);
}

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('ujicoba-') && key !== VERSION).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Model, SDK, OpenCV dan WebAssembly PP-OCRv6 disimpan agar dapat dipakai offline.
  if (isOcrAsset(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(OCR_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) {
          try { await cache.put(request, response.clone()); } catch (e) { console.warn('Cache OCR penuh/tidak tersedia:', e); }
        }
        return response;
      } catch (error) {
        const fallback = await cache.match(request);
        if (fallback) return fallback;
        throw error;
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin && !['cdnjs.cloudflare.com', 'www.gstatic.com'].includes(url.hostname)) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok || response.type === 'opaque') {
      const copy = response.clone();
      caches.open(VERSION).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(() => caches.match(request, { ignoreSearch: request.mode === 'navigate' }).then(cached =>
    cached || (request.mode === 'navigate' ? caches.match('index.html') : Response.error())
  )));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(list =>
    list[0] ? list[0].focus() : self.clients.openWindow('./')
  ));
});
