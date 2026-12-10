# 📚 MyLibrary

Aplicación web completa de gestión de biblioteca personal multiusuario.

- **Backend:** Java 21 · Spring Boot 3.4 · Spring Security (JWT) · Spring Data JPA · PostgreSQL · Flyway · MapStruct
- **Frontend:** Angular 20 (standalone components + Signals) · SSR con `@angular/ssr` · Tailwind CSS · Chart.js
- **Infraestructura:** Docker Compose para PostgreSQL

## Puesta en marcha

### 1. Base de datos

```bash
docker compose up -d
```

Levanta PostgreSQL 16 en `localhost:5433` (BD `mylibrary`, usuario/contraseña `mylibrary`). Se usa el
puerto 5433 porque el 5432 lo ocupa una instalación nativa de PostgreSQL en la máquina de desarrollo.
Títulos, autores, sagas y categorías se ordenan con la intercalación `es-x-icu`, así que en producción
hace falta un PostgreSQL compilado con ICU (las imágenes oficiales lo están).

También levanta **MinIO** (almacenamiento S3-compatible para los ebooks): API en `localhost:9000` y
consola web en `localhost:9001` (usuario `mylibrary`, contraseña `mylibrary123`). El backend crea el
bucket `mylibrary-ebooks` al arrancar. En producción se apunta a AWS S3 real con las variables
`EBOOK_S3_BUCKET`, `EBOOK_S3_REGION`, `EBOOK_S3_ENDPOINT` (vacío = AWS), `EBOOK_S3_ACCESS_KEY` y
`EBOOK_S3_SECRET_KEY` (o la cadena de credenciales por defecto del SDK: perfil, rol IAM…).

Y **Mailpit**, un servidor SMTP de pruebas que captura los correos (recuperación de contraseña) sin
enviarlos: bandeja web en `localhost:8025`. En producción se configura un SMTP real con `MAIL_HOST`,
`MAIL_PORT` (587), `MAIL_USERNAME`, `MAIL_PASSWORD` y `MAIL_FROM`; y `FRONTEND_URL` para que el enlace
del correo apunte a la app desplegada.

La búsqueda por ISBN usa **Open Library** (API pública, sin clave ni cuenta). `OPENLIBRARY_CONTACT` es
opcional: lo que quieras publicar como contacto (p. ej. un correo) va en la cabecera `User-Agent` y Open
Library sube de 1 a 3 peticiones por segundo el límite de quien se identifica. Vacío = anónimo, con un
nombre de cliente genérico. Las portadas se guardan como enlace a `covers.openlibrary.org`: Open Library
ve la IP de quien las muestra.

### 2. Backend

```bash
cd backend
mvn spring-boot:run
```

API disponible en `http://localhost:8080`. Flyway crea el esquema y las 8 categorías predefinidas al arrancar. Perfil activo por defecto: `dev` (ver `application.yml`; el perfil `prod` toma la configuración de variables de entorno `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`, `JWT_SECRET`).

### 3. Frontend

```bash
cd frontend
npm install
npm start          # dev server en http://localhost:4200
```

Para SSR en producción:

```bash
npm run build
npm run serve:ssr  # http://localhost:4000 (incluye /sitemap.xml dinámico)
```

El SSR solo renderiza para los hosts de `security.allowedHosts` en `angular.json` (protección SSRF de
Angular): en producción añade ahí el dominio real. El service worker (PWA) se registra únicamente en
builds de producción.

## Tests

```bash
# Backend: unitarios (JUnit 5 + Mockito) + integración (Testcontainers, requiere Docker)
cd backend && mvn test          # mvn verify aplica el umbral de cobertura JaCoCo (70 %)

# Frontend: Jasmine + Karma
cd frontend && npm test -- --watch=false --browsers=ChromeHeadless
```

Los tests de integración usan Testcontainers y se omiten automáticamente si Docker no está disponible.
Los que solo necesitan PostgreSQL pueden usar en su lugar una base externa **desechable**, cuyo nombre
tiene que terminar en `_test` (los de ebooks siguen necesitando Testcontainers):

```bash
docker run --rm -d --name mylibrary-it -p 55432:5432 \
  -e POSTGRES_USER=mylibrary -e POSTGRES_PASSWORD=mylibrary -e POSTGRES_DB=mylibrary_test postgres:16-alpine
IT_DB_URL=jdbc:postgresql://localhost:55432/mylibrary_test mvn test   # IT_DB_USER / IT_DB_PASSWORD opcionales
docker stop mylibrary-it
```

