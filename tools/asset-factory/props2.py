"""DT-14 — liveliness pass (owner feedback 2026-11-27): trees with character, ground detail, storytelling props.

Higher detail budgets (ART_BIBLE §9 as raised): form and silhouette first, faceted low-poly style kept.
Deterministic: every random choice comes from a seeded RNG.
"""
from __future__ import annotations

import math
import random

import bmesh
import bpy
from mathutils import Vector

import dt_common as dt
from props import snow_cap

ROCK = "#8C88A3"     # lilac-grey (violet shadows like the reference)
ROCK_DARK = "#6F6A86"
BARK = "#E9E4DA"
BARK_MARK = "#3B3236"


# ------------------------------------------------------------------------------------------- helpers
def spiky_layer(name, r, h, z0, mat, col, spikes=7, inner=0.62, rot=0.0, seed=0, droop=0.06):
    """Faceted evergreen layer with a star-shaped (spiky) skirt and a mid ring: strong TUNIC-like facets."""
    rng = random.Random(seed)
    verts = []
    n = spikes * 2
    for k in range(n):
        a = rot + 2 * math.pi * k / n
        rr = r * (1.0 if k % 2 == 0 else inner) * (1 + rng.uniform(-0.06, 0.06))
        z = z0 - (droop if k % 2 == 0 else 0.0)
        verts.append((math.cos(a) * rr, math.sin(a) * rr, z))
    mid = len(verts)
    for k in range(spikes):
        a = rot + 2 * math.pi * (k + 0.5) / spikes
        rr = r * 0.48
        verts.append((math.cos(a) * rr, math.sin(a) * rr, z0 + h * 0.42))
    apex = len(verts)
    verts.append((rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), z0 + h))
    faces = []
    for k in range(spikes):
        tip = 2 * k
        v_left, v_right = (2 * k - 1) % n, 2 * k + 1
        m_left, m_right = mid + (k - 1) % spikes, mid + k
        faces += [(v_left, tip, m_left), (tip, v_right, m_right), (tip, m_right, m_left)]
        faces.append((mid + k, mid + (k + 1) % spikes, apex))
    faces.append(tuple(range(n - 1, -1, -1)))
    obj = dt.mesh_object(name, verts, faces, mat, col, smooth=False)
    dt.fix_normals(obj)
    return obj


def faceted_rock(name, size, loc, col, seed, mat):
    rng = random.Random(seed)
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in bm.verts:
        j = 1 + rng.uniform(-0.22, 0.22)
        v.co = Vector((v.co.x * size[0] * j, v.co.y * size[1] * j, max(v.co.z, -0.25) * size[2] * j))
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    me.materials.append(mat)
    obj.location = loc
    bpy.context.scene.collection.objects.link(obj) if col is None else col.objects.link(obj)
    for p in me.polygons:
        p.use_smooth = False
    return obj


def snow_mound_on(name, rx, ry, h, loc, mat, col):
    return dt.mound(name, (rx, ry, h), loc, mat, col, segments=10, rings=3)


def tapered(name, r0, r1, a, b, mat, col, sides=6):
    """Cylinder from point a to point b (tapering r0 -> r1)."""
    a, b = Vector(a), Vector(b)
    d = b - a
    obj = dt.cylinder(name, r0, d.length, (0, 0, 0), mat, col, sides=sides, radius_top=r1)
    obj.location = (a + b) / 2
    obj.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return obj


# ------------------------------------------------------------------------------------------- fir spires
def _fir(variant):
    spec = {"a": (5.2, 0.9, 4, 31), "b": (4.2, 0.75, 3, 47)}[variant]

    def fn(col):
        m = dt.std_materials()
        H, R, layers, seed = spec
        rng = random.Random(seed)
        parts = [dt.cylinder("fir_trunk", 0.1, 0.6, (0, 0, 0.3), m["wood_dark"], col, sides=6, radius_top=0.08)]
        z = 0.35
        lh = (H - z) / (layers * 0.62 + 0.38)
        for i in range(layers):
            t = i / max(1, layers - 1)
            r = R * (1 - 0.55 * t)
            h = lh * (1.05 - 0.15 * t)
            rot = rng.uniform(0, math.pi)
            mat = m["pine"] if i % 2 == 0 else m["pine_dark"]
            sp = 6 + (1 - i % 2)
            parts.append(spiky_layer(f"fir_l{i}", r, h, z, mat, col, spikes=sp, rot=rot, seed=seed + i))
            parts.append(snow_cap(f"fir_s{i}", r * 0.9, h, z, 0.84 if i < layers - 1 else 0.5, m["snow"], col, sides=sp,
                                  rot=rot - math.pi / sp, seed=seed + i, lift=0.035))
            z += h * 0.62
        parts.append(dt.mound("fir_base", (R * 0.6, R * 0.6, 0.12), (0, 0, 0), m["snow"], col, segments=10))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 1200], "ground_radius": 1.4}

    return fn


