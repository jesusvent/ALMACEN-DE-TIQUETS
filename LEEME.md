# Almacén de tickets

App para el móvil: se hace una foto al ticket, se cuenta de viva voz qué es, y queda guardado con su garantía. La comparte toda la familia y se descarga en Excel con las fotos.

## Cómo está hecha

- `docs/`: la aplicación. Se instala desde el navegador (Android e iPhone), sin tienda de aplicaciones.
- `supabase/`: el servidor. Guarda los datos y las fotos, y gestiona las cuentas por correo y las familias.
- `supabase/functions/analizar-ticket/`: lee la foto y la voz con Claude.
- `pruebas/`: comprobaciones automáticas.

Los datos viven en la base de datos, para que varias personas puedan añadir tickets a la vez. El Excel se genera con todo cada vez que se pulsa «Descargar Excel».

Mientras `docs/config.js` esté vacío, la app funciona en **modo de prueba**: guarda en ese dispositivo, sin familia, y la fecha se pone a mano.

## Garantía

Vale lo que diga la familia. Si no dice nada, se aplica la ley española (art. 120 del RDL 1/2007): 3 años para productos nuevos comprados desde el 1-1-2022 (antes, 2), 2 años para contenido digital y 1 año, el mínimo, para segunda mano. Es para compras de particulares a un comercio. No se busca la garantía comercial de cada marca.

## Puesta en marcha

1. **Supabase** (supabase.com): crear una cuenta y un proyecto gratuito en una región europea. El plan gratuito incluye 500 MB de datos y 1 GB de fotos, y se pausa tras una semana sin uso (se reactiva desde su web).
2. **SQL Editor**: ejecutar `supabase/migrations/0001_inicial.sql`.
3. **Authentication > Emails**: configurar un servidor SMTP propio (el de Supabase solo sirve para pruebas y no escribe a cualquier persona). En las plantillas *Confirm signup* y *Magic Link*, incluir el código: `Tu código es {{ .Token }}`.
4. **Anthropic** (platform.claude.com): crear una clave de API y poner un límite de gasto mensual. Los planes Max, Ultra y Team de Claude incluyen créditos mensuales de API que se activan en claude.ai > Settings > Billing; con Free, Pro o Enterprise hay que comprar saldo.
5. **Edge Functions**: guardar esa clave como secreto `ANTHROPIC_API_KEY` y publicar la función:
   `supabase functions deploy analizar-ticket`
6. **`docs/config.js`**: poner la URL del proyecto y la clave *publishable*. Nunca la *secret*.
7. **GitHub Pages** (gratis, con el repositorio público): Settings > Pages > *Deploy from a branch* > `main` y `/docs`.
8. En cada móvil, abrir la dirección. Android: menú > *Instalar aplicación*. iPhone: Safari > Compartir > *Añadir a pantalla de inicio*.

La primera persona crea la familia e invita a las demás por correo desde «Familia». La app no envía la invitación: hay que avisarlas para que entren con ese mismo correo.

## Privacidad y gasto

- Cada familia ve solo sus tickets; las fotos no son públicas.
- La foto y el texto dictado se envían a Anthropic para leerlos. El modelo usado (Claude Opus 5.6) requiere que Anthropic conserve los datos 30 días.
- El dictado lo hace el navegador, que puede enviar el audio a Google o Apple.
- Máximo de 40 lecturas por familia y día (`LIMITE_DIARIO`). Cualquiera con la dirección de la app puede crear una cuenta y otra familia, así que conviene poner el límite de gasto del paso 4.

## Pruebas (con Deno)

    deno test --allow-read pruebas/logica_test.js
    deno test -A pruebas/permisos_test.js
    deno test -A --config supabase/functions/analizar-ticket/deno.json pruebas/funcion_test.ts