## API REST

Todas las respuestas usan el sobre `{ success, message, data, timestamp }`.

| Método | Endpoint | Descripción |
|---|---|---|
| POST | `/api/auth/register` | Registro (devuelve access + refresh token) |
| POST | `/api/auth/login` | Login |
| POST | `/api/auth/refresh` | Renovar tokens |
| POST | `/api/auth/forgot-password` | Pide el enlace de recuperación por email. Responde siempre 200 con el mismo mensaje (no revela si el email existe) |
| POST | `/api/auth/reset-password` | `{ token, newPassword }`: token de un solo uso que caduca a los 30 min; en BD solo se guarda su hash SHA-256 |
| GET | `/api/books` | Listado paginado. Filtros: `status`, `category`, `type`, `author`, `search`, `saga`, `rating`, `page`, `size`. Orden: `sort=campo,asc\|desc` (se puede repetir) por `createdAt` (por defecto, descendente), `title`, `author`, `pages`, `rating` o `finished`; otro campo responde 400. Los libros sin el dato van al final. La valoración y la fecha de fin solo cuentan en los libros con alguna lectura completada (terminados o con lecturas anteriores) |
| POST / GET / PUT / DELETE | `/api/books[/{id}]` | CRUD de libros |
| GET | `/api/books/shelf` | Todos los libros leídos alguna vez (aunque se estén releyendo), sin paginar, para la biblioteca 3D (`/shelf` en el frontend; la sala se genera con los scripts de `tools/blender/`) |
| GET | `/api/books/{id}/cover` | Portada del libro (subida o externa) servida por la API. Las externas se descargan con protección SSRF: solo http/https estándar hacia direcciones públicas, imágenes de hasta 5 MB |
| GET / PATCH | `/api/books/{id}/session` | Sesión de lectura (estado, fechas, rating 0.5–5 en pasos de media estrella —`0` lo quita—, notas, página actual o CFI, avance `progress` de 0 a 1). Con `positionAgeMs` (cuánto hace que se leyó la posición), un avance que llega tarde no pisa uno más nuevo; la posición de una lectura anterior (`readNumber`) se ignora. `localDate` fija el día (hoy − 90 a hoy + 1) y `countPages: true` anota como leído lo avanzado a mano. Pasar a `PENDING` descarta la lectura actual; `FINISHED` → `READING` corrige una marca por error |
| GET / POST | `/api/books/{id}/reads` | Historial de lecturas completadas / añadir una anterior |
| PUT / DELETE | `/api/books/{id}/reads/{readId}` | Corregir (se reemplaza entera) o borrar una lectura anterior |
| POST | `/api/books/{id}/reads/restart` | Volver a leer: archiva la lectura terminada y empieza otra (409 si no está terminado) |
| GET | `/api/books/{id}/reading-events` | Tramos leídos de un libro |
| POST | `/api/reading-events` | Lote de hasta 200 tramos (`clientId`, `bookId`, `day`, `from`, `to`); reenviarlo no duplica y los inválidos se informan aparte |
| DELETE | `/api/reading-events/{eventId}` | Borrar un tramo |
| GET / POST / PUT / DELETE | `/api/categories[/{id}]` | CRUD de categorías (las predefinidas no se pueden modificar/eliminar) |
| GET | `/api/sagas` | Sagas del usuario por nombre, cada una con `bookCount`, `ownedCount` (una vez por número: las ediciones del mismo número cuentan como una), `totalBooks`, `finishedCount` (con alguna lectura completada, aunque se esté releyendo), `readingCount`, `covers` y `nextBook`. En libros, `saga` (nombre) y `sagaOrder` agrupan; filtro `?saga=<id\|none>` (`none` = autoconclusivos) |
| GET / PUT / DELETE | `/api/sagas/{id}` | La saga con sus libros ordenados por número (los que no lo tienen, al final) y su estado / cambiar el nombre y el total de libros (`totalBooks`, 1–100 o vacío; nombre repetido → 409) / eliminarla: sus libros pasan a autoconclusivos y pierden el número |
| PUT | `/api/sagas/{id}/order` | `{ bookIds }`: todos los libros de la saga en el orden nuevo; reciben los números 1, 2, 3… |
| POST | `/api/sagas/{id}/merge` | `{ sagaId }`: pasa los libros de esa saga a esta y la elimina (sirve para una saga escrita de dos formas) |
| GET | `/api/isbn/{isbn}` | Datos de un libro por su ISBN, para rellenar el alta. Acepta ISBN-10 o ISBN-13, con o sin guiones o «ISBN:»; valida el dígito de control y lo lleva todo a ISBN-13. Responde `{ isbn13, found, title, author, pages, imageUrl, description, source, sourceUrl, existingBookId }`: consulta Open Library (la edición y los autores) y guarda el resultado en `isbn_cache` (90 días si lo encontró, 7 si no existe; los errores y los resultados incompletos no se guardan). `existingBookId` es un libro tuyo con el mismo ISBN aunque lo hayas guardado con guiones o como ISBN-10. ISBN mal formado → 400; no existe → 200 con `found: false`; el servicio no responde o rechaza → 502; más de 30 búsquedas por minuto → 429 con `Retry-After` |
| GET | `/api/stats/dashboard` | Total de libros, por estado, páginas leídas, libros/mes, media de días por libro. Cuenta todas las lecturas completadas, relecturas incluidas |
| GET | `/api/stats/activity?today=AAAA-MM-DD` | Páginas por día del último año, racha actual y máxima, y fecha estimada de fin de los libros en curso |
| GET | `/api/export/csv` · `/api/export/json` | Exportación de datos. El JSON incluye lecturas y tramos; el CSV, `timesRead` y `lastFinished`, con las celdas que parecen fórmulas neutralizadas |
| POST | `/api/upload/image` | Subida de portada (multipart, máx. 5 MB) |
| GET | `/api/images/{filename}` | Servir imágenes subidas (público) |
| GET / PATCH | `/api/profile` | Perfil del usuario |
| PATCH | `/api/profile/password` | Cambio de contraseña (requiere la actual; devuelve 400 si no es correcta) |
| POST | `/api/books/{id}/ebook` | Adjuntar/sustituir un PDF o EPUB (multipart `file`, máx. 100 MB, validado por contenido). Rellena título/autor/páginas/ISBN vacíos con los metadatos del archivo (el ISBN, solo de un EPUB) |
| POST | `/api/books/ebook` | Crear un libro digital a partir del archivo (`file` + `title`/`author` opcionales) |
| GET | `/api/books/{id}/ebook` | Stream del ebook para el lector (soporta `Range` → 206/416) |
| GET | `/api/books/{id}/ebook/download` | Descarga del original (`Content-Disposition: attachment`) |
| DELETE | `/api/books/{id}/ebook` | Quitar el archivo (el libro se conserva) |

