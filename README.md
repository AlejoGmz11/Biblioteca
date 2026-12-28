<div align="center">

<img src="docs/banner.svg" alt="MyLibrary: tu biblioteca personal, completa" width="100%">

<br>

**Catálogo, lector de PDF/EPUB con buscador y diccionario, estadísticas de lectura y una biblioteca 3D que se recorre.**
<br>
<sub><i>A full-stack personal library manager: built-in PDF/EPUB reader with search and dictionary, reading analytics, offline-first PWA and a walkable 3D bookshelf.</i></sub>

<br><br>

![Java](https://img.shields.io/badge/Java-21-ED8B00?style=flat-square&logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.4-6DB33F?style=flat-square&logo=springboot&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-20-DD0031?style=flat-square&logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-3D-000000?style=flat-square&logo=threedotjs&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-3-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-offline-5A0FC8?style=flat-square&logo=pwa&logoColor=white)

[Vistazo](#vistazo) ·
[Funcionalidades](#funcionalidades) ·
[Arquitectura](#arquitectura) ·
[Decisiones de ingeniería](#decisiones-de-ingeniería) ·
[Inicio rápido](#inicio-rápido) ·
[API](docs/API.md) ·
[Roadmap](#roadmap)

</div>

---

## Qué es

**MyLibrary** es una aplicación web full-stack, multiusuario, para llevar la cuenta de lo que se lee: libros en papel, ebooks y audiolibros en un mismo lugar. Nació de una necesidad propia y fue creciendo hasta cubrir el ciclo completo: **catalogar → leer → registrar → mirar el progreso**.

No es un CRUD de libros. El lector está dentro de la app, recuerda por dónde ibas, sabe qué partes del libro leíste de verdad y sigue funcionando sin conexión; las estadísticas salen de ese historial, y los libros terminados se ven en una sala 3D por la que se camina.

<table align="center">
  <tr>
    <td align="center"><b>48</b><br><sub>endpoints REST</sub></td>
    <td align="center"><b>15</b><br><sub>migraciones Flyway</sub></td>
    <td align="center"><b>52</b><br><sub>componentes Angular</sub></td>
    <td align="center"><b>700+</b><br><sub>tests (JUnit + Jasmine)</sub></td>
    <td align="center"><b>8</b><br><sub>patrones de diseño</sub></td>
  </tr>
</table>

## Vistazo

<p align="center">
  <img src="docs/screenshots/sala-3d.gif" alt="Recorrido por la biblioteca 3D: la cámara se desliza por la sala, se saca un libro de la repisa y se gira con su portada" width="100%">
  <br>
  <sub><b>Biblioteca 3D:</b> la cámara recorre la sala, un libro sale de la repisa y se gira con su portada.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/panel.webp" alt="Panel con lecturas en curso, sagas, estadísticas y meta anual">
      <br><sub><b>Panel.</b> Lecturas en curso con fecha estimada de fin, sagas y meta anual.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/libros.webp" alt="Listado de libros con filtros y orden">
      <br><sub><b>Mis libros.</b> Filtros combinables, orden en español y vista de tarjetas o tabla.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/lector-busqueda.webp" alt="Lector EPUB con búsqueda sin tildes: «algun» encuentra «algún» y «alguna»">
      <br><sub><b>Buscar en el libro.</b> «algun» encuentra «algún» y «alguna»; ir a un resultado no pisa tu posición.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/lector-diccionario.webp" alt="Doble clic sobre una palabra del EPUB y definición en el panel lateral">
      <br><sub><b>Diccionario.</b> Doble clic sobre una palabra y la definición aparece al lado.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sagas.webp" alt="Sagas con progreso y siguiente lectura">
      <br><sub><b>Sagas.</b> Cuánto llevás de cada una y cuál es el siguiente libro.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/isbn.webp" alt="Alta por ISBN con vista previa de los datos de Open Library">
      <br><sub><b>Alta por ISBN.</b> Vista previa campo por campo antes de aplicar nada.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/sala-3d-libro.webp" alt="Libro inspeccionado en la biblioteca 3D con su ficha">
      <br><sub><b>Inspección.</b> El libro sale al centro con su portada real y un enlace a la ficha.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/ficha.webp" alt="Ficha de un libro digital con progreso y botón para seguir leyendo">
      <br><sub><b>Ficha.</b> Estado, progreso, notas y el archivo adjunto listo para leer.</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/actividad.webp" alt="Mapa de actividad anual con racha de lectura">
      <br><sub><b>Actividad anual</b> (tema claro): páginas por día y racha.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/panel-claro.webp" alt="Panel en tema claro">
      <br><sub><b>Tema claro y oscuro,</b> a elección y sin parpadeo al cargar.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/movil-panel.webp" alt="Panel en el teléfono: seguir leyendo, libros en curso, meta anual y barra de secciones" width="23%">
  &nbsp;
  <img src="docs/screenshots/movil-libros.webp" alt="Mis libros en el teléfono: tres portadas por fila, buscador y botón de filtros" width="23%">
  &nbsp;
  <img src="docs/screenshots/movil-lector.webp" alt="Lector EPUB en el teléfono, sin barras: solo el texto y el número de página" width="23%">
  &nbsp;
  <img src="docs/screenshots/movil-controles.webp" alt="Lector en el teléfono con los controles abiertos: índice, letra, tema y diccionario" width="23%">
  <br>
  <sub><b>En el teléfono tiene su propio diseño:</b> se lee a pantalla completa, y los controles aparecen al tocar el centro de la página.</sub>
</p>

<p align="center"><sub>Capturas con datos de ejemplo; las portadas son ilustraciones generadas para la demo.</sub></p>

## Funcionalidades

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Lector integrado</h3>
      PDF (<code>pdf.js</code>) y EPUB (<code>epub.js</code>) dentro de la app: modo página o scroll continuo, zoom, gestos táctiles, índice, tamaño de letra y tema claro/oscuro. Busca dentro del libro sin distinguir tildes ni mayúsculas, y el doble clic sobre una palabra abre su definición.
    </td>
    <td width="50%" valign="top">
      <h3>Biblioteca 3D</h3>
      Los libros leídos viven en una galería modelada en Blender con luz horneada y renderizada con <b>Three.js</b>. La cámara se desliza por un riel curvo, se sube al segundo piso por una escalera, y cada libro se puede sacar de la repisa y girar con su portada real.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Funciona sin conexión</h3>
      PWA instalable. Se guarda el archivo para leer sin red (en IndexedDB, visible solo para esa cuenta) y el avance queda en una cola local que se sincroniza al volver la conexión. Entre dispositivos gana la posición leída más recientemente.
    </td>
    <td width="50%" valign="top">
      <h3>Historial de lectura real</h3>
      El lector anota las partes que estuvieron a la vista al menos 5 segundos. De ahí salen la racha, el mapa de páginas por día, la fecha estimada de fin y el historial de relecturas, que se pueden corregir a mano.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Sagas con «qué sigue»</h3>
      Progreso por saga sobre el total que indiques, y una sugerencia concreta: «Seguís con el n.º 3» o «Te falta el n.º 2» si hay un hueco. Se reordenan, se unen dos sagas escritas de dos formas y se eliminan sin perder libros.
    </td>
    <td width="50%" valign="top">
      <h3>Alta por ISBN</h3>
      Escribís el ISBN y se trae título, autor, páginas y portada de <b>Open Library</b>. Antes de aplicar nada hay una vista previa campo por campo: solo se rellena lo vacío. Avisa si ya tenés ese libro, aunque lo hayas guardado como ISBN-10.
    </td>
  </tr>
</table>

<details>
<summary><b>Ver todas las funcionalidades</b></summary>

<br>

**Catálogo**
- Libros físicos, digitales y audiolibros, con herencia JPA (`PhysicalBook` / `DigitalBook` / `AudioBook`).
- Filtros combinables (estado, categoría, tipo, autor, saga, valoración, texto) y orden por título, autor, páginas, valoración o fecha de fin, con la intercalación `es-x-icu` para que «Ángel» y «Ñandú» queden donde corresponde.
- Categorías con color; las 8 predefinidas no se tocan.
- Valoración de 0,5 a 5 estrellas, notas y fechas de lectura.
- Exportación a CSV y JSON (el CSV neutraliza las celdas que parecen fórmulas).

**Lector**
- Panel lateral con índice, búsqueda y diccionario. `Ctrl+F` busca en EPUB y en PDF; los resultados aparecen a medida que se recorre el libro, con capítulo o página y un extracto, y la búsqueda se puede cancelar.
- Ir a un resultado no cambia la posición guardada ni cuenta como lectura hasta que se siga leyendo ahí; «Volver a donde estabas» deshace el salto.
- Diccionario en español (API pública de la RAE, no oficial) con caché propia: al servicio solo viaja la palabra, nunca el libro ni el usuario.
- Los PDF tienen capa de texto seleccionable. Si un PDF es solo una imagen escaneada, el lector lo avisa.
- Pasa a «Leyendo» un libro pendiente al abrirlo (con «Deshacer») y, al final, sugiere marcarlo como terminado.
- En el teléfono se lee sin barras, como en un lector de tinta: tocar los costados pasa de página y el centro abre los controles.

**En el teléfono** (por debajo de 640 px)
- Barra inferior con las secciones en lugar del menú desplegable.
- El panel empieza por el libro en curso, con un botón para continuar, y muestra la actividad mes a mes en barras con su número.
- «Mis libros» muestra tres portadas por fila; estado, orden, vista y filtros van juntos en una hoja inferior.

**Estadísticas**
- Dashboard con libros por estado y por mes, páginas leídas, media de días por libro y objetivo de lectura.
- Racha actual y máxima, mapa de actividad del último año y fecha estimada de fin de los libros en curso.
- «Seguí tus sagas» en el panel y enlace a la saga desde la ficha de cada libro.

**Cuenta y seguridad**
- Registro, login, refresh automático de tokens y cierre de sesión por inactividad.
- Recuperación de contraseña por correo con token de un solo uso.

**Experiencia**
- Modo oscuro persistente, aplicado antes del primer pintado.
- Las pantallas de acceso son un libro abierto, con citas de obras de dominio público que van rotando.
- En pantallas ampliadas por el sistema y de poca altura (un portátil al 125 %), la app se escala para no verse agigantada.
- Accesibilidad WCAG AA: skip link, roles ARIA, `aria-live`, foco gestionado en diálogos y navegación completa por teclado.
- SEO: SSR con Angular, títulos y meta tags dinámicos, Open Graph, JSON-LD `schema.org/Book` y `sitemap.xml` generado por el servidor.

</details>

## Arquitectura

```mermaid
flowchart LR
    subgraph FE["Frontend · Angular 20"]
        direction TB
        UI["Páginas lazy<br/>Signals + OnPush"]
        RD["Lector PDF / EPUB"]
        SH["Biblioteca 3D<br/>Three.js"]
        SW["Service Worker<br/>+ IndexedDB"]
    end

    subgraph BE["Backend · Spring Boot 3.4"]
        direction TB
        SEC["Spring Security<br/>JWT + rate limit"]
        CTL["Controllers"]
        FAC["LibraryFacade"]
        SVC["Servicios<br/>Factory · Strategy · Observer"]
        SEC --> CTL --> FAC --> SVC
    end

    PG[("PostgreSQL 16<br/>Flyway")]
    S3[("S3 / MinIO<br/>ebooks")]
    OL["Open Library<br/>ISBN y portadas"]
    RAE["API de la RAE<br/>diccionario"]
    SMTP["SMTP / Mailpit"]

    FE <-->|"REST + JWT"| BE
    SVC --> PG
    SVC --> S3
    SVC --> OL
    SVC --> RAE
    SVC --> SMTP
```

**Backend:** capas `controller → LibraryFacade → servicios → repositorios`. Los controladores son delgados y delegan en una fachada; la persistencia usa Spring Data JPA con `Specification` para filtros componibles y el esquema lo gobierna Flyway (`ddl-auto: validate`).

**Frontend:** componentes *standalone* con `signal` inputs/outputs y `OnPush` en todos, rutas con *lazy loading*, guards funcionales y un interceptor JWT que renueva el token ante un 401.

<details>
<summary><b>Patrones de diseño en el backend</b></summary>

<br>

| Patrón | Dónde |
|---|---|
| DTO | `dto/**`: records inmutables con Bean Validation |
| Builder | Lombok `@Builder` / `@SuperBuilder` en entidades y DTOs |
| Factory | `service/factory/BookFactory`: crea `PhysicalBook` / `DigitalBook` / `AudioBook` |
| Strategy | `service/storage/**`: portadas por URL o subida local, despacho vía `ImageStorageContext` |
| Observer | `event/**`: `ReadingStatusChangedEvent` al cambiar el estado; `ReadingStatusNotifier` reacciona de forma asíncrona |
| Facade | `service/LibraryFacade`: punto de entrada único de la capa de servicio |
| Repository | Spring Data JPA + `BookSpecifications` (filtros componibles) |
| Mapper | MapStruct (`mapper/**`) |

Más `@RestControllerAdvice` global con respuestas de error consistentes.

**SOLID:** inyección por constructor en todo el proyecto, interfaces segregadas (`ImageStorageStrategy` vs `StoredImageReader`) y extensibilidad sin modificar código existente (registro de estrategias y factoría).

</details>

## Decisiones de ingeniería

Lo que más cuesta en una app como esta no son las pantallas, sino los detalles que la hacen fiable. Algunos problemas concretos y cómo se resolvieron:

| Problema | Decisión |
|---|---|
| **El avance leído sin conexión se perdía** o pisaba al del servidor | Cola local de tramos con `clientId` (reenviar no duplica) y `positionAgeMs`: un avance que llega tarde no pisa a uno más nuevo |
| **«Leído» no es «abierto»** | El `ReadingTracker` solo cuenta un tramo si estuvo a la vista 5 s; saltar por el índice o buscar no suma. Cada parte cuenta una vez por lectura (`Coverage`) |
| **El día del servidor no es el del usuario** | El cliente manda su `localDate` (validado: hoy − 90 a hoy + 1) para que las rachas respeten su huso horario |
| **Ordenar en español** | Intercalación `es-x-icu` en PostgreSQL; sin ella, la base ordenaba `Oso, Zorro, ana, nube, Ángel, Ñandú` |
| **Buscar «cancion» y encontrar «canción»** | Normalización propia del texto (sin tildes ni mayúsculas, conservando la ñ) compartida por el buscador de EPUB y el de PDF |
| **Descargar portadas ajenas es peligroso** | Protección SSRF: solo http/https estándar hacia direcciones públicas, imágenes de hasta 5 MB |
| **Subir archivos de 100 MB** | Validación por contenido (no por extensión), streaming con soporte de `Range` (206/416) y almacenamiento S3-compatible |
| **Recuperar la contraseña sin filtrar datos** | Respuesta idéntica exista o no el correo; token de un solo uso, 30 min, y en la base solo su hash SHA-256 |
| **Fuerza bruta en el login** | Rate limiting de 10 peticiones/minuto por IP en `/api/auth/*`; 30 búsquedas/minuto por usuario en ISBN |
| **Depender de APIs de terceros** | Caché propia (`isbn_cache`, `dictionary_cache`) con TTL y caché negativa; si el servicio cae, la app sigue y lo explica |
| **Datos de una cuenta en un navegador compartido** | Las copias offline están atadas al usuario y la caché del service worker se borra al cerrar sesión |
| **Cambiar el esquema sin romper nada** | Migraciones solo aditivas (columnas nuevas con `DEFAULT`), de modo que volver a una rama anterior sigue funcionando |

### Cómo se trabajó

- **Cada funcionalidad empieza con un plan escrito** ([`PLAN-FUNCIONALIDADES.md`](PLAN-FUNCIONALIDADES.md), [`PLAN-EBOOKS.md`](PLAN-EBOOKS.md), [`PLAN-LIBRERIA-3D.md`](PLAN-LIBRERIA-3D.md)): orden de implementación, dependencias y una tabla de hallazgos que distingue lo *leído* en el código de lo *comprobado* ejecutándolo.
- **Una rama y un pull request por fase**, siempre desde `Develop`, con commits convencionales (`feat(sagas): …`, `fix(reader): …`).
- **Las migraciones se prueban en un PostgreSQL desechable** antes de arrancar el backend contra datos de verdad.

## Stack

| Capa | Tecnologías |
|---|---|
| **Backend** | Java 21 · Spring Boot 3.4 · Spring Security + JWT (jjwt) · Spring Data JPA · Flyway · MapStruct · Lombok · AWS SDK (S3) · Apache PDFBox |
| **Frontend** | Angular 20 (standalone, Signals, SSR con `@angular/ssr`) · TypeScript 5.8 · Tailwind CSS · Chart.js · pdf.js · epub.js · Three.js |
| **Datos** | PostgreSQL 16 (`es-x-icu`) · MinIO / AWS S3 para los ebooks · IndexedDB en el navegador |
| **Testing** | JUnit 5 · Mockito · Testcontainers · JaCoCo · Jasmine + Karma |
| **Infra** | Docker Compose (PostgreSQL, MinIO, Mailpit) · Service Worker de Angular |
| **3D** | Blender (modelado y luz horneada con scripts de Python en `tools/blender/`) → glTF → Three.js |

## Inicio rápido

**Requisitos:** Docker, Java 21, Maven 3.9+ y Node 20.19+.

```bash
# 1. Servicios: PostgreSQL, MinIO (ebooks) y Mailpit (correos de prueba)
docker compose up -d

# 2. Backend → http://localhost:8080
cd backend
mvn spring-boot:run

# 3. Frontend → http://localhost:4200  (en otra terminal)
cd frontend
npm install
npm start
```

Abrí `http://localhost:4200`, creá una cuenta y listo: Flyway crea el esquema y las 8 categorías predefinidas al arrancar.

| Servicio | URL |
|---|---|
| Aplicación | http://localhost:4200 |
| API | http://localhost:8080 |
| Consola de MinIO | http://localhost:9001 |
| Bandeja de Mailpit | http://localhost:8025 |

> Producción, variables de entorno (S3, SMTP, JWT), SSR y ajustes de cada servicio: [`docs/CONFIGURACION.md`](docs/CONFIGURACION.md).

## Tests

```bash
# Backend: unitarios (JUnit 5 + Mockito) + integración (Testcontainers, requiere Docker)
cd backend && mvn test          # mvn verify aplica el umbral de cobertura JaCoCo (70 %)

# Frontend: Jasmine + Karma
cd frontend && npm test -- --watch=false --browsers=ChromeHeadless
```

Los tests de integración levantan un PostgreSQL real con Testcontainers (y un MinIO para los ebooks) y se omiten solos si Docker no está disponible. Cubren seguridad, ordenación, historial, sagas, ISBN y el flujo completo de ebooks. Más detalles en [`docs/CONFIGURACION.md`](docs/CONFIGURACION.md#tests-de-integración-con-una-base-externa).

## API

Todas las respuestas usan el sobre `{ success, message, data, timestamp }`. Resumen por área; la referencia completa, con filtros, códigos de error y reglas, está en **[`docs/API.md`](docs/API.md)**.

| Área | Endpoints principales |
|---|---|
| Autenticación | `POST /api/auth/{register, login, refresh, forgot-password, reset-password}` |
| Libros | `GET/POST/PUT/DELETE /api/books[/{id}]` · `GET /api/books/shelf` · `GET /api/books/{id}/cover` |
| Lectura | `/api/books/{id}/session` · `/api/books/{id}/reads` · `/api/reading-events` |
| Sagas | `/api/sagas[/{id}]` · `PUT /api/sagas/{id}/order` · `POST /api/sagas/{id}/merge` |
| ISBN | `GET /api/isbn/{isbn}` |
| Ebooks | `/api/books/{id}/ebook` (subida, stream con `Range`, descarga) |
| Estadísticas | `GET /api/stats/{dashboard, activity}` |
| Datos | `GET /api/export/{csv, json}` · `/api/profile` · `/api/categories` |

## Estructura

```
Libreria/
├── docker-compose.yml         # PostgreSQL, MinIO, Mailpit
├── docs/                      # API, configuración y banner
├── tools/blender/             # Scripts que generan la sala 3D
├── backend/
│   └── src/main/java/com/mylibrary/
│       ├── controller/        # REST (delgados, delegan en LibraryFacade)
│       ├── service/           # Facade, servicios, factory, strategies, ISBN, historial
│       ├── domain/            # Entidades JPA (herencia de tipos de libro)
│       ├── repository/        # Spring Data + Specifications
│       ├── dto/ mapper/       # Records + MapStruct
│       ├── security/          # JWT, filtros, rate limiting
│       ├── event/             # Observer (eventos de dominio)
│       └── exception/         # Manejo global de errores
└── frontend/
    └── src/app/
        ├── core/              # modelos, servicios, guards, interceptor, utilidades
        ├── shared/            # componentes, pipes y directivas reutilizables
        └── features/          # auth, dashboard, books, sagas, reader, shelf (3D), categories, profile, export
```

## Roadmap

- [x] Catálogo multiusuario con filtros, orden y categorías
- [x] Lector de PDF y EPUB integrado, con reanudación de posición
- [x] Biblioteca 3D de libros leídos
- [x] PWA con lectura sin conexión y sincronización diferida
- [x] Historial de lecturas, relecturas, rachas y mapa de actividad
- [x] Sagas con progreso y siguiente lectura
- [x] Alta de libros por ISBN (Open Library)
- [x] Buscador dentro del libro y diccionario en PDF
- [x] Diseño propio para el teléfono y lectura a pantalla completa
- [ ] Subrayados, notas y marcadores en el lector (también en PDF)
- [ ] Escáner de código de barras para el ISBN
- [ ] Importación CSV, resumen anual, lista de deseos y préstamos

## Autor

Hecho por **Alejo** · [@AlejoGmz11](https://github.com/AlejoGmz11)

Si el proyecto te resultó interesante, una ⭐ al repositorio se agradece.
