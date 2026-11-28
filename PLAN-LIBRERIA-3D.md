# Plan: biblioteca 3D de libros leídos (`/shelf`)

Estado: fases 0 a 5 y 7 terminadas, y de la 6 el hover y el clic. Faltan la escalera (cambio de nivel) y la fase 8.

Vista previa de la sala (render de Blender):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python tools/blender/build_room.py -- --render tools/blender/out/preview.png --samples 40 --scale 60
```

Hornear y exportar los recursos de la app (tarda varios minutos):

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --factory-startup --python tools/blender/export_room.py -- --samples 16
```

Agregar `--reuse` vuelve a generar las texturas con otra exposición (`--exposure`) sin hornear de nuevo, siempre que la geometría no haya cambiado.

## Decisiones cerradas

- **Estilo:** galería curva. Pared curva de roble oscuro cerca de la cámara, balcón con balaustrada, ventana arqueada al fondo con haces de luz y polvo, escalera y piso de piedra.
- **Sala:** modelada en Blender con luz horneada.
- **Orden:** por categoría.
- **Inspección:** el libro sale al centro, se puede girar y muestra la portada real.

## Qué se ve y cómo se usa

- La cámara se desliza sobre un riel curvo con scroll o arrastre. La escalera cambia de nivel.
- Cada categoría ocupa un tramo continuo de la pared, con una placa de latón en la repisa.
- Los libros terminados tienen lomo propio. El resto son genéricos.
- Hover: el libro asoma unos centímetros y aparece su título.
- Click: el libro va al centro y la sala se oscurece. Se gira arrastrando, la rueda acerca y `Esc` lo devuelve a su lugar. Un panel muestra título, autor, rating, fecha de fin y el enlace "Ver ficha".

## Reglas de orden

1. Categorías en orden alfabético.
2. Un libro con varias categorías aparece una sola vez, en la primera por orden alfabético (el modelo no tiene categoría principal).
3. Los libros sin categoría van al final, en "Sin categoría".
4. Dentro de la categoría: saga y número de saga; después autor y título.
5. Los libros reales llenan primero las filas a la altura de la vista, empezando por el módulo cercano a la derecha al entrar.

## Arquitectura

### Blender (`tools/blender/`)

Todo se genera con scripts de Python ejecutados con `blender --background --python`, así no hace falta modelar a mano y la sala queda versionada.

- Geometría: pared curva, repisas, cornisas, balcón, ventana, escalera, piso.
- Materiales procedurales (madera, piedra, latón). Sin texturas descargadas en la primera versión.
- Horneado de la imagen final (color y luz) por grupos, con libros de relleno presentes para que las repisas tengan sus sombras. Los libros no van en el modelo.
- Salidas en `frontend/public/shelf-assets/`: `room.glb` comprimido, una textura `.webp` por grupo y `books.json` (repisas, libros de relleno y la luz medida sobre cada lomo). La app dibuja los libros leyendo ese archivo.
- Los reflejos no se hornean (salvo en la escalera): quedaban como manchas blancas.
- Renders de vista previa en PNG para aprobar el aspecto antes de exportar.
- Objetivo de peso: menos de 15 MB en total.

### Frontend

- Ruta lazy `/shelf` con `authGuard`; `three` queda en su propio chunk.
- Render solo en el navegador (SSR). Sin WebGL se muestra un aviso con enlace a `/books`.
- Separación:
  - Lógica de acomodo (pura, testeable): libros + `books.json` → posiciones.
  - Generador de texturas de lomo, contratapa y portada de respaldo en canvas. Color de la categoría (con color de respaldo si es `null`), grosor según `pages`.
  - Escena three.js: sala, libros instanciados, cámara, interacción, inspección.
  - Componente Angular con la interfaz superpuesta y la limpieza de recursos al salir.
- Genéricos en una sola malla con color por vértice (color del cuero × luz medida en Blender) y una textura de desgaste.
- Haces de luz y polvo con mallas y partículas simples, sin volumétricos reales.

### Backend

- `GET /api/books/shelf`: libros `FINISHED` del usuario, sin paginar, con `id`, `title`, `author`, `pages`, `categories` (nombre y color), `sagaName`, `sagaOrder`, `imageUrl`, `imagePath`, `rating` y `endDate`.
- Portadas: `GET /api/books/{id}/cover` sirve tanto las subidas como las externas (WebGL falla si el host externo no envía CORS). Solo descarga la URL guardada de un libro del usuario, bloquea direcciones internas, revalida cada redirección y limita tipo, tamaño y tiempo (protección SSRF). Si no hay portada o falla, el navegador dibuja una con título y autor.

## Fases

| # | Fase | Se da por terminada cuando |
|---|---|---|
| 0 | Entorno: espacio en disco, Blender, rama `feat/shelf-3d` | `blender --version` responde |
| 1 | Sala en Blender | Aprobás el render de vista previa comparado con la referencia |
| 2 | Horneado y exportación | Los recursos quedan dentro del presupuesto de peso |
| 3 | Página `/shelf` con sala y cámara en riel | Se recorre fluido en tu máquina |
| 4 | Endpoint `shelf` y tests | Responde solo libros terminados del usuario |
| 5 | Libros: genéricos, lomos reales, categorías y placas | Tus libros reales aparecen ordenados |
| 6 | Hover, click y escalera | Se puede elegir cualquier libro y cambiar de nivel |
| 7 | Inspección con portada real y proxy | Se gira el libro y la portada carga |
| 8 | Pulido: rendimiento, móvil, teclado, `prefers-reduced-motion`, tests | Cumple el objetivo de rendimiento |

## Rendimiento

La máquina de desarrollo tiene gráficos integrados (Intel Iris Xe) y 16 GB de RAM.

- Objetivo: 60 fps a 1080p; límite de pixel ratio 1.5.
- Sin sombras en tiempo real: vienen horneadas.
- Post-proceso opcional (bloom, desenfoque en inspección) que se apaga si baja el rendimiento.
- Horneado probablemente por CPU: iterar en baja resolución y hornear en alta al final.

## Riesgos

- **Disco:** C: tenía 3,8 GB libres al planificar. Blender, `node_modules` y los horneados necesitan más margen; conviene liberar al menos 5 GB adicionales.
- **Realismo:** con materiales procedurales no se llega exacto a la imagen de referencia. Si falta detalle en la fase 1, se evalúan texturas CC0 (avisando antes de descargar).
- **Móvil:** necesita una versión con menos libros y sin post-proceso.
- **Pocos libros leídos:** los genéricos tienen que verse bien igual.