# ------------------------------------------------------------------------------------------- round spruce
def spruce(col):
    m = dt.std_materials()
    rng = random.Random(88)
    parts = [dt.cylinder("spr_trunk", 0.14, 0.5, (0, 0, 0.25), m["wood_dark"], col, sides=7)]
    tiers = [(1.35, 0.9, 0.35), (1.15, 0.85, 0.85), (0.92, 0.8, 1.3), (0.68, 0.72, 1.72), (0.42, 0.7, 2.1)]
    for i, (r, h, z) in enumerate(tiers):
        rot = rng.uniform(0, math.pi)
        mat = m["pine"] if i % 2 == 0 else m["pine_dark"]
        parts.append(spiky_layer(f"spr_l{i}", r, h, z, mat, col, spikes=9, inner=0.78, rot=rot, seed=90 + i, droop=0.12))
        parts.append(snow_cap(f"spr_s{i}", r * 0.97, h, z, 0.88, m["snow"], col, sides=9, rot=rot + math.pi / 9, seed=90 + i, lift=0.035))
        # heavy snow clumps resting on the spike tips
        for k in range(0, 9, 3):
            a = rot + 2 * math.pi * k / 9
            parts.append(dt.blob(f"spr_clump{i}_{k}", (0.13, 0.13, 0.07), (math.cos(a) * r * 0.82, math.sin(a) * r * 0.82, z + h * 0.12),
                                 m["snow"], col, subdiv=1, seed=i * 10 + k))
    parts.append(dt.mound("spr_base", (1.0, 1.0, 0.16), (0, 0, 0), m["snow"], col, segments=12))
    return parts, [], [], {"footprint": [2, 2], "tri_budget": [80, 1200], "ground_radius": 1.7}


# ------------------------------------------------------------------------------------------- birch
def birch(col):
    m = dt.std_materials()
    bark = dt.material("wood_birch_bark", BARK, rough=0.9)
    mark = dt.material("wood_birch_mark", BARK_MARK, rough=0.9)
    rng = random.Random(123)
    parts = []
    H = 3.4
    lean = Vector((0.1, 0.04, H))
    parts.append(tapered("bir_trunk", 0.15, 0.05, (0, 0, -0.05), lean, bark, col, sides=8))
    for i in range(9):
        z = 0.25 + i * 0.32 + rng.uniform(-0.06, 0.06)
        a = rng.uniform(0, 2 * math.pi)
        t = z / H
        r = 0.15 * (1 - t) + 0.05 * t
        c = lean * t
        parts.append(dt.box(f"bir_mark{i}", (0.07, 0.025, 0.028), (c.x + math.cos(a) * r, c.y + math.sin(a) * r, z),
                            mark, col, rot=(0, 0, math.degrees(a) + 90), bev=0.0))

    def branch(name, start, direction, length, radius, depth):
        d = direction.normalized()
        end = start + d * length
        parts.append(tapered(name, radius, radius * 0.5, start, end, bark, col, sides=5))
        # a thin ridge of snow riding along the upper side of the branch
        up = Vector((0, 0, radius * 0.9))
        parts.append(tapered(f"{name}_snow", radius * 0.9, radius * 0.35, start + up + d * length * 0.15, end + up * 0.6, m["snow"], col, sides=5))
        if depth > 0:
            for j in range(3):
                yaw = math.atan2(d.y, d.x) + rng.uniform(-0.8, 0.8)
                sub = Vector((math.cos(yaw) * 0.7, math.sin(yaw) * 0.7, 0.75 + rng.uniform(0, 0.4)))
                branch(f"{name}_{j}", start.lerp(end, 0.45 + j * 0.2), sub, length * rng.uniform(0.45, 0.6), radius * 0.55, depth - 1)

    for i in range(6):
        z = 1.35 + i * 0.3
        yaw = i * 2.39 + rng.uniform(-0.25, 0.25)
        start = lean * (z / H)
        out = Vector((math.cos(yaw), math.sin(yaw), 1.1 + i * 0.12))
        branch(f"bir_b{i}", start, out, 1.25 - i * 0.12, 0.05 - i * 0.004, 1)
    gold = dt.material("fabric_leaf_gold", "#D9A04E", rough=0.8)
    for i in range(10):
        a = rng.uniform(0, 2 * math.pi)
        rr = rng.uniform(0.5, 1.1)
        parts.append(dt.octa(f"bir_leaf{i}", 0.055, (math.cos(a) * rr, math.sin(a) * rr, rng.uniform(2.3, 3.4)), gold, col))
    parts.append(dt.mound("bir_base", (0.5, 0.5, 0.1), (0, 0, 0), m["snow"], col, segments=10))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 1200], "ground_radius": 1.4}


