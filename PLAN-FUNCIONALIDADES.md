# Plan: orden, historial, sagas, ISBN y herramientas del lector

Estado: **fases 0 y 1 implementadas** (2026-11-30, ramas `feat/fase-0-base` y `feat/fase-1-orden`),
**fase 2 implementada** (2026-12-01, rama `feat/fase-2-historial`), **fase 3 implementada**
(2026-12-09, rama `feat/fase-3-sagas`), **fase 4 implementada** (2026-12-09, rama `feat/fase-4-isbn`;
la 4b, el escáner, queda aparte) y **fase 5 implementada** (2026-12-10, rama `feat/fase-5-busqueda`).
La fase 6 está pendiente.
Fecha del plan: 2026-11-30.

Incluye las funcionalidades 1, 2, 3, 5, 6 y 7. Quedan fuera la importación CSV, el resumen anual,
abandonados / lista de deseos, préstamos y la estantería compartida.

## 1. Orden de implementación

| Fase | Contenido | Tamaño | Depende de | Migración |
|---|---|---|---|---|
| 0 | Base y arreglos previos | M | — | `V11` |
| 1 | Ordenar el listado (func. 2) | S | 0 | `V12` |
| 2 | Historial de lectura y relecturas (func. 5) | L | 0 | `V13` |
| 3 | Página de sagas (func. 3) | M | 2 | `V14` |
| 4 | Alta por ISBN (func. 1) · 4b escáner | M + M | — | `V15` |
| 5 | Buscar en el libro y diccionario en PDF (func. 7) | L | 0 | — |
| 6 | Subrayados, notas y marcadores (func. 6) · 6b PDF | L + M | 0, 5 | `V16` |

Por qué este orden:

- **El historial va temprano** porque lo que hoy se pisa o no se registra no se puede reconstruir.
- **Sagas va después del historial** porque necesita saber qué es "un libro leído" cuando hay relecturas.
- **Subrayados va al final** porque reutiliza la capa de texto y el motor de búsqueda de la fase 5,
  y la cola de sincronización de la fase 0.
- **ISBN es independiente**: se puede adelantar. Los números de migración se asignan en orden de
  merge (Flyway no acepta por defecto una versión menor que otra ya aplicada).

Una rama y un PR por fase, siempre desde `origin/Develop`.

## 2. Hallazgos en el código actual que condicionan el plan

"Leído" significa que lo vi en el código pero no lo reproduje en la app.

| # | Hallazgo | Dónde | Certeza | Fase |
|---|---|---|---|---|
| H1 | El avance leído sin conexión se pierde: no se sube después y, al reabrir con red, gana la posición vieja del servidor | `reader.page.ts` (`persist`, `restorePosition`) | Leído | 0 |
| H2 | En EPUB no se guarda al salir: se pierde el último cambio si cerrás antes de 1,5 s | `reader.page.ts` (`flush` solo PDF) | Leído | 0 |
| H3 | La caché de localizaciones EPUB usa solo el id del libro: si reemplazás el archivo, el porcentaje sale mal | `epub-reader.component.ts` (`prepareLocations`) | Leído | 0 |
| H4 | Las copias offline no están atadas al usuario y se abren ante cualquier error (incluido 404): en un navegador compartido otra cuenta podría abrirlas | `ebook-cache.service.ts`, `openFromCacheOnly` | Leído | 0 |
| H5 | La caché de la API del service worker no se limpia al cerrar sesión | `ngsw-config.json`, `auth.service.ts` | **Comprobado** en build de producción (resuelto) | 0 |
| H6 | Quitar la valoración no funciona: se envía `null` y el PATCH ignora los nulos | `book-detail.page.ts` (`updateRating`) | Leído | 0 |
| H7 | Releer no queda registrado (Terminado → Leyendo conserva las fechas viejas) y volver a Pendiente las borra | `ReadingSessionService.applyStatusChange` | Leído | 2 |
| H8 | EPUB no guarda porcentaje ni página: listado y ficha no muestran su avance | `reader.page.ts` (`onLocation`) | Leído | 2 |
| H9 | Las fechas usan el día del servidor, no el tuyo | `LocalDate.now()` | Leído | 2 |
| H10 | La base de desarrollo ordena mal: `Oso, Zorro, ana, nube, Ángel, Ñandú`. Con la intercalación `es-x-icu` ordena bien | `postgres:16-alpine` | **Comprobado** con una consulta | 1 |
| H11 | Spring Data JPA 3.4.5 lanza error si se pide "nulos al final" en consultas con `Specification` | jar instalado (`QueryUtils`) | **Comprobado** | 1 |
| H12 | El filtro por categoría usa `distinct`; combinado con ordenar por rating o fecha de fin falla en Postgres | `BookSpecifications.hasCategory` | **Comprobado** (resuelto) | 1 |
| H13 | Un `sort` con un campo inexistente cae en el manejador genérico (500) | `GlobalExceptionHandler` | **Comprobado** (resuelto) | 1 |
| H14 | El README dice access 15 min, refresh 30 min e inactividad de 30 min; hoy son 24 h, 7 días y 7 días | `application.yml`, `environment.ts` | Leído | 0 |

## 3. Reglas para todas las fases

**Datos y migraciones**

- Solo cambios aditivos. Toda columna nueva `NOT NULL` lleva `DEFAULT`, para que volver a una rama
  anterior siga funcionando contra la misma base.
- Probar cada migración en un Postgres desechable (puerto 55432) antes de arrancar el backend contra
  tu base. Flyway migra solo al arrancar.
- **No vaciar nunca el bucket `mylibrary-ebooks`** (tiene tus libros reales). Pruebas con otro bucket.
- Las tablas nuevas borran en cascada con el libro y con el usuario.

**API y seguridad**

- Mismo sobre `ApiResponse`; campos nuevos opcionales (una PWA vieja en caché sigue funcionando).
- Todo endpoint verifica propietario; lo ajeno responde 404, como hoy.
- Límites de tamaño en cada texto y lote.
- **No activar `allowScriptedContent` en el lector EPUB.** El marco es del mismo origen que la app:
  un script dentro de un libro podría leer los tokens guardados en `localStorage`.

