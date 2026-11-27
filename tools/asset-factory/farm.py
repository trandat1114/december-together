"""DT-16 — farm kit (owner feedback 2026-11-27: more detailed fields and gardens): a red gambrel barn, a round hay
bale, a glowing greenhouse and a scarecrow with a crow. Front faces Blender -Y (engine +Z). Original designs.
"""
from __future__ import annotations

import math

from mathutils import Vector

import dt_common as dt
from village import _tapered, ground_snow, mats, with_frame


def _plank(name, a, b, depth, thick, mat, col, y=0.0):
    """Roof plank between two (x, z) points, running along Y."""
    (ax, az), (bx, bz) = a, b
    L = math.hypot(bx - ax, bz - az)
    ang = math.degrees(math.atan2(bz - az, bx - ax))
    return dt.box(name, (L, depth, thick), ((ax + bx) / 2, y, (az + bz) / 2), mat, col, rot=(0, -ang, 0), bev=min(0.03, thick * 0.4))


def _offset(a, b, d):
    (ax, az), (bx, bz) = a, b
    L = math.hypot(bx - ax, bz - az)
    nx, nz = -(bz - az) / L, (bx - ax) / L
    return (ax + nx * d, az + nz * d), (bx + nx * d, bz + nz * d)


def barn(col):
    m = mats()
    red = dt.material("wood_barn_red", "#A8392F", rough=0.85)
    red_dark = dt.material("wood_barn_door", "#8A2E28", rough=0.85)
    white = m["trim"]
    shingle = dt.material("wood_roof_barn", "#575062", rough=0.9)
    hay = dt.material("fabric_hay", "#D9B35E", rough=0.95)
    parts, sockets, lights = [], [], []
    W, D, E, K, R = 4.2, 3.6, 2.15, 3.15, 3.75
    fy = -D / 2
    prof = [(-W / 2, 0), (W / 2, 0), (W / 2, E), (W * 0.31, K), (0, R), (-W * 0.31, K), (-W / 2, E)]
    parts.append(dt.box("bn_plinth", (W + 0.12, D + 0.12, 0.22), (0, 0, 0.11), m["stone"], col, bev=0.03))
    parts.append(dt.prism("bn_body", prof, D, (0, 0, 0.0), red, col, axis="Y", bev=0.02))
    # gambrel roof: four plank slopes + snow blankets
    oh = 0.28
    pts = [(-W / 2 - oh, E - 0.18), (-W * 0.31 - 0.05, K + 0.05), (0, R + 0.08), (W * 0.31 + 0.05, K + 0.05), (W / 2 + oh, E - 0.18)]
    for i in range(4):
        a, b = pts[i], pts[i + 1]
        parts.append(_plank(f"bn_roof{i}", a, b, D + 0.5, 0.12, shingle, col))
        sa, sb = _offset(a, b, 0.1 if i in (1, 2) else 0.08)
        if i in (0, 3):  # lower slopes: snow thinner and broken
            parts.append(_plank(f"bn_snow{i}", sa, sb, D + 0.44, 0.08, m["snow"], col))
        else:
            parts.append(dt.snow_slab(f"bn_snow{i}", math.hypot(sb[0] - sa[0], sb[1] - sa[1]) + 0.06, D + 0.5, 0.14,
                                      ((sa[0] + sb[0]) / 2, 0, (sa[1] + sb[1]) / 2), (0, -math.degrees(math.atan2(sb[1] - sa[1], sb[0] - sa[0])), 0), m["snow"], col))
    parts += dt.snow_drips("bn_drip", Vector((-W / 2 - oh + 0.05, fy - 0.2, E - 0.24)), Vector((-W / 2 - oh + 0.05, -fy + 0.2, E - 0.24)), 7, 0.08, m["snow"], col, seed=3)
    parts += dt.snow_drips("bn_dripr", Vector((W / 2 + oh - 0.05, fy - 0.2, E - 0.24)), Vector((W / 2 + oh - 0.05, -fy + 0.2, E - 0.24)), 7, 0.08, m["snow"], col, seed=4)
    # white trim: corner boards and gable fascia (front and back)
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.box(f"bn_corner{sx}{sy}", (0.13, 0.13, E), (sx * (W / 2 - 0.03), sy * (D / 2 - 0.03), E / 2 + 0.1), white, col, bev=0.0))
    for gy, tag in ((fy - 0.03, "f"), (-fy + 0.03, "b")):
        edge = [Vector((x, gy, z)) for (x, z) in prof[2:] + prof[:1] if z > 0]
        for i in range(len(edge) - 1):
            parts.append(_tapered(f"bn_fascia{tag}{i}", 0.05, 0.05, edge[i], edge[i + 1], white, col, sides=4))
    # big double doors with white X braces; one leaf ajar, warm light inside
    dw, dh = 1.7, 1.95
    parts.append(dt.box("bn_glow", (dw - 0.1, 0.04, dh - 0.1), (0, fy + 0.02, 0.22 + dh / 2), m["glass"], col, bev=0.0))
    parts.append(dt.box("bn_doorframe", (dw + 0.18, 0.06, 0.12), (0, fy - 0.04, 0.22 + dh + 0.06), white, col, bev=0.0))
    for sx in (-1, 1):
        parts.append(dt.box(f"bn_jamb{sx}", (0.1, 0.06, dh), (sx * (dw / 2 + 0.04), fy - 0.04, 0.22 + dh / 2), white, col, bev=0.0))
    leaf_w = dw / 2
    for sx in (-1, 1):
        ajar = sx > 0
        hinge_x = sx * dw / 2
        ang = 32 if ajar else 0
        cx = hinge_x - sx * math.cos(math.radians(ang)) * leaf_w / 2
        cy = fy - 0.05 - math.sin(math.radians(ang)) * leaf_w / 2
        rot = (0, 0, sx * -ang)
        parts.append(dt.box(f"bn_leaf{sx}", (leaf_w, 0.06, dh), (cx, cy, 0.22 + dh / 2), red_dark, col, rot=rot, bev=0.0))
        brace = math.degrees(math.atan2(dh - 0.2, leaf_w - 0.15))
        for k, a in enumerate((brace, -brace)):
            b = dt.box(f"bn_x{sx}{k}", (math.hypot(dh - 0.2, leaf_w - 0.15), 0.03, 0.08), (0, 0, 0), white, col, bev=0.0)
            b.rotation_euler = (0, math.radians(-a), math.radians(sx * -ang))
            b.location = (cx, cy - 0.035, 0.22 + dh / 2)
            parts.append(b)
        parts.append(dt.box(f"bn_ltrim{sx}", (leaf_w, 0.035, 0.08), (cx, cy - 0.03, 0.22 + dh - 0.05), white, col, rot=rot, bev=0.0))
        parts.append(dt.box(f"bn_btrim{sx}", (leaf_w, 0.035, 0.08), (cx, cy - 0.03, 0.26), white, col, rot=rot, bev=0.0))
    # hayloft door with hay poking out and a hoist beam
    parts.append(dt.box("bn_loft", (0.78, 0.05, 0.72), (0, fy - 0.02, 2.75), dt.material("wood_dark_loft", "#3A2A26"), col, bev=0.0))
    parts.append(dt.box("bn_loftframe", (0.92, 0.06, 0.08), (0, fy - 0.04, 3.13), white, col, bev=0.0))
    for i, (x, z) in enumerate(((-0.2, 2.5), (0.15, 2.55), (0.0, 2.72), (-0.25, 2.8), (0.22, 2.78))):
        parts.append(dt.blob(f"bn_hay{i}", (0.18, 0.1, 0.12), (x, fy - 0.06, z), hay, col, subdiv=2, seed=i, jitter=0.2))
    parts.append(dt.box("bn_beam", (0.12, 0.7, 0.12), (0, fy - 0.3, 3.32), m["wood_dark"], col, bev=0.0))
    parts.append(dt.box("bn_beamsnow", (0.14, 0.62, 0.05), (0, fy - 0.32, 3.4), m["snow"], col, bev=0.0, smooth=True))
    # side windows (+X, visible from the camera)
    fm = with_frame(m, "trim")
    for i, y in enumerate((-0.8, 0.8)):
        parts += dt.window(f"bn_win{i}", 0.5, 0.6, (W / 2 + 0.01, y, 1.3), "+X", fm, col=col)
    # cupola + weathervane
    parts.append(dt.box("bn_cupola", (0.5, 0.5, 0.42), (0, 0, R + 0.22), white, col, bev=0.02))
    parts.append(dt.box("bn_cupola_vent", (0.52, 0.3, 0.2), (0, 0, R + 0.24), dt.material("wood_vent", "#4A3A36"), col, bev=0.0))
    parts.append(dt.cylinder("bn_cupola_roof", 0.42, 0.32, (0, 0, R + 0.59), shingle, col, sides=4, radius_top=0.02, rot=(0, 0, 45)))
    parts.append(dt.cylinder("bn_cupola_snow", 0.36, 0.14, (0, 0, R + 0.57), m["snow"], col, sides=4, radius_top=0.14, rot=(0, 0, 45)))
    parts.append(dt.cylinder("bn_vane_rod", 0.015, 0.5, (0, 0, R + 0.95), m["black"], col, sides=5))
    parts.append(dt.box("bn_vane", (0.32, 0.02, 0.08), (0.05, 0, R + 1.08), m["black"], col, bev=0.0))
    parts.append(dt.prism("bn_vane_tip", [(0, -0.07), (0.1, 0), (0, 0.07)], 0.02, (0.21, 0, R + 1.08), m["black"], col, axis="Y", bev=0.0))
    # lamp over the doors, wreath, a couple of hay bales stacked by the door
    parts.append(dt.box("bn_lamp", (0.14, 0.14, 0.18), (0, fy - 0.14, 0.22 + dh + 0.3), m["lamp"], col, bev=0.0))
    parts.append(dt.box("bn_lamp_arm", (0.04, 0.16, 0.04), (0, fy - 0.07, 0.22 + dh + 0.42), m["black"], col, bev=0.0))
    for i, (x, z) in enumerate(((-1.55, 0.2), (-1.55, 0.52), (-1.2, 0.2))):
        parts.append(dt.box(f"bn_bale{i}", (0.42, 0.6, 0.3), (x, fy - 0.45, z), hay, col, bev=0.03, seg=2))
    parts.append(dt.box("bn_balesnow", (0.4, 0.55, 0.05), (-1.55, fy - 0.45, 0.69), m["snow"], col, bev=0.02, smooth=True))
    parts += ground_snow("bn", W, D, m, col)
    for n, p in (("socket_light_door", (0, fy - 0.6, 2.4)), ("socket_light_inside", (0, fy + 0.6, 1.0))):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 30, 0.3))
    return parts, sockets, lights, {"footprint": [5, 4], "tri_budget": [400, 6000], "ground_radius": 3.4}