Los endpoints de `/api/auth/*` tienen rate limiting (10 peticiones/minuto por IP). El resto requiere `Authorization: Bearer <accessToken>` (rol `USER`). Tokens: access 24 h, refresh 7 días. La sesión se cierra tras 7 días de inactividad (auto-logout en el frontend + caducidad del refresh token en el backend).

## Arquitectura y patrones (backend)

| Patrón | Dónde |
|---|---|
| DTO | `dto/**` — records inmutables con Bean Validation |
| Builder | Lombok `@Builder`/`@SuperBuilder` en entidades y DTOs |
| Factory | `service/factory/BookFactory` — crea `PhysicalBook`/`DigitalBook`/`AudioBook` (herencia JPA single-table, LSP) |
| Strategy | `service/storage/**` — portadas por URL (`UrlImageStorageStrategy`) o subida local (`LocalImageStorageStrategy`), despacho vía `ImageStorageContext` |
| Observer | `event/**` — `ReadingStatusChangedEvent` publicado al cambiar el estado; `ReadingStatusNotifier` reacciona de forma asíncrona |
| Facade | `service/LibraryFacade` — punto de entrada único de la capa de servicio para los controladores |
| Repository | Spring Data JPA + `BookSpecifications` (filtros componibles) |
| Mapper | MapStruct (`mapper/**`) |
| Excepciones | `@RestControllerAdvice` global con respuestas consistentes |

SOLID: inyección por constructor en todo el proyecto, interfaces segregadas (`ImageStorageStrategy` vs `StoredImageReader`), extensible sin modificar código existente (registro de estrategias/factoría).

## Frontend