**Interfaz**

- WCAG AA, teclado, modo oscuro y móvil, como el resto del proyecto.
- APIs de navegador (cámara, IndexedDB, selección) protegidas para SSR.
- Componentes nuevos en archivos propios: `book-detail.page.ts` ya tiene 970 líneas y
  `reader.page.ts` 635.
- Respetar los presupuestos de `angular.json` (inicial 1 MB aviso, 2 MB error) con carga diferida.

**Antes de escribir código:** consultar en el catálogo de convenciones (skillhub) las guías
`angular-component` y `angular-http`; donde choquen con el código existente, avisar y decidir.

**Definición de terminado:** tests nuevos en verde, sin regresiones, probado en navegador real
(el panel integrado no dibuja frames y epub.js no termina de abrir ahí), README actualizado.

---

## Fase 0 — Base y arreglos previos

**Hecha el 2026-11-30.** Diferencias con lo planeado y notas:

- El PATCH envía `positionAgeMs` (antigüedad de la posición) en vez de `positionAt`: así no importa
  si el reloj del dispositivo está mal.
- El lector ya no guarda nada solo por abrir un libro. Antes, abrir sin conexión podía pisar un
  avance más nuevo de otro dispositivo.
- Copia de la base previa a `V11`: `mylibrary-backup-2026-11-30.dump`, en tu carpeta de usuario.
  `V11` se probó sobre esa copia restaurada: 148 libros y sus posiciones sin cambios.
- Tests: frontend 154/154; backend 133, 0 fallos, 8 omitidos (ebooks, requieren Testcontainers).
  Prueba en navegador contra servicios desechables: 28/28.
- La base del navegador pasa a la versión 2: una versión anterior de la app en el mismo navegador
  ya no puede usar las copias offline.
- Visto y **no cambiado**: si reemplazás el archivo de un libro, la copia offline vieja sigue
  teniendo prioridad hasta que la quites (conviene resolverlo con el hash de la fase 6).
- No se probó en un celular real.

### Preparación

- Actualizar `Develop` local (está 4 commits atrás; ya incluye la biblioteca 3D).
- Línea base medida el 2026-11-30: **frontend 132/132**; **backend 124 tests, 0 fallos, 20 omitidos**
  (los de Testcontainers, que no conecta con tu Docker).
- Hacer que los tests de integración acepten una base externa por variable de entorno
  (`IT_DB_URL`), para probar migraciones y consultas sin editar archivos a mano.
- Copia de la base antes de la primera migración (guardarla fuera del repo):

```powershell
docker exec mylibrary-postgres pg_dump -U mylibrary -d mylibrary -Fc -f /tmp/mylibrary.dump
```

```powershell
docker cp mylibrary-postgres:/tmp/mylibrary.dump "$HOME\mylibrary-backup.dump"
```

### Arreglos

| Hallazgo | Cambio |
|---|---|
| H1 | Cola de salida en IndexedDB (versión 2 de la base `mylibrary`): cada operación lleva id propio, usuario y hora. Se vacía al arrancar, al volver la conexión y periódicamente. 404 descarta; error de red o 5xx reintenta; solo se envía lo del usuario actual |
| H1 | `V11`: `reading_sessions.position_updated_at`. El PATCH envía `positionAt` y el servidor solo aplica una posición si es más nueva. Al abrir el lector gana la más reciente entre local y servidor |
| H2 | Guardar también el CFI al salir y al ocultarse la pestaña |
| H3 | Clave de caché con id y tamaño del archivo (en la fase 6 pasa a ser el hash) |
| H4 | Guardar `userId` en cada copia, filtrar por usuario y usar la copia solo ante error de red (estado 0), no ante 401/403/404 |
| H5 | Al cerrar sesión, borrar las cachés de datos del service worker |
| H6 | `rating: 0` significa "quitar": relajar la validación mínima y guardar `NULL` |
| H14 | Corregir el README |

La subida de la base IndexedDB tiene que contemplar una segunda pestaña abierta con la versión
anterior (`onblocked` / `onversionchange`) y conservar los libros ya guardados.

**Se da por terminada cuando:** leés en modo avión, volvés a tener red y la posición llega al
servidor; otra cuenta no puede abrir tus copias offline.

---

## Fase 1 — Ordenar el listado

**Hecha el 2026-11-30.** Notas:

- La valoración y la fecha de fin ordenan solo los libros terminados (un libro que se está
  releyendo conserva datos que no se muestran).
- Se aplicaron las decisiones recomendadas D2 y D3: autor tal como está escrito y sin ignorar
  artículos.
- La etiqueta "Ordenar por" se ve desde 1280 px; antes de eso solo la leen los lectores de pantalla.
- Cambiar el orden mantiene los resultados en pantalla mientras carga (la cabecera no pierde el
  foco) y cancela la petición anterior.
- `V12` se probó sobre una copia restaurada de la base: mismas filas y textos.
- Tests: frontend 171/171; backend 144, 0 fallos, 8 omitidos (ebooks). Probado en el panel del
  navegador con datos de prueba, a 1024 y 1366 px y en ancho de móvil.
- Visto y **no cambiado**: al volver desde una ficha, los filtros (salvo búsqueda y valoración que
  llegan por URL) se pierden; el buscador de la barra superior no hace nada si ya estás en "Mis
  libros".

### Backend

- Se mantiene `sort=campo,dirección`. Campos permitidos: `createdAt`, `title`, `author`, `pages`,
  `rating`, `finished`. Cualquier otro responde 400 (H13).
- El orden se arma dentro de una `Specification` (con `CASE` para dejar los vacíos al final en ambos
  sentidos, H11) y se pasa un `PageRequest` sin orden. No ordenar en la consulta de conteo.
- Desempate siempre por `id`, para que la paginación no repita ni salte libros.
- Quitar el `distinct` de `hasCategory` (unir por una sola categoría no duplica filas) y reutilizar
  el join de la sesión entre filtro y orden (H12).
- `V12`: intercalación `es-x-icu` en `books.title`, `books.author`, `sagas.name` y `categories.name`
  (H10). Requiere Postgres con ICU, también en producción. Comprobar que `LIKE` sigue funcionando.