def haybale(col):
    m = mats()
    hay = dt.material("fabric_hay", "#D9B35E", rough=0.95)
    hay_end = dt.material("fabric_hay_end", "#C49A48", rough=0.95)
    parts = [dt.cylinder("hb_body", 0.42, 0.86, (0, 0, 0.42), hay, col, sides=14, rot=(0, 90, 0), smooth=True, bev=0.04)]
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"hb_end{sx}", 0.36, 0.02, (sx * 0.435, 0, 0.42), hay_end, col, sides=14, rot=(0, 90, 0)))
        parts.append(dt.cylinder(f"hb_ring{sx}", 0.2, 0.02, (sx * 0.445, 0, 0.42), hay, col, sides=10, rot=(0, 90, 0)))
    for i, x in enumerate((-0.2, 0.2)):
        parts.append(dt.cylinder(f"hb_twine{i}", 0.425, 0.03, (x, 0, 0.42), dt.material("fabric_twine", "#8A6A44"), col, sides=14, rot=(0, 90, 0)))
    parts.append(dt.mound("hb_snow", (0.44, 0.3, 0.1), (0, 0, 0.78), m["snow"], col, segments=10))
    for i, (x, y) in enumerate(((0.3, -0.38), (-0.25, 0.4), (0.1, 0.42))):
        parts.append(dt.blob(f"hb_tuft{i}", (0.06, 0.04, 0.03), (x, y, 0.03), hay, col, subdiv=1, seed=i, jitter=0.3))
    parts.append(dt.mound("hb_drift", (0.6, 0.5, 0.08), (0, 0, 0), m["snow"], col, segments=10))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 800], "ground_radius": 0.7}