# ------------------------------------------------------------------------------------------- ground cover
def _shrub(variant):
    count, seed = {"a": (7, 5), "b": (11, 9)}[variant]

    def fn(col):
        m = dt.std_materials()
        rng = random.Random(seed)
        parts = []
        for i in range(count):
            a = rng.uniform(0, 2 * math.pi)
            rr = rng.uniform(0, 0.35 if count < 9 else 0.55)
            h = rng.uniform(0.45, 0.8)
            r = rng.uniform(0.14, 0.2)
            x, y = math.cos(a) * rr, math.sin(a) * rr
            mat = m["pine"] if i % 3 else m["pine_dark"]
            parts.append(dt.cylinder(f"shr_c{i}", r, h, (x, y, h / 2 - 0.03), mat, col, sides=5, radius_top=0.0))
            parts.append(dt.cylinder(f"shr_s{i}", r * 0.45, h * 0.38, (x, y, h * 0.83 - 0.02), m["snow"], col, sides=5, radius_top=0.0, smooth=True))
        parts.append(dt.mound("shr_base", (0.55, 0.5, 0.08), (0, 0, 0), m["snow"], col, segments=10))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 0.9}

    return fn


def holly(col):
    m = dt.std_materials()
    leaf = dt.material("pine_holly", "#2F5A45", rough=0.6)
    berry = dt.material("fabric_berry", "#C23B3B", rough=0.4)
    rng = random.Random(77)
    parts = [dt.blob("hol_body", (0.5, 0.45, 0.42), (0, 0, 0.32), leaf, col, subdiv=2, seed=77, jitter=0.12)]
    for p in parts[0].data.polygons:
        p.use_smooth = False
    parts.append(dt.blob("hol_body2", (0.32, 0.3, 0.3), (0.3, 0.12, 0.25), leaf, col, subdiv=2, seed=78, jitter=0.12))
    for p in parts[-1].data.polygons:
        p.use_smooth = False
    for i in range(14):
        a = rng.uniform(0, 2 * math.pi)
        e = rng.uniform(0.1, 0.9)
        x, y, z = math.cos(a) * 0.5 * math.cos(e), math.sin(a) * 0.46 * math.cos(e), 0.32 + 0.42 * math.sin(e)
        for j in range(3):
            parts.append(dt.octa(f"hol_berry{i}_{j}", 0.032, (x + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.03, 0.03), z + rng.uniform(-0.03, 0.03)),
                                 berry, col))
    parts.append(dt.blob("hol_snow", (0.26, 0.22, 0.08), (0.02, 0.02, 0.69), m["snow"], col, subdiv=2, seed=5, jitter=0.15))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 0.9}


def _rock(variant):
    spec = {"a": ((0.55, 0.45, 0.4), 11, 1), "b": ((0.8, 0.5, 0.35), 23, 1), "c": ((0.45, 0.4, 0.55), 37, 3)}[variant]

    def fn(col):
        m = dt.std_materials()
        rock = dt.material("stone_rock", ROCK, rough=0.95)
        rock2 = dt.material("stone_rock_dark", ROCK_DARK, rough=0.95)
        size, seed, n = spec
        rng = random.Random(seed)
        parts = []
        for i in range(n):
            s = [v * (1 - 0.35 * (i > 0)) for v in size]
            off = (rng.uniform(-0.5, 0.5) * (i > 0), rng.uniform(-0.4, 0.4) * (i > 0), 0)
            parts.append(faceted_rock(f"rock_{i}", s, (off[0], off[1], s[2] * 0.75), col, seed + i, rock if i % 2 == 0 else rock2))
            parts.append(dt.blob(f"rock_snow{i}", (s[0] * 0.5, s[1] * 0.45, s[2] * 0.2), (off[0] - 0.04, off[1] + 0.02, s[2] * 1.42),
                                 m["snow"], col, subdiv=2, seed=seed + i, jitter=0.12))
        parts.append(dt.mound("rock_base", (size[0] * 1.1, size[1] * 1.1, 0.07), (0, 0, 0), m["snow"], col, segments=10))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 1.0}

    return fn