### Frontend

- Selector "Ordenar por" y botón de sentido en la barra; cabeceras ordenables con `aria-sort` en la
  vista de tabla.
- Sentido por defecto: título y autor A→Z; alta, rating y fecha de fin de mayor a menor.
- El orden va en la URL (para que "volver" lo conserve) y se recuerda en `localStorage`.
- Cambiar el orden vuelve a la primera página.

### Casos a cubrir

Acentos y mayúsculas, libros sin rating / páginas / fecha, orden combinado con cada filtro,
estabilidad entre páginas y campo inválido.

**Se da por terminada cuando:** podés ordenar en tarjetas y tabla, combinado con filtros, y los
tests de integración pasan contra Postgres.

---

## Fase 2 — Historial de lectura y relecturas

**Hecha el 2026-12-01** en `feat/fase-2-historial`. Diferencias con lo planeado y notas:

- Las posiciones y fracciones se guardan como `DOUBLE PRECISION` en vez de `NUMERIC`, y
  `reading_events` suma `source_pages` para recalcular las páginas al borrar un tramo.
- Si corregís hacia atrás una página cargada a mano, solo se recorta lo anotado **a mano ese mismo
  día**; lo del lector y otros días queda. «Fue un error» recorta igual lo sumado el día en que se
  marcó terminado.
- Un libro pendiente pasa a «Leyendo» solo mientras el lector sigue abierto: mirar la primera página
  y salir no lo cambia (lo visto sí queda anotado).
- La pregunta «¿cuenta como leído?» aparece en el primer avance a mano de **cada** lectura. Los libros
  sin cantidad de páginas y los audiolibros avanzan por porcentaje.
- Pasar a Pendiente descarta la lectura actual aunque esté terminada (pide confirmación); las
  archivadas se conservan.
- `V13` se probó sobre la copia previa a `V11` restaurada (148 libros): panel, orden y filtros
  idénticos antes y después, sin historial inventado y con la versión anterior funcionando contra la
  base migrada. En la biblioteca 3D y la exportación solo cambió el orden de las categorías (el código
  no les da un orden fijo) y, en el CSV, un autor que empieza con `@` sale protegido.
- Tests: frontend 199/199; backend 185, 0 fallos, 8 omitidos (ebooks). Prueba en navegador contra
  servicios desechables: 19/19.
- Visto y **no cambiado**: `SecurityIntegrationTest.authEndpointsAreRateLimited` falla si sus seis
  peticiones caen en dos minutos distintos; las fechas de la app salen con el mes en inglés; sin
  conexión, abrir una ficha no guardada dice «Libro no encontrado».
- No se probó en un celular real.

### Modelo

`reading_sessions` sigue siendo **la lectura actual** (una por libro), así filtros, panel y 3D no se
rompen. Se agregan las lecturas archivadas y los avances.

```sql
-- V13
ALTER TABLE reading_sessions
    ADD COLUMN read_number INT NOT NULL DEFAULT 1,
    ADD COLUMN progress    NUMERIC(7,6);          -- 0..1, sirve para PDF, EPUB y papel

CREATE TABLE past_reads (                         -- lecturas completadas anteriores
    id          BIGSERIAL PRIMARY KEY,
    book_id     BIGINT NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_number INT,                              -- NULL si se cargó a mano
    start_date  DATE,
    end_date    DATE,
    rating      DOUBLE PRECISION,                 -- mismo CHECK que la sesión
    notes       TEXT,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (book_id, read_number),
    CHECK (start_date IS NULL OR end_date IS NULL OR end_date >= start_date)
);

CREATE TABLE reading_events (                     -- tramos leídos
    id           BIGSERIAL PRIMARY KEY,
    client_id    UUID   NOT NULL,                 -- reenviar no duplica
    book_id      BIGINT NOT NULL REFERENCES books (id) ON DELETE CASCADE,
    user_id      BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    read_number  INT    NOT NULL,
    day          DATE   NOT NULL,                 -- tu día local
    from_pos     NUMERIC(7,6) NOT NULL,
    to_pos       NUMERIC(7,6) NOT NULL,
    new_fraction NUMERIC(7,6) NOT NULL,           -- parte no contada antes
    pages        NUMERIC(9,2),                    -- NULL si el libro no tiene páginas
    source       VARCHAR(10)  NOT NULL,           -- READER | MANUAL
    created_at   TIMESTAMP    NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, client_id),
    CHECK (to_pos > from_pos AND from_pos >= 0 AND to_pos <= 1)
);

CREATE INDEX idx_events_user_day ON reading_events (user_id, day);
CREATE INDEX idx_events_book ON reading_events (book_id, read_number);
CREATE INDEX idx_past_reads_user ON past_reads (user_id, end_date);
```

**Lectura completada** = una fila de `past_reads` **o** la sesión actual en Terminado. Se define en
un solo servicio y lo usan estadísticas, 3D, filtros, orden, sagas y exportación.

### Cómo se cuentan las páginas

- El lector solo registra un tramo si la pantalla estuvo **visible al menos 5 segundos**. Pasar
  hojas rápido, saltar por el índice o buscar no suma.
- Se cuenta cada parte del libro **una vez por lectura**: ir y volver no infla el total.
- Los tramos contiguos se unen y se envían cada minuto, al salir y al ocultar la pestaña.
- Páginas = fracción nueva × páginas del libro (si faltan, las del PDF; en EPUB sin páginas, una
  estimación por cantidad de texto). Sin ningún dato, el día cuenta como activo pero sin páginas.
- La primera vez que cargás una página a mano se pregunta si esas páginas **cuentan como leídas** o
  solo marcan dónde estás. Así, cargar un libro por la mitad no te suma 200 páginas hoy.
- Registro manual (libros en papel): desde la ficha, con fecha editable. Si bajás el número para
  corregir un error, se recortan los tramos manuales de ese día. También se pueden borrar entradas.
- Audiolibros: avance por porcentaje manual. Medir minutos queda fuera.

### Cambios de estado

