// Guarda la aplicación (no los datos) para que abra sin conexión.
const CACHE = 'tickets-v9';
const FICHEROS = ['./', 'index.html', 'estilos.css', 'app.js', 'instalar.js', 'datos.js', 'logica.js', 'busqueda.js', 'lectura.js', 'voz.js', 'excel.js', 'config.js',
  'manifest.webmanifest', 'iconos/192.png', 'vendor/supabase.js', 'vendor/exceljs.min.js'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHEROS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tickets-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (e.request.url.includes('/vendor/ocr/')) { // el lector pesa varios megas y no cambia: primero lo guardado
      const g = await c.match(e.request);
      if (g) return g;
    }
    try {
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (err) {
      const g = await c.match(e.request, { ignoreSearch: true });
      if (g) return g;
      throw err;
    }
  })());
});
