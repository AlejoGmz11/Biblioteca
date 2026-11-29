"""Genera la sala de la galería curva y, opcionalmente, renderiza una vista previa.

Uso:
    blender --background --factory-startup --python tools/blender/build_room.py -- \
        --render tools/blender/out/preview.png --samples 64 --scale 100

Unidades en metros, Z hacia arriba. El centro de la sala es el origen; los ángulos
(theta) se miden desde +Y hacia +X.
"""
import argparse
import math
import random
import sys

import bpy
from mathutils import Matrix, Vector

# --- Medidas de la sala -----------------------------------------------------------
R = 4.6                      # radio del fondo de los estantes
SHELF_DEPTH = 0.34
R_FRONT = R - SHELF_DEPTH    # borde delantero de las repisas
R_SPINE = R_FRONT + 0.045    # plano de los lomos
UPPER_R = R + 0.45           # el piso alto está más atrás para dejar un pasillo
UPPER_FRONT = UPPER_R - SHELF_DEPTH
UPPER_SPINE = UPPER_FRONT + 0.045
ROW_H = 0.38
PLANK_T = 0.04
LOWER_ROWS = [0.22 + ROW_H * i for i in range(6)]
UPPER_ROWS = [2.92 + ROW_H * i for i in range(6)]
BALCONY_Z = 2.76             # cara inferior de la losa del balcón
BALCONY_FLOOR = BALCONY_Z + 0.07
BALCONY_R = 3.86             # borde interior del balcón
HANDRAIL_Z = BALCONY_Z + 0.985   # borde superior del pasamanos
CEILING_Z = 6.5

# Escalera corrediza: cuelga de un riel de bronce en el canto del balcón.
RAIL_R = BALCONY_R - 0.07    # eje del riel
RAIL_Z = 2.81
LADDER_THETA = 0.62          # posición inicial; en la app se desliza
LADDER_LEAN = math.radians(15)   # inclinación respecto de la vertical
LADDER_WIDTH = 0.5
LADDER_TOP = 3.36
LADDER_R = RAIL_R - 0.065    # eje de los largueros a la altura del riel
LADDER_FOOT_R = LADDER_R - RAIL_Z * math.tan(LADDER_LEAN)

# Vista del piso alto: parado en el pasillo, girado hacia los estantes.
UPPER_CAMERA_THETA = 1.55
UPPER_CAMERA_R = 4.12
UPPER_CAMERA_Z = BALCONY_FLOOR + 1.45
UPPER_CAMERA_TURN = math.radians(-9)     # desde la tangente; negativo es hacia la pared
UPPER_CAMERA_PITCH = math.radians(-9)
WALL_START = math.radians(-165)
WALL_END = math.radians(165)
BAY = 1.30 / R               # ancho angular de un módulo
WINDOW_THETA = math.radians(-11)
WINDOW_HALF = BAY            # la ventana ocupa dos módulos del nivel superior
WINDOW_SILL = 3.15
WINDOW_SPRING = 4.55
WINDOW_RADIUS = 0.82

CAMERA_POS = Vector((3.38, -0.12, 1.5))
CAMERA_YAW = math.radians(27)     # hacia la izquierda de +Y
CAMERA_PITCH = math.radians(3.5)
CAMERA_LENS = 17.0

# Solo para la vista previa: en la app los títulos salen de los libros del usuario.
SAMPLE_TITLES = ["DON QUIJOTE", "ULISES", "MOBY DICK", "RAYUELA", "FICCIONES", "DRÁCULA",
                 "DUNE", "EL ALEPH", "FAHRENHEIT 451", "LA ODISEA", "PEDRO PÁRAMO",
                 "FRANKENSTEIN", "EL HOBBIT", "1984"]
TITLE_RANGE = (math.radians(32), math.radians(100))   # tramo cercano a la cámara
titled_books = []

rng = random.Random(7)

# Datos que usa el exportador: repisas y libros de relleno.
shelf_layout = []
book_layout = []
sample_titles = True


def polar(theta, r, z):
    return Vector((r * math.sin(theta), r * math.cos(theta), z))


