"""Small winter flora and garden props that make the islands feel lived in (owner 2026-11-29: "more grass, flowers,
leaves, so the land feels alive"). Low triangle counts: these are scattered by the hundred and drawn instanced.

grass_a       Winter grass tuft poking through a little snow mound (dry straw and dull green blades).
grass_b       Lush tropical grass tuft (no snow).
reeds_a       Reeds and cattails for the frozen pond banks, with a snow collar.
fern_a        Christmas fern (evergreen), snow-dusted, for the forest floor.
fern_b        Tropical fern, bright and arching (no snow).
hellebore_a   Christmas rose: dark leaf rosette, white-and-blush flowers opening above the snow.
heather_a/b   Winter heather mounds, magenta and white, with a cap of snow.
poinsettia_a  Poinsettia in a cranberry pot with a gold band, for doorsteps.
planter_a     Wooden planter of fir sprigs, holly berries and a red bow, snow on top.
hedge_a       Clipped box hedge segment (1.6 m) with a snow cap, for garden borders.
hibiscus_a    Tropical flowering bush with large red hibiscus flowers.
mailbox_a     Red mailbox on a post, flag up, snow on its roof.
birdfeeder_a  Bird feeder on a post: tray, gabled roof with snow, seeds, a robin.
"""
from __future__ import annotations

import math
import random

import dt_common as dt


def _blade(name, base, height, width, lean, yaw, mat, col, segs=2, flat=0.45):
    """A tapering three-sided blade bending away along `yaw` (open at the root, which sits in the ground)."""
    bx, by = base
    dx, dy = math.cos(yaw), math.sin(yaw)
    verts, faces = [], []
    for k in range(segs):
        t = k / segs
        w = width * (1 - t * 0.85)
        cx, cy, cz = bx + dx * lean * t * t, by + dy * lean * t * t, height * t
        for j in range(3):
            a = yaw + math.pi / 2 + j * 2 * math.pi / 3
            verts.append((cx + math.cos(a) * w, cy + math.sin(a) * w * flat, cz))
    verts.append((bx + dx * lean, by + dy * lean, height))
    tip = len(verts) - 1
    for k in range(segs - 1):
        for j in range(3):
            a0, a1 = k * 3 + j, k * 3 + (j + 1) % 3
            faces.append((a0, a1, a1 + 3, a0 + 3))
    last = (segs - 1) * 3
    for j in range(3):
        faces.append((last + j, last + (j + 1) % 3, tip))
    obj = dt.mesh_object(name, verts, faces, mat, col)
    dt.fix_normals(obj)
    return obj


def _frond(name, root, length, width, yaw, rise, droop, mat, col, segs=4):
    """An arching leaf with a little thickness (V-folded top, flat underside), tapering to a point."""
    verts, faces = [], []
    dx, dy = math.cos(yaw), math.sin(yaw)
    px, py = -dy, dx
    rx, ry, rz = root
    for k in range(segs):
        t = k / segs
        r = length * t
        z = rz + rise * math.sin(t * math.pi * 0.9) - droop * t * t
        w = width * math.sin(math.pi * (0.15 + 0.85 * t)) * (1 - t * 0.6)
        cx, cy = rx + dx * r, ry + dy * r
        verts += [(cx + px * w, cy + py * w, z), (cx, cy, z + w * 0.35), (cx - px * w, cy - py * w, z), (cx, cy, z - w * 0.12)]
    t = 1.0
    verts.append((rx + dx * length, ry + dy * length, rz + rise * math.sin(math.pi * 0.9) - droop))
    tip = len(verts) - 1
    for k in range(segs - 1):
        a, b = k * 4, (k + 1) * 4
        for j in range(4):
            faces.append((a + j, a + (j + 1) % 4, b + (j + 1) % 4, b + j))
    faces.append((3, 2, 1, 0))
    last = (segs - 1) * 4
    for j in range(4):
        faces.append((last + j, last + (j + 1) % 4, tip))
    obj = dt.mesh_object(name, verts, faces, mat, col)
    dt.fix_normals(obj)
    return obj


