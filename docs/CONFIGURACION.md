# Configuración y servicios de desarrollo

[← Volver al README](../README.md)

`docker compose up -d` levanta tres servicios para desarrollo. Esta página explica qué hace cada uno,
cómo se configura y qué cambiar al desplegar.

| Servicio | Puerto | Para qué sirve |
|---|---|---|
| PostgreSQL 16 | `25433` | Base de datos (`mylibrary`, usuario y contraseña `mylibrary`) |
| MinIO | `9000` (API) · `9001` (consola) | Almacenamiento S3-compatible para los ebooks (usuario `mylibrary`, contraseña `mylibrary123`) |
| Mailpit | `1025` (SMTP) · `8025` (bandeja web) | Captura los correos de recuperación de contraseña sin enviarlos |

## PostgreSQL

Se publica en el puerto **25433** porque el 5432 lo ocupa una instalación nativa de PostgreSQL en la
máquina de desarrollo y el 5433 lo suelen tomar otros proyectos. Títulos, autores, sagas y categorías se ordenan con la intercalación `es-x-icu`,
así que en producción hace falta un PostgreSQL compilado con ICU (las imágenes oficiales lo están).

El perfil activo por defecto es `dev` (ver `application.yml`). El perfil `prod` toma la configuración de
las variables de entorno `DB_URL`, `DB_USERNAME`, `DB_PASSWORD` y `JWT_SECRET`.

## Ebooks: MinIO / AWS S3

El backend crea el bucket `mylibrary-ebooks` al arrancar. En producción se apunta a AWS S3 real con:

| Variable | Descripción |
|---|---|
| `EBOOK_S3_BUCKET` | Nombre del bucket |
| `EBOOK_S3_REGION` | Región |
| `EBOOK_S3_ENDPOINT` | Vacío = AWS |
| `EBOOK_S3_ACCESS_KEY` · `EBOOK_S3_SECRET_KEY` | Credenciales. Si se omiten, se usa la cadena por defecto del SDK (perfil, rol IAM…) |

## Correo: Mailpit / SMTP real

En desarrollo, los correos de recuperación de contraseña llegan a la bandeja de Mailpit
(`http://localhost:8025`). En producción se configura un SMTP real:

| Variable | Descripción |
|---|---|
| `MAIL_HOST` · `MAIL_PORT` (587) | Servidor SMTP |
| `MAIL_USERNAME` · `MAIL_PASSWORD` | Credenciales |
| `MAIL_FROM` | Remitente |
| `FRONTEND_URL` | Para que el enlace del correo apunte a la app desplegada |

## Búsqueda por ISBN: Open Library

Usa **Open Library** (API pública, sin clave ni cuenta). `OPENLIBRARY_CONTACT` es opcional: lo que
quieras publicar como contacto (p. ej. un correo) va en la cabecera `User-Agent` y Open Library sube de 1
a 3 peticiones por segundo el límite de quien se identifica. Vacío = anónimo, con un nombre de cliente
genérico. Las portadas se guardan como enlace a `covers.openlibrary.org`: Open Library ve la IP de quien
las muestra.

## Diccionario del lector

Las definiciones vienen de `rae-api.com` (API pública, no oficial), configurable con `DICTIONARY_URL`. Al
servicio solo viaja la palabra: nunca el libro, el texto ni el usuario. Las respuestas se guardan en la
tabla `dictionary_cache` (90 días si la encontró, 7 si no).

## Frontend en producción

```bash
cd frontend
npm run build
npm run serve:ssr   # http://localhost:4000 (incluye /sitemap.xml dinámico)
```

- El SSR solo renderiza para los hosts de `security.allowedHosts` en `angular.json` (protección SSRF de
  Angular): en producción hay que añadir ahí el dominio real.
- El service worker (PWA) se registra únicamente en builds de producción.
- Para que el navegador admita al backend, `CORS_ORIGINS` tiene que incluir el origen del frontend
  (por defecto `http://localhost:4200`).

## Tests de integración con una base externa

Los tests de integración usan Testcontainers y se omiten automáticamente si Docker no está disponible.
Los que solo necesitan PostgreSQL pueden usar en su lugar una base externa **desechable**, cuyo nombre
tiene que terminar en `_test` (los de ebooks siguen necesitando Testcontainers):

```bash
docker run --rm -d --name mylibrary-it -p 55432:5432 \
  -e POSTGRES_USER=mylibrary -e POSTGRES_PASSWORD=mylibrary -e POSTGRES_DB=mylibrary_test postgres:16-alpine
IT_DB_URL=jdbc:postgresql://localhost:55432/mylibrary_test mvn test   # IT_DB_USER / IT_DB_PASSWORD opcionales
docker stop mylibrary-it
```

## Biblioteca 3D: regenerar la sala

La sala de `/shelf` está modelada en Blender con la luz horneada. Los scripts viven en `tools/blender/`
y el plan completo, en [`PLAN-LIBRERIA-3D.md`](../PLAN-LIBRERIA-3D.md).