# --- Mallas -----------------------------------------------------------------------
class MeshBuilder:
    """Acumula geometría por grupo y material para crear pocos objetos.

    El grupo define en qué textura se hornea cada superficie. De cada cara se guarda
    además un "parche": su desarrollo plano en metros, que el exportador empaqueta.
    """

    def __init__(self):
        self.parts = {}
        self.group = "lower"
        self.group_charts = {}

    def add(self, material, verts, faces, group=None, charts=None, detail=1.0):
        """`charts` es una lista de (índices de cara, uv por cara); sin ella, un parche
        por cara. `detail` reduce la resolución de las superficies poco visibles."""
        group = group or self.group
        v, f, c = self.parts.setdefault((group, material.name), ([], [], []))
        base, face_base = len(v), len(f)
        v.extend(verts)
        f.extend([[base + i for i in face] for face in faces])
        if group in ("books", "sky"):
            return
        if charts is None:
            charts = [([i], [flatten(verts, face)]) for i, face in enumerate(faces)]
        c.extend(([face_base + i for i in ids], [[(u * detail, w * detail) for u, w in uv]
                                                 for uv in uvs]) for ids, uvs in charts)

    def prism(self, material, ring_a, ring_b):
        """Sólido entre dos anillos de igual cantidad de vértices."""
        n = len(ring_a)
        faces = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
        faces.append(list(range(n - 1, -1, -1)))
        faces.append([n + i for i in range(n)])
        verts = list(ring_a) + list(ring_b)
        # Las normales deben apuntar hacia afuera: si el volumen sale negativo, se invierte.
        center = sum(verts, Vector()) / len(verts)
        volume = 0.0
        for face in faces:
            a = verts[face[0]] - center
            for i, j in zip(face[1:], face[2:]):
                volume += a.dot((verts[i] - center).cross(verts[j] - center))
        if volume < 0:
            faces = [face[::-1] for face in faces]
        self.add(material, verts, faces)

    def arc_box(self, material, t0, t1, r_in, r_out, z0, z1, step=math.radians(3),
                only=None, split=False, detail=1.0, charted=True):
        """Sólido curvo. Caras: 0 abajo, 1 exterior, 2 arriba, 3 interior.

        `only` limita las caras generadas; con `split`, las de arriba y abajo van al
        grupo "inner" (casi siempre tapadas por libros). La cara exterior pegada a la
        pared nunca se ve y se descarta.
        """
        segments = max(1, int(math.ceil((t1 - t0) / step)))
        verts = []
        for i in range(segments + 1):
            t = t0 + (t1 - t0) * i / segments
            verts += [polar(t, r_in, z0), polar(t, r_out, z0),
                      polar(t, r_out, z1), polar(t, r_in, z1)]
        sides = [k for k in range(4)
                 if (only is None or k in only) and not (k == 1 and r_out >= R - 0.011)]

        def strip(k):
            return [[i * 4 + k, i * 4 + (k + 1) % 4,
                     (i + 1) * 4 + (k + 1) % 4, (i + 1) * 4 + k] for i in range(segments)]

        # Cada tira curva se desenrolla como rectángulos de largo acotado.
        step_length = (t1 - t0) / segments * (r_in + r_out) / 2
        per_chart = max(1, int(1.4 / step_length))
        for k in sides:
            group = "inner" if split and k in (0, 2) else None
            width = (verts[(k + 1) % 4] - verts[k]).length
            charts = []
            for first in range(0, segments, per_chart):
                ids = list(range(first, min(first + per_chart, segments)))
                charts.append((ids, [[((i - first) * step_length, 0),
                                      ((i - first) * step_length, width),
                                      ((i - first + 1) * step_length, width),
                                      ((i - first + 1) * step_length, 0)] for i in ids]))
            self._add_used(material, verts, strip(k), group, charts if charted else [],
                           detail)
        if only is None:
            last = segments * 4
            self._add_used(material, verts, [[0, 3, 2, 1],
                                             [last, last + 1, last + 2, last + 3]],
                           None, None, detail)

    def _add_used(self, material, verts, faces, group, charts, detail):
        """Agrega solo los vértices que usan las caras dadas."""
        order = sorted({i for face in faces for i in face})
        index = {old: new for new, old in enumerate(order)}
        self.add(material, [verts[i] for i in order],
                 [[index[i] for i in face] for face in faces], group, charts, detail)

    def lathe(self, material, center, profile, sides=8):
        """Pieza torneada (balaustres): perfil de (altura, radio), un solo parche."""
        verts = [center + Vector((rad * math.cos(2 * math.pi * k / sides),
                                  rad * math.sin(2 * math.pi * k / sides), h))
                 for h, rad in profile for k in range(sides)]
        around = 2 * math.pi * max(rad for _, rad in profile) / sides
        faces, uvs, along = [], [], 0.0
        for j, ((h0, r0), (h1, r1)) in enumerate(zip(profile, profile[1:])):
            length = math.hypot(h1 - h0, r1 - r0)
            for k in range(sides):
                a, b = j * sides + k, j * sides + (k + 1) % sides
                faces.append([a, b, b + sides, a + sides])
                uvs.append([(k * around, along), ((k + 1) * around, along),
                            ((k + 1) * around, along + length), (k * around, along + length)])
            along += length
        self.add(material, verts, faces, charts=[(list(range(len(faces))), uvs)])

    def arc_tube(self, material, t0, t1, r, z, radius, sides=10, step=math.radians(3)):
        """Caño curvo a altura constante (el riel de la escalera)."""
        segments = max(1, int(math.ceil((t1 - t0) / step)))
        verts = []
        for i in range(segments + 1):
            t = t0 + (t1 - t0) * i / segments
            verts += [polar(t, r + radius * math.cos(2 * math.pi * k / sides),
                            z + radius * math.sin(2 * math.pi * k / sides))
                      for k in range(sides)]
        along = (t1 - t0) / segments * r
        around = 2 * math.pi * radius / sides
        per_chart = max(1, int(1.4 / along))
        faces, charts = [], []
        for first in range(0, segments, per_chart):
            ids, uvs = [], []
            for i in range(first, min(first + per_chart, segments)):
                for k in range(sides):
                    a, b = i * sides + k, i * sides + (k + 1) % sides
                    ids.append(len(faces))
                    # En este orden la normal apunta hacia afuera del caño.
                    faces.append([a, b, b + sides, a + sides])
                    u0, u1 = (i - first) * along, (i - first + 1) * along
                    uvs.append([(u0, k * around), (u0, (k + 1) * around),
                                (u1, (k + 1) * around), (u1, k * around)])
            charts.append((ids, uvs))
        self.add(material, verts, faces, charts=charts)

    def beam(self, material, start, end, width, thickness, up=Vector((0, 0, 1))):
        """Listón rectangular entre dos puntos."""
        axis = (end - start).normalized()
        side = axis.cross(up)
        if side.length < 1e-4:
            side = axis.cross(Vector((1, 0, 0)))
        side.normalize()
        normal = side.cross(axis).normalized()
        s, n = side * width / 2, normal * thickness / 2
        ring = lambda p: [p - s - n, p + s - n, p + s + n, p - s + n]
        self.prism(material, ring(start), ring(end))

    def build(self, bevel=()):
        """Un objeto por grupo y material, para la vista previa."""
        for (group, name), (verts, faces, _) in self.parts.items():
            obj = make_object(f"{group}_{name}", verts, faces, [name])
            if name in bevel:
                mod = obj.modifiers.new("bevel", "BEVEL")
                mod.width = 0.006
                mod.segments = 2
                mod.limit_method = "ANGLE"

    def build_groups(self):
        """Un objeto por grupo, con varios materiales, para hornear."""
        groups = {}
        self.group_charts = {}
        for (group, name), (verts, faces, charts) in self.parts.items():
            g_verts, g_faces, g_materials, g_indices = groups.setdefault(group, ([], [], [], []))
            base = len(g_verts)
            self.group_charts.setdefault(group, []).extend(
                ([len(g_faces) + i for i in ids], uvs) for ids, uvs in charts)
            g_verts.extend(verts)
            g_faces.extend([[base + i for i in face] for face in faces])
            g_indices.extend([len(g_materials)] * len(faces))
            g_materials.append(name)
        return {group: make_object(group, v, f, materials, indices)
                for group, (v, f, materials, indices) in groups.items()}