# ------------------------------------------------------------------------------------------- storytelling props
def woodpile(col):
    m = dt.std_materials()
    end = dt.material("wood_log_end", "#C9A27A", rough=0.9)
    rng = random.Random(4)
    parts = []
    for row in range(4):
        for k in range(6 - row % 2):
            x = -0.6 + k * 0.22 + (row % 2) * 0.11
            z = 0.11 + row * 0.19
            parts.append(dt.cylinder(f"wp_log{row}_{k}", 0.1 + rng.uniform(-0.01, 0.01), 0.62, (x, 0, z), dt.material("wood_log", "#A8835F"), col, sides=8, rot=(90, 0, 0)))
            parts.append(dt.cylinder(f"wp_end{row}_{k}", 0.085, 0.01, (x, -0.312, z), end, col, sides=8, rot=(90, 0, 0)))
    for sx in (-0.78, 0.78):
        parts.append(dt.box(f"wp_post{sx}", (0.08, 0.08, 1.05), (sx, 0.2, 0.52), m["wood_dark"], col))
    parts.append(dt.box("wp_roof", (1.7, 0.6, 0.06), (0, 0.15, 1.08), m["roof_dark"], col, rot=(-14, 0, 0)))
    parts.append(dt.snow_slab("wp_snow", 1.72, 0.58, 0.1, (0, 0.15, 1.15), (-14, 0, 0), m["snow"], col))
    parts.append(dt.mound("wp_snowtop", (0.5, 0.2, 0.06), (-0.25, 0, 0.86), m["snow"], col))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 800], "ground_radius": 1.3}


def sled(col):
    m = dt.std_materials()
    red = dt.material("wood_sled_red", "#B54A43", rough=0.7)
    parts = []
    for i in range(5):
        parts.append(dt.box(f"sl_slat{i}", (0.42, 0.13, 0.03), (0, -0.4 + i * 0.17, 0.2), m["wood"], col, bev=0.0))
    for sx in (-0.18, 0.18):
        pts = [(-0.55, 0.06), (0.35, 0.06), (0.5, 0.1), (0.58, 0.2), (0.55, 0.3)]
        for i in range(len(pts) - 1):
            a = Vector((sx, pts[i][0], pts[i][1]))
            b = Vector((sx, pts[i + 1][0], pts[i + 1][1]))
            parts.append(tapered(f"sl_run{sx}_{i}", 0.022, 0.022, a, b, red, col, sides=5))
        for y in (-0.35, 0.25):
            parts.append(dt.box(f"sl_strut{sx}{y}", (0.03, 0.03, 0.13), (sx, y, 0.13), red, col, bev=0.0))
    parts.append(dt.mound("sl_snow", (0.15, 0.25, 0.04), (0.05, -0.1, 0.21), m["snow"], col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 0.9}


def bench(col):
    m = dt.std_materials()
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    parts = []
    for i in range(3):
        parts.append(dt.box(f"be_seat{i}", (1.4, 0.11, 0.05), (0, -0.12 + i * 0.12, 0.45), m["wood"], col, bev=0.012, seg=1))
    for i in range(2):
        parts.append(dt.box(f"be_back{i}", (1.4, 0.05, 0.11), (0, 0.2, 0.62 + i * 0.15), m["wood"], col, rot=(-10, 0, 0), bev=0.012, seg=1))
    for sx in (-0.6, 0.6):
        parts.append(dt.box(f"be_leg{sx}", (0.05, 0.4, 0.05), (sx, 0.0, 0.42), iron, col, bev=0.0))
        parts.append(dt.box(f"be_legf{sx}", (0.05, 0.05, 0.43), (sx, -0.16, 0.21), iron, col, bev=0.0))
        parts.append(dt.box(f"be_legb{sx}", (0.05, 0.05, 0.85), (sx, 0.2, 0.42), iron, col, rot=(-10, 0, 0), bev=0.0))
    parts.append(dt.box("be_snow", (1.25, 0.3, 0.05), (0.05, 0.0, 0.5), m["snow"], col, bev=0.02, seg=2, smooth=True))
    parts.append(dt.box("be_snowback", (1.3, 0.07, 0.04), (0, 0.24, 0.92), m["snow"], col, bev=0.015, seg=2, smooth=True))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 800], "ground_radius": 1.1}