def _flower(name, loc, radius, petals, mat, col, tilt=(0, 0, 0), inner=0.42, thick=0.018):
    """A flat star of petals (thin prism) facing up."""
    pts = []
    for i in range(petals * 2):
        a = math.pi / 2 + i * math.pi / petals
        r = radius if i % 2 == 0 else radius * inner
        pts.append((math.cos(a) * r, math.sin(a) * r))
    return dt.prism(name, pts, thick, loc, mat, col, axis="Y", rot=(90 + tilt[0], tilt[1], tilt[2]), bev=0.0)


def _snow_collar(name, rx, ry, h, m, col, segments=8):
    return dt.mound(name, (rx, ry, h), (0, 0, 0), m["snow"], col, segments=segments, rings=2)


# ------------------------------------------------------------------------------------------------ grasses
def grass_a(col):
    m = dt.std_materials()
    dry = dt.material("leaf_grass_dry", "#B49A63", rough=0.9)
    green = dt.material("leaf_grass_green", "#7C8B55", rough=0.9)
    rng = random.Random(311)
    parts = [_snow_collar("gr_snow", 0.2, 0.18, 0.05, m, col)]
    for i in range(9):
        a = i * 2.4 + rng.uniform(-0.3, 0.3)
        d = rng.uniform(0.02, 0.1)
        parts.append(_blade(f"gr_blade{i}", (math.cos(a) * d, math.sin(a) * d), rng.uniform(0.22, 0.38), 0.022, rng.uniform(0.06, 0.16), a,
                            dry if i % 3 else green, col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 200], "ground_radius": 0.6}


def grass_b(col):
    green = dt.material("leaf_grass_lush", "#5E9A45", rough=0.8)
    light = dt.material("leaf_grass_light", "#86B55C", rough=0.8)
    rng = random.Random(313)
    parts = []
    for i in range(11):
        a = i * 2.4 + rng.uniform(-0.3, 0.3)
        d = rng.uniform(0.02, 0.12)
        parts.append(_blade(f"grb_blade{i}", (math.cos(a) * d, math.sin(a) * d), rng.uniform(0.3, 0.5), 0.024, rng.uniform(0.1, 0.22), a,
                            green if i % 2 else light, col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 200], "ground_radius": 0.6}


def reeds_a(col):
    m = dt.std_materials()
    stalk = dt.material("leaf_reed", "#8E8A58", rough=0.9)
    dry = dt.material("leaf_reed_dry", "#B9A574", rough=0.9)
    head = dt.material("fabric_cattail", "#5E3F2A", rough=0.9)
    rng = random.Random(317)
    parts = [_snow_collar("rd_snow", 0.26, 0.22, 0.06, m, col)]
    for i in range(10):
        a = i * 2.3 + rng.uniform(-0.2, 0.2)
        d = rng.uniform(0.02, 0.13)
        h = rng.uniform(0.7, 1.15)
        lean = rng.uniform(0.04, 0.12)
        parts.append(_blade(f"rd_stalk{i}", (math.cos(a) * d, math.sin(a) * d), h, 0.016, lean, a, stalk if i % 3 else dry, col, segs=3, flat=0.8))
        if i % 3 == 0:
            tx, ty = math.cos(a) * (d + lean * 0.62), math.sin(a) * (d + lean * 0.62)
            parts.append(dt.cylinder(f"rd_head{i}", 0.028, 0.16, (tx, ty, h * 0.78), head, col, sides=6, rot=(0, 0, 0)))
    for i in range(4):
        a = i * 1.6 + 0.4
        parts.append(_frond(f"rd_leaf{i}", (0, 0, 0.03), rng.uniform(0.45, 0.6), 0.03, a, 0.35, 0.3, stalk, col, segs=3))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [40, 400], "ground_radius": 0.8}