def flatten(verts, face):
    """Proyecta una cara sobre su propio plano, alineada con su lado más largo."""
    points = [verts[i] for i in face]
    edges = list(zip(points, points[1:] + points[:1]))
    a, b = max(edges, key=lambda e: (e[1] - e[0]).length_squared)
    tangent = (b - a).normalized()
    normal = Vector()
    for p, q in edges:
        normal += (p - a).cross(q - a)
    bitangent = normal.normalized().cross(tangent)
    flat = [((p - a).dot(tangent), (p - a).dot(bitangent)) for p in points]
    min_u, min_v = min(u for u, _ in flat), min(v for _, v in flat)
    return [(u - min_u, v - min_v) for u, v in flat]


def make_object(name, verts, faces, materials, indices=None):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for material in materials:
        mesh.materials.append(bpy.data.materials[material])
    if indices:
        mesh.polygons.foreach_set("material_index", indices)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# --- Materiales -------------------------------------------------------------------
def new_material(name):
    mat = bpy.data.materials.new(name)
    if mat.node_tree is None:       # versiones anteriores a Blender 5
        mat.use_nodes = True
    return mat


def principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def noisy_material(name, dark, light, roughness, scale=(1, 1, 1), noise_scale=4.0,
                   bump=0.0, metallic=0.0, coat=0.0):
    """Color que varía entre dos tonos según ruido; sirve para madera, cuero y piedra."""
    mat = new_material(name)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = principled(mat)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if coat:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.2
    coords = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = scale
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.65
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (*dark, 1)
    ramp.color_ramp.elements[1].position = 0.68
    ramp.color_ramp.elements[1].color = (*light, 1)
    links.new(coords.outputs["Object"], mapping.inputs["Vector"])
    links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    links.new(noise.outputs[0], ramp.inputs[0])
    links.new(ramp.outputs[0], bsdf.inputs["Base Color"])
    if bump:
        node = nodes.new("ShaderNodeBump")
        node.inputs["Strength"].default_value = bump
        node.inputs["Distance"].default_value = 0.01
        links.new(noise.outputs[0], node.inputs["Height"])
        links.new(node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def emission_material(name, color, strength):
    mat = new_material(name)
    bsdf = principled(mat)
    bsdf.inputs["Base Color"].default_value = (0, 0, 0, 1)
    bsdf.inputs["Emission Color"].default_value = (*color, 1)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def srgb(hex_color):
    """Convierte #rrggbb a RGB lineal."""
    def linear(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(linear(int(hex_color[i:i + 2], 16) / 255) for i in (1, 3, 5))


def shade(color, factor):
    return tuple(min(1.0, c * factor) for c in color)


def make_materials():
    m = {
        "wood": noisy_material("wood", srgb("#1e0d07"), srgb("#4a2314"), 0.32,
                               scale=(1.5, 1.5, 22), noise_scale=2.2, bump=0.08, coat=0.25),
        "wood_v": noisy_material("wood_v", srgb("#1e0d07"), srgb("#482213"), 0.34,
                                 scale=(18, 18, 1.2), noise_scale=2.2, bump=0.08, coat=0.2),
        "wood_back": noisy_material("wood_back", srgb("#100805"), srgb("#23120a"), 0.6,
                                    scale=(14, 14, 1), noise_scale=1.6),
        "floor": noisy_material("floor", srgb("#1c1a19"), srgb("#4a4642"), 0.28,
                                noise_scale=2.4, bump=0.12),
        "grout": noisy_material("grout", srgb("#080706"), srgb("#100e0c"), 0.9),
        "plaster": noisy_material("plaster", srgb("#8f7e66"), srgb("#b5a286"), 0.85,
                                  noise_scale=1.5, bump=0.05),
        "gold": noisy_material("gold", srgb("#7a5a26"), srgb("#d6ad5c"), 0.38,
                               noise_scale=60, metallic=1.0),
        "brass": noisy_material("brass", srgb("#8a6a2c"), srgb("#d9b366"), 0.34,
                                noise_scale=30, metallic=1.0),
        "paper": noisy_material("paper", srgb("#9a8664"), srgb("#d6c6a2"), 0.75,
                                scale=(1, 1, 40), noise_scale=6),
        "sky": emission_material("sky", srgb("#fff0d2"), 9.0),
    }
    leathers = ["#5c2a1e", "#382418", "#70472a", "#34463a", "#2c3a52", "#6e2428",
                "#8a7a58", "#d6ccb2", "#8a6038", "#443228", "#2c1c14", "#524632",
                "#1a1b1e", "#7c3a2a"]
    m["leathers"] = [
        noisy_material(f"leather_{i}", shade(srgb(h), 0.6), shade(srgb(h), 1.5), 0.46,
                       noise_scale=rng.uniform(14, 30), bump=0.25)
        for i, h in enumerate(leathers)
    ]
    return m


# --- Libros -----------------------------------------------------------------------
def spine_profile(theta, width, bulge, radius, segments=5, offset=0.0, depth=0.22):
    """Sección horizontal de un libro: lomo curvo hacia el centro de la sala."""
    center = polar(theta, radius, 0)
    tangent = Vector((math.cos(theta), -math.sin(theta), 0))
    radial = Vector((math.sin(theta), math.cos(theta), 0))
    points = []
    for k in range(segments + 1):
        u = -width / 2 + width * k / segments
        v = -bulge * math.sin(math.pi * k / segments) - offset
        points.append(center + tangent * u + radial * v)
    if depth is not None:
        points.append(center + tangent * (width / 2) + radial * depth)
        points.append(center - tangent * (width / 2) + radial * depth)
    return points, tangent


def record_book(theta, z, width, height, radius, bulge, color, lean, flat=False):
    entry = {"shelf": len(shelf_layout) - 1, "theta": theta, "z": z, "width": width,
             "height": height, "radius": radius, "bulge": bulge, "color": color,
             "lean": lean, "flat": flat, "bands": [], "label": None}
    book_layout.append(entry)
    return entry


def add_book(mb, m, theta, z, width, height, lean=0.0, spine=R_SPINE):
    leather = rng.choice(m["leathers"])
    radius = spine + rng.uniform(-0.012, 0.018)
    bulge = width * rng.uniform(0.06, 0.2)
    base, tangent = spine_profile(theta, width, bulge, radius)
    pivot = polar(theta, radius, z) - tangent * (width / 2)

    def place(point, h):
        p = point + Vector((0, 0, z + h))
        if not lean:
            return p
        rel = p - pivot
        u, up = rel.dot(tangent), rel.z
        rest = rel - tangent * u - Vector((0, 0, up))
        nu = u * math.cos(lean) + up * math.sin(lean)
        nz = -u * math.sin(lean) + up * math.cos(lean)
        return pivot + rest + tangent * nu + Vector((0, 0, nz))

    mb.prism(leather, [place(p, 0) for p in base], [place(p, height) for p in base])
    entry = record_book(theta, z, width, height, radius, bulge,
                        m["leathers"].index(leather), lean)

    titled = (sample_titles and width > 0.038 and not lean
              and TITLE_RANGE[0] < theta < TITLE_RANGE[1]
              and LOWER_ROWS[1] <= z <= LOWER_ROWS[4] and rng.random() < 0.4)
    if titled:
        titled_books.append((theta, z, width, height, radius - bulge))
        for pos in (0.07, 0.93):
            pts, _ = spine_profile(theta, width * 0.97, bulge, radius, offset=0.0009, depth=None)
            n = len(pts)
            mb.add(m["gold"], [place(p, height * pos) for p in pts]
                   + [place(p, height * pos + 0.004) for p in pts],
                   [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)])
        return

    def band(material, h0, h1, offset=0.0009):
        pts, _ = spine_profile(theta, width * 0.97, bulge, radius, offset=offset, depth=None)
        n = len(pts)
        verts = [place(p, h0) for p in pts] + [place(p, h1) for p in pts]
        mb.add(material, verts, [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)])

    style = rng.random()
    if style < 0.7:
        for pos in rng.choice([(0.1, 0.9), (0.08, 0.14, 0.82), (0.18, 0.62, 0.8, 0.9)]):
            thick = rng.uniform(0.0025, 0.006)
            band(m["gold"], height * pos, height * pos + thick)
            entry["bands"] += [round(pos, 3), round(thick, 4)]
    if width > 0.04 and rng.random() < 0.55:
        label = rng.choice([m["paper"], m["leathers"][5], m["leathers"][12], m["leathers"][8]])
        low = height * rng.uniform(0.58, 0.66)
        band(label, low, low + height * 0.17, offset=0.0006)
        # El papel va después de los cueros en la paleta exportada.
        color = len(m["leathers"]) if label is m["paper"] else m["leathers"].index(label)
        entry["label"] = [color, round(low / height, 3)]
        band(m["gold"], low + height * 0.05, low + height * 0.058, offset=0.0014)
        band(m["gold"], low + height * 0.1, low + height * 0.108, offset=0.0014)