def stall(col):
    m = dt.std_materials()
    cream = dt.material("fabric_cream", "#F1E6CF", rough=0.9)
    sign = dt.material("wood_sign_cranberry", "#A54B46")
    parts = []
    parts.append(dt.box("st_counter", (1.7, 0.6, 0.9), (0, 0, 0.45), m["wood"], col, bev=0.03))
    parts.append(dt.box("st_top", (1.85, 0.7, 0.06), (0, -0.02, 0.92), m["wood_dark"], col, bev=0.015))
    for i in range(6):
        parts.append(dt.box(f"st_plank{i}", (0.26, 0.02, 0.8), (-0.68 + i * 0.27, -0.305, 0.45), m["wood"] if i % 2 else m["wood_dark"], col, bev=0.0))
    for sx in (-0.85, 0.85):
        parts.append(dt.box(f"st_post{sx}", (0.08, 0.08, 1.4), (sx, 0.25, 1.6), m["wood_dark"], col))
        parts.append(dt.box(f"st_postf{sx}", (0.07, 0.07, 0.95), (sx, -0.28, 1.4), m["wood_dark"], col))
    # striped canopy (alternating cranberry / cream) with a scalloped front edge
    for i in range(7):
        mat = m["fabric_red"] if i % 2 == 0 else cream
        parts.append(dt.box(f"st_canopy{i}", (0.285, 0.95, 0.05), (-0.855 + i * 0.285, -0.12, 1.98), mat, col, rot=(-18, 0, 0), bev=0.0))
        parts.append(dt.blob(f"st_scallop{i}", (0.14, 0.03, 0.08), (-0.855 + i * 0.285, -0.58, 1.78), mat, col, subdiv=1))
    parts.append(dt.snow_slab("st_snow", 2.0, 0.9, 0.1, (0, -0.1, 2.06), (-18, 0, 0), m["snow"], col))
    parts.append(dt.box("st_sign", (0.9, 0.05, 0.24), (0, -0.62, 2.18), sign, col, bev=0.015))
    for i in range(3):
        parts.append(dt.box(f"st_signdot{i}", (0.08, 0.02, 0.08), (-0.25 + i * 0.25, -0.65, 2.18), cream, col, bev=0.0))
    # cocoa pot + mugs
    parts.append(dt.cylinder("st_pot", 0.16, 0.22, (0.45, 0.05, 1.06), dt.material("metal_copper", "#B8734A", rough=0.4, metallic=0.6), col, sides=10))
    for i in range(4):
        parts.append(dt.cylinder(f"st_mug{i}", 0.05, 0.09, (-0.55 + i * 0.16, -0.12, 1.0), m["fabric_red"] if i % 2 else cream, col, sides=8))
    # hanging lantern
    parts.append(dt.box("st_lantern", (0.14, 0.14, 0.2), (-0.6, -0.5, 1.62), m["lamp"], col))
    parts.append(dt.box("st_lantern_cap", (0.18, 0.18, 0.04), (-0.6, -0.5, 1.74), m["brass"], col, bev=0.0))
    sockets = [dt.empty("socket_light_stall", (-0.6, -0.65, 1.55), col), dt.empty("socket_smoke_pot", (0.45, 0.05, 1.2), col)]
    return parts, sockets, [((-0.6, -0.9, 1.5), 30, 0.2)], {"footprint": [2, 1], "tri_budget": [24, 2000], "ground_radius": 1.6}



def _stall_frame(col, m, canopy_a, canopy_b, sign_hex, key):
    """The shared market-stall frame: counter with plank front, posts, striped scalloped canopy, snow, sign."""
    cream = dt.material(f"fabric_{key}_b", canopy_b, rough=0.9)
    stripe = dt.material(f"fabric_{key}_a", canopy_a, rough=0.85)
    sign = dt.material(f"wood_sign_{key}", sign_hex)
    parts = [dt.box("st_counter", (1.7, 0.6, 0.9), (0, 0, 0.45), m["wood"], col, bev=0.03),
             dt.box("st_top", (1.85, 0.7, 0.06), (0, -0.02, 0.92), m["wood_dark"], col, bev=0.015)]
    for i in range(6):
        parts.append(dt.box(f"st_plank{i}", (0.26, 0.02, 0.8), (-0.68 + i * 0.27, -0.305, 0.45), m["wood"] if i % 2 else m["wood_dark"], col, bev=0.0))
    for sx in (-0.85, 0.85):
        parts.append(dt.box(f"st_post{sx}", (0.08, 0.08, 1.4), (sx, 0.25, 1.6), m["wood_dark"], col))
        parts.append(dt.box(f"st_postf{sx}", (0.07, 0.07, 0.95), (sx, -0.28, 1.4), m["wood_dark"], col))
    for i in range(7):
        mat = stripe if i % 2 == 0 else cream
        parts.append(dt.box(f"st_canopy{i}", (0.285, 0.95, 0.05), (-0.855 + i * 0.285, -0.12, 1.98), mat, col, rot=(-18, 0, 0), bev=0.0))
        parts.append(dt.blob(f"st_scallop{i}", (0.14, 0.03, 0.08), (-0.855 + i * 0.285, -0.58, 1.78), mat, col, subdiv=1))
    parts.append(dt.snow_slab("st_snow", 2.0, 0.9, 0.1, (0, -0.1, 2.06), (-18, 0, 0), m["snow"], col))
    parts.append(dt.box("st_sign", (0.9, 0.05, 0.24), (0, -0.62, 2.18), sign, col, bev=0.015))
    parts.append(dt.box("st_lantern", (0.14, 0.14, 0.2), (-0.6, -0.5, 1.62), m["lamp"], col))
    parts.append(dt.box("st_lantern_cap", (0.18, 0.18, 0.04), (-0.6, -0.5, 1.74), m["brass"], col, bev=0.0))
    return parts