# ------------------------------------------------------------------------------------------------ ferns
def _fern(col, snowy, seed):
    m = dt.std_materials()
    leaf = dt.material("leaf_fern" if snowy else "leaf_fern_lush", "#3F6A48" if snowy else "#3F9A4E", rough=0.8)
    leaf2 = dt.material("leaf_fern_dark" if snowy else "leaf_fern_lime", "#2E5138" if snowy else "#6CBB57", rough=0.8)
    rng = random.Random(seed)
    parts = []
    n = 7 if snowy else 9
    for i in range(n):
        a = i * 2 * math.pi / n + rng.uniform(-0.2, 0.2)
        L = rng.uniform(0.42, 0.6) * (1.0 if snowy else 1.2)
        parts.append(_frond(f"fn_frond{i}", (0, 0, 0.02), L, rng.uniform(0.07, 0.09), a, rng.uniform(0.18, 0.28), rng.uniform(0.18, 0.3),
                            leaf if i % 2 else leaf2, col))
    if snowy:
        parts.append(_snow_collar("fn_snow", 0.18, 0.16, 0.05, m, col))
        for i in range(3):
            a = i * 2.1 + 0.5
            s = dt.octa(f"fn_dust{i}", 0.06, (math.cos(a) * 0.24, math.sin(a) * 0.24, 0.2), m["snow"], col)
            s.scale = (1.3, 1.0, 0.35)
            parts.append(s)
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [40, 400], "ground_radius": 0.8}


def fern_a(col):
    return _fern(col, True, 331)


def fern_b(col):
    return _fern(col, False, 337)


# ------------------------------------------------------------------------------------------------ flowers
def hellebore_a(col):
    m = dt.std_materials()
    leaf = dt.material("leaf_hellebore", "#2C4C39", rough=0.7)
    petal = dt.material("fabric_hellebore", "#F1E9E4", rough=0.7)
    blush = dt.material("fabric_hellebore_blush", "#D9A3AE", rough=0.7)
    eye = dt.material("fabric_flower_eye", "#E2C35A", rough=0.6)
    stem = dt.material("leaf_hellebore_stem", "#4E6B3C", rough=0.8)
    rng = random.Random(341)
    parts = [_snow_collar("hb_snow", 0.24, 0.22, 0.05, m, col)]
    for i in range(6):
        a = i * 1.05 + rng.uniform(-0.15, 0.15)
        parts.append(_frond(f"hb_leaf{i}", (0, 0, 0.03), rng.uniform(0.22, 0.3), 0.07, a, 0.14, 0.12, leaf, col, segs=3))
    for i in range(5):
        a = i * 1.26 + 0.3
        d = rng.uniform(0.06, 0.13)
        h = rng.uniform(0.2, 0.3)
        x, y = math.cos(a) * d, math.sin(a) * d
        parts.append(dt.cylinder(f"hb_stem{i}", 0.008, h, (x, y, h / 2), stem, col, sides=4))
        parts.append(_flower(f"hb_flower{i}", (x, y, h + 0.01), 0.055, 5, petal if i % 2 else blush, col, tilt=(rng.uniform(-25, 25), rng.uniform(-25, 25), 0), inner=0.6))
        parts.append(dt.octa(f"hb_eye{i}", 0.014, (x, y, h + 0.026), eye, col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [40, 500], "ground_radius": 0.6}


def _heather(col, flower_hex, name, seed):
    m = dt.std_materials()
    leaf = dt.material("leaf_heather", "#4B5E3C", rough=0.9)
    bloom = dt.material(name, flower_hex, rough=0.8)
    rng = random.Random(seed)
    body = dt.blob("ht_body", (0.3, 0.26, 0.17), (0, 0, 0.06), leaf, col, subdiv=1, seed=seed, jitter=0.12)
    for p in body.data.polygons:
        p.use_smooth = False
    parts = [body]
    # small rounded flower spikes over the whole crown (not a ring of thorns round the rim), never inside each other
    placed = []
    for i in range(22):
        a = i * 2.39996 + rng.uniform(-0.2, 0.2)
        e = math.acos(min(1.0, (i + 0.5) / 22 * 0.92 + 0.05))
        x, y, z = math.cos(a) * 0.29 * math.cos(e), math.sin(a) * 0.25 * math.cos(e), 0.06 + 0.17 * math.sin(e)
        if any(math.dist((x, y, z), q) < 0.075 for q in placed):
            continue
        placed.append((x, y, z))
        f = dt.octa(f"ht_bloom{i}", 0.034, (x, y, z + 0.012), bloom, col)
        f.scale = (1.0, 1.0, 0.85)
        parts.append(f)
    parts.append(dt.blob("ht_snow", (0.1, 0.08, 0.03), (0.06, -0.03, 0.22), m["snow"], col, subdiv=1, seed=seed + 1, jitter=0.1))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [40, 400], "ground_radius": 0.6}


