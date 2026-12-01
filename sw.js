// عامل الخدمة: يحفظ التطبيق وقواعد البيانات والمكتبات للعمل بدون إنترنت
// © منصة أبو إياد الرقمية
// عند تعديل ملفات التطبيق (HTML/CSS/JS) غيّر رقم الإصدار هنا ليحصل المستخدمون على التحديث.
const VERSION = 'v3.1.1';
const APP_CACHE = 'abu-ayad-app-' + VERSION;
const DATA_CACHE = 'abu-ayad-data';
const LIB_CACHE = 'abu-ayad-lib'; // المكتبات الكبيرة: تبقى بين الإصدارات ولا يعاد تحميلها

const APP_FILES = [
  './', 'index.html', 'privacy.html', 'licenses.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/text.js', 'js/db.js', 'js/dict.js', 'js/stem.js', 'js/variant.js', 'js/engine.js', 'js/worker.js', 'js/tts.js',
  'js/voices.js', 'js/ocr.js', 'js/files.js',
  'fonts/plex-arabic-400.woff2', 'fonts/plex-arabic-500.woff2', 'fonts/plex-arabic-600.woff2', 'fonts/plex-arabic-700.woff2',
  'fonts/plex-latin-400.woff2', 'fonts/plex-latin-500.woff2', 'fonts/plex-latin-600.woff2', 'fonts/plex-latin-700.woff2',
  'favicon.ico', 'icons/favicon-32.png', 'icons/favicon-16.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'js/seo.js', 'js/dialect.js', 'js/extras.js', 'js/nmt.js', 'js/fx-worker.js',
];
// مكتبات المحرك الذكي (تُحفظ من أول زيارة)
const CORE_LIB = ['lib/transformers.min.js', 'lib/ort-wasm-simd-threaded.jsep.mjs', 'lib/ort-wasm-simd-threaded.jsep.wasm'];
const DATA_FILES = ['config.json', 'data/dictionary.json', 'data/us-uk.json', 'data/forms.json', 'data/wod.json', 'data/tashkeel.json'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    await app.addAll(APP_FILES);
    const lib = await caches.open(LIB_CACHE);
    for (const f of CORE_LIB) if (!(await lib.match(f))) { try { await lib.add(f); } catch {} }
    const data = await caches.open(DATA_CACHE);
    let extra = [];
    try { const cfg = await (await fetch('config.json', { cache: 'no-cache' })).json(); extra = cfg.dataFiles || []; } catch {}
    await Promise.all([...new Set([...DATA_FILES, ...extra])].map(async f => {
      try { const r = await fetch(f, { cache: 'no-cache' }); if (r.ok) await data.put(new URL(f, self.registration.scope).href, r); } catch {}
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('abu-ayad-app-') && k !== APP_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // ملفات النماذج والأصوات تُدار بواسطة مكتباتها
  if (url.pathname.includes('/models/')) return; // نماذج الترجمة العصبية تُحفظ بعد فك ضغطها في ذاكرة خاصة بها

  // المكتبات الكبيرة: من الجهاز أولا، وتُحفظ عند أول استخدام
  if (url.pathname.includes('/lib/')) {
    e.respondWith((async () => {
      const cache = await caches.open(LIB_CACHE);
      const key = url.origin + url.pathname;
      const hit = await cache.match(key);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok && r.status === 200) cache.put(key, r.clone());
      return r;
    })());
    return;
  }

  // قواعد البيانات الكبيرة: من الجهاز فورا (سريع وبدون استهلاك إنترنت)، وتُحدَّث في الخلفية
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    e.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const key = url.origin + url.pathname;
      const hit = await cache.match(key);
      const net = fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      try { return await net; } catch { return new Response('{}', { headers: { 'Content-Type': 'application/json' } }); }
    })());
    return;
  }
  // الإعدادات: من الشبكة أولا (لتصل تحديثاتك من GitHub)، ومن الجهاز عند انقطاع الإنترنت
  if (url.pathname.endsWith('.json') && !url.pathname.endsWith('manifest.webmanifest')) {
    e.respondWith((async () => {
      const cache = await caches.open(DATA_CACHE);
      const key = url.origin + url.pathname;
      try {
        const r = await Promise.race([fetch(req, { cache: 'no-cache' }), timeout(5000)]);
        if (r.ok) cache.put(key, r.clone());
        return r;
      } catch {
        return (await cache.match(key)) || new Response('{}', { headers: { 'Content-Type': 'application/json' } });
      }
    })());
    return;
  }

  // صفحات التنقل
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try { return await Promise.race([fetch(req), timeout(3500)]); }
      catch {
        const page = ['admin.html', 'privacy.html', 'licenses.html'].find(p => url.pathname.endsWith(p)) || 'index.html';
        return (await caches.match(page, { ignoreSearch: true })) || (await caches.match('./'));
      }
    })());
    return;
  }

  // باقي الملفات: من الجهاز أولا
  e.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok) (await caches.open(APP_CACHE)).put(req, r.clone());
      return r;
    } catch { return new Response('', { status: 504 }); }
  })());
});