def stall_ornaments(col):
    """Ornament stall: glass baubles hanging from the canopy edge, a rack of baubles, star garlands, a little tree."""
    m = dt.std_materials()
    parts = _stall_frame(col, m, "#2F5E8A", "#F1E6CF", "#E2B45A", "orn")
    glass = [dt.material(f"glass_bauble_{k}", h, rough=0.15, metallic=0.6, emission_hex=h, emission_strength=0.6)
             for k, h in enumerate(("#C8323C", "#E2B45A", "#3E8A80", "#8E7CB8", "#F4F0EA"))]
    for i in range(9):
        x = -0.8 + i * 0.2
        drop = 0.12 + (i % 3) * 0.07
        parts.append(dt.box(f"or_string{i}", (0.006, 0.006, drop), (x, -0.55, 1.78 - drop / 2), m["brass"], col, bev=0.0))
        parts.append(dt.blob(f"or_ball{i}", (0.05, 0.05, 0.05), (x, -0.55, 1.75 - drop), glass[i % 5], col, subdiv=2))
    for r in range(2):
        for k in range(7):
            parts.append(dt.blob(f"or_rack{r}{k}", (0.055, 0.055, 0.055), (-0.65 + k * 0.17, -0.12 + r * 0.16, 1.0 + r * 0.04), glass[(k + r) % 5], col, subdiv=2))
    star = dt.material("glass_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=2.6)
    for k in range(5):
        pts = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.06 if i % 2 == 0 else 0.026), math.sin(math.pi / 2 + i * math.pi / 5) * (0.06 if i % 2 == 0 else 0.026)) for i in range(10)]
        parts.append(dt.prism(f"or_star{k}", pts, 0.015, (-0.6 + k * 0.3, -0.58, 2.36), star, col, axis="Y", bev=0.0))
    parts.append(dt.cylinder("or_tree", 0.16, 0.42, (0.72, 0.1, 1.16), dt.material("pine_stall_tree", "#2F5E4A", rough=0.9), col, sides=8, radius_top=0.02))
    return parts, [dt.empty("socket_light_stall", (-0.6, -0.65, 1.55), col)], [((-0.6, -0.9, 1.5), 30, 0.2)], {"footprint": [2, 1], "tri_budget": [24, 3200], "ground_radius": 1.6}


def stall_knit(col):
    """Knitwear stall: striped scarves hanging along the front, bobble hats on stands, mittens on a line."""
    m = dt.std_materials()
    parts = _stall_frame(col, m, "#8E5AA8", "#F1E6CF", "#5A3E7A", "knit")
    wools = [dt.material(f"fabric_wool_{k}", h, rough=1.0) for k, h in enumerate(("#C8323C", "#2F6B4F", "#E2B45A", "#3F5A7E", "#F4F0EA"))]
    for i in range(6):
        x = -0.75 + i * 0.3
        parts.append(dt.box(f"kn_scarf{i}", (0.12, 0.02, 0.62), (x, -0.56, 1.4), wools[i % 5], col, bev=0.01))
        for k in range(3):
            parts.append(dt.box(f"kn_stripe{i}{k}", (0.122, 0.024, 0.04), (x, -0.56, 1.2 + k * 0.17), wools[(i + 2) % 5], col, bev=0.0))
    for k in range(3):
        x = -0.5 + k * 0.5
        parts.append(dt.cylinder(f"kn_stand{k}", 0.015, 0.24, (x, 0.05, 1.07), m["wood_dark"], col, sides=5))
        parts.append(dt.blob(f"kn_hat{k}", (0.11, 0.11, 0.1), (x, 0.05, 1.24), wools[(k + 1) % 5], col, subdiv=2))
        parts.append(dt.blob(f"kn_bobble{k}", (0.045, 0.045, 0.045), (x, 0.05, 1.36), wools[4], col, subdiv=1))
    for k in range(4):
        parts.append(dt.blob(f"kn_mitten{k}", (0.05, 0.025, 0.07), (-0.45 + k * 0.3, 0.22, 1.62), wools[k % 5], col, subdiv=1))
    return parts, [dt.empty("socket_light_stall", (-0.6, -0.65, 1.55), col)], [((-0.6, -0.9, 1.5), 30, 0.2)], {"footprint": [2, 1], "tri_budget": [24, 3200], "ground_radius": 1.6}


