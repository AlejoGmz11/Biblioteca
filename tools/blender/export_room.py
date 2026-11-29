"""Hornea la luz de la sala y exporta los recursos que usa la app.

Uso:
    blender --background --factory-startup --python tools/blender/export_room.py -- \
        --out frontend/public/shelf-assets

Genera:
    room.glb     geometría de la sala (sin materiales) con un UV por textura
    *.webp       una textura horneada por grupo, ya con la curva de color aplicada
    books.json   repisas, libros de relleno y la luz que recibe cada uno

Los horneados sin procesar quedan en tools/blender/out/ (EXR). Con --reuse se
reutilizan para cambiar solo la exposición, sin volver a hornear.
"""
import argparse
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True

import bpy  # noqa: E402

import build_room as room  # noqa: E402

# Lado en píxeles de cada textura; "inner" son superficies casi siempre tapadas.
ATLASES = {"lower": 4096, "inner": 1024, "upper": 4096, "floor": 2048, "ladder": 1024,
           "rail": 1024}
# El horneado ve cada cara de frente, así que los reflejos quedan como manchas blancas.
# Solo la escalera y su riel los incluyen, porque el latón sin reflejos se vería negro.
GLOSSY_GROUPS = {"ladder", "rail"}
# Pasos de exposición extra para la sala: sin reflejos ni niebla la madera queda apagada.
ROOM_LIFT = 0.55
LOOK = ("AgX - Medium High Contrast", "Medium High Contrast")
RAW_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")


def log(message):
    print(f"EXPORT [{time.strftime('%H:%M:%S')}] {message}", flush=True)


def select_only(obj):
    for other in bpy.context.view_layer.objects:
        other.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


PADDING = 2     # píxeles libres alrededor de cada parche


def shelf_pack(sizes, size, density):
    """Acomoda rectángulos (ya ordenados por alto) en filas; None si no entran."""
    rows, positions, bottom = [], [], 0
    for width, height in sizes:
        w = max(2, math.ceil(width * density)) + 2 * PADDING
        h = max(2, math.ceil(height * density)) + 2 * PADDING
        if w > size:
            return None
        for row in rows:
            if row[1] >= h and row[2] + w <= size:
                break
        else:
            if bottom + h > size:
                return None
            row = [bottom, h, 0]
            rows.append(row)
            bottom += h
        positions.append((row[2], row[0]))
        row[2] += w
    return positions


def unwrap(obj, charts, size):
    """Escribe los UV con la mayor densidad (px por metro) que entra en la textura."""
    items = []
    for ids, uvs in charts:
        width = max(u for face in uvs for u, _ in face)
        height = max(v for face in uvs for _, v in face)
        turned = height > width
        if turned:
            width, height = height, width
        items.append((width, height, turned, ids, uvs))
    items.sort(key=lambda item: item[1], reverse=True)
    sizes = [(item[0], item[1]) for item in items]

    low, high = 1.0, 3000.0
    best = shelf_pack(sizes, size, low)
    if best is None:
        raise RuntimeError(f"{obj.name}: los parches no entran en {size}px")
    for _ in range(22):
        middle = (low + high) / 2
        positions = shelf_pack(sizes, size, middle)
        if positions is None:
            high = middle
        else:
            low, best = middle, positions

    # Las caras sin parche (las juntas del piso) quedan en (0, 0), que es negro.
    layer = obj.data.uv_layers.new(name="atlas", do_init=False)
    polygons = obj.data.polygons
    used = 0.0
    for (width, height, turned, ids, uvs), (x, y) in zip(items, best):
        used += width * height * low * low
        for face, points in zip(ids, uvs):
            for loop, (u, v) in zip(polygons[face].loop_indices, points):
                if turned:
                    u, v = v, u
                layer.uv[loop].vector = ((x + PADDING + u * low) / size,
                                         (y + PADDING + v * low) / size)
    return low, used / (size * size)


def configure_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.05
    scene.cycles.max_bounces = 4
    scene.cycles.sample_clamp_indirect = 6.0


def bake_texture(obj, size):
    image = bpy.data.images.new(f"bake_{obj.name}", size, size, alpha=False, float_buffer=True)
    for material in obj.data.materials:
        nodes = material.node_tree.nodes
        node = nodes.get("BAKE") or nodes.new("ShaderNodeTexImage")
        node.name = "BAKE"
        node.image = image
        nodes.active = node
    select_only(obj)
    passes = {"EMIT", "DIRECT", "INDIRECT", "COLOR", "DIFFUSE", "TRANSMISSION"}
    if obj.name in GLOSSY_GROUPS:
        passes.add("GLOSSY")
    bpy.ops.object.bake(type="COMBINED", margin=PADDING, margin_type="EXTEND",
                        use_clear=True, pass_filter=passes)
    return image