def heather_a(col):
    return _heather(col, "#C2508F", "fabric_heather_pink", 351)


def heather_b(col):
    return _heather(col, "#EDE6EE", "fabric_heather_white", 353)


def poinsettia_a(col):
    m = dt.std_materials()
    pot = dt.material("stone_pot_cranberry", "#8E3A35", rough=0.7)
    band = dt.material("metal_pot_band", "#C9A14E", rough=0.4, metallic=0.5)
    soil = dt.material("stone_soil", "#3A2C25", rough=1.0)
    leaf = dt.material("leaf_poinsettia", "#2F5A3C", rough=0.7)
    bract = dt.material("fabric_poinsettia_red", "#C8272E", rough=0.6)
    eye = dt.material("fabric_flower_eye", "#E2C35A", rough=0.6)
    rng = random.Random(361)
    parts = [dt.cylinder("ps_pot", 0.13, 0.24, (0, 0, 0.12), pot, col, sides=10, radius_top=0.16),
             dt.cylinder("ps_band", 0.165, 0.035, (0, 0, 0.215), band, col, sides=10),
             dt.cylinder("ps_soil", 0.14, 0.02, (0, 0, 0.253), soil, col, sides=10)]
    for i in range(6):
        a = i * 1.047 + 0.25
        # roots a little out from the stem, so opposite leaves never share a root face
        parts.append(_frond(f"ps_leaf{i}", (math.cos(a) * 0.03, math.sin(a) * 0.03, 0.27), 0.22, 0.06, a, 0.05, 0.08, leaf, col, segs=3))
    for i in range(7):
        a = i * 0.898
        parts.append(_frond(f"ps_bract{i}", (0, 0, 0.33), rng.uniform(0.17, 0.21), 0.05, a, 0.06, 0.04, bract, col, segs=3))
    for i in range(5):
        a = i * 1.257 + 0.6
        parts.append(_frond(f"ps_top{i}", (0, 0, 0.37), 0.11, 0.04, a, 0.05, 0.0, bract, col, segs=3))
    for i in range(3):
        a = i * 2.1
        parts.append(dt.octa(f"ps_eye{i}", 0.016, (math.cos(a) * 0.02, math.sin(a) * 0.02, 0.41), eye, col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 600], "ground_radius": 0.6}


def planter_a(col):
    m = dt.std_materials()
    wood = dt.material("wood_planter", "#7A5A44", rough=0.85)
    trim = dt.material("wood_planter_dark", "#5A4034", rough=0.85)
    sprig = dt.material("pine_sprig", "#2F5A45", rough=0.7)
    sprig2 = dt.material("pine_sprig_light", "#46745A", rough=0.7)
    berry = dt.material("fabric_berry", "#C23B3B", rough=0.4)
    cone = dt.material("wood_pinecone", "#6B4A33", rough=0.9)
    rng = random.Random(371)
    W, D, H = 0.95, 0.34, 0.3
    parts = [dt.box("pl_box", (W, D, H), (0, 0, H / 2), wood, col, bev=0.02),
             dt.box("pl_rim", (W + 0.06, D + 0.06, 0.05), (0, 0, H - 0.005), trim, col, bev=0.015)]
    for i in range(9):
        x = -W / 2 + 0.1 + i * (W - 0.2) / 8
        y = rng.uniform(-0.06, 0.06)
        a = rng.uniform(-0.6, 0.6)
        s = dt.cylinder(f"pl_sprig{i}", 0.11, rng.uniform(0.26, 0.34), (x, y, H + 0.1), sprig if i % 2 else sprig2, col, sides=5,
                        rot=(rng.uniform(-18, 18), rng.uniform(-18, 18), math.degrees(a)), radius_top=0.012)
        parts.append(s)
    for i in range(6):
        x = rng.uniform(-W / 2 + 0.12, W / 2 - 0.12)
        for j in range(3):
            parts.append(dt.octa(f"pl_berry{i}_{j}", 0.022, (x + rng.uniform(-0.03, 0.03), rng.uniform(-0.13, 0.13), H + 0.07 + rng.uniform(0, 0.05)), berry, col))
    for i, x in enumerate((-0.28, 0.3)):
        c = dt.blob(f"pl_cone{i}", (0.035, 0.035, 0.05), (x, -0.1, H + 0.05), cone, col, subdiv=1)
        parts.append(c)
    for i, x in enumerate((-0.25, 0.12)):
        parts.append(dt.blob(f"pl_snow{i}", (0.14, 0.1, 0.03), (x, 0.02, H + 0.24 - i * 0.03), m["snow"], col, subdiv=1, seed=7 + i, jitter=0.15))
    bow = dt.material("fabric_bow_red", "#B8323A", rough=0.7)
    for sx in (-1, 1):
        b = dt.octa(f"pl_bow{sx}", 0.05, (sx * 0.05, -D / 2 - 0.02, H * 0.6), bow, col)
        b.scale = (1.3, 0.4, 0.8)
        parts.append(b)
    parts.append(dt.box("pl_knot", (0.035, 0.03, 0.035), (0, -D / 2 - 0.025, H * 0.6), bow, col, bev=0.0))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 600], "ground_radius": 0.9}