def greenhouse(col):
    m = mats()
    frame = m["trim"]
    pane = dt.material("glass_greenhouse", "#F6D99A", rough=0.3, emission_hex="#FFD98C", emission_strength=1.8)
    brick = m["brick"]
    leaf = dt.material("pine_leaf_green", "#5E9C6A", rough=0.8)
    parts, sockets, lights = [], [], []
    W, D, H, R = 3.0, 2.0, 1.25, 2.05
    parts.append(dt.box("gh_base", (W + 0.1, D + 0.1, 0.42), (0, 0, 0.21), brick, col, bev=0.03))
    # glass walls and roof
    parts.append(dt.box("gh_wall", (W - 0.04, D - 0.04, H - 0.42), (0, 0, 0.42 + (H - 0.42) / 2), pane, col, bev=0.0))
    parts.append(dt.prism("gh_gable", [(-D / 2 + 0.02, H), (D / 2 - 0.02, H), (0, R)], W - 0.04, (0, 0, 0), pane, col, axis="X", bev=0.0))
    # white frame: posts, eaves, ridge, rafters
    for sx in (-1, 1):
        for i in range(5):
            x = -W / 2 + i * W / 4
            parts.append(dt.box(f"gh_post{sx}{i}", (0.06, 0.06, H - 0.42), (x, sx * D / 2, 0.42 + (H - 0.42) / 2), frame, col, bev=0.0))
            parts.append(_tapered(f"gh_rafter{sx}{i}", 0.03, 0.03, (x, sx * D / 2, H), (x, 0, R), frame, col, sides=4))
        parts.append(dt.box(f"gh_eave{sx}", (W + 0.06, 0.07, 0.07), (0, sx * D / 2, H), frame, col, bev=0.0))
        parts.append(dt.box(f"gh_endpost{sx}", (0.06, 0.06, R - 0.42), (sx * W / 2, 0, 0.42 + (R - 0.42) / 2), frame, col, bev=0.0))
        parts.append(dt.box(f"gh_mid{sx}", (0.06, D, 0.05), (sx * W / 2, 0, 0.82), frame, col, bev=0.0))
    parts.append(dt.box("gh_ridge", (W + 0.1, 0.08, 0.08), (0, 0, R), frame, col, bev=0.0))
    # door on the front gable end (+X faces the camera better; door on -Y long side)
    parts.append(dt.box("gh_door", (0.6, 0.05, 1.0), (0.6, -D / 2 - 0.01, 0.62), frame, col, bev=0.0))
    parts.append(dt.box("gh_doorglass", (0.48, 0.05, 0.86), (0.6, -D / 2 - 0.02, 0.64), pane, col, bev=0.0))
    # snow on the roof slopes (patchy) and along the ridge
    slope = math.degrees(math.atan2(R - H, D / 2))
    for sy in (-1, 1):
        for i, (x, w) in enumerate(((-0.9, 1.0), (0.55, 1.3))):
            parts.append(dt.snow_slab(f"gh_snow{sy}{i}", w, 0.62, 0.07, (x, sy * D * 0.28, H + (R - H) * (1 - 0.28 / 0.5) + 0.05), (-sy * slope, 0, 0), m["snow"], col))
    parts.append(dt.snow_slab("gh_ridgesnow", W + 0.1, 0.22, 0.08, (0, 0, R + 0.05), (0, 0, 0), m["snow"], col))
    # plant pots and a wheelbarrow outside
    for i, x in enumerate((-1.1, -0.6, -0.1)):
        parts.append(dt.cylinder(f"gh_pot{i}", 0.12, 0.18, (x, -D / 2 - 0.35, 0.09), dt.material("stone_pot", "#B0674A"), col, sides=8, radius_top=0.15))
        parts.append(dt.blob(f"gh_plant{i}", (0.13, 0.13, 0.14), (x, -D / 2 - 0.35, 0.26), leaf, col, subdiv=2, seed=i, jitter=0.15))
        parts.append(dt.blob(f"gh_plantsnow{i}", (0.08, 0.08, 0.04), (x, -D / 2 - 0.35, 0.37), m["snow"], col, subdiv=1))
    parts += ground_snow("gh", W, D, m, col)
    for n, p in (("socket_light_inside", (0, 0, 1.2)),):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 30, 0.3))
    return parts, sockets, lights, {"footprint": [3, 2], "tri_budget": [200, 4000], "ground_radius": 2.2}