def stall_toys(col):
    """Wooden toys and candles: nutcracker soldiers, a rocking horse, toy trains, a row of lit candles."""
    m = dt.std_materials()
    parts = _stall_frame(col, m, "#3E7A4A", "#F1E6CF", "#C8323C", "toy")
    red = dt.material("wood_toy_red", "#C8323C", rough=0.5)
    blue = dt.material("wood_toy_blue", "#2F4F8A", rough=0.5)
    gold = m["brass"]
    for k in range(3):
        x = -0.65 + k * 0.22
        parts.append(dt.box(f"ty_nut_body{k}", (0.09, 0.07, 0.2), (x, -0.05, 1.05), red, col, bev=0.01))
        parts.append(dt.box(f"ty_nut_legs{k}", (0.08, 0.06, 0.12), (x, -0.05, 0.99), blue, col, bev=0.01))
        parts.append(dt.blob(f"ty_nut_head{k}", (0.045, 0.045, 0.05), (x, -0.05, 1.2), dt.material("wood_toy_skin", "#F0C9A8", rough=0.6), col, subdiv=1))
        parts.append(dt.cylinder(f"ty_nut_hat{k}", 0.045, 0.1, (x, -0.05, 1.29), dt.material("wood_toy_black", "#22242C", rough=0.5), col, sides=8))
    parts.append(dt.blob("ty_horse", (0.18, 0.06, 0.08), (0.2, 0.0, 1.12), dt.material("wood_toy_horse", "#E8D8B8", rough=0.6), col, subdiv=2))
    parts.append(dt.blob("ty_horsehead", (0.06, 0.05, 0.09), (0.36, 0.0, 1.22), dt.material("wood_toy_horse", "#E8D8B8", rough=0.6), col, subdiv=1))
    parts.append(dt.box("ty_rocker", (0.42, 0.04, 0.03), (0.22, 0.0, 0.97), red, col, bev=0.01))
    for k in range(5):
        x = 0.55 + (k % 3) * 0.1
        parts.append(dt.cylinder(f"ty_candle{k}", 0.025, 0.12 + (k % 2) * 0.05, (x, -0.15 + (k // 3) * 0.1, 1.02), dt.material("wood_candle", "#F4ECDC", rough=0.6), col, sides=6))
        parts.append(dt.blob(f"ty_flame{k}", (0.012, 0.012, 0.025), (x, -0.15 + (k // 3) * 0.1, 1.12 + (k % 2) * 0.05), dt.material("flame_candle", "#FFD27A", emission_hex="#FFC266", emission_strength=6.0), col, subdiv=1))
    parts.append(dt.box("ty_train", (0.36, 0.08, 0.08), (-0.2, 0.18, 1.0), blue, col, bev=0.01))
    for k in range(3):
        parts.append(dt.cylinder(f"ty_wheel{k}", 0.03, 0.09, (-0.32 + k * 0.12, 0.18, 0.96), gold, col, sides=8, rot=(90, 0, 0)))
    return parts, [dt.empty("socket_light_stall", (-0.6, -0.65, 1.55), col)], [((-0.6, -0.9, 1.5), 30, 0.2)], {"footprint": [2, 1], "tri_budget": [24, 3200], "ground_radius": 1.6}


def brazier(col):
    m = dt.std_materials()
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    flame = dt.material("glass_flame", "#FF8A3C", rough=0.5, emission_hex="#FF7A2E", emission_strength=3.2)
    flame2 = dt.material("glass_flame_core", "#FFD27A", rough=0.5, emission_hex="#FFC266", emission_strength=4.5)
    # rename emissive materials so the packer classifies them as flame (flicker)
    flame.name = "flame_outer"
    flame2.name = "flame_core"
    parts = [dt.cylinder("br_bowl", 0.38, 0.22, (0, 0, 0.62), iron, col, sides=10, radius_top=0.45)]
    for i in range(3):
        a = i * 2 * math.pi / 3
        parts.append(tapered(f"br_leg{i}", 0.03, 0.03, (math.cos(a) * 0.4, math.sin(a) * 0.4, 0.0), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.55), iron, col, sides=5))
    for i in range(4):
        a = i * math.pi / 2 + 0.3
        parts.append(dt.cylinder(f"br_log{i}", 0.06, 0.6, (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.78), m["wood_dark"], col, sides=6, rot=(0, 70, math.degrees(a))))
    rng = random.Random(9)
    for i in range(5):
        a = i * 2 * math.pi / 5
        h = rng.uniform(0.35, 0.55)
        parts.append(dt.cylinder(f"br_flame{i}", 0.09, h, (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.8 + h / 2), flame, col, sides=5, radius_top=0.0))
    parts.append(dt.cylinder("br_core", 0.11, 0.45, (0, 0, 1.0), flame2, col, sides=6, radius_top=0.0))
    sockets = [dt.empty("socket_light_fire", (0, 0, 1.1), col), dt.empty("socket_smoke_fire", (0, 0, 1.4), col)]
    return parts, sockets, [((0.0, -0.5, 1.2), 40, 0.3)], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 1.0}


def lightpoles(col):
    """Two posts ~3.2 apart with a sagging string of warm and festive bulbs (place/rotate as one unit)."""
    m = dt.std_materials()
    parts = []
    span = 3.2
    for sx in (-span / 2, span / 2):
        parts.append(dt.cylinder(f"lp_post{sx}", 0.06, 2.3, (sx, 0, 1.15), m["wood_dark"], col, sides=6))
        parts.append(dt.mound(f"lp_cap{sx}", (0.09, 0.09, 0.06), (sx, 0, 2.3), m["snow"], col, segments=6))
    parts += dt.string_lights("lp_bulb", Vector((-span / 2, 0, 2.2)), Vector((span / 2, 0, 2.2)), 16, 0.45, m, col)
    # thin wire segments
    for i in range(16):
        t0, t1 = i / 16, (i + 1) / 16
        p0 = Vector((-span / 2 + span * t0, 0, 2.2 - 0.45 * 4 * t0 * (1 - t0)))
        p1 = Vector((-span / 2 + span * t1, 0, 2.2 - 0.45 * 4 * t1 * (1 - t1)))
        parts.append(tapered(f"lp_wire{i}", 0.008, 0.008, p0, p1, m["wood_dark"], col, sides=4))
    sockets = [dt.empty("socket_light_string", (0, 0, 1.9), col)]
    return parts, sockets, [((0, -0.4, 1.9), 25, 0.3)], {"footprint": [3, 1], "tri_budget": [24, 800], "ground_radius": 2.0}


def stump(col):
    m = dt.std_materials()
    end = dt.material("wood_log_end", "#C9A27A", rough=0.9)
    parts = [dt.cylinder("stp_body", 0.32, 0.42, (0, 0, 0.21), m["wood"], col, sides=10, radius_top=0.28),
             dt.cylinder("stp_top", 0.275, 0.02, (0, 0, 0.43), end, col, sides=10),
             dt.mound("stp_snow", (0.2, 0.18, 0.05), (-0.04, 0.03, 0.43), m["snow"], col)]
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    parts.append(tapered("stp_axe_handle", 0.022, 0.02, (0.05, -0.05, 0.43), (0.32, -0.35, 0.82), m["wood_dark"], col, sides=5))
    parts.append(dt.box("stp_axe_head", (0.16, 0.03, 0.1), (0.06, -0.06, 0.46), iron, col, rot=(0, 0, -45), bev=0.0))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 0.8}


def signpost(col):
    m = dt.std_materials()
    cream = dt.material("fabric_cream", "#F1E6CF", rough=0.9)
    parts = [dt.box("sg_post", (0.1, 0.1, 1.7), (0, 0, 0.85), m["wood_dark"], col)]
    for i, (z, ang, mat) in enumerate(((1.45, 20, m["wood_cranberry"]), (1.18, -35, cream))):
        a = math.radians(ang)
        parts.append(dt.box(f"sg_board{i}", (0.7, 0.05, 0.18), (math.cos(a) * 0.3, math.sin(a) * 0.3, z), mat, col, rot=(0, 0, ang), bev=0.015))
        tip = Vector((math.cos(a) * 0.68, math.sin(a) * 0.68, z))
        parts.append(dt.prism(f"sg_tip{i}", [(0, -0.09), (0.12, 0), (0, 0.09)], 0.05, (0, 0, 0), mat, col, axis="Y", bev=0.0))
        parts[-1].location = tip
        parts[-1].rotation_euler = (0, 0, a)
        parts.append(dt.box(f"sg_bsnow{i}", (0.6, 0.06, 0.03), (math.cos(a) * 0.3, math.sin(a) * 0.3, z + 0.1), m["snow"], col, rot=(0, 0, ang), bev=0.0, smooth=True))
    parts.append(dt.mound("sg_cap", (0.08, 0.08, 0.05), (0, 0, 1.7), m["snow"], col, segments=6))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 1.0}


FAMILIES = {
    "fir": {"a": ("Fir spire A", _fir("a")), "b": ("Fir spire B", _fir("b"))},
    "spruce": {"a": ("Round spruce", spruce)},
    "birch": {"a": ("Birch", birch)},
    "shrub": {"a": ("Shrub cluster A", _shrub("a")), "b": ("Shrub cluster B", _shrub("b"))},
    "holly": {"a": ("Holly bush", holly)},
    "rock": {"a": ("Rock A", _rock("a")), "b": ("Rock B", _rock("b")), "c": ("Rock cluster C", _rock("c"))},
    "woodpile": {"a": ("Woodpile", woodpile)},
    "sled": {"a": ("Sled", sled)},
    "bench": {"a": ("Bench", bench)},
    "stall": {"a": ("Cocoa stall", stall), "b": ("Ornament stall", stall_ornaments), "c": ("Knitwear stall", stall_knit), "d": ("Wooden toys and candles stall", stall_toys)},
    "brazier": {"a": ("Fire brazier", brazier)},
    "lightpoles": {"a": ("String-light poles", lightpoles)},
    "stump": {"a": ("Stump with axe", stump)},
    "signpost": {"a": ("Signpost", signpost)},
}