def add_flat_stack(mb, m, theta, z, span, spine):
    level = z
    for _ in range(rng.randint(2, 4)):
        thickness = rng.uniform(0.028, 0.05)
        if level + thickness > z + 0.2:
            break
        width = span * rng.uniform(0.82, 1.0)
        radius = spine + rng.uniform(-0.01, 0.03)
        pts, _ = spine_profile(theta, width, 0.006, radius)
        leather = rng.choice(m["leathers"])
        mb.prism(leather,
                 [p + Vector((0, 0, level)) for p in pts],
                 [p + Vector((0, 0, level + thickness)) for p in pts])
        record_book(theta, level, width, thickness, radius, 0.006,
                    m["leathers"].index(leather), 0.0, flat=True)
        level += thickness


def fill_shelf(mb, m, t0, t1, z, spine):
    shelf_layout.append((t0, t1, z))
    margin = 0.012 / R
    theta = t0 + margin
    clearance = ROW_H - PLANK_T - 0.012
    typical = rng.uniform(0.24, 0.3)
    while True:
        roll = rng.random()
        if roll < 0.025 and (t1 - theta) * R > 0.32:
            span = rng.uniform(0.2, 0.28)
            add_flat_stack(mb, m, theta + span / 2 / spine, z, span, spine)
            theta += (span + 0.015) / spine
            continue
        width = rng.uniform(0.022, 0.066)
        if theta + width / spine > t1 - margin:
            break
        height = min(clearance, typical * rng.uniform(0.84, 1.15))
        lean = rng.uniform(0.1, 0.22) if roll > 0.975 else 0.0
        extra = height * math.sin(lean)
        add_book(mb, m, theta + (width / 2) / spine, z, width, height, lean, spine)
        theta += (width + extra + rng.uniform(0.0008, 0.0025)) / spine