| Acción | Resultado |
|---|---|
| Pendiente → Leyendo | Fecha de inicio; el avance queda sin definir hasta el primer dato |
| Leyendo → Terminado | Fecha de fin. **No inventa páginas**: ofrece sumar las que faltaban |
| Terminado → Leyendo | Pregunta: **"Volver a leer"** (archiva, `read_number` + 1, reinicia posición) o **"Fue un error"** (quita la fecha de fin) |
| A Pendiente | Pide confirmación; limpia la lectura actual y abre un ciclo nuevo. El historial se conserva |

La valoración se mantiene en la sesión al releer y cada lectura archivada guarda la suya.

### API

| Método | Endpoint | Uso |
|---|---|---|
| GET / POST | `/api/books/{id}/reads` | Ver historial / agregar una lectura pasada a mano |
| PUT / DELETE | `/api/books/{id}/reads/{readId}` | Corregir o borrar (reemplazo completo: permite vaciar campos) |
| POST | `/api/books/{id}/reads/restart` | Volver a leer (409 si no está terminado) |
| POST | `/api/reading-events` | Lote idempotente, máximo 200, usado también por la cola offline |
| GET | `/api/books/{id}/reading-events` | Detalle de avances |
| DELETE | `/api/reading-events/{eventId}` | Deshacer una entrada |
| GET | `/api/stats/activity?today=AAAA-MM-DD` | Páginas por día, racha actual y máxima, ritmo |

El PATCH de sesión suma `progress` y `localDate` opcionales. Sin `localDate` se comporta como hoy.
Se envía la fecha en el cuerpo para no tener que abrir una cabecera nueva en CORS. El servidor
acepta días entre hoy − 90 y hoy + 1.

### Qué cambia en lo existente

| Parte | Cambio |
|---|---|
| Estadísticas | Meses, páginas totales, media de días, meta anual y recientes usan **todas las lecturas completadas**. La distribución de valoraciones cuenta una por libro (la última). Traer libros con `join fetch` |
| Panel | Racha, mapa de actividad por páginas y "a este ritmo lo terminás el…" (con al menos 3 días activos en 14). Llamada aparte para que un fallo no rompa el panel |
| Biblioteca 3D | Incluye libros con alguna lectura completada, aunque los estés releyendo |
| Filtro por rating y orden por fin | Usan la última lectura completada |
| Ficha, tarjetas y tabla | Avance desde `progress`; si no hay, página / total |
| Exportación | JSON con lecturas y avances; CSV con `timesRead` y `lastFinished`. Neutralizar celdas que empiecen con `= + - @` (hoy Excel las ejecutaría como fórmula) |
| Lector | Al leer un Pendiente lo pasa a Leyendo (con "Deshacer"); al llegar al final sugiere marcarlo terminado |

**Datos anteriores:** no existe historial diario y no se inventa. El mapa muestra para el pasado los
días en que terminaste libros, como hoy, y aclara desde cuándo mide páginas. `progress` se rellena
solo donde se puede (terminados = 1; con página y total, el cociente).

### Tests

Solapamientos, saltos, retrocesos, reenvíos duplicados, lotes fuera de orden, medianoche y zona
horaria, relectura doble, corrección manual, libro sin páginas, migración sobre una copia de tus
datos comparando las estadísticas antes y después (deben coincidir).

**Se da por terminada cuando:** releer un libro conserva ambas fechas, el panel muestra racha y
páginas reales, y las cifras históricas no cambiaron al migrar.

---

## Fase 3 — Página de sagas

**Hecha el 2026-12-09** en `feat/fase-3-sagas`. Diferencias con lo planeado y notas:

- «Terminado» es tener alguna lectura completada, como en la fase 2: un libro que estás releyendo
  cuenta como terminado y como «leyendo» a la vez, y si hay uno en lectura manda «Seguís con…».
- Las ediciones con el mismo número cuentan como un solo libro en `ownedCount`, `finishedCount` y
  `readingCount`; `bookCount` sigue siendo la cantidad real. Cada libro sin número cuenta aparte y
  ocupa los primeros huecos antes de avisar «Te falta el n.º N».
- El total que se muestra nunca baja del mayor número ni de los libros que tenés. Al unir dos sagas,
  la que queda toma el total de la otra si no tenía.
- El índice único de nombres no distingue mayúsculas pero sí tildes: «Crónicas» y «Cronicas» son
  dos sagas, y para eso está «Unir».
- En el panel van como máximo tres sagas, primero las que estás leyendo, luego las que tienen un
  siguiente y por último las que tienen un hueco.
- **La barra no cabía** a 768 y 820 px con la quinta entrada y el buscador (dos filas y 16 px de
  desborde a 768). Ahora la barra completa se ve desde 1024 px y por debajo va el menú, que suma el
  buscador.
- `V14` se probó sobre la copia previa a `V11` restaurada (148 libros, 33 sagas): Flyway aplicó de
  `V10` a `V14`, las 33 sagas coinciden con la base en libros, terminados y leyendo, el detalle de
  cada una coincide con la lista y la base rechaza totales de 0 y de 101. No se volvió a probar la
  versión anterior contra la base migrada (en la fase 2 sí; `V14` solo agrega una columna opcional).
- En tus datos 32 de las 33 sagas están leídas enteras, así que «Sigue…», los huecos y el total
  se probaron con datos de prueba y no con los tuyos.
- Tests: frontend 243/243; backend 227, 0 fallos, 8 omitidos (ebooks). Prueba en navegador contra
  servicios desechables: 26/26 (panel, barra de 768 a 1280 px, lista, detalle, editar, unir,
  reordenar, eliminar, caché del service worker, móvil y modo oscuro, sin errores de JavaScript).
- No se probó en un celular real.

### Datos y API

- `V14`: `sagas.total_books` opcional (1–100). Permite decir "es una trilogía" aunque tengas dos.
- `GET /api/sagas` suma `finishedCount`, `readingCount`, `totalBooks`, portadas y `nextBook`
  (una consulta agregada, sin una por saga).
- `GET /api/sagas/{id}`: libros ordenados con su estado.
- `PUT /api/sagas/{id}`: nombre y total. Nombre repetido → 409 (ya hay índice único sin distinguir
  mayúsculas).
