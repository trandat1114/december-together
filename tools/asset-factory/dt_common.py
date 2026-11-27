"""December Together asset factory — shared bpy helpers.

Blender Z-up authoring; glTF export converts to the engine's Y-up (engine +Z front == Blender -Y).
Every asset: pivot at footprint centre, base at Z=0, 1 unit = 1 tile.
Material names carry the runtime material class (snow / pine / glass / metal / wood / stone / fabric).
"""
from __future__ import annotations

import math
import random
from typing import Iterable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# ---------------------------------------------------------------- palette (ART_BIBLE §4, sRGB hex)
PALETTE = {
    "night.deep": "#182336",
    "night.blue": "#304560",
    "snow.shadow": "#A6BCD2",
    "snow.base": "#D8E5EF",
    "snow.highlight": "#F5F3E8",
    "pine.dark": "#23453D",
    "pine.base": "#426A54",
    "cranberry": "#A54B46",
    "wood.dark": "#604439",
    "wood.base": "#98765B",
    "plaster": "#D6BF9C",
    "amber": "#F6B85D",
    "candle": "#FFE1A2",
    "brass": "#BA9459",
    "ui.ink": "#F4E9D6",
}


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(h: str, mul: float = 1.0) -> tuple[float, float, float, float]:
    h = h.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (srgb_to_linear(r) * mul, srgb_to_linear(g) * mul, srgb_to_linear(b) * mul, 1.0)


def mix_hex(a: str, b: str, t: float) -> str:
    a, b = a.lstrip("#"), b.lstrip("#")
    out = ""
    for i in (0, 2, 4):
        va, vb = int(a[i : i + 2], 16), int(b[i : i + 2], 16)
        out += f"{round(va + (vb - va) * t):02x}"
    return "#" + out


# ---------------------------------------------------------------- materials
_MATS: dict[str, bpy.types.Material] = {}