# --- Sala -------------------------------------------------------------------------
def bay_edges():
    first = math.ceil((WALL_START - WINDOW_THETA) / BAY)
    last = math.floor((WALL_END - WINDOW_THETA) / BAY)
    return [WINDOW_THETA + BAY * i for i in range(first, last + 1)]


def in_window(t0, t1):
    mid = (t0 + t1) / 2
    return abs(mid - WINDOW_THETA) < WINDOW_HALF


def build_shelving(mb, m):
    edges = bay_edges()
    post = 0.045 / R
    for t0, t1 in zip(edges, edges[1:]):
        for rows, level_z0, level_z1, back, front, spine in (
                (LOWER_ROWS, 0.0, 2.5, R, R_FRONT, R_SPINE),
                (UPPER_ROWS, BALCONY_FLOOR, 5.22, UPPER_R, UPPER_FRONT, UPPER_SPINE)):
            if rows is UPPER_ROWS and in_window(t0, t1):
                continue
            level = "upper" if rows is UPPER_ROWS else "lower"
            mb.group = "inner"
            mb.arc_box(m["wood_back"], t0, t1, back - 0.01, back + 0.06, level_z0, level_z1)
            for z in rows:
                mb.group = level
                mb.arc_box(m["wood"], t0, t1, front, back, z - PLANK_T, z, split=True)
                mb.arc_box(m["wood"], t0 + post, t1 - post, front - 0.008, front,
                           z - PLANK_T - 0.008, z - PLANK_T + 0.012)
                mb.group = "books"
                fill_shelf(mb, m, t0 + post, t1 - post, z, spine)
            mb.group = level
            top = rows[-1] + ROW_H - PLANK_T
            mb.arc_box(m["wood"], t0, t1, front, back, top, top + PLANK_T, split=True)

    for t in edges:
        inside_window = abs(t - WINDOW_THETA) < WINDOW_HALF - 1e-4
        levels = [(0.0, 2.5, R, R_FRONT)]
        if not inside_window:
            levels.append((BALCONY_FLOOR, 5.22, UPPER_R, UPPER_FRONT))
        for z0, z1, back, front in levels:
            mb.group = "upper" if z0 > 2 else "lower"
            mb.arc_box(m["wood_v"], t - post, t + post, front - 0.025, back, z0, z1)
            mb.arc_box(m["wood_v"], t - post * 0.55, t + post * 0.55,
                       front - 0.04, front - 0.025, z0 + 0.2, z1 - 0.08)
            mb.arc_box(m["wood"], t - post * 1.35, t + post * 1.35,
                       front - 0.055, front, z1 - 0.1, z1)


def build_moldings(mb, m):
    s, e = WALL_START, WALL_END
    mb.group = "lower"
    # Zócalo
    mb.arc_box(m["wood"], s, e, R_FRONT - 0.07, R, 0.0, 0.1)
    mb.arc_box(m["wood"], s, e, R_FRONT - 0.045, R, 0.1, 0.18)
    # Cornisa inferior y losa del balcón
    for r_in, z0, z1 in ((R_FRONT - 0.03, 2.48, 2.53), (R_FRONT - 0.012, 2.53, 2.66),
                         (R_FRONT - 0.07, 2.66, 2.70), (R_FRONT - 0.13, 2.70, BALCONY_Z)):
        mb.arc_box(m["wood"], s, e, r_in, R + 0.05, z0, z1)
    mb.group = "upper"
    mb.arc_box(m["wood"], s, e, BALCONY_R, UPPER_R + 0.05, BALCONY_Z, BALCONY_FLOOR)
    mb.arc_box(m["wood"], s, e, BALCONY_R - 0.035, BALCONY_R + 0.09,
               BALCONY_Z + 0.015, BALCONY_Z + 0.1)
    # Cornisa superior
    for left, right in ((s, WINDOW_THETA - WINDOW_HALF), (WINDOW_THETA + WINDOW_HALF, e)):
        for r_in, z0, z1 in ((UPPER_FRONT - 0.05, 5.22, 5.30), (UPPER_FRONT - 0.02, 5.30, 5.42),
                             (UPPER_FRONT - 0.14, 5.42, 5.50)):
            mb.arc_box(m["wood"], left, right, r_in, UPPER_R + 0.05, z0, z1)
    for left, right in ((s, WINDOW_THETA - WINDOW_HALF), (WINDOW_THETA + WINDOW_HALF, e)):
        mb.arc_box(m["plaster"], left, right, UPPER_R, UPPER_R + 0.08, 5.5, CEILING_Z)
    # Cierre detrás de la cámara para que no se escape la luz
    mb.group = "inner"
    behind = 2 * math.pi + s
    mb.arc_box(m["wood_back"], e, behind, R + 0.02, R + 0.1, 0, BALCONY_Z, detail=0.5)
    mb.arc_box(m["wood_back"], e, behind, R + 0.02, UPPER_R + 0.1, BALCONY_Z, BALCONY_FLOOR,
               detail=0.5)
    mb.arc_box(m["wood_back"], e, behind, UPPER_R + 0.02, UPPER_R + 0.1, BALCONY_FLOOR,
               CEILING_Z, detail=0.5)