- `PUT /api/sagas/{id}/order`: reordenar en bloque.
- `POST /api/sagas/{id}/merge`: unir dos sagas escritas distinto.
- `DELETE /api/sagas/{id}`: los libros pasan a autoconclusivos y se limpia su número.

### "El siguiente a leer"

1. Si hay uno en Leyendo: "Seguís con…".
2. Si no, el primero por número sin ninguna lectura completada. Los sin número van al final.
3. Si falta un número anterior (tenés el 1 y el 3): avisar "Te falta el 2" en vez de saltar al 3.
4. Dos libros con el mismo número (ediciones) cuentan como uno.
5. En el panel solo aparecen sagas empezadas y sin terminar.

### Frontend

- Rutas `/sagas` y `/sagas/:id`, perezosas. Progreso sobre `total_books` o, si no está, sobre los
  que tenés (indicándolo).
- Entrada "Sagas" en la barra: es la quinta junto al buscador, revisar el ancho intermedio.
- Bloque "Seguí tus sagas" en el panel (máximo 3) y enlace desde la ficha.
- La etiqueta bilogía / trilogía usa el total cuando existe.
- Añadir `/api/sagas/*` a la caché del service worker.

Casos: saga de un libro, sin números, huecos, duplicados, saga que queda vacía (ya se borra sola).

**Se da por terminada cuando:** ves el progreso de cada saga y el panel sugiere bien el siguiente,
incluidos huecos y relecturas.

---

## Fase 4 — Alta por ISBN

**Hecha el 2026-12-09** en `feat/fase-4-isbn`. Diferencias con lo planeado y notas:

- **Solo Open Library** (D5): sin una clave de Google Books no hay cliente ni `GOOGLE_BOOKS_API_KEY`.
  Los servicios entran por la interfaz `IsbnProvider`, así que sumar uno es agregar una clase.
- **Portadas por enlace** (D6): se guarda `covers.openlibrary.org/b/id/{id}-L.jpg` y la vista previa
  la pide con `referrerpolicy="no-referrer"`. La cadena real da 2 redirecciones; el descargador de la
  biblioteca 3D sube de 3 a 5 (margen) y tiene tests de 2 y de 5.
- **Dos consultas por ISBN**: la edición (`/isbn/{isbn}.json`, que responde 302 a la ficha y solo se
  sigue si queda en el mismo servidor, hasta 2 veces) y `/search.json?isbn=` para los autores. Páginas
  y portada salen de la edición (la portada, si falta, de la obra). Los autores, de la obra de la
  edición: si entre varios resultados no se la reconoce, el autor queda vacío antes que poner el de
  otro libro. Si la edición llega y la búsqueda falla, se muestra sin autor y **no se guarda en la
  caché**.
- Comprobado contra el servicio real: un ISBN que Open Library no tiene responde **404 con una página
  HTML**, no con JSON; el cuerpo no se lee. Con el ISBN-10 y el ISBN-13 de un mismo libro sale lo
  mismo, y el título viene con la ñ descompuesta, que se normaliza a NFC.
- Límites: 30 búsquedas por minuto por usuario (ventana fija; se identifica por la sesión, no por la
  IP; 429 con `Retry-After`) y un freno global hacia Open Library de 1 petición por segundo, o 3 si se
  configura `OPENLIBRARY_CONTACT`. Si el turno queda a más de 3 s, responde 502 «ocupada».
- Sin contacto el cliente se llama `isbn-lookup/1.0`, un nombre genérico; con contacto se agrega entre
  paréntesis, limpiado de lo que no puede ir en una cabecera.
- Extra del EPUB hecho: al importarlo o adjuntarlo se toma el ISBN de sus `dc:identifier` (válido y
  llevado a ISBN-13); un PDF no trae ISBN. Solo rellena si el libro no tenía uno.
- **En tus datos** (copia previa a `V11`): de 68 libros con ISBN escrito, 29 son válidos y 39 no pasan
  la validación: son números de 13 cifras que empiezan con 978 o 979 pero con el dígito de control
  equivocado, sin patrón (no es un error sistemático). Esos no se detectan como duplicados y, al
  editar el libro, el botón «Buscar» dice que el ISBN no es válido hasta que se corrija.
- `V15` y la detección de duplicados se probaron sobre esa copia, con el servicio externo de mentira:
  de `V10` a `V15`, tabla vacía, los 29 ISBN válidos se reconocen (también escritos tal cual, con
  guiones o como ISBN-10) y los 39 se rechazan con 400, y los libros no cambian.
- Tests: backend 348, 0 fallos, 8 omitidos (ebooks); frontend 289/289. Prueba en navegador contra
  servicios desechables: 36/36 (alta, vista previa, reemplazo campo por campo, duplicado, edición,
  ISBN desconocido, servicio caído, sin conexión, límite, móvil en modo oscuro, sin errores de
  JavaScript). Además, una consulta real de tres ISBN a Open Library para ver las respuestas de verdad.
- No se probó en un celular real ni se hizo el escáner (4b, D7).

### Proveedores (comprobado el 2026-11-30)

| | Open Library (principal) | Google Books (opcional) |
|---|---|---|
| Clave | No | **Sí**: sin clave la prueba respondió 429 |
| Límite | 1 petición/s anónima, 3/s identificada con nombre y contacto | Cuota del proyecto de Google Cloud |
| Datos | Título, autores, páginas, portada | Suele sumar descripción |
| Condiciones | Cachear, no descargar en masa, enlace de vuelta | Atribución obligatoria, no alterar resultados, no cobrar por la app |

Detalles de Open Library vistos en respuestas reales:

- Combinar `search.json?isbn=` (nombres de autores) con `/isbn/{isbn}.json` (datos de la edición:
  páginas y portada). Cada una puede apuntar a una edición distinta: manda la de `/isbn/`.
- Ninguna de las consultas por ISBN probadas trajo **descripción**.
- Hay títulos con la ñ descompuesta: normalizar a NFC.
- El campo `series` puede ser la **colección editorial** ("Letras hispánicas"): no usarlo como saga.
- La API antigua `/api/books` está marcada como legada: no usarla.
- La licencia de datos y portadas no figura en las páginas consultadas.

### Backend

- Mismo patrón que el diccionario: `service/isbn/` (servicio, un cliente por proveedor,
  propiedades), `IsbnController`, a través de `LibraryFacade`.