def save_raw(image, name):
    path = os.path.join(RAW_DIR, f"bake_{name}.exr")
    image.filepath_raw = path
    image.file_format = "OPEN_EXR"
    image.save()


def load_raw(name):
    return bpy.data.images.load(os.path.join(RAW_DIR, f"bake_{name}.exr"))


def denoise_and_save(image, path, exposure):
    """Quita el ruido con el compositor y guarda aplicando la curva de color AgX."""
    width, height = image.size
    scene = bpy.data.scenes.new(f"post_{image.name}")
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    camera = bpy.data.objects.new("post_camera", bpy.data.cameras.new("post_camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera

    tree = bpy.data.node_groups.new(f"post_{image.name}", "CompositorNodeTree")
    tree.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    source = tree.nodes.new("CompositorNodeImage")
    source.image = image
    denoise = tree.nodes.new("CompositorNodeDenoise")
    output = tree.nodes.new("NodeGroupOutput")
    tree.links.new(source.outputs["Image"], denoise.inputs["Image"])
    tree.links.new(denoise.outputs["Image"], output.inputs[0])
    scene.compositing_node_group = tree

    settings = scene.render.image_settings
    settings.file_format = "WEBP"
    settings.color_mode = "RGB"
    settings.quality = 90
    scene.view_settings.view_transform = "AgX"
    for look in LOOK:
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            continue
    scene.view_settings.exposure = exposure
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True, scene=scene.name)
    bpy.data.scenes.remove(scene)


def bake_book_light(books_object, samples):
    """Mide la luz sobre cada lomo con un plano blanco y la devuelve abajo y arriba."""
    verts, faces = [], []
    for book in room.book_layout:
        radius = book["radius"] - book["bulge"] - 0.004
        half = book["width"] * 0.25 / radius
        low = book["z"] + book["height"] * 0.2
        high = book["z"] + book["height"] * 0.8
        base = len(verts)
        verts += [room.polar(book["theta"] - half, radius, low),
                  room.polar(book["theta"] + half, radius, low),
                  room.polar(book["theta"] + half, radius, high),
                  room.polar(book["theta"] - half, radius, high)]
        faces.append([base, base + 1, base + 2, base + 3])
    material = room.new_material("probe")
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.remove(room.principled(material))
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (1, 1, 1, 1)
    output = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    links.new(diffuse.outputs[0], output.inputs["Surface"])
    probe = room.make_object("probe", verts, faces, ["probe"])
    attribute = probe.data.color_attributes.new("light", "FLOAT_COLOR", "POINT")
    probe.data.color_attributes.active_color = attribute

    books_object.hide_render = True
    bpy.context.scene.cycles.samples = samples
    select_only(probe)
    bpy.ops.object.bake(type="DIFFUSE", target="VERTEX_COLORS",
                        pass_filter={"DIRECT", "INDIRECT"})
    data = probe.data.color_attributes["light"].data
    light = []
    for i in range(len(room.book_layout)):
        colors = [data[i * 4 + k].color for k in range(4)]
        light.append(([(colors[0][c] + colors[1][c]) / 2 for c in range(3)],
                      [(colors[2][c] + colors[3][c]) / 2 for c in range(3)]))
    bpy.data.objects.remove(probe)
    books_object.hide_render = False
    return light


def average_color(material):
    ramp = next(n for n in material.node_tree.nodes if n.type == "VALTORGB").color_ramp
    return [round((ramp.elements[0].color[c] + ramp.elements[1].color[c]) / 2, 4)
            for c in range(3)]


def write_books(path, materials, light, exposure):
    def rounded(values, digits=4):
        return [round(v, digits) for v in values]

    camera = room.CAMERA_POS
    data = {
        "version": 2,
        "coords": "theta en radianes desde +Z negativo hacia +X; "
                  "posición = (r·sin θ, altura, -r·cos θ)",
        "exposure": exposure,
        "room": {"radius": room.R, "spineRadius": round(room.R_SPINE, 4),
                 "upperRadius": round(room.UPPER_R, 4),
                 "upperSpineRadius": round(room.UPPER_SPINE, 4),
                 "rowHeight": room.ROW_H, "plankThickness": room.PLANK_T,
                 "ceiling": room.CEILING_Z},
        "balcony": {"radius": round(room.BALCONY_R + 0.02, 4),
                    "floor": round(room.BALCONY_FLOOR, 4),
                    "handrail": round(room.HANDRAIL_Z, 4)},
        "ladder": {"theta": room.LADDER_THETA, "footRadius": round(room.LADDER_FOOT_R, 4),
                   "railRadius": round(room.RAIL_R, 4), "railHeight": room.RAIL_Z,
                   "width": room.LADDER_WIDTH},
        "upper": {"radius": room.UPPER_CAMERA_R, "height": round(room.UPPER_CAMERA_Z, 4),
                  "turn": round(room.UPPER_CAMERA_TURN, 4),
                  "pitch": round(room.UPPER_CAMERA_PITCH, 4)},
        "camera": {"radius": round(math.hypot(camera.x, camera.y), 4),
                   "theta": round(math.atan2(camera.x, camera.y), 4),
                   "height": camera.z, "yaw": round(room.CAMERA_YAW, 4),
                   "pitch": round(room.CAMERA_PITCH, 4), "lens": room.CAMERA_LENS,
                   "sensorWidth": 36, "aspect": round(1408 / 768, 4)},
        "window": {"theta": round(room.WINDOW_THETA, 4), "radius": room.WINDOW_RADIUS,
                   "sill": room.WINDOW_SILL, "spring": room.WINDOW_SPRING},
        "palette": [average_color(m) for m in materials["leathers"]]
                   + [average_color(materials["paper"])],
        "gold": average_color(materials["gold"]),
        "shelves": [rounded((t0, t1, z), 5) for t0, t1, z in room.shelf_layout],
        # [repisa, θ, altura, ancho, alto, radio, panza, color, inclinación, acostado,
        #  etiqueta, bandas, luz abajo (3), luz arriba (3)]
        "books": [
            [b["shelf"], round(b["theta"], 5), round(b["z"], 4), round(b["width"], 4),
             round(b["height"], 4), round(b["radius"], 4), round(b["bulge"], 4), b["color"],
             round(b["lean"], 3), int(b["flat"]), b["label"], b["bands"],
             *rounded(low), *rounded(high)]
            for b, (low, high) in zip(room.book_layout, light)
        ],
    }
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, separators=(",", ":"))