def scarecrow(col):
    m = mats()
    wood = m["wood_dark"]
    coat = dt.material("fabric_coat_patch", "#6A7A4A", rough=0.95)
    patch = dt.material("fabric_patch_red", "#A54B46", rough=0.95)
    sack = dt.material("fabric_burlap", "#C9A774", rough=0.95)
    hay = dt.material("fabric_hay", "#D9B35E", rough=0.95)
    hat = dt.material("fabric_hat_brown", "#6A4A36", rough=0.95)
    black = m["black"]
    parts = [dt.cylinder("sc_post", 0.045, 1.55, (0, 0, 0.775), wood, col, sides=6),
             dt.box("sc_bar", (1.1, 0.07, 0.07), (0, 0, 1.18), wood, col, bev=0.0),
             dt.cylinder("sc_coat", 0.2, 0.55, (0, 0, 0.98), coat, col, sides=8, radius_top=0.16),
             dt.box("sc_patch", (0.12, 0.02, 0.12), (0.08, -0.19, 0.95), patch, col, rot=(0, 15, 0), bev=0.0)]
    for sx in (-1, 1):
        parts.append(_tapered(f"sc_sleeve{sx}", 0.09, 0.075, (sx * 0.12, 0, 1.18), (sx * 0.5, 0, 1.16), coat, col, sides=8))
        for k in range(3):
            parts.append(_tapered(f"sc_hand{sx}{k}", 0.03, 0.005, (sx * 0.52, 0, 1.16), (sx * (0.66 + k * 0.02), (k - 1) * 0.05, 1.12 + k * 0.04), hay, col, sides=4))
    for k in range(6):
        a = k / 6 * math.tau
        parts.append(_tapered(f"sc_straw{k}", 0.03, 0.005, (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.74), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.6), hay, col, sides=4))
    # burlap head with a stitched smile and button eyes, scarf, straw hat with snow
    parts.append(dt.blob("sc_head", (0.16, 0.15, 0.17), (0, 0, 1.43), sack, col, subdiv=2, seed=2, jitter=0.04))
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"sc_eye{sx}", 0.03, 0.02, (sx * 0.06, -0.145, 1.47), black, col, sides=8, rot=(90, 0, 0)))
    for k in range(5):
        x = -0.06 + k * 0.03
        parts.append(dt.box(f"sc_stitch{k}", (0.012, 0.01, 0.03), (x, -0.15, 1.37 - abs(x) * 0.2), black, col, bev=0.0))
    parts.append(dt.cylinder("sc_scarf", 0.13, 0.06, (0, 0, 1.28), patch, col, sides=10))
    parts.append(dt.box("sc_scarf_tail", (0.07, 0.03, 0.22), (0.08, -0.12, 1.17), patch, col, rot=(0, 12, 0), bev=0.0))
    parts.append(dt.cylinder("sc_brim", 0.28, 0.03, (0, 0, 1.56), hat, col, sides=12))
    parts.append(dt.cylinder("sc_crown", 0.13, 0.17, (0, 0, 1.65), hat, col, sides=10, radius_top=0.11))
    parts.append(dt.cylinder("sc_band", 0.135, 0.04, (0, 0, 1.6), patch, col, sides=10))
    parts.append(dt.mound("sc_hatsnow", (0.2, 0.18, 0.05), (0.04, 0.03, 1.58), m["snow"], col, segments=8))
    parts.append(dt.mound("sc_crownsnow", (0.11, 0.1, 0.04), (0, 0, 1.735), m["snow"], col, segments=6))
    # a crow on the arm
    crow = dt.material("fabric_crow", "#25222C", rough=0.6)
    beak = dt.material("fabric_beak", "#E2A447", rough=0.6)
    parts.append(dt.blob("sc_crow", (0.06, 0.09, 0.06), (-0.4, 0.02, 1.28), crow, col, subdiv=2))
    parts.append(dt.blob("sc_crow_head", (0.045, 0.045, 0.045), (-0.4, -0.06, 1.34), crow, col, subdiv=2))
    parts.append(dt.cylinder("sc_crow_beak", 0.015, 0.05, (-0.4, -0.11, 1.34), beak, col, sides=4, radius_top=0.0, rot=(90, 0, 0)))
    parts.append(dt.mound("sc_drift", (0.35, 0.3, 0.07), (0, 0, 0), m["snow"], col, segments=8))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 1200], "ground_radius": 0.8}