def build_balustrade(mb, m):
    mb.group = "upper"
    z0 = BALCONY_Z + 0.1
    r = BALCONY_R + 0.02
    profile = [(0.0, 0.022), (0.08, 0.022), (0.1, 0.013), (0.2, 0.024), (0.34, 0.026),
               (0.52, 0.013), (0.72, 0.012), (0.75, 0.021), (0.8, 0.021)]
    spacing = 0.17 / r
    theta = WALL_START + spacing
    while theta < WALL_END:
        center = polar(theta, r, z0)
        mb.lathe(m["wood_v"], center, profile)
        theta += spacing
    mb.arc_box(m["wood"], WALL_START, WALL_END, r - 0.045, r + 0.045, z0 + 0.8, z0 + 0.86)
    mb.arc_box(m["wood"], WALL_START, WALL_END, r - 0.03, r + 0.03, z0 + 0.86, z0 + 0.885)
    for t in bay_edges()[::2]:
        mb.arc_box(m["wood_v"], t - 0.045 / r, t + 0.045 / r, r - 0.045, r + 0.045,
                   z0, z0 + 0.93)


def build_window(mb, m):
    """Paño plano de revoque con un hueco en arco, marco, parteluces y cielo."""
    radial = Vector((math.sin(WINDOW_THETA), math.cos(WINDOW_THETA), 0))
    tangent = Vector((math.cos(WINDOW_THETA), -math.sin(WINDOW_THETA), 0))
    half = UPPER_R * math.sin(WINDOW_HALF)
    dist = UPPER_R * math.cos(WINDOW_HALF)

    def at(u, z, depth=0.0):
        return radial * (dist + depth) + tangent * u + Vector((0, 0, z))

    def panel(material, quad, depth=0.0, thickness=0.14):
        mb.prism(material, [at(u, z, depth) for u, z in quad],
                 [at(u, z, depth + thickness) for u, z in quad])

    w, sill, spring = WINDOW_RADIUS, WINDOW_SILL, WINDOW_SPRING
    mb.group = "upper"
    low = BALCONY_Z
    panel(m["plaster"], [(-half, low), (-w, low), (-w, CEILING_Z), (-half, CEILING_Z)])
    panel(m["plaster"], [(w, low), (half, low), (half, CEILING_Z), (w, CEILING_Z)])
    panel(m["plaster"], [(-w, low), (w, low), (w, sill), (-w, sill)])
    segments = 24
    arc = [(-w * math.cos(math.pi * i / segments), spring + w * math.sin(math.pi * i / segments))
           for i in range(segments + 1)]
    for (u0, z0), (u1, z1) in zip(arc, arc[1:]):
        panel(m["plaster"], [(u0, z0), (u1, z1), (u1, CEILING_Z), (u0, CEILING_Z)])
        mb.beam(m["plaster"], at(u0 * 1.07, spring + (z0 - spring) * 1.07, -0.02),
                at(u1 * 1.07, spring + (z1 - spring) * 1.07, -0.02), 0.09, 0.06, up=radial)
        mb.beam(m["wood_v"], at(u0, z0, 0.08), at(u1, z1, 0.08), 0.07, 0.05, up=radial)
    for u in (-w, -w / 3, w / 3, w):
        top = spring + math.sqrt(max(w * w - u * u, 0))
        mb.beam(m["wood_v"], at(u, sill, 0.08), at(u, top, 0.08), 0.045, 0.045, up=radial)
    for z in (sill, sill + 0.47, sill + 0.94, spring):
        mb.beam(m["wood_v"], at(-w, z, 0.08), at(w, z, 0.08), 0.045, 0.045, up=radial)
    mb.beam(m["plaster"], at(-w - 0.12, sill - 0.03, -0.08), at(w + 0.12, sill - 0.03, -0.08),
            0.07, 0.2, up=radial)

    # Cielo: emite luz pero no bloquea el sol.
    sky = MeshBuilder()
    sky.group = "sky"
    sky.add(m["sky"], [at(-w - 0.3, sill - 0.3, 0.5), at(w + 0.3, sill - 0.3, 0.5),
                       at(w + 0.3, spring + w + 0.3, 0.5), at(-w - 0.3, spring + w + 0.3, 0.5)],
            [[0, 1, 2, 3]])
    sky.build()
    obj = bpy.data.objects["sky_sky"]
    obj.visible_shadow = False
    return at(0, spring + 0.1), radial