def export_glb(path, objects):
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_materials="NONE",
        export_texcoords=True, export_normals=False, export_yup=True,
        export_meshopt_compression_enable=True)


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="frontend/public/shelf-assets")
    parser.add_argument("--samples", type=int, default=16)
    parser.add_argument("--scale", type=float, default=1.0, help="escala de las texturas")
    parser.add_argument("--exposure", type=float, default=0.4)
    parser.add_argument("--reuse", action="store_true", help="usar los EXR ya horneados")
    parser.add_argument("--rebake", nargs="*", default=[], choices=sorted(ATLASES),
                        help="con --reuse, grupos que igual se vuelven a hornear")
    parser.add_argument("--uv-only", action="store_true",
                        help="solo informar la densidad de las texturas")
    return parser.parse_args(argv)


def main():
    args = parse_args()
    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    os.makedirs(RAW_DIR, exist_ok=True)

    room.sample_titles = False
    materials, builder, window_center, radial = room.build_geometry()
    objects = builder.build_groups()
    books = objects.pop("books")
    sky = bpy.data.objects["sky_sky"]
    sky.name = "sky"
    room.build_lights(window_center, radial)
    configure_cycles(args.samples)
    log(f"{len(room.book_layout)} libros en {len(room.shelf_layout)} repisas")

    sizes = {name: max(64, int(ATLASES[name] * args.scale)) for name in objects}
    for name, obj in objects.items():
        density, used = unwrap(obj, builder.group_charts[name], sizes[name])
        log(f"UV {name}: {len(obj.data.polygons)} caras, {density:.0f} px/m, "
            f"ocupación {used:.0%}")
    if args.uv_only:
        return

    images = {}
    ladder = objects["ladder"]
    for name, obj in objects.items():
        if args.reuse and name not in args.rebake:
            images[name] = load_raw(name)
            continue
        log(f"horneando {name} a {sizes[name]}px")
        # La escalera se desliza en la app: no puede dejar una sombra fija en la sala.
        ladder.hide_render = name != "ladder"
        images[name] = bake_texture(obj, sizes[name])
        save_raw(images[name], name)
        log(f"listo {name}")

    log("midiendo la luz de los libros")
    ladder.hide_render = True
    light = bake_book_light(books, max(64, args.samples * 4))
    ladder.hide_render = False
    write_books(os.path.join(out, "books.json"), materials, light, args.exposure)

    export_glb(os.path.join(out, "room.glb"), list(objects.values()) + [sky])
    for name, image in images.items():
        denoise_and_save(image, os.path.join(out, f"{name}.webp"), args.exposure + ROOM_LIFT)
        log(f"textura {name}.webp")

    total = sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out))
    log(f"EXPORT_OK {out} ({total / 1e6:.1f} MB)")


main()
