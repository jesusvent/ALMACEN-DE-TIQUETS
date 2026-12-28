# Almacén de tickets

Web para el móvil: se hace una foto al ticket, se cuenta de viva voz qué es, y queda guardado con su garantía. Cada familia entra con su código y ve solo sus tickets. Se descargan en Excel con las fotos.

No tiene coste: usa GitHub Pages, el plan gratuito de Supabase y programas libres que funcionan en el propio móvil.

## Cómo está hecha

- `docs/`: la web. Se puede instalar en el móvil desde el navegador.
- `docs/lectura.js`: lee la foto en el móvil con Tesseract. La foto no se envía a ningún servicio de lectura.
- `docs/busqueda.js`: entiende las búsquedas. Las listas de productos parecidos están en `PARECIDOS` y se amplían añadiendo líneas.
- `supabase/`: la base de datos, con los permisos que separan a las familias.
- `pruebas/`: comprobaciones automáticas.

Mientras `docs/config.js` esté vacío, la web funciona en **modo de prueba**: guarda solo en ese dispositivo.

## Puesta en marcha

1. **Supabase** (supabase.com): crear una cuenta y un proyecto gratuito en una región europea.
2. **SQL Editor**: ejecutar `supabase/migrations/0001_inicial.sql`.
3. **Authentication > Sign In / Providers**: activar *Allow anonymous sign-ins*. Así no hacen falta correos ni contraseñas.
4. **`docs/config.js`**: poner la URL del proyecto y la clave *publishable*. Nunca la *secret*.
5. **GitHub**, con el repositorio público: Settings > Pages > *Deploy from a branch* > `main` y `/docs`.
6. Abrir la dirección en el móvil. Para instalarla, en Android: menú > *Instalar aplicación*; en iPhone: Safari > Compartir > *Añadir a pantalla de inicio*, y escribir el código dentro de la app instalada.

## El código de la familia

- Se crea solo, con 16 letras y números al azar. Quien lo tenga puede ver y cambiar los tickets de esa familia.
- Hay que guardarlo: es la única forma de entrar desde otro móvil o tras borrar la app.
- Quien creó la familia puede cambiarlo o quitar un dispositivo; al quitarlo, el código cambia solo.

## Lectura y garantía

La lectura automática acierta con fotos nítidas y falla con las borrosas o arrugadas, así que hay que comparar la ficha con la foto antes de guardar. En los datos manda lo que se dice, salvo en la fecha, que se toma del ticket.

Si no se indica la garantía, se aplica la ley española (art. 120 del RDL 1/2007): 3 años para productos nuevos comprados desde el 1-1-2022 (antes, 2), 2 años para contenido digital y 1 año, el mínimo, para segunda mano. Es para compras de particulares a un comercio.

## Devoluciones

El ticket de devolución se guarda como otro ticket, con su foto, su fecha y el importe reembolsado, y queda unido al de la compra. Se puede añadir desde la ficha de la compra («Añadir ticket de devolución») o con el botón normal: si el ticket o la voz dicen que es una devolución, la app propone la compra a la que pertenece. Se marca qué artículos se devolvieron; el resto de la compra conserva su garantía hasta que se devuelve todo. Si se borra la compra, sus devoluciones se quedan sin relacionar.

## Quién sube cada ticket

En cada ticket y en cada devolución consta el nombre de quien lo subió: el que dio al entrar en la familia o, en el modo de prueba, el que se pide al guardar el primero. No se puede cambiar después, aunque otra persona corrija el ticket, y se conserva si esa persona sale de la familia. Se puede buscar: «qué ha comprado Luis».

## Búsqueda

Con una frase, hablando o escribiendo: «búscame un suéter comprado en Navidad desde 2026», «la mirilla electrónica que no sé cuándo compré». Busca en el producto, en todos los artículos leídos del ticket, en la tienda y en lo que se dijo al guardarlo. Primero salen los que coinciden y después los relacionados.

## Excel

«Descargar todo en Excel» guarda en el dispositivo un archivo con todos los tickets y sus fotos, en cualquier momento. En ordenador y Android va a la carpeta Descargas; en iPhone y iPad se elige «Guardar en Archivos». Es una copia de ese momento: no se actualiza sola. Las devoluciones van en su propia fila, con el importe en negativo y el número del ticket de compra.

## Límites

- El plan gratuito de Supabase da 500 MB de datos y 1 GB de fotos para todas las familias juntas, y se pausa tras una semana sin uso (se reactiva desde su web).
- Cualquiera que conozca la dirección de la web puede crear una familia nueva y gastar parte de ese espacio, aunque no puede ver las demás.
- El dictado lo hace el navegador, que puede enviar el audio a Google, Microsoft o Apple.

## Pruebas (con Deno)

    deno test --no-check --allow-read pruebas/logica_test.js pruebas/busqueda_test.js pruebas/lectura_test.js pruebas/devoluciones_test.js
    deno test --no-check -A pruebas/permisos_test.js