def cornrow(col):
    """A row of dried winter corn stalks (4 m along X): tan stalks, drooping blades, a few husked ears, snow on the
    leaves and a little drift along the row."""
    import random
    m = mats()
    rng = random.Random(11)
    stalk = dt.material("wood_cornstalk", "#C9A35A", rough=0.9)
    leaf = dt.material("fabric_cornleaf", "#B8945A", rough=0.95)
    ear = dt.material("fabric_cornear", "#E8C35A", rough=0.7)
    parts = [dt.mound("cr_drift", (2.1, 0.35, 0.08), (0, 0, 0), m["snow"], col, segments=12)]
    for k in range(10):
        x = -1.85 + k * 0.41 + rng.uniform(-0.06, 0.06)
        h = 1.05 + rng.uniform(0, 0.35)
        lean = rng.uniform(-0.06, 0.06)
        parts.append(_tapered(f"cr_stalk{k}", 0.028, 0.012, Vector((x, 0, 0)), Vector((x + lean, rng.uniform(-0.05, 0.05), h)), stalk, col, sides=5))
        for j in range(3):
            z = 0.35 + j * 0.28 + rng.uniform(-0.04, 0.04)
            side = 1 if (j + k) % 2 else -1
            blade = dt.box(f"cr_leaf{k}{j}", (0.035, 0.34, 0.012), (x, side * 0.14, z - 0.05), leaf, col, rot=(side * 35, 0, rng.uniform(-30, 30)), bev=0.0)
            parts.append(blade)
            if j == 2 and k % 2 == 0:
                parts.append(dt.box(f"cr_leafsnow{k}", (0.04, 0.2, 0.02), (x, side * 0.12, z + 0.02), m["snow"], col, rot=(side * 35, 0, 0), bev=0.008, smooth=True))
        if k % 3 == 1:
            parts.append(dt.blob(f"cr_ear{k}", (0.04, 0.04, 0.1), (x + 0.05, -0.04, 0.62), ear, col, subdiv=1))
            parts.append(dt.blob(f"cr_husk{k}", (0.045, 0.03, 0.08), (x + 0.07, -0.05, 0.58), leaf, col, subdiv=1))
    return parts, [], [], {"footprint": [4, 1], "tri_budget": [100, 2400], "ground_radius": 2.2}