def hedge_a(col):
    m = dt.std_materials()
    leaf = dt.material("pine_hedge", "#33573F", rough=0.85)
    L, W, H = 1.6, 0.55, 0.72
    body = dt.box("hd_body", (L, W, H), (0, 0, H / 2), leaf, col, bev=0.12, seg=2)
    parts = [body]
    parts.append(dt.box("hd_snow", (L - 0.12, W - 0.1, 0.07), (0, 0, H + 0.02), m["snow"], col, bev=0.03, seg=2, smooth=True))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 300], "ground_radius": 1.2}


def hibiscus_a(col):
    leaf = dt.material("leaf_hibiscus", "#2F7A3E", rough=0.7)
    leaf2 = dt.material("leaf_hibiscus_dark", "#245E31", rough=0.7)
    petal = dt.material("fabric_hibiscus_red", "#E0384A", rough=0.6)
    petal2 = dt.material("fabric_hibiscus_pink", "#F07BA0", rough=0.6)
    eye = dt.material("fabric_flower_eye", "#E2C35A", rough=0.6)
    rng = random.Random(381)
    parts = []
    for i, (x, y, z, r) in enumerate(((0, 0, 0.42, 0.42), (0.28, 0.1, 0.32, 0.3), (-0.24, -0.08, 0.3, 0.32))):
        b = dt.blob(f"hi_body{i}", (r, r * 0.9, r * 0.85), (x, y, z), leaf if i % 2 == 0 else leaf2, col, subdiv=1, seed=381 + i, jitter=0.14)
        for p in b.data.polygons:
            p.use_smooth = False
        parts.append(b)
    for i in range(7):
        a = rng.uniform(0, 2 * math.pi)
        e = rng.uniform(0.15, 0.95)
        x, y, z = math.cos(a) * 0.43 * math.cos(e), math.sin(a) * 0.4 * math.cos(e), 0.42 + 0.36 * math.sin(e)
        tilt = (math.degrees(-math.sin(a) * math.cos(e)) * 0.8, math.degrees(math.cos(a) * math.cos(e)) * 0.8, 0)
        parts.append(_flower(f"hi_flower{i}", (x, y, z + 0.03), 0.09, 5, petal if i % 3 else petal2, col, tilt=tilt, inner=0.55, thick=0.02))
        parts.append(dt.octa(f"hi_eye{i}", 0.018, (x, y, z + 0.055), eye, col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 800], "ground_radius": 1.0}