- `GET /api/isbn/{isbn}` → `{ isbn13, found, title, author, pages, imageUrl, description, source,
  sourceUrl, existingBookId }`.
- Validar dígito de control ISBN-10/13, quitar guiones y espacios, convertir a ISBN-13.
- `existingBookId`: avisar si ya tenés el libro, comparando ISBN normalizados.
- `V15`: tabla `isbn_cache` (90 días si se encontró, 7 si no; nunca cachear errores).
- Freno global hacia Open Library y límite por usuario (p. ej. 30/min). El limitador actual solo
  cubre `/api/auth/` y confía en `X-Forwarded-For`: no reutilizarlo tal cual.
- Recortar a los límites de `BookRequest` (255, 500, 5000; páginas 1–100000).
- Direcciones base fijas, tiempo de espera 5 s, sin reintentos ante 429.
- Variables nuevas, vacías por defecto: `OPENLIBRARY_CONTACT` (lo que quieras publicar como
  contacto) y `GOOGLE_BOOKS_API_KEY` (nunca en el repo).

| Situación | Respuesta |
|---|---|
| ISBN mal formado | 400 |
| No existe | 200 con `found: false` |
| Proveedor caído o con cuota agotada | 502; probar el otro si está configurado |
| Demasiadas consultas del usuario | 429 |

### Portadas

Guardar la URL por **identificador de portada** (`/b/id/{id}-L.jpg`): las pedidas por ISBN están
limitadas a 100 cada 5 minutos. La URL probada redirige 2 veces a archive.org y el descargador que
usa la biblioteca 3D admite 3: dejar un test y considerar subirlo a 5.

### Frontend

- Bloque "Buscar por ISBN" arriba del alta y botón junto al campo al editar.
- Vista previa antes de aplicar. Solo rellena campos vacíos; reemplazar es campo por campo.
- No asignar categorías automáticamente (los temas vienen en inglés y con ruido).
- Sin conexión, botón deshabilitado con explicación. Sin resultados, seguir a mano.
- Extra barato: leer el ISBN de los metadatos del EPUB al importarlo.

### Fase 4b — Escanear con la cámara

- La cámara exige HTTPS o `localhost`: desde el celular por la IP de tu red **no va a abrir**. Hoy
  solo existe `environment.ts` apuntando a `localhost`; falta configuración de despliegue.
- Alternativa que no exige HTTPS: subir o sacar una foto y decodificarla.
- El detector nativo no está en Firefox y en Safari de iOS viene desactivado. Usar el paquete
  `barcode-detector` (MIT) con el archivo `.wasm` **servido por la app**: por defecto lo baja de un
  CDN. Cargarlo solo al abrir el escáner y medir su peso.
- Aceptar solo EAN-13 que empiece con 978 o 979; apagar la cámara al cerrar; permiso denegado y
  equipo sin cámara con mensaje claro; ingreso manual siempre disponible.

Tests con respuestas grabadas, sin llamar a los servicios reales.

**Se da por terminada cuando:** cargar un libro por ISBN rellena los datos, avisa duplicados y
degrada bien si el proveedor falla.

---

## Fase 5 — Buscar en el libro y diccionario en PDF

**Hecha el 2026-12-10** en `feat/fase-5-busqueda`. Diferencias con lo planeado y notas:

- **Un solo motor de comparación** (`core/utils/search-text.ts`) para EPUB y PDF: sin tildes ni
  mayúsculas, la ñ se conserva, ligaduras separadas, guiones blandos y caracteres de ancho cero
  fuera, comillas y guiones tipográficos unificados, espacios colapsados. Cada letra normalizada
  recuerda su lugar en el texto original, así el extracto y la marca salen del texto tal como está
  escrito. Un separador de bloque impide que una coincidencia cruce dos párrafos. Mínimo 2 letras y
  tope de 200 (se pide uno más para saber si había más).
- **EPUB (5.1)**: cada sección se carga aparte (`book.load`), se recorren sus nodos de texto y el
  CFI sale de `section.cfiFromRange`, sin tocar el documento que está en pantalla (un test lo
  comprueba y otro va y vuelve del CFI a la palabra). Encuentra palabras partidas entre nodos
  («can<b>ci</b>ón»), con guion blando y con ligadura.
- **PDF (5.2 y 5.3)**: cada página es una caja con lienzo, capa de texto de pdf.js (`TextLayer`) y
  una capa de rectángulos. De `pdf_viewer.css` se copiaron solo las reglas `.textLayer`, aplanadas
  (sin CSS anidado). El modo continuo ahora libera las páginas lejanas: recorriendo las 40 páginas
  de prueba nunca hubo más de 3 lienzos vivos. El seguimiento del scroll mide con
  `getBoundingClientRect` contra el contenedor. Se pasan `cMapUrl`, `standardFontDataUrl`,
  `wasmUrl` e `iccUrl`, y `angular.json` copia esas cuatro carpetas a `/assets/pdfjs` (unos 4 MB
  más en `dist`). En el service worker van como grupo **perezoso**: se guardan la primera vez que se
  piden, no al instalar, así que un PDF que necesite un recurso que nunca se pidió con conexión no
  lo tendrá sin conexión.
- **Búsqueda en PDF**: un guion al final de línea seguido de minúscula se trata como guion blando
  («pala-bra» se encuentra como «palabra»). Cede el hilo cada 12 ms, muestra el avance
  («120 de 900 páginas») y se cancela.
- **Diccionario en PDF**: se reutiliza `extractWord` y se suma `wordFromSelection`, que une las
  palabras cortadas con guion al final de línea. En el celular no hay un doble clic confiable, así
  que se escucha el cambio de selección (con 350 ms de espera) y vale también seleccionar con el
  dedo. El deslizamiento para pasar de página se ignora si hay texto seleccionado o la página tiene
  scroll horizontal.
- **PDF escaneado**: se mira el texto de hasta seis páginas repartidas (1, 2, 3, la del medio y las
  dos últimas); si no hay, el diccionario y la búsqueda avisan «parece un PDF escaneado». Sin
  reconocimiento óptico.