def build_floor_and_ceiling(mb, m):
    reach = R + 0.3
    mb.group = "floor"
    # Las juntas no se hornean: son más finas que un píxel de la textura.
    mb.arc_box(m["grout"], 0, 2 * math.pi, 0.001, reach, -0.1, -0.006, only=(2,),
               charted=False)
    size, gap = 0.62, 0.007
    n = int(reach / size) + 1
    tiles, faces = [], []
    for ix in range(-n, n):
        for iy in range(-n, n):
            x0, y0 = ix * size + gap / 2, iy * size + gap / 2
            x1, y1 = x0 + size - gap, y0 + size - gap
            if math.hypot((x0 + x1) / 2, (y0 + y1) / 2) > reach:
                continue
            h = rng.uniform(-0.0015, 0.0015)
            faces.append([len(tiles) + k for k in range(4)])
            tiles += [Vector((x0, y0, h)), Vector((x1, y0, h)),
                      Vector((x1, y1, h)), Vector((x0, y1, h))]
    # Todo el piso es un solo parche visto desde arriba, así las losas vecinas en la
    # sala también lo son en la textura y no se mezclan colores lejanos.
    left = min(v.x for v in tiles)
    bottom = min(v.y for v in tiles)
    uvs = [[(tiles[i].x - left, tiles[i].y - bottom) for i in face] for face in faces]
    mb.add(m["floor"], tiles, faces, charts=[(list(range(len(faces))), uvs)])
    mb.group = "upper"
    mb.arc_box(m["wood_back"], 0, 2 * math.pi, 0.001, UPPER_R + 0.1, CEILING_Z, CEILING_Z + 0.1,
               only=(0,), detail=0.15)


def build_rail(mb, m):
    """Riel de bronce en el canto del balcón, con un soporte en cada módulo."""
    mb.group = "rail"
    mb.arc_tube(m["brass"], WALL_START, WALL_END, RAIL_R, RAIL_Z, 0.018)
    for t in bay_edges():
        mb.beam(m["brass"], polar(t, RAIL_R, RAIL_Z), polar(t, BALCONY_R - 0.03, RAIL_Z),
                0.022, 0.022)


def build_ladder(mb, m):
    """Escalera corrediza apoyada en el riel, con los largueros que siguen hacia arriba.

    Se modela en LADDER_THETA; la app la desliza girándola sobre el eje de la sala.
    """
    mb.group = "ladder"
    tangent = Vector((math.cos(LADDER_THETA), -math.sin(LADDER_THETA), 0))

    def point(u, r, z):
        return polar(LADDER_THETA, r, z) + tangent * u

    def radius_at(z):
        return LADDER_FOOT_R + z * math.tan(LADDER_LEAN)

    def disc(material, center, radius, width, sides=14):
        ring = [center + Vector((0, 0, radius * math.sin(2 * math.pi * k / sides)))
                + polar(LADDER_THETA, radius * math.cos(2 * math.pi * k / sides), 0)
                for k in range(sides)]
        mb.prism(material, [p - tangent * width / 2 for p in ring],
                 [p + tangent * width / 2 for p in ring])

    side = LADDER_WIDTH / 2
    for sign in (-1, 1):
        u = sign * side
        foot = point(u, radius_at(0.07), 0.07)
        bend = point(u, LADDER_R, RAIL_Z)
        head = point(u, LADDER_R + 0.012, LADDER_TOP)
        mb.beam(m["wood_v"], foot, bend, 0.085, 0.036, up=tangent)
        mb.beam(m["wood_v"], bend - Vector((0, 0, 0.02)), head, 0.05, 0.034, up=tangent)
        # Pomo, gancho sobre el riel, zapata y rueda de bronce.
        mb.lathe(m["brass"], head, [(0.0, 0.019), (0.02, 0.028), (0.045, 0.024), (0.06, 0.004)],
                 sides=10)
        over = point(u, RAIL_R + 0.024, RAIL_Z + 0.034)
        mb.beam(m["brass"], point(u, LADDER_R, RAIL_Z + 0.034), over, 0.014, 0.03, up=tangent)
        mb.beam(m["brass"], over, point(u, RAIL_R + 0.026, RAIL_Z - 0.012), 0.014, 0.03,
                up=tangent)
        mb.beam(m["brass"], point(u, radius_at(0.055), 0.055), point(u, radius_at(0.16), 0.16),
                0.095, 0.042, up=tangent)
        disc(m["brass"], point(u, radius_at(0.045), 0.045), 0.045, 0.024)
    step = 0.265
    for i in range(1, 10):
        z = i * step
        mb.beam(m["wood"], point(-side, radius_at(z), z), point(side, radius_at(z), z),
                0.125, 0.03)


def build_sample_titles(m):
    """Títulos dorados de muestra sobre algunos lomos cercanos (solo vista previa)."""
    for i, (theta, z, width, height, front) in enumerate(titled_books):
        text = bpy.data.curves.new(f"title_{i}", "FONT")
        text.body = SAMPLE_TITLES[i % len(SAMPLE_TITLES)]
        text.align_x = "CENTER"
        text.align_y = "CENTER"
        text.size = min(width * 0.62, height * 0.8 / (len(text.body) * 0.62))
        text.materials.append(m["gold"])
        obj = bpy.data.objects.new(text.name, text)
        obj.location = polar(theta, front - 0.0022, z + height / 2)
        # El texto se lee de abajo hacia arriba y mira hacia el centro de la sala.
        facing = Vector((-math.sin(theta), -math.cos(theta), 0))
        along = Vector((0, 0, 1))
        across = facing.cross(along)
        obj.rotation_euler = Matrix((along, across, facing)).transposed().to_euler()
        bpy.context.scene.collection.objects.link(obj)


