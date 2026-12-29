/* Service worker Teman Tahfidz: membuat aplikasi bisa dibuka dan dipakai tanpa internet. */
const SHELL = 'shell-v3';           // naikkan versinya bila daftar ASSETS berubah
const DATA = 'quran-data-v1';        // teks & terjemahan (tidak pernah berubah)
const AUDIO = 'quran-audio-v1';      // diisi oleh halaman (lihat cacheAudio di index.html)
const FONT = 'fonts-v1';
const ASSETS = ['./', 'index.html', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Amiri+Quran&family=Fredoka:wght@400;500;600;700&display=swap';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(ASSETS);
    // Font: usaha terbaik. Gagal di sini tidak boleh menggagalkan pemasangan.
    try {
      const c = await caches.open(FONT), r = await fetch(FONT_CSS);
      if (r.ok) {
        await c.put(FONT_CSS, r.clone());
        const urls = [...(await r.text()).matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]);
        await Promise.all(urls.map(u => fetch(u).then(f => f.ok && c.put(u, f)).catch(() => {})));
      }
    } catch (err) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin) e.respondWith(shell(req));
  else if (u.hostname === 'api.alquran.cloud' || u.hostname === 'api.quran.com') e.respondWith(cacheFirst(req, DATA));
  else if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com' || u.hostname === 'quran.com') e.respondWith(cacheFirst(req, FONT)); // quran.com = fon halaman mushaf
  // Kode Tilawa dan ONNX Runtime (alamat berversi, isinya tetap). Berkas model tidak ikut: Tilawa menyimpannya sendiri,
  // dan menyimpannya dua kali akan membuang ±42 MB.
  else if (u.hostname === 'cdn.jsdelivr.net' || (u.hostname === 'tilawa.dev' && u.pathname.includes('/runtime/'))) e.respondWith(cacheFirst(req, 'lib-v1'));
  else if (u.hostname === 'everyayah.com') e.respondWith(audio(req));
});

// Berkas aplikasi: jaringan dulu (agar pembaruan langsung sampai), cache bila offline atau lambat.
async function shell(req) {
  const c = await caches.open(SHELL);
  try {
    const r = await Promise.race([fetch(req), new Promise((_, no) => setTimeout(() => no(new Error('lambat')), 4000))]);
    if (r.ok) {
      c.put(req, r.clone());
      // Halaman dibuka lewat "./", jadi salinan bernama index.html ikut diperbarui supaya tidak tertinggal versi lama.
      if (req.mode === 'navigate') c.put('index.html', r.clone());
    }
    return r;
  } catch (err) {
    return (await c.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && await c.match('index.html')) || Response.error();
  }
}

async function cacheFirst(req, name) {
  const c = await caches.open(name), hit = await c.match(req.url);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req.url, r.clone());
  return r;
}

// Audio: pemutar meminta potongan (Range), jadi potong sendiri dari berkas utuh di cache.
async function audio(req) {
  const hit = await (await caches.open(AUDIO)).match(req.url);
  if (!hit) return fetch(req);
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.get('range') || '');
  if (!range) return hit;
  const buf = await hit.arrayBuffer(), s = +range[1], end = range[2] ? Math.min(+range[2], buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(s, end + 1), {
    status: 206, statusText: 'Partial Content',
    headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${s}-${end}/${buf.byteLength}`, 'Content-Length': String(end - s + 1), 'Accept-Ranges': 'bytes' },
  });
}
