# API REST

[← Volver al README](../README.md)

Todas las respuestas usan el sobre `{ success, message, data, timestamp }`.

Los endpoints de `/api/auth/*` tienen rate limiting (10 peticiones/minuto por IP). El resto requiere
`Authorization: Bearer <accessToken>` (rol `USER`). Tokens: access 24 h, refresh 7 días. La sesión se
cierra tras 7 días de inactividad (auto-logout en el frontend + caducidad del refresh token en el backend).

## Autenticación

| Método | Endpoint | Descripción |
|---|---|---|
| POST | `/api/auth/register` | Registro (devuelve access + refresh token) |
| POST | `/api/auth/login` | Login |
| POST | `/api/auth/refresh` | Renovar tokens |
| POST | `/api/auth/forgot-password` | Pide el enlace de recuperación por email. Responde siempre 200 con el mismo mensaje (no revela si el email existe) |
| POST | `/api/auth/reset-password` | `{ token, newPassword }`: token de un solo uso que caduca a los 30 min; en BD solo se guarda su hash SHA-256 |

## Libros

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/books` | Listado paginado. Filtros: `status`, `category`, `type`, `author`, `search`, `saga`, `rating`, `page`, `size`. Orden: `sort=campo,asc\|desc` (se puede repetir) por `createdAt` (por defecto, descendente), `title`, `author`, `pages`, `rating` o `finished`; otro campo responde 400. Los libros sin el dato van al final. La valoración y la fecha de fin solo cuentan en los libros con alguna lectura completada (terminados o con lecturas anteriores) |
| POST / GET / PUT / DELETE | `/api/books[/{id}]` | CRUD de libros |
| GET | `/api/books/shelf` | Todos los libros leídos alguna vez (aunque se estén releyendo), sin paginar, para la biblioteca 3D (`/shelf` en el frontend; la sala se genera con los scripts de `tools/blender/`) |
| GET | `/api/books/{id}/cover` | Portada del libro (subida o externa) servida por la API. Las externas se descargan con protección SSRF: solo http/https estándar hacia direcciones públicas, imágenes de hasta 5 MB |
| POST | `/api/upload/image` | Subida de portada (multipart, máx. 5 MB) |
| GET | `/api/images/{filename}` | Servir imágenes subidas (público) |

## Sesión de lectura e historial

| Método | Endpoint | Descripción |
|---|---|---|
| GET / PATCH | `/api/books/{id}/session` | Sesión de lectura (estado, fechas, rating 0.5–5 en pasos de media estrella —`0` lo quita—, notas, página actual o CFI, avance `progress` de 0 a 1). Con `positionAgeMs` (cuánto hace que se leyó la posición), un avance que llega tarde no pisa uno más nuevo; la posición de una lectura anterior (`readNumber`) se ignora. `localDate` fija el día (hoy − 90 a hoy + 1) y `countPages: true` anota como leído lo avanzado a mano. Pasar a `PENDING` descarta la lectura actual; `FINISHED` → `READING` corrige una marca por error |
| GET / POST | `/api/books/{id}/reads` | Historial de lecturas completadas / añadir una anterior |
| PUT / DELETE | `/api/books/{id}/reads/{readId}` | Corregir (se reemplaza entera) o borrar una lectura anterior |
| POST | `/api/books/{id}/reads/restart` | Volver a leer: archiva la lectura terminada y empieza otra (409 si no está terminado) |
| GET | `/api/books/{id}/reading-events` | Tramos leídos de un libro |
| POST | `/api/reading-events` | Lote de hasta 200 tramos (`clientId`, `bookId`, `day`, `from`, `to`); reenviarlo no duplica y los inválidos se informan aparte |
| DELETE | `/api/reading-events/{eventId}` | Borrar un tramo |

## Categorías y sagas

| Método | Endpoint | Descripción |
|---|---|---|
| GET / POST / PUT / DELETE | `/api/categories[/{id}]` | CRUD de categorías (las predefinidas no se pueden modificar/eliminar) |
| GET | `/api/sagas` | Sagas del usuario por nombre, cada una con `bookCount`, `ownedCount` (una vez por número: las ediciones del mismo número cuentan como una), `totalBooks`, `finishedCount` (con alguna lectura completada, aunque se esté releyendo), `readingCount`, `covers` y `nextBook`. En libros, `saga` (nombre) y `sagaOrder` agrupan; filtro `?saga=<id\|none>` (`none` = autoconclusivos) |
| GET / PUT / DELETE | `/api/sagas/{id}` | La saga con sus libros ordenados por número (los que no lo tienen, al final) y su estado / cambiar el nombre y el total de libros (`totalBooks`, 1–100 o vacío; nombre repetido → 409) / eliminarla: sus libros pasan a autoconclusivos y pierden el número |
| PUT | `/api/sagas/{id}/order` | `{ bookIds }`: todos los libros de la saga en el orden nuevo; reciben los números 1, 2, 3… |
| POST | `/api/sagas/{id}/merge` | `{ sagaId }`: pasa los libros de esa saga a esta y la elimina (sirve para una saga escrita de dos formas) |

## ISBN

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/isbn/{isbn}` | Datos de un libro por su ISBN, para rellenar el alta. Acepta ISBN-10 o ISBN-13, con o sin guiones o «ISBN:»; valida el dígito de control y lo lleva todo a ISBN-13. Responde `{ isbn13, found, title, author, pages, imageUrl, description, source, sourceUrl, existingBookId }`: consulta Open Library (la edición y los autores) y guarda el resultado en `isbn_cache` (90 días si lo encontró, 7 si no existe; los errores y los resultados incompletos no se guardan). `existingBookId` es un libro tuyo con el mismo ISBN aunque lo hayas guardado con guiones o como ISBN-10. ISBN mal formado → 400; no existe → 200 con `found: false`; el servicio no responde o rechaza → 502; más de 30 búsquedas por minuto → 429 con `Retry-After` |

## Ebooks

| Método | Endpoint | Descripción |
|---|---|---|
| POST | `/api/books/{id}/ebook` | Adjuntar/sustituir un PDF o EPUB (multipart `file`, máx. 100 MB, validado por contenido). Rellena título/autor/páginas/ISBN vacíos con los metadatos del archivo (el ISBN, solo de un EPUB) |
| POST | `/api/books/ebook` | Crear un libro digital a partir del archivo (`file` + `title`/`author` opcionales) |
| GET | `/api/books/{id}/ebook` | Stream del ebook para el lector (soporta `Range` → 206/416) |
| GET | `/api/books/{id}/ebook/download` | Descarga del original (`Content-Disposition: attachment`) |
| DELETE | `/api/books/{id}/ebook` | Quitar el archivo (el libro se conserva) |

## Estadísticas, exportación y perfil

| Método | Endpoint | Descripción |
|---|---|---|
| GET | `/api/stats/dashboard` | Total de libros, por estado, páginas leídas, libros/mes, media de días por libro. Cuenta todas las lecturas completadas, relecturas incluidas |
| GET | `/api/stats/activity?today=AAAA-MM-DD` | Páginas por día del último año, racha actual y máxima, y fecha estimada de fin de los libros en curso |
| GET | `/api/export/csv` · `/api/export/json` | Exportación de datos. El JSON incluye lecturas y tramos; el CSV, `timesRead` y `lastFinished`, con las celdas que parecen fórmulas neutralizadas |
| GET / PATCH | `/api/profile` | Perfil del usuario |
| PATCH | `/api/profile/password` | Cambio de contraseña (requiere la actual; devuelve 400 si no es correcta) |