- **Panel único** con tres pestañas (Índice, Buscar, Diccionario), siempre montado y oculto cuando
  está cerrado para no perder la búsqueda ni la palabra al cambiar de pestaña. Por debajo de
  1024 px va encima del libro y se aparta al elegir un resultado o un capítulo. En el celular, el
  menú «Más» trae el tamaño de letra (o el zoom), el tema y la descarga. `Ctrl+F` (o `Cmd+F`) abre
  la búsqueda, también con el foco dentro del marco del EPUB, y `Escape` cierra primero el panel.
  Los textos nuevos están en «tú», como el resto del lector.
- **Modo exploración**: ir a un resultado no guarda la posición ni cuenta como lectura hasta que
  sigas leyendo ahí. Aparece «Volver a donde estabas» / «Seguir leyendo aquí». En EPUB la
  coincidencia queda marcada 3,5 s; en PDF, con un rectángulo sobre la palabra.
- **Contraste**: una auditoría automática de todo el texto del panel y de la barra de exploración
  (mínimo 4,5:1, en claro y oscuro) encontró cuatro textos de la interfaz nueva por debajo, y se
  corrigieron: los botones de la barra de exploración (4,3:1) y la marca del resultado (4,48:1) en
  oscuro, y la etiqueta del capítulo (4,43:1) en claro. **Queda el botón «Buscar»**: usa la clase
  compartida `.btn-primary`, que en modo oscuro da 2,82:1 (texto casi negro sobre el marrón del
  acento). No se cambió aquí porque toca todos los botones principales de la app en oscuro, y no se
  midió en las otras pantallas.
- Medido con libros generados para la prueba, no con los tuyos: buscar «cancion» en un PDF de
  600 páginas tardó 4,5 s y en un EPUB de 300 secciones, 1,9 s; durante la búsqueda el cuadro más
  lento de la pantalla fue de 18 ms.
- Tests: frontend 435/435 (eran 289); el backend no cambió y no se volvió a correr. Prueba en
  navegador contra servicios desechables: 47/47 (Ctrl+F, resultados con tildes, mayúsculas, ñ,
  guion blando, ligadura y palabra partida entre nodos; exploración y vuelta sin tocar la posición
  guardada ni las lecturas; índice; doble clic en EPUB y en PDF; rectángulo sobre la palabra; modo
  continuo liberando páginas; PDF escaneado; contraste en claro y oscuro; móvil con el menú «Más»;
  selección de una palabra de un PDF; sin errores de JavaScript) y otra de libros grandes, 5/5.
- No se probó en un celular real: en el emulador de 390 px la palabra del PDF se seleccionó por
  código, no con el dedo, así que el comportamiento del asa de selección en iOS y Android queda sin
  confirmar. Tampoco se probó con tus EPUB y PDF reales.

Según mis notas tus ebooks reales son EPUB, así que el orden interno es: **5.1** búsqueda EPUB,
**5.2** texto seleccionable y diccionario en PDF, **5.3** búsqueda PDF.

### Base común

- Normalizar para comparar: sin tildes ni mayúsculas, ligaduras ("ﬁ") separadas, guiones blandos
  fuera, espacios colapsados. **La ñ se conserva** ("año" no debe encontrar "ano").
- Guardar la correspondencia entre texto normalizado y original para marcar el lugar exacto.
- **Modo exploración:** hoy cualquier salto cambia tu posición guardada. Al navegar por resultados
  no se guarda ni cuenta como lectura hasta que sigas leyendo ahí; botón "Volver a donde estabas".

### 5.1 EPUB

- Motor propio por sección: cargar, recorrer los nodos de texto, concatenar, buscar, generar el CFI
  y descargar la sección. El `find` de epub.js no cruza nodos ni ignora tildes, y su `search`
  devuelve como mucho una coincidencia por ventana de nodos.
- Resultados progresivos con capítulo y extracto, cancelables, mínimo 2 letras, tope de 200.
- Ceder el hilo entre secciones y comprobar que descargar una no afecta a la que está en pantalla.
- Al saltar, reutilizar `displaySettled` y marcar la coincidencia un momento.

### 5.2 Texto y diccionario en PDF

- Usar `TextLayer` de pdf.js 6.3 sobre cada lienzo, con **solo las reglas `.textLayer`** de
  `pdf_viewer.css` (el archivo entero es enorme). Usan CSS anidado: verificar el build.
- Cada página pasa a ser un contenedor con lienzo y texto. El seguimiento del scroll usa
  `canvas.offsetTop`: tiene que medir el contenedor o dejará de funcionar.
- Liberar páginas lejanas (hoy el modo scroll nunca las libera) y cancelar capas al pasar rápido.
- Pasar `cMapUrl`, `standardFontDataUrl` y `wasmUrl`, copiar esos recursos en `angular.json` y
  sumarlos a la caché offline.
- El deslizamiento para pasar página se ignora si hay texto seleccionado o zoom horizontal.
- Diccionario: reutilizar `extractWord`, unir palabras cortadas con guion al final de línea y quitar
  el aviso de que en PDF no se puede seleccionar.
- PDF escaneado (sin texto): avisarlo. Reconocimiento óptico queda fuera.

### 5.3 PDF

Texto por página bajo demanda con progreso ("120 de 900") y cancelación; marcar con rectángulos
sobre la página (se reutilizan en la 6b).

### Interfaz

- La barra del lector ya está llena: en móvil, menú "Más".
- Un solo panel lateral con pestañas (índice, búsqueda, diccionario); en móvil superpuesto.
- `Ctrl+F` abre la búsqueda (también dentro del marco del EPUB). `Escape` cierra primero el panel.

**Se da por terminada cuando:** encontrás "cancion" en "canción" en tus EPUB, saltás sin perder tu
lugar y el doble clic en PDF abre la definición, en computadora y celular.

---

## Fase 6 — Subrayados, notas y marcadores

### 6.0 Prueba previa obligatoria

Antes de construir: comprobar en un iPhone y un Android reales que la selección dentro del marco
aislado de epub.js dispara eventos. En iOS es un riesgo conocido que no pude confirmar. Si falla, se
replantea la interacción **sin** habilitar scripts.