def pumpkins(col):
    """A pumpkin patch corner (3 x 1.6): ribbed pumpkins on curling vines, two carved ones glowing with candles."""
    import random
    m = mats()
    rng = random.Random(7)
    orange = dt.material("fabric_pumpkin", "#D9772E", rough=0.6)
    deep = dt.material("fabric_pumpkin_deep", "#B85A22", rough=0.6)
    vine = dt.material("pine_vine", "#4E6B3A", rough=0.9)
    stem = dt.material("wood_pumpkin_stem", "#6A5A3A", rough=0.8)
    glow = dt.material("flame_pumpkin", "#FFB04A", emission_hex="#FF9A2E", emission_strength=5.0)
    parts = [dt.mound("pk_snow", (1.6, 0.9, 0.05), (0, 0, 0), m["snow"], col, segments=12)]
    spots = [(-1.1, -0.3, 0.24), (-0.5, 0.35, 0.18), (0.1, -0.2, 0.3), (0.7, 0.3, 0.2), (1.2, -0.25, 0.26), (-0.2, 0.55, 0.14)]
    for k, (x, y, r) in enumerate(spots):
        mat = orange if k % 2 == 0 else deep
        for j in range(6):
            a = j / 6 * math.tau
            parts.append(dt.blob(f"pk_rib{k}{j}", (r * 0.55, r * 0.55, r * 0.75), (x + math.cos(a) * r * 0.42, y + math.sin(a) * r * 0.42, r * 0.7), mat, col, subdiv=1))
        parts.append(dt.cylinder(f"pk_stem{k}", 0.03, 0.12, (x, y, r * 1.45), stem, col, sides=5))
        parts.append(dt.blob(f"pk_cap{k}", (r * 0.5, r * 0.5, 0.05), (x, y, r * 1.38), m["snow"], col, subdiv=1))
        if k in (2, 4):
            # a carved face lit from inside, facing -Y (the camera side)
            for (fx, fz, w, h) in ((-0.33, 0.85, 0.09, 0.07), (0.33, 0.85, 0.09, 0.07), (0.0, 0.5, 0.26, 0.07)):
                parts.append(dt.box(f"pk_face{k}{fx}{fz}", (r * w * 3, 0.02, r * h * 3), (x + fx * r, y - r * 0.92, fz * r), glow, col, bev=0.0))
    for k in range(5):
        a = Vector((spots[k][0], spots[k][1], 0.05))
        b = Vector((spots[k + 1][0], spots[k + 1][1], 0.05))
        mid = (a + b) / 2 + Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 0))
        parts.append(_tapered(f"pk_vine{k}a", 0.018, 0.015, a, mid, vine, col, sides=4))
        parts.append(_tapered(f"pk_vine{k}b", 0.015, 0.012, mid, b, vine, col, sides=4))
        parts.append(dt.blob(f"pk_leaf{k}", (0.12, 0.1, 0.02), (mid.x, mid.y, 0.06), vine, col, subdiv=1))
    sockets = [dt.empty("socket_light_pumpkin", (0.1, -0.5, 0.3), col)]
    return parts, sockets, [((0.1, -0.5, 0.3), 10, 0.3)], {"footprint": [3, 2], "tri_budget": [100, 3000], "ground_radius": 1.7}


FAMILIES = {
    "barn": {"a": ("Red barn", barn)},
    "haybale": {"a": ("Hay bale", haybale)},
    "greenhouse": {"a": ("Greenhouse", greenhouse)},
    "scarecrow": {"a": ("Scarecrow", scarecrow)},
    "cornrow": {"a": ("Winter corn row", cornrow)},
    "pumpkins": {"a": ("Pumpkin patch", pumpkins)},
}