- Standalone components con **signal inputs/outputs** y `ChangeDetectionStrategy.OnPush` en todos los componentes.
- Rutas con **lazy loading** (`loadComponent`) y guards funcionales (`authGuard`/`guestGuard`).
- Interceptor JWT con **refresh automático** ante 401.
- **SEO:** títulos y meta tags dinámicos (`SeoService`), Open Graph, JSON-LD `schema.org/Book` en el detalle, sitemap.xml dinámico servido por el servidor SSR, HTML semántico.
- **Accesibilidad (WCAG AA):** skip link, roles ARIA, `aria-live`, `aria-expanded`, `aria-invalid`/`aria-errormessage` en formularios, foco gestionado en diálogos, navegación completa por teclado, tamaños en `rem`, contraste válido también en modo oscuro.
- **Modo oscuro** persistente en `localStorage` (clase `.dark` + Tailwind `darkMode: 'class'`), aplicado antes del primer paint.
- **Ebooks:** subida con drag & drop y barra de progreso, "importar desde archivo" en el alta de libros, y **lector integrado** en `/books/:id/read`: PDF con `pdfjs-dist` (modo página o scroll continuo, zoom, gestos táctiles) y EPUB con `epubjs` (índice, tamaño de letra, tema claro/oscuro). El progreso se sincroniza con la sesión de lectura (página actual / CFI) y se reanuda al reabrir.
- **Historial y relecturas:** el lector anota las partes que se ven al menos 5 segundos (cada una cuenta una vez por lectura), pasa a «Leyendo» un libro pendiente (con «Deshacer») y al final sugiere marcarlo terminado. En la ficha se carga el avance de libros en papel y audiolibros, se vuelve a leer y se corrige el historial. El panel muestra racha, mapa de páginas por día y fecha estimada de fin.
- **Sagas:** `/sagas` y `/sagas/:id` muestran cuánto llevás leído de cada saga (sobre el total que indiques o, sin él, sobre los libros que tenés) y qué sigue: «Seguís con…», el primero sin leer por número, o «Te falta el n.º 2» si hay un hueco. Se puede cambiar el nombre y el total, reordenar, unir dos sagas y eliminarlas. El panel suma «Seguí tus sagas» y la ficha del libro enlaza a la suya. Con cinco secciones, la barra completa se ve desde 1024 px; antes va el menú, que trae también el buscador.
- **Alta por ISBN:** «Buscar por ISBN» arriba del alta de un libro (y un botón junto al ISBN al editar) trae título, autor, páginas y portada de Open Library. Antes de aplicar nada se ve una vista previa: solo se rellenan los campos vacíos y reemplazar uno que ya tiene datos se pide campo por campo. Avisa si ya tenés el libro, explica cuando no lo encuentra o el servicio falla, y sin conexión el botón se deshabilita. Al importar un EPUB se toma el ISBN de sus metadatos.
- **PWA:** instalable (`manifest.webmanifest` + iconos), app shell y catálogo cacheados por el service worker de Angular (solo en build de producción; esas respuestas se borran al cerrar sesión), y **lectura sin conexión**: "Guardar para leer sin conexión" guarda el archivo en IndexedDB, visible solo para esa cuenta, y el lector lo abre si el servidor no responde. El avance y lo leído quedan en una cola local y se envían al volver la conexión; entre dispositivos gana la posición leída más recientemente.
- Componentes compartidos: Navbar, BookCard, BookTable, StarRating, ImageUploader (drag & drop), SearchBar (debounce 300 ms), FilterPanel, StatCard, ConfirmDialog, ToastNotification, DarkModeToggle, Pagination.

## Estructura

```
Libreria/
├── docker-compose.yml
├── backend/
│   └── src/main/java/com/mylibrary/
│       ├── controller/   # REST (delgados, delegan en LibraryFacade)
│       ├── service/      # Facade, servicios, factory, strategies
│       ├── domain/       # Entidades JPA (herencia de tipos de libro)
│       ├── repository/   # Spring Data + Specifications
│       ├── dto/ mapper/  # Records + MapStruct
│       ├── security/     # JWT, filtros, rate limiting
│       ├── event/        # Observer (eventos de dominio)
│       └── exception/    # Manejo global de errores
└── frontend/
    └── src/app/
        ├── core/         # modelos, servicios, guards, interceptor
        ├── shared/       # componentes, pipes y directivas reutilizables
        └── features/     # páginas lazy: auth, dashboard, books, categories, profile, export
```
