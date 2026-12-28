// Ayuda para instalar la app en el móvil sin buscar en los menús del navegador.
const zona = document.getElementById('instalar');
const ua = navigator.userAgent;
const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iphone = /iPhone|iPad/.test(ua);
const android = /Android/.test(ua);
const esChrome = android && /Chrome\//.test(ua) && !/; wv\)|SamsungBrowser|EdgA|OPR|Firefox|FBAN|FBAV|Instagram|WhatsApp/.test(ua);
let aplazada = false;
try { aplazada = sessionStorage.getItem('instalar') === 'no'; } catch { /* sin almacenamiento */ }

function mostrar(texto, accion) {
  if (instalada || aplazada) return;
  const p = document.createElement('p');
  p.textContent = texto;
  const no = document.createElement('button');
  no.type = 'button';
  no.className = 'b';
  no.textContent = 'Ahora no';
  no.addEventListener('click', () => {
    aplazada = true;
    zona.hidden = true;
    try { sessionStorage.setItem('instalar', 'no'); } catch { /* sin almacenamiento */ }
  });
  zona.replaceChildren(p, ...(accion ? [accion] : []), no);
  zona.hidden = false;
}

// Chrome, Edge y Samsung avisan cuando la app se puede instalar.
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (!android) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'b p';
  b.textContent = 'Instalar en este móvil';
  b.addEventListener('click', async () => {
    zona.hidden = true;
    await e.prompt();
  });
  mostrar('Tenla a mano como una aplicación más.', b);
});
addEventListener('appinstalled', () => { zona.hidden = true; });

if (iphone) mostrar('Para instalarla: ábrela en Safari, toca Compartir y elige «Añadir a pantalla de inicio».');
else if (android) {
  setTimeout(() => {
    if (!zona.hidden) return;
    if (esChrome) { mostrar('Para instalarla: toca los tres puntos de Chrome, arriba a la derecha, y elige «Instalar aplicación» o «Añadir a pantalla de inicio».'); return; }
    const a = document.createElement('a');
    a.className = 'b p';
    a.textContent = 'Abrir en Chrome';
    a.href = `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;
    mostrar('Para instalarla, ábrela primero en Chrome.', a);
  }, 4000);
}