def material(name: str, color_hex: str, rough: float = 0.85, metallic: float = 0.0,
             emission_hex: str | None = None, emission_strength: float = 0.0) -> bpy.types.Material:
    if name in _MATS:
        return _MATS[name]
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_linear(color_hex)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_hex:
        bsdf.inputs["Emission Color"].default_value = hex_linear(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    m.diffuse_color = hex_linear(color_hex)
    _MATS[name] = m
    return m


def std_materials() -> dict[str, bpy.types.Material]:
    P = PALETTE
    return {
        "snow": material("snow", P["snow.base"], rough=0.95),
        "wood": material("wood_base", P["wood.base"]),
        "wood_dark": material("wood_dark", P["wood.dark"]),
        "wood_cranberry": material("wood_cranberry", P["cranberry"], rough=0.8),
        "wood_pine": material("wood_pine_paint", P["pine.base"], rough=0.8),
        "roof_cranberry": material("wood_roof_cranberry", mix_hex(P["cranberry"], P["wood.dark"], 0.15)),
        "roof_dark": material("wood_roof_dark", mix_hex(P["wood.dark"], P["night.blue"], 0.2)),
        "roof_pine": material("wood_roof_pine", P["pine.dark"]),
        "plaster": material("plaster", P["plaster"], rough=0.9),
        "stone": material("stone", mix_hex(P["snow.shadow"], P["wood.base"], 0.35), rough=0.95),
        "stone_warm": material("stone_warm", mix_hex(P["plaster"], P["wood.base"], 0.45), rough=0.95),
        "glass": material("glass_window", P["candle"], rough=0.4, emission_hex=P["candle"], emission_strength=4.0),
        "brass": material("metal_brass", P["brass"], rough=0.45, metallic=0.6),
        "lamp": material("glass_lamp", P["amber"], rough=0.4, emission_hex=P["amber"], emission_strength=6.0),
        "bulb_red": material("glass_bulb_red", "#E06A55", emission_hex="#FF6A4A", emission_strength=5.0),
        "bulb_green": material("glass_bulb_green", "#7FCB8A", emission_hex="#7CF09A", emission_strength=4.0),
        "bulb_amber": material("glass_bulb_amber", P["amber"], emission_hex=P["amber"], emission_strength=5.0),
        "pine": material("pine_base", P["pine.base"]),
        "pine_dark": material("pine_dark", P["pine.dark"]),
        "fabric_red": material("fabric_cranberry", P["cranberry"], rough=0.9),
    }


# ---------------------------------------------------------------- scene / object helpers
MIN_BEVEL_SIZE = 0.16  # parts thinner than this are not bevelled
def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()


def collection(name: str) -> bpy.types.Collection:
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    return col


def _link(obj: bpy.types.Object, col: bpy.types.Collection | None) -> bpy.types.Object:
    (col or bpy.context.scene.collection).objects.link(obj)
    return obj


def mesh_object(name: str, verts: Sequence[Sequence[float]], faces: Sequence[Sequence[int]],
                mat: bpy.types.Material | None, col=None, smooth: bool = False) -> bpy.types.Object:
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.validate()
    me.update()
    obj = bpy.data.objects.new(name, me)
    if mat:
        me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = smooth
    return _link(obj, col)


def bevel(obj: bpy.types.Object, width: float = 0.02, segments: int = 1, angle_deg: float = 40.0):
    if width <= 0:
        return obj
    m = obj.modifiers.new("Bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(angle_deg)
    m.harden_normals = False
    return obj


def box(name: str, size: Sequence[float], loc: Sequence[float], mat, col=None, rot: Sequence[float] = (0, 0, 0),
        bev: float = 0.02, seg: int = 1, smooth: bool = False) -> bpy.types.Object:
    sx, sy, sz = (s / 2 for s in size)
    v = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
         (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    obj = mesh_object(name, v, f, mat, col, smooth)
    obj.location = loc
    obj.rotation_euler = Euler([math.radians(a) for a in rot])
    if min(size) >= MIN_BEVEL_SIZE or seg > 1:
        bevel(obj, min(bev, min(size) * 0.45), seg)
    return obj


def prism(name: str, profile: Sequence[tuple[float, float]], depth: float, loc, mat, col=None, axis: str = "Y",
          rot=(0, 0, 0), bev: float = 0.02, seg: int = 1, smooth: bool = False) -> bpy.types.Object:
    """Extrude a 2D profile (u, z) along `axis` (centered)."""
    n = len(profile)
    d = depth / 2
    verts = []
    for s in (-d, d):
        for (u, z) in profile:
            verts.append((u, s, z) if axis == "Y" else (s, u, z))
    faces = [tuple(range(n - 1, -1, -1)) if axis == "Y" else tuple(range(n)),
             tuple(range(n, 2 * n)) if axis == "Y" else tuple(range(2 * n - 1, n - 1, -1))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, n + j, n + i) if axis == "Y" else (i, n + i, n + j, j))
    obj = mesh_object(name, verts, faces, mat, col, smooth)
    fix_normals(obj)
    obj.location = loc
    obj.rotation_euler = Euler([math.radians(a) for a in rot])
    bevel(obj, bev, seg)
    return obj


def cylinder(name: str, radius: float, depth: float, loc, mat, col=None, sides: int = 8, rot=(0, 0, 0),
             smooth: bool = False, bev: float = 0.0, radius_top: float | None = None) -> bpy.types.Object:
    rt = radius if radius_top is None else radius_top
    verts, faces = [], []
    for k in range(sides):
        a = 2 * math.pi * k / sides
        verts.append((math.cos(a) * radius, math.sin(a) * radius, -depth / 2))
    for k in range(sides):
        a = 2 * math.pi * k / sides
        verts.append((math.cos(a) * rt, math.sin(a) * rt, depth / 2))
    faces.append(tuple(range(sides - 1, -1, -1)))
    faces.append(tuple(range(sides, 2 * sides)))
    for k in range(sides):
        j = (k + 1) % sides
        faces.append((k, j, sides + j, sides + k))
    obj = mesh_object(name, verts, faces, mat, col, smooth)
    obj.location = loc
    obj.rotation_euler = Euler([math.radians(a) for a in rot])
    if bev:
        bevel(obj, bev, 1)
    return obj


def blob(name: str, radius: Sequence[float], loc, mat, col=None, subdiv: int = 1, rot=(0, 0, 0),
         seed: int = 0, jitter: float = 0.0) -> bpy.types.Object:
    """Soft rounded lump (icosphere, smooth shaded) — used for snow pillows, drips and snowballs."""
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    rng = random.Random(seed)
    for v in bm.verts:
        j = 1.0 + (rng.uniform(-jitter, jitter) if jitter else 0.0)
        v.co = Vector((v.co.x * radius[0] * j, v.co.y * radius[1] * j, v.co.z * radius[2] * j))
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    obj.location = loc
    obj.rotation_euler = Euler([math.radians(a) for a in rot])
    return _link(obj, col)


def mound(name: str, radius: Sequence[float], loc, mat, col=None, segments: int = 8, rings: int = 2) -> bpy.types.Object:
    """Upper half of a squashed sphere (snow drift / pile) — no hidden triangles below ground."""
    verts, faces = [], []
    for r in range(rings):
        phi = (math.pi / 2) * r / rings
        for k in range(segments):
            a = 2 * math.pi * k / segments
            verts.append((math.cos(a) * math.cos(phi) * radius[0], math.sin(a) * math.cos(phi) * radius[1], math.sin(phi) * radius[2]))
    top = len(verts)
    verts.append((0, 0, radius[2]))
    for r in range(rings - 1):
        for k in range(segments):
            j = (k + 1) % segments
            faces.append((r * segments + k, r * segments + j, (r + 1) * segments + j, (r + 1) * segments + k))
    base = (rings - 1) * segments
    for k in range(segments):
        faces.append((base + k, base + (k + 1) % segments, top))
    obj = mesh_object(name, verts, faces, mat, col, smooth=True)
    obj.location = loc
    return obj


def octa(name: str, r: float, loc, mat, col=None) -> bpy.types.Object:
    v = [(r, 0, 0), (-r, 0, 0), (0, r, 0), (0, -r, 0), (0, 0, r * 1.3), (0, 0, -r * 1.3)]
    f = [(0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5)]
    obj = mesh_object(name, v, f, mat, col, smooth=False)
    obj.location = loc
    return obj


def fix_normals(obj: bpy.types.Object) -> None:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def empty(name: str, loc, col=None, rot=(0, 0, 0)) -> bpy.types.Object:
    o = bpy.data.objects.new(name, None)
    o.empty_display_type = "ARROWS"
    o.empty_display_size = 0.25
    o.location = loc
    o.rotation_euler = Euler([math.radians(a) for a in rot])
    return _link(o, col)


def parent_all(root: bpy.types.Object, objs: Iterable[bpy.types.Object]) -> None:
    for o in objs:
        if o is not root and o.parent is None:
            o.parent = root


# ---------------------------------------------------------------- snow
def snow_slab(name: str, length: float, width: float, thickness: float, center, rot_deg, mat, col=None,
              round_r: float = 0.06) -> bpy.types.Object:
    """Pillowy snow blanket: a slab with strongly rounded edges, smooth shaded."""
    obj = box(name, (length, width, thickness), center, mat, col, rot=rot_deg,
              bev=min(round_r, thickness * 0.48), seg=3, smooth=True)
    return obj


def snow_drips(prefix: str, start: Vector, end: Vector, count: int, size: float, mat, col=None, seed: int = 1,
               drop: float = 0.05) -> list[bpy.types.Object]:
    """Rounded snow lumps hanging along an eave edge (deterministic)."""
    rng = random.Random(seed)
    out = []
    for i in range(count):
        t = (i + 0.5 + rng.uniform(-0.25, 0.25)) / count
        p = start.lerp(end, t)
        s = size * rng.uniform(0.7, 1.15)
        out.append(blob(f"{prefix}_{i}", (s * 1.5, s, s * 0.9), (p.x, p.y, p.z - drop * rng.uniform(0.6, 1.2)),
                        mat, col, subdiv=1, seed=seed * 31 + i, jitter=0.05))
    return out


def gable_roof(prefix: str, span: float, length: float, eave_z: float, pitch_deg: float, mat, snow_mat, col=None,
               axis: str = "Y", center=(0.0, 0.0), eave_oh: float = 0.22, gable_oh: float = 0.18,
               thickness: float = 0.1, snow_t: float = 0.16, drips: int = 2, seed: int = 7,
               snow_sides: tuple[bool, bool] = (True, True), fascia_mat=None, lump_subdiv: int = 1,
               snow_seg: int = 2) -> dict:
    """Two roof planks meeting at a ridge, dark bargeboards on the gable ends and a pillowy snow blanket.

    Snow = per-slope slab with a bullnose (fully rounded) edge that overhangs the plank, plus a few large
    elongated lumps along the eave lip (never small dots). axis = ridge direction ('Y' gable faces front).
    """
    p = math.radians(pitch_deg)
    half = span / 2
    rise = half * math.tan(p)
    ridge_z = eave_z + rise
    slope_len = half / math.cos(p) + eave_oh
    L = length + 2 * gable_oh
    parts = []
    cx, cy = center
    rng = random.Random(seed)

    def place(u: float, z: float, along: float = 0.0):
        return (cx + u, cy + along, z) if axis == "Y" else (cx + along, cy + u, z)

    for side, sgn in (("L", -1), ("R", 1)):
        ux, uz = sgn * math.cos(p), -math.sin(p)      # down-slope direction (u, z)
        nx, nz = sgn * math.sin(p), math.cos(p)       # outward normal
        mid = slope_len / 2
        ou = ux * mid + nx * thickness / 2
        oz = ridge_z + uz * mid + nz * thickness / 2
        ang = -sgn * pitch_deg
        rot = (0, -ang, 0) if axis == "Y" else (ang, 0, 0)
        size = (slope_len, L, thickness) if axis == "Y" else (L, slope_len, thickness)
        parts.append(box(f"{prefix}_roof_{side}", size, place(ou, oz), mat, col, rot=rot, bev=0.025, seg=1))
        if fascia_mat is not None:
            for e, es in (("a", -1), ("b", 1)):
                fsize = (slope_len + 0.02, 0.07, thickness + 0.07) if axis == "Y" else (0.07, slope_len + 0.02, thickness + 0.07)
                parts.append(box(f"{prefix}_barge_{side}{e}", fsize, place(ou - nx * 0.02, oz - nz * 0.02, es * (L / 2 + 0.02)),
                                 fascia_mat, col, rot=rot, bev=0.0))
        if snow_mat and snow_sides[0 if sgn < 0 else 1]:
            over = 0.07                                    # overhang past the plank edge
            s_len = slope_len + over + 0.05                # +0.05 overlaps across the ridge
            smid = s_len / 2 - 0.05
            su = ux * smid + nx * (thickness + snow_t / 2 - 0.03)
            sz = ridge_z + uz * smid + nz * (thickness + snow_t / 2 - 0.03)
            ssize = (s_len, L + 0.08, snow_t) if axis == "Y" else (L + 0.08, s_len, snow_t)
            parts.append(box(f"{prefix}_snow_{side}", ssize, place(su, sz), snow_mat, col, rot=rot,
                             bev=snow_t * 0.47, seg=snow_seg, smooth=True))
            # large soft lumps riding the eave lip
            lip_u = ux * (slope_len + over * 0.6) + nx * (thickness + snow_t * 0.25)
            lip_z = ridge_z + uz * (slope_len + over * 0.6) + nz * (thickness + snow_t * 0.25)
            for i in range(drips):
                t = (i + 0.5) / drips + rng.uniform(-0.12, 0.12) / max(drips, 1)
                along = (t - 0.5) * (L - 0.3)
                ln = rng.uniform(0.28, 0.4)
                r = (snow_t * 0.75, ln, snow_t * 0.6) if axis == "Y" else (ln, snow_t * 0.75, snow_t * 0.6)
                parts.append(blob(f"{prefix}_lump_{side}{i}", r, place(lip_u, lip_z - 0.02, along), snow_mat, col,
                                  subdiv=lump_subdiv, seed=seed * 7 + i + (11 if sgn > 0 else 0), jitter=0.04))
    return {"parts": parts, "ridge_z": ridge_z, "rise": rise}


def window(prefix: str, w: float, h: float, loc, facing: str, mats: dict, col=None, mullion: bool = True,
           sill_snow: bool = True, shutters: str | None = None) -> list[bpy.types.Object]:
    """Window on a wall. facing: '-Y' (front), '+X' (right side), '-X', '+Y'. loc = centre on wall surface."""
    x, y, z = loc
    out = []
    fd = 0.06  # frame depth proud of wall

    def place(o_name, size_local, off_n, off_u=0.0, off_z=0.0, mat=None, bev=0.012):
        sx, sy, sz = size_local  # (u width, n depth, height)
        if facing in ("-Y", "+Y"):
            sgn = -1 if facing == "-Y" else 1
            return box(o_name, (sx, sy, sz), (x + off_u, y + sgn * off_n, z + off_z), mat, col, bev=bev)
        sgn = 1 if facing == "+X" else -1
        return box(o_name, (sy, sx, sz), (x + sgn * off_n, y + off_u * (-sgn), z + off_z), mat, col, bev=bev)

    out.append(place(f"{prefix}_frame", (w + 0.12, fd, h + 0.12), 0.0, mat=mats["wood_dark"]))
    out.append(place(f"{prefix}_glass", (w, fd, h), 0.012, mat=mats["glass"], bev=0.0))
    if mullion:
        out.append(place(f"{prefix}_mv", (0.045, fd, h), 0.03, mat=mats["wood_dark"], bev=0.0))
        out.append(place(f"{prefix}_mh", (w, fd, 0.045), 0.03, mat=mats["wood_dark"], bev=0.0))
    out.append(place(f"{prefix}_sill", (w + 0.22, 0.14, 0.06), 0.06, off_z=-h / 2 - 0.07, mat=mats["wood"]))
    if sill_snow:
        out.append(place(f"{prefix}_sillsnow", (w + 0.18, 0.13, 0.05), 0.07, off_z=-h / 2 - 0.02, mat=mats["snow"], bev=0.02))
        for p in out[-1].data.polygons:
            p.use_smooth = True
    if shutters:
        sm = mats[shutters]
        for s, sgn in (("l", -1), ("r", 1)):
            out.append(place(f"{prefix}_shutter_{s}", (w * 0.42, 0.04, h + 0.1), 0.02, off_u=sgn * (w / 2 + 0.06 + w * 0.21), mat=sm))
    return out


def door(prefix: str, w: float, h: float, loc, facing: str, mats: dict, paint: str = "wood_cranberry",
         col=None) -> list[bpy.types.Object]:
    x, y, z = loc
    out = []
    sgn = -1 if facing == "-Y" else 1
    if facing in ("-Y", "+Y"):
        out.append(box(f"{prefix}_frame", (w + 0.14, 0.08, h + 0.08), (x, y + sgn * 0.0, z + h / 2 + 0.02), mats["wood_dark"], col, bev=0.015))
        out.append(box(f"{prefix}_leaf", (w, 0.08, h), (x, y + sgn * 0.025, z + h / 2), mats[paint], col, bev=0.015))
        out.append(cylinder(f"{prefix}_knob", 0.035, 0.06, (x + w * 0.32, y + sgn * 0.08, z + h * 0.5), mats["brass"], col, sides=6, rot=(90, 0, 0)))
        out.append(box(f"{prefix}_step", (w + 0.4, 0.34, 0.12), (x, y + sgn * 0.2, z + 0.06), mats["stone"], col, bev=0.03))
        out.append(box(f"{prefix}_stepsnow", (w + 0.3, 0.2, 0.05), (x + 0.04, y + sgn * 0.26, z + 0.135), mats["snow"], col, bev=0.0, smooth=True))
    else:
        sx = 1 if facing == "+X" else -1
        out.append(box(f"{prefix}_frame", (0.08, w + 0.14, h + 0.08), (x, y, z + h / 2 + 0.02), mats["wood_dark"], col, bev=0.015))
        out.append(box(f"{prefix}_leaf", (0.08, w, h), (x + sx * 0.025, y, z + h / 2), mats[paint], col, bev=0.015))
    return out


def string_lights(prefix: str, a: Vector, b: Vector, count: int, sag: float, mats: dict, col=None) -> list:
    cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
    out = []
    for i in range(count):
        t = (i + 0.5) / count
        p = a.lerp(b, t)
        p.z -= sag * 4 * t * (1 - t)
        out.append(octa(f"{prefix}_{i}", 0.04, p, mats[cycle[i % len(cycle)]], col))
    return out


# ---------------------------------------------------------------- finishing / export / stats
def apply_all_modifiers(objs: Iterable[bpy.types.Object]) -> None:
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if o.type != "MESH" or not o.modifiers:
            continue
        ev = o.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(ev)
        old = o.data
        o.modifiers.clear()
        o.data = me
        if old.users == 0:
            bpy.data.meshes.remove(old)


def triangle_count(objs: Iterable[bpy.types.Object]) -> int:
    dg = bpy.context.evaluated_depsgraph_get()
    total = 0
    for o in objs:
        if o.type != "MESH":
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        total += len(me.loop_triangles)
        ev.to_mesh_clear()
    return total


def world_bounds(objs: Iterable[bpy.types.Object]) -> tuple[Vector, Vector]:
    lo = Vector((1e9, 1e9, 1e9))
    hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
            hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
    return lo, hi


def export_glb(path: str, objs: list[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        export_cameras=False,
        export_lights=False,
        export_extras=False,
    )


# ---------------------------------------------------------------- canonical preview rig
ISO_ELEV = 35.264
ISO_YAW = 45.0


def preview_rig(ortho_scale: float = 7.0, res: int = 512, target=(0.0, 0.0, 1.3), yaw: float = ISO_YAW,
                ground: bool = True, ground_radius: float = 3.4, lights: Sequence[tuple] = ()) -> None:
    """Blue-hour canonical review rig: same camera, light and size for every asset preview (ART_BIBLE §2)."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.film_transparent = False
    try:
        sc.eevee.taa_render_samples = 48
    except Exception:
        pass
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Base Contrast"
    except Exception:
        pass

    # world: cool night ambient
    w = bpy.data.worlds.new("BlueHour")
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = w.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = hex_linear(PALETTE["night.blue"], 1.0)
    bg.inputs["Strength"].default_value = 0.8

    # camera
    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_data.clip_start = 0.1
    cam_data.clip_end = 100
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    sc.collection.objects.link(cam)
    el = math.radians(ISO_ELEV)
    yw = math.radians(yaw)
    d = 30.0
    tx, ty, tz = target
    cam.location = (tx + d * math.cos(el) * math.sin(yw), ty - d * math.cos(el) * math.cos(yw), tz + d * math.sin(el))
    cam.rotation_euler = Euler((math.radians(90 - ISO_ELEV), 0, yw))
    sc.camera = cam

    # moon key light: cool, from back-left, long soft shadows toward the viewer-right
    moon = bpy.data.lights.new("Moon", "SUN")
    moon.energy = 2.8
    moon.color = hex_linear("#C9D8F0")[:3]
    moon.angle = math.radians(3)
    mo = bpy.data.objects.new("Moon", moon)
    light_dir = Vector((-0.5, -0.42, -0.76)).normalized()  # moon behind-right: lit snow tops, warm-window facades in cool shadow
    mo.rotation_euler = (-light_dir).to_track_quat("Z", "Y").to_euler()
    sc.collection.objects.link(mo)

    # warm local lights (window/lantern spill) supplied by the asset
    for i, (pos, energy, radius) in enumerate(lights):
        L = bpy.data.lights.new(f"Warm{i}", "POINT")
        L.energy = energy
        L.color = hex_linear(PALETTE["amber"])[:3]
        L.shadow_soft_size = radius
        lo = bpy.data.objects.new(f"Warm{i}", L)
        lo.location = pos
        sc.collection.objects.link(lo)

    if ground:
        snow = material("preview_ground_snow", PALETTE["snow.base"], rough=0.95)
        g = cylinder("PreviewGround", ground_radius, 0.3, (0, 0, -0.15), snow, None, sides=48, smooth=True, bev=0.12)
        for p in g.data.polygons:
            p.use_smooth = True


def render(path: str) -> None:
    sc = bpy.context.scene
    sc.render.filepath = path
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)


def open_flue(prefix: str, x: float, y: float, z_top: float, w: float, mats: dict, col=None, rot_deg: float = 0.0) -> list:
    """Open chimney top (owner request: Santa must be able to get in): a stone rim around a dark flue,
    snow only on two rim corners — never a snow lid over the opening."""
    rim_m = mats.get("stone", mats.get("stone_warm"))
    soot = material("stone_soot", "#15121A", rough=1.0)
    t = 0.07
    o = w + 0.1
    parts = []
    r = math.radians(rot_deg)

    def at(dx, dy):
        return (x + dx * math.cos(r) - dy * math.sin(r), y + dx * math.sin(r) + dy * math.cos(r), z_top)

    for i, (dx, dy, sx, sy) in enumerate(((0, -(o - t) / 2, o, t), (0, (o - t) / 2, o, t), (-(o - t) / 2, 0, t, o - 2 * t), ((o - t) / 2, 0, t, o - 2 * t))):
        px, py, pz = at(dx, dy)
        parts.append(box(f"{prefix}_rim{i}", (sx, sy, 0.1), (px, py, pz + 0.05), rim_m, col, rot=(0, 0, rot_deg), bev=0.0))
    px, py, pz = at(0, 0)
    parts.append(box(f"{prefix}_flue", (o - 2 * t + 0.01, o - 2 * t + 0.01, 0.14), (px, py, pz + 0.02), soot, col, rot=(0, 0, rot_deg), bev=0.0))
    for i, (dx, dy) in enumerate(((-(o - t) / 2, -(o - t) / 2), ((o - t) / 2, (o - t) / 2))):
        qx, qy, qz = at(dx, dy)
        parts.append(mound(f"{prefix}_rimsnow{i}", (0.07, 0.07, 0.04), (qx, qy, qz + 0.1), mats["snow"], col, segments=6))
    return parts