# ------------------------------------------------------------------------------------------------ garden props
def mailbox_a(col):
    m = dt.std_materials()
    red = dt.material("metal_mailbox_red", "#A8383A", rough=0.5, metallic=0.2)
    post = m["wood_dark"]
    brass = m["brass"]
    parts = [dt.box("mb_post", (0.08, 0.08, 1.0), (0, 0.04, 0.5), post, col, bev=0.0),
             dt.box("mb_arm", (0.08, 0.3, 0.06), (0, 0.0, 0.97), post, col, bev=0.0)]
    prof = [(-0.11, 0.0)]
    for k in range(7):
        a = math.pi * k / 6
        prof.append((-0.11 * math.cos(a), 0.12 + 0.11 * math.sin(a)))
    prof.append((0.11, 0.0))
    body = dt.prism("mb_body", prof, 0.42, (0, -0.06, 1.0), red, col, axis="Y", bev=0.0)
    parts.append(body)
    parts.append(dt.box("mb_door", (0.2, 0.02, 0.18), (0, -0.28, 1.12), dt.material("metal_mailbox_dark", "#7E2A2C", rough=0.5), col, bev=0.0))
    parts.append(dt.box("mb_flag", (0.015, 0.16, 0.05), (0.131, 0.02, 1.25), dt.material("metal_mailbox_flag", "#E3B44E", rough=0.4, metallic=0.5), col, bev=0.0))
    parts.append(dt.box("mb_flagpole", (0.02, 0.02, 0.18), (0.112, 0.08, 1.16), brass, col, bev=0.0))
    snow = dt.mound("mb_snow", (0.12, 0.22, 0.05), (0, -0.06, 1.225), m["snow"], col, segments=8, rings=2)
    parts.append(snow)
    parts.append(_snow_collar("mb_base", 0.14, 0.14, 0.05, m, col, segments=6))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 300], "ground_radius": 0.7}


def birdfeeder_a(col):
    m = dt.std_materials()
    wood = m["wood"]
    dark = m["wood_dark"]
    roof = m["roof_cranberry"]
    seed_m = dt.material("fabric_birdseed", "#C9A66B", rough=1.0)
    robin = dt.material("fabric_robin_brown", "#6B5242", rough=0.9)
    breast = dt.material("fabric_robin_red", "#D2643C", rough=0.9)
    parts = [dt.box("bf_post", (0.08, 0.08, 1.3), (0, 0, 0.65), dark, col, bev=0.0),
             dt.box("bf_tray", (0.46, 0.36, 0.04), (0, 0, 1.32), wood, col, bev=0.0),
             dt.box("bf_seed", (0.36, 0.26, 0.02), (0, 0, 1.35), seed_m, col, bev=0.0)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.box(f"bf_corner{sx}{sy}", (0.03, 0.03, 0.22), (sx * 0.2, sy * 0.15, 1.45), dark, col, bev=0.0))
    parts.append(dt.prism("bf_roof", [(-0.3, 0.0), (0.3, 0.0), (0, 0.17)], 0.46, (0, 0, 1.56), roof, col, axis="Y", bev=0.0))
    for sx in (-1, 1):
        parts.append(dt.box(f"bf_snow{sx}", (0.32, 0.46, 0.04), (sx * 0.15, 0, 1.66), m["snow"], col, rot=(0, sx * math.degrees(math.atan2(0.17, 0.3)), 0),
                            bev=0.015, seg=2, smooth=True))
    parts.append(dt.blob("bf_robin", (0.045, 0.07, 0.045), (0.12, 0.06, 1.405), robin, col, subdiv=1))
    parts.append(dt.blob("bf_breast", (0.035, 0.03, 0.03), (0.12, 0.005, 1.4), breast, col, subdiv=1))
    parts.append(dt.blob("bf_head", (0.03, 0.03, 0.03), (0.12, 0.0, 1.455), robin, col, subdiv=1))
    parts.append(_snow_collar("bf_base", 0.14, 0.14, 0.05, m, col, segments=6))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [40, 400], "ground_radius": 0.7}


FAMILIES = {
    "grass": {"a": ("Winter grass tuft", grass_a), "b": ("Tropical grass tuft", grass_b)},
    "reeds": {"a": ("Reeds and cattails", reeds_a)},
    "fern": {"a": ("Christmas fern, snow-dusted", fern_a), "b": ("Tropical fern", fern_b)},
    "hellebore": {"a": ("Christmas rose (hellebore)", hellebore_a)},
    "heather": {"a": ("Winter heather, magenta", heather_a), "b": ("Winter heather, white", heather_b)},
    "poinsettia": {"a": ("Poinsettia in a pot", poinsettia_a)},
    "planter": {"a": ("Planter of fir sprigs and berries", planter_a)},
    "hedge": {"a": ("Clipped hedge segment", hedge_a)},
    "hibiscus": {"a": ("Flowering hibiscus bush", hibiscus_a)},
    "mailbox": {"a": ("Red mailbox on a post", mailbox_a)},
    "birdfeeder": {"a": ("Bird feeder with a robin", birdfeeder_a)},
}