# --- Luz, cámara y render ---------------------------------------------------------
def add_light(name, kind, location, direction, energy, color, **props):
    light = bpy.data.lights.new(name, kind)
    light.energy = energy
    light.color = color
    for key, value in props.items():
        setattr(light, key, value)
    obj = bpy.data.objects.new(name, light)
    obj.location = location
    obj.rotation_euler = direction.normalized().to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_lights(window_center, radial):
    warm = srgb("#ffe6c8")
    target = Vector((1.5, 0.9, 0.3))
    direction = target - window_center
    add_light("sun", "SUN", window_center + radial * 3, direction, 32.0, srgb("#ffecd2"),
              angle=math.radians(0.6))
    add_light("window_fill", "AREA", window_center - radial * 0.35,
              Vector((0.25, 0, -0.45)) - radial, 75.0, warm, size=1.5)
    add_light("ceiling_fill", "AREA", Vector((0.2, 0.4, 5.9)), Vector((0, 0, -1)), 60.0,
              srgb("#ffe0bc"), size=2.6)
    add_light("right_wall", "AREA", Vector((0.9, 0.2, 2.35)), Vector((1, 0.45, -0.3)), 60.0,
              srgb("#ffdcb4"), size=1.2)
    add_light("left_wall", "AREA", Vector((0.2, 0.3, 2.4)), Vector((-1, 0.5, -0.35)), 30.0,
              srgb("#e8c4a0"), size=1.4)
    add_light("entry_fill", "AREA", Vector((0.6, -2.9, 2.2)), Vector((-0.45, 1, -0.45)), 40.0,
              srgb("#d8c0a8"), size=1.8)

    world = bpy.data.worlds.new("world")
    if world.node_tree is None:
        world.use_nodes = True
    background = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    background.inputs["Color"].default_value = (0.004, 0.003, 0.002, 1)
    bpy.context.scene.world = world


def build_haze(density):
    mat = new_material("haze")
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.remove(principled(mat))
    volume = nodes.new("ShaderNodeVolumePrincipled")
    volume.inputs["Color"].default_value = (*srgb("#fff0da"), 1)
    volume.inputs["Density"].default_value = density
    volume.inputs["Anisotropy"].default_value = 0.55
    output = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
    links.new(volume.outputs[0], output.inputs["Volume"])
    mb = MeshBuilder()
    s = UPPER_R + 0.2
    ring =lambda z: [Vector((-s, -s, z)), Vector((s, -s, z)),
                      Vector((s, s, z)), Vector((-s, s, z))]
    mb.prism(mat, ring(0.005), ring(CEILING_Z - 0.02))
    mb.build()


def build_dust(m, window_center):
    mat = emission_material("dust", srgb("#ffe4b4"), 1.6)
    mb = MeshBuilder()
    target = Vector((1.3, 1.2, 0.8))
    for _ in range(650):
        k = rng.random()
        p = window_center.lerp(target, k)
        p += Vector((rng.gauss(0, 0.45), rng.gauss(0, 0.45), rng.gauss(0, 0.4)))
        r = rng.uniform(0.0012, 0.0032)
        v = [p + Vector(o) * r for o in ((1, 0, 0), (-1, 0, 0), (0, 1, 0),
                                         (0, -1, 0), (0, 0, 1), (0, 0, -1))]
        mb.add(mat, v, [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4],
                        [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]])
    mb.build()


def build_camera(view="lower"):
    cam = bpy.data.cameras.new("camera")
    cam.lens = CAMERA_LENS
    cam.sensor_width = 36
    cam.dof.use_dof = False
    obj = bpy.data.objects.new("camera", cam)
    if view == "upper":
        obj.location = polar(UPPER_CAMERA_THETA, UPPER_CAMERA_R, UPPER_CAMERA_Z)
        yaw = math.pi / 2 - UPPER_CAMERA_THETA + UPPER_CAMERA_TURN
        obj.rotation_euler = (math.radians(90) + UPPER_CAMERA_PITCH, 0, yaw)
    else:
        obj.location = CAMERA_POS
        obj.rotation_euler = (math.radians(90) + CAMERA_PITCH, 0, CAMERA_YAW)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.scene.camera = obj


def configure_render(path, samples, scale, exposure):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.volume_bounces = 0
    scene.render.resolution_x = 1408
    scene.render.resolution_y = 768
    scene.render.resolution_percentage = scale
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = path
    scene.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            continue
    scene.view_settings.exposure = exposure


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--render", help="ruta del PNG de vista previa")
    parser.add_argument("--save", help="ruta del .blend a guardar")
    parser.add_argument("--samples", type=int, default=64)
    parser.add_argument("--scale", type=int, default=100)
    parser.add_argument("--exposure", type=float, default=0.3)
    parser.add_argument("--haze", type=float, default=0.014)
    parser.add_argument("--view", choices=("lower", "upper"), default="lower",
                        help="punto de vista de la vista previa")
    return parser.parse_args(argv)


def build_geometry():
    """Crea la escena vacía con materiales y toda la geometría sin materializar."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    m = make_materials()
    mb = MeshBuilder()
    build_floor_and_ceiling(mb, m)
    build_shelving(mb, m)
    build_moldings(mb, m)
    build_balustrade(mb, m)
    window_center, radial = build_window(mb, m)
    build_rail(mb, m)
    build_ladder(mb, m)
    return m, mb, window_center, radial


def main():
    args = parse_args()
    m, mb, window_center, radial = build_geometry()
    mb.build(bevel=("wood", "wood_v"))
    build_sample_titles(m)
    build_lights(window_center, radial)
    if args.haze > 0:
        build_haze(args.haze)
    build_dust(m, window_center)
    build_camera(args.view)
    if args.save:
        bpy.ops.wm.save_as_mainfile(filepath=bpy.path.abspath(args.save))
    if args.render:
        import os
        configure_render(os.path.abspath(args.render), args.samples, args.scale, args.exposure)
        bpy.ops.render.render(write_still=True)
        print("RENDER_OK", os.path.abspath(args.render))


if __name__ == "__main__":
    main()