### Modelo (`V16`)

- `books.ebook_sha256`, calculado al subir; en los existentes, la primera vez que se abren.
- Tabla `annotations`: `client_id` (UUID, único por usuario), libro, tipo (`HIGHLIGHT` o
  `BOOKMARK`), formato, `ebook_sha256`, `cfi` o página + rectángulos relativos (0–1), cita (hasta
  2000), texto anterior y posterior (para volver a ubicarla), nota (hasta 5000), color (lista
  cerrada), capítulo, posición para ordenar, creada, actualizada y `deleted_at` (borrado lógico,
  para sincronizar).
- Una nota es un subrayado o un marcador con texto.

### API

| Método | Endpoint |
|---|---|
| GET | `/api/books/{id}/annotations` |
| PUT / DELETE | `/api/books/{id}/annotations/{clientId}` (idempotentes) |
| GET | `/api/annotations?search=&bookId=&type=&color=&page=` |
| GET | `/api/annotations/export?format=md` (también `csv` y `json`) |

Tope por libro (p. ej. 2000) y validación del formato CFI.

### Lector EPUB

- Al seleccionar: **Subrayar** (4 colores), **Nota**, **Definir**, **Copiar**. Con el diccionario ya
  abierto, una sola palabra se sigue buscando al instante, como hoy.
- En pantallas táctiles, barra inferior (el menú nativo taparía un globo). Esperar a que la
  selección se estabilice.
- Marcador con botón y tecla `B`; panel con pestañas Marcadores y Subrayados.
- Cuidados con epub.js 0.3.93: no agregar dos veces el mismo CFI (duplica); `remove` sin ninguna
  vista cargada deja una referencia colgada que rompe el siguiente dibujado; verificar que las marcas
  se recolocan al cambiar letra, tamaño o tema; colores legibles en claro y oscuro.
- El color no es la única señal (accesibilidad): icono en las que tienen nota.

### Mis citas (`/quotes`)

Agrupadas por libro, con búsqueda y filtros, copiar, abrir en el punto exacto
(`/books/:id/read?at=…`) y exportar. Se incluyen en la exportación general.

### Sin conexión y sincronización

- Copia local por usuario más la cola de la fase 0. Al abrir se combina lo del servidor con lo
  pendiente.
- Conflicto entre dispositivos: gana la edición más reciente; un borrado no "resucita".
- Estas rutas **no** entran en la caché del service worker.

### Cambios sobre el archivo o el libro

| Caso | Comportamiento |
|---|---|
| Se reemplaza el archivo, mismo hash | Todo sigue igual |
| Hash distinto | Reubicar buscando la cita (motor de la fase 5); las que no aparezcan quedan en la lista como "sin ubicación" |
| Se quita el archivo | Las citas se conservan |
| Se borra el libro | Se borran; la confirmación dice cuántas son y ofrece exportar (hoy solo menciona la sesión) |

Las citas y notas se muestran siempre como texto, nunca como HTML; escaparlas en Markdown y CSV.

### 6b — PDF

Mismo modelo con rectángulos relativos (aguantan el zoom); primera versión sin selecciones que
crucen páginas.

**Se da por terminada cuando:** subrayás en el celular sin conexión, aparece en la computadora, se
mantiene al cambiar el tamaño de letra y podés exportarlo.

---

## 4. Riesgos

| Riesgo | Mitigación |
|---|---|
| La migración del historial altera estadísticas | Copia previa y comparación antes / después |
| El conteo de páginas se siente injusto (lectura muy rápida o muy lenta) | Umbral en una constante, entradas editables |
| Selección en iOS no funciona | Prueba 6.0 antes de invertir |
| Marcas de epub.js desalineadas (versión sin cambios grandes hace tiempo) | Capa propia que las redibuje; la cita guardada permite reubicar |
| PDF grandes consumen memoria con la capa de texto | Ventana de páginas activas |
| Open Library lento o caído | Caché, tiempo de espera y alta manual siempre posible |
| Pruebas del lector imposibles en el panel integrado | Lista de verificación en navegador real y celular por fase |
| Alcance grande | Cada fase se entrega sola; 4b y 6b se pueden posponer |

## 5. Decisiones para aprobar

Si no decís otra cosa, uso la columna "Recomendado".

| # | Pregunta | Recomendado |
|---|---|---|
| D1 | ¿Una relectura cuenta para la meta anual? | Sí |
| D2 | ¿Ordenar autor por apellido? | No: nombre tal como está escrito (adivinar apellidos dobles falla) |
| D3 | ¿Ignorar "El / La" al ordenar títulos? | No |
| D4 | ¿Pasar a Leyendo solo al leer en el lector? | Sí, con "Deshacer" |
| D5 | ¿Usar también Google Books? | Solo si creás una clave; empezar con Open Library |
| D6 | ¿Portadas por enlace o copiadas al servidor? | Enlace (más simple; Open Library ve tu IP al mostrarlas) |
| D7 | ¿Escáner en la primera entrega de ISBN? | No, va en 4b |
| D8 | Al seleccionar en EPUB, ¿barra de acciones en vez de definir directo? | Barra (directo si el diccionario está abierto) |
| D9 | ¿Subrayado en PDF? | Después de EPUB (6b) |

## 6. Fuera de este plan

- Fase 8 pendiente de la biblioteca 3D ([PLAN-LIBRERIA-3D.md](PLAN-LIBRERIA-3D.md)): la cerraría
  antes o en paralelo; la fase 2 toca su consulta.
- Integración continua (no hay `.github/`), despliegue de producción y búsqueda sin tildes en el
  listado.

## 7. Fuentes externas (consultadas el 2026-11-30)

- Open Library: [API y límites](https://openlibrary.org/developers/api),
  [libros](https://openlibrary.org/dev/docs/api/books),
  [portadas](https://openlibrary.org/dev/docs/api/covers)
- Google Books: [uso de la API](https://developers.google.com/books/docs/v1/using),
  [marca y atribución](https://developers.google.com/books/branding)
- Escáner: [soporte de BarcodeDetector](https://caniuse.com/mdn-api_barcodedetector),
  [paquete barcode-detector](https://npmjs.com/package/barcode-detector)
