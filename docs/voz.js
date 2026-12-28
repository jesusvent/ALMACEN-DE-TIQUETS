// Dictado con el reconocimiento de voz del propio móvil.
const Rec = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const hayVoz = Boolean(Rec);

const ERRORES = {
  'not-allowed': 'No hay permiso para usar el micrófono. Actívalo en los ajustes del navegador.',
  'service-not-allowed': 'El dictado no está disponible. Usa el micrófono del teclado.',
  'audio-capture': 'No se encuentra el micrófono.',
  network: 'El dictado necesita conexión a internet.',
};

/** Escucha hasta que se llame a parar() o, con unaFrase, hasta la primera pausa. alTexto recibe el texto acumulado, incluido lo provisional. */
export function escuchar({ inicial = '', unaFrase = false, alTexto, alTerminar }) {
  let fijo = inicial.trim();
  let parado = false;
  let cerrado = false;
  let error = '';
  const unir = (a, b) => [a, b.trim()].filter(Boolean).join(' ');
  const r = new Rec();
  r.lang = 'es-ES';
  r.interimResults = true;
  // Frase a frase y reiniciando: en Android el modo continuo repite palabras.
  r.continuous = false;
  let pendiente = '';
  const cerrar = () => {
    if (cerrado) return;
    cerrado = true;
    alTerminar(unir(fijo, pendiente), error);
  };
  r.onresult = (e) => {
    if (cerrado) return;
    let final = '';
    pendiente = '';
    for (const res of e.results) {
      if (res.isFinal) final += res[0].transcript;
      else pendiente += res[0].transcript;
    }
    if (final) { fijo = unir(fijo, final); pendiente = ''; }
    alTexto(unir(fijo, pendiente));
  };
  r.onerror = (e) => {
    if (e.error === 'no-speech') return;
    parado = true;
    if (e.error !== 'aborted') error = ERRORES[e.error] || 'No se ha podido escuchar. Inténtalo otra vez.';
  };
  r.onend = () => {
    if (cerrado) return;
    if (pendiente) { fijo = unir(fijo, pendiente); pendiente = ''; }
    if (!parado && !(unaFrase && fijo)) { try { r.start(); return; } catch { /* no deja reiniciar: terminamos */ } }
    cerrar();
  };
  r.start();
  return {
    parar() {
      parado = true;
      try { r.stop(); } catch { /* ya estaba parado */ }
      // Algunos Android no avisan de que han terminado: pasado este tiempo se cierra con lo que haya.
      setTimeout(() => {
        if (cerrado) return;
        cerrar();
        try { r.abort(); } catch { /* ya estaba parado */ }
      }, 1500);
    },
  };
}
