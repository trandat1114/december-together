"""DT-21 world v3 islands: the shopping mall, the warm tropical island and the eco reserve's animals.

mall_a      Snowfall Galleria: two-storey mall, lit shopfronts with awnings, glass atrium under a gabled pediment with a
            wreath and a star, entrance canopy, parapet garland (front -Y, 11 x 5.6).
palm_a/b    Coconut palms (no snow: the tropical island keeps its own climate).
beachhut_a  Tiki bar on a deck: thatched roof, bamboo posts, counter and stools, two tiki torches, string lights.
parasol_a   Beach parasol with two sun loungers and a towel.
deer_a, fox_a, rabbit_a   Low-poly wildlife for the reserve (head at -Y = game +Z, so heading = atan2(dx, dz)).
"""
from __future__ import annotations

import math

import dt_common as dt
from village import mats


def _bulbs(prefix, x0, x1, y, z, step, col, m):
    cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
    n = max(2, int((x1 - x0) / step))
    return [dt.octa(f"{prefix}{k}", 0.045, (x0 + (x1 - x0) * k / (n - 1), y, z), m[cycle[k % 4]], col) for k in range(n)]


# ------------------------------------------------------------------------------------------------ mall
def mall(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D = 11.0, 5.6
    fy = -D / 2
    H1, H2 = 2.1, 1.7  # ground and upper storey
    top = 0.15 + H1 + H2
    wall = dt.material("plaster_mall", "#E7D8BE", rough=0.9)
    band = dt.material("stone_mall_band", "#8E5A4E", rough=0.9)
    trim = m["trim"]
    shop_glass = dt.material("glass_shopfront", "#FFD9A0", rough=0.3, emission_hex="#FFC77A", emission_strength=2.6)
    door_glass = dt.material("glass_mall_door", "#BFD6E6", rough=0.2, emission_hex="#FFE2B0", emission_strength=1.4)
    parts.append(dt.box("ml_plinth", (W + 0.4, D + 0.4, 0.15), (0, 0, 0.075), m["stone"], col, bev=0.03))
    parts.append(dt.box("ml_body", (W, D, H1 + H2), (0, 0, 0.15 + (H1 + H2) / 2), wall, col, bev=0.03))
    parts.append(dt.box("ml_band", (W + 0.06, D + 0.06, 0.3), (0, 0, 0.3), band, col, bev=0.02))
    parts.append(dt.box("ml_floorline", (W + 0.12, D + 0.12, 0.14), (0, 0, 0.15 + H1), trim, col, bev=0.02))
    parts.append(dt.box("ml_cornice", (W + 0.36, D + 0.36, 0.2), (0, 0, top + 0.05), trim, col, bev=0.03))
    parts.append(dt.box("ml_parapet", (W + 0.1, D + 0.1, 0.32), (0, 0, top + 0.3), wall, col, bev=0.02))
    parts.append(dt.box("ml_roofsnow", (W - 0.2, D - 0.2, 0.12), (0, 0, top + 0.42), m["snow"], col, bev=0.04, seg=2, smooth=True))
    # four shopfronts each side of the atrium, each with its own awning colour
    awn = [dt.material(f"fabric_awning_{k}", h, rough=0.85) for k, h in enumerate(("#A54B46", "#3E6B57", "#4F6E8E", "#C8963E"))]
    bays = [-4.55, -2.75, 2.75, 4.55]
    for i, x in enumerate(bays):
        parts.append(dt.box(f"ml_shop{i}", (1.45, 0.06, 1.3), (x, fy - 0.03, 0.42 + 0.65), shop_glass, col, bev=0.0))
        parts.append(dt.box(f"ml_shopsill{i}", (1.55, 0.14, 0.1), (x, fy - 0.06, 0.4), trim, col, bev=0.02))
        a = awn[i % 4]
        parts.append(dt.box(f"ml_awning{i}", (1.62, 0.7, 0.06), (x, fy - 0.33, 1.95), a, col, rot=(-22, 0, 0), bev=0.0))
        parts.append(dt.box(f"ml_awnsnow{i}", (1.5, 0.55, 0.05), (x, fy - 0.3, 2.03), m["snow"], col, rot=(-22, 0, 0), bev=0.02, seg=2, smooth=True))
        for k in range(5):
            parts.append(dt.box(f"ml_awnfrill{i}{k}", (0.28, 0.02, 0.1), (x - 0.64 + k * 0.32, fy - 0.66, 1.78), a, col, bev=0.0))
    for x in (-5.5, -3.65, -1.85, 1.85, 3.65, 5.5):
        parts.append(dt.box(f"ml_pilaster{x}", (0.22, 0.14, H1), (x, fy - 0.05, 0.15 + H1 / 2), trim, col, bev=0.02))
    # upper storey windows
    for i, x in enumerate([-4.9, -3.6, -2.3, 2.3, 3.6, 4.9]):
        parts.append(dt.box(f"ml_upwin{i}", (0.72, 0.05, 0.8), (x, fy - 0.03, 0.15 + H1 + 0.85), m["warm"], col, bev=0.0))
        parts.append(dt.box(f"ml_upwinf{i}", (0.84, 0.08, 0.1), (x, fy - 0.04, 0.15 + H1 + 0.4), trim, col, bev=0.0))
        parts.append(dt.box(f"ml_upwint{i}", (0.84, 0.08, 0.08), (x, fy - 0.04, 0.15 + H1 + 1.3), trim, col, bev=0.0))
    # side windows (the mall is seen from three sides)
    for sx in (-1, 1):
        for k, y in enumerate((-1.4, 0.0, 1.4)):
            parts.append(dt.box(f"ml_sidewin{sx}{k}", (0.05, 0.8, 0.8), (sx * (W / 2 + 0.03), y, 0.15 + H1 + 0.85), m["warm"], col, bev=0.0))
            parts.append(dt.box(f"ml_sideshop{sx}{k}", (0.05, 0.9, 1.1), (sx * (W / 2 + 0.03), y, 1.0), shop_glass, col, bev=0.0))
    # the atrium: a tall glass front between two columns, a gabled pediment with a wreath and a gold star
    parts.append(dt.box("ml_atrium", (2.7, 0.5, top - 0.15), (0, fy - 0.2, 0.15 + (top - 0.15) / 2), wall, col, bev=0.03))
    parts.append(dt.box("ml_atriumglass", (2.1, 0.06, 2.8), (0, fy - 0.47, 0.25 + 1.4 + 0.6), door_glass, col, bev=0.0))
    for k in range(3):
        parts.append(dt.box(f"ml_mullion{k}", (0.05, 0.08, 2.8), (-0.7 + k * 0.7, fy - 0.5, 2.25), m["brass"], col, bev=0.0))
    parts.append(dt.box("ml_door", (1.2, 0.08, 0.6), (0, fy - 0.5, 0.45), dt.material("glass_door_dark", "#2C3446", rough=0.2), col, bev=0.0))
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"ml_column{sx}", 0.16, top - 0.15, (sx * 1.25, fy - 0.55, 0.15 + (top - 0.15) / 2), trim, col, sides=10))
    rise = 1.0
    parts.append(dt.prism("ml_pediment", [(-1.6, 0.0), (1.6, 0.0), (0, rise)], 0.6, (0, fy - 0.25, top + 0.15), m["roof_cranberry"], col, axis="Y", bev=0.02))
    for sx in (-1, 1):
        parts.append(dt.box(f"ml_pedsnow{sx}", (1.85, 0.62, 0.07), (sx * 0.78, fy - 0.25, top + 0.15 + rise / 2 + 0.04), m["snow"], col,
                            rot=(0, sx * math.degrees(math.atan2(rise, 1.6)), 0), bev=0.02, seg=2, smooth=True))
    wr = []
    for k in range(14):
        a = k / 14 * math.tau
        wr.append(dt.blob(f"ml_wreath{k}", (0.09, 0.05, 0.09), (math.cos(a) * 0.3, fy - 0.58, top + 0.55 + math.sin(a) * 0.3), m["wreath"], col, subdiv=1))
    parts += wr
    parts.append(dt.blob("ml_bow", (0.11, 0.04, 0.07), (0, fy - 0.62, top + 0.24), m["fabric_red"], col, subdiv=1))
    star = dt.material("glass_mall_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=4.0)
    pts = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.32 if i % 2 == 0 else 0.13), math.sin(math.pi / 2 + i * math.pi / 5) * (0.32 if i % 2 == 0 else 0.13)) for i in range(10)]
    parts.append(dt.prism("ml_star", pts, 0.08, (0, fy - 0.25, top + 0.15 + rise + 0.28), star, col, axis="Y", bev=0.0))
    # entrance canopy on two slim posts
    parts.append(dt.box("ml_canopy", (3.0, 1.3, 0.12), (0, fy - 1.05, 2.25), m["roof_cranberry"], col, bev=0.02))
    parts.append(dt.box("ml_canopysnow", (2.85, 1.15, 0.07), (0, fy - 1.05, 2.34), m["snow"], col, bev=0.03, seg=2, smooth=True))
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"ml_canopypost{sx}", 0.05, 2.1, (sx * 1.35, fy - 1.6, 1.2), m["brass"], col, sides=8))
    parts += _bulbs("ml_canbulb", -1.45, 1.45, fy - 1.72, 2.18, 0.25, col, m)
    # parapet garland along the whole front
    parts += _bulbs("ml_garland", -W / 2 + 0.2, -1.8, fy - 0.08, top + 0.22, 0.34, col, m)
    parts += _bulbs("ml_garlandr", 1.8, W / 2 - 0.2, fy - 0.08, top + 0.22, 0.34, col, m)
    # two small decorated trees in planters by the doors
    for sx in (-1, 1):
        x = sx * 1.9
        parts.append(dt.box(f"ml_planter{sx}", (0.5, 0.5, 0.35), (x, fy - 0.7, 0.33), band, col, bev=0.03))
        parts.append(dt.cylinder(f"ml_ptree{sx}", 0.32, 1.0, (x, fy - 0.7, 1.0), m["pine_dark"], col, sides=8, radius_top=0.02))
        for k in range(5):
            a = k * 1.3
            parts.append(dt.octa(f"ml_ptb{sx}{k}", 0.04, (x + math.cos(a) * 0.2, fy - 0.7 + math.sin(a) * 0.2, 0.75 + k * 0.12), m[["bulb_red", "bulb_amber", "bulb_green"][k % 3]], col))
    # rooftop plant with snow caps
    for k, (x, y) in enumerate(((-3.6, 1.2), (3.2, 1.0), (4.4, -0.6))):
        parts.append(dt.box(f"ml_ac{k}", (0.8, 0.6, 0.4), (x, y, top + 0.55), dt.material("metal_mall_ac", "#9097A3", rough=0.6, metallic=0.3), col, bev=0.03))
        parts.append(dt.box(f"ml_acsnow{k}", (0.74, 0.54, 0.06), (x, y, top + 0.78), m["snow"], col, bev=0.02, seg=2, smooth=True))
    sockets.append(dt.empty("socket_light_entrance", (0, fy - 1.3, 1.9), col))
    lights.append(((0, fy - 1.5, 1.9), 60, 0.4))
    return parts, sockets, lights, {"footprint": [11, 6], "tri_budget": [800, 16000], "ground_radius": 7.5}


# ------------------------------------------------------------------------------------------------ tropical
def _palm(prefix, col, height, bend, seed):
    trunk = dt.material("wood_palm_trunk", "#8A6A4A", rough=0.9)
    ring = dt.material("wood_palm_ring", "#6E5238", rough=0.9)
    leaf = dt.material("leaf_palm", "#3F8E52", rough=0.8)
    leaf2 = dt.material("leaf_palm_dark", "#2F7044", rough=0.8)
    nut = dt.material("wood_coconut", "#5A3E28", rough=0.8)
    parts = []
    segs = 8
    pts = []
    for k in range(segs + 1):
        t = k / segs
        pts.append((bend * t * t, 0.0, height * t))
    for k in range(segs):
        (x0, _, z0), (x1, _, z1) = pts[k], pts[k + 1]
        L = math.hypot(x1 - x0, z1 - z0)
        tilt = math.degrees(math.atan2(x1 - x0, z1 - z0))
        r0 = 0.15 - 0.06 * k / segs
        parts.append(dt.cylinder(f"{prefix}_trunk{k}", r0, L * 1.04, ((x0 + x1) / 2, 0, (z0 + z1) / 2), trunk, col, sides=8, rot=(0, tilt, 0), radius_top=r0 * 0.86))
        parts.append(dt.cylinder(f"{prefix}_ring{k}", r0 * 1.08, 0.05, (x1, 0, z1 - 0.02), ring, col, sides=8, rot=(0, tilt, 0)))
    cx, _, cz = pts[-1]
    n = 9
    for k in range(n):
        # an open crown: long fronds that arch out nearly level and droop at the tips, plus young upright ones
        yaw = k / n * 360 + seed * 17
        young = k % 4 == 0
        droop = -35 if young else 8 + (k % 3) * 9
        a = math.radians(yaw)
        reach = 0.75 if young else 1.25
        d = math.radians(droop)
        size = (0.8, 0.2, 0.03) if young else (1.3, 0.28, 0.035)
        parts.append(dt.blob(f"{prefix}_frond{k}", size,
                             (cx + math.cos(a) * reach * math.cos(d), math.sin(a) * reach * math.cos(d), cz - reach * math.sin(d) + 0.1),
                             leaf if k % 2 == 0 else leaf2, col, subdiv=2, rot=(0, droop, yaw)))
        if not young:
            # the drooping tip
            tip = 2.3
            parts.append(dt.blob(f"{prefix}_frondtip{k}", (0.55, 0.2, 0.03),
                                 (cx + math.cos(a) * tip * math.cos(d) * 0.98, math.sin(a) * tip * math.cos(d) * 0.98, cz - tip * math.sin(d) - 0.22),
                                 leaf2 if k % 2 == 0 else leaf, col, subdiv=1, rot=(0, droop + 30, yaw)))
    for k in range(3):
        a = k / 3 * math.tau + 0.4
        parts.append(dt.blob(f"{prefix}_nut{k}", (0.09, 0.09, 0.1), (cx + math.cos(a) * 0.14, math.sin(a) * 0.14, cz - 0.12), nut, col, subdiv=1))
    return parts


def palm_a(col):
    return _palm("pa", col, 3.3, 0.7, 1), [], [], {"footprint": [2, 2], "tri_budget": [200, 3000], "ground_radius": 2.2}


def palm_b(col):
    return _palm("pb", col, 4.1, -1.1, 3), [], [], {"footprint": [2, 2], "tri_budget": [200, 3000], "ground_radius": 2.4}


def beachhut(col):
    m = mats()
    parts, sockets, lights = [], [], []
    bamboo = dt.material("wood_bamboo", "#C9A86A", rough=0.8)
    deck = dt.material("wood_deck_warm", "#A07A52", rough=0.9)
    thatch = dt.material("fabric_thatch", "#CFA65E", rough=0.95)
    thatch_dark = dt.material("fabric_thatch_dark", "#A8823F", rough=0.95)
    flame = dt.material("flame_tiki", "#FFB24A", emission_hex="#FF9A3A", emission_strength=6.0)
    parts.append(dt.box("bh_deck", (2.8, 2.2, 0.16), (0, 0, 0.08), deck, col, bev=0.02))
    for k in range(7):
        parts.append(dt.box(f"bh_plank{k}", (2.82, 0.02, 0.01), (0, -1.05 + k * 0.35, 0.165), dt.material("wood_deck_gap", "#7A5A3A"), col, bev=0.0))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.cylinder(f"bh_post{sx}{sy}", 0.07, 2.1, (sx * 1.2, sy * 0.9, 1.2), bamboo, col, sides=8))
    parts.append(dt.cylinder("bh_roof", 2.15, 1.1, (0, 0, 2.75), thatch, col, sides=4, rot=(0, 0, 45), radius_top=0.05))
    parts.append(dt.cylinder("bh_fringe", 2.2, 0.22, (0, 0, 2.18), thatch_dark, col, sides=4, rot=(0, 0, 45), radius_top=2.05))
    parts.append(dt.box("bh_counter", (2.2, 0.45, 0.95), (0, -0.62, 0.64), bamboo, col, bev=0.03))
    parts.append(dt.box("bh_countertop", (2.35, 0.6, 0.07), (0, -0.66, 1.14), deck, col, bev=0.02))
    for k in range(6):
        parts.append(dt.box(f"bh_slat{k}", (0.04, 0.02, 0.9), (-1.0 + k * 0.4, -0.86, 0.64), dt.material("wood_bamboo_dark", "#9C7E48"), col, bev=0.0))
    for k, x in enumerate((-0.7, 0.0, 0.7)):
        parts.append(dt.cylinder(f"bh_stool{k}", 0.04, 0.6, (x, -1.25, 0.46), bamboo, col, sides=6))
        parts.append(dt.cylinder(f"bh_seat{k}", 0.17, 0.06, (x, -1.25, 0.78), deck, col, sides=10))
    drinks = ["bulb_red", "bulb_amber", "bulb_green"]
    for k in range(3):
        parts.append(dt.blob(f"bh_coco{k}", (0.07, 0.07, 0.07), (-0.6 + k * 0.55, -0.68, 1.22), dt.material("wood_coconut", "#5A3E28"), col, subdiv=1))
        parts.append(dt.cylinder(f"bh_straw{k}", 0.01, 0.12, (-0.58 + k * 0.55, -0.68, 1.33), m[drinks[k]], col, sides=4))
    for sx in (-1, 1):
        x = sx * 1.75
        parts.append(dt.cylinder(f"bh_torch{sx}", 0.04, 1.5, (x, -1.35, 0.75), bamboo, col, sides=6))
        parts.append(dt.cylinder(f"bh_cup{sx}", 0.08, 0.15, (x, -1.35, 1.55), dt.material("metal_black", "#24262C"), col, sides=8, radius_top=0.1))
        parts.append(dt.blob(f"bh_flame{sx}", (0.07, 0.07, 0.15), (x, -1.35, 1.75), flame, col, subdiv=1))
        sockets.append(dt.empty(f"socket_light_torch{sx}", (x, -1.35, 1.8), col))
    for k in range(10):
        t = k / 9
        parts.append(dt.octa(f"bh_light{k}", 0.04, (-1.35 + 2.7 * t, -1.0, 2.05 - math.sin(t * math.pi) * 0.12), m[["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"][k % 4]], col))
    surf = dt.material("fabric_surfboard", "#E8705A", rough=0.5)
    parts.append(dt.blob("bh_surf", (0.2, 0.05, 0.85), (1.5, 0.55, 0.95), surf, col, subdiv=2, rot=(0, -12, 20)))
    lights.append(((0, -1.4, 1.6), 30, 0.3))
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [300, 6000], "ground_radius": 2.6}


def parasol(col):
    m = mats()
    canvas = dt.material("fabric_parasol", "#E8705A", rough=0.85)
    white = dt.material("fabric_parasol_white", "#F4EEE2", rough=0.85)
    teal = dt.material("fabric_lounger", "#3E9A9A", rough=0.85)
    frame = dt.material("wood_lounger", "#E9DFC9", rough=0.8)
    parts = [dt.cylinder("ps_pole", 0.03, 2.0, (0, 0, 1.0), frame, col, sides=6),
             dt.cylinder("ps_canopy", 1.15, 0.38, (0, 0, 1.95), canvas, col, sides=8, radius_top=0.05),
             dt.cylinder("ps_top", 0.5, 0.18, (0, 0, 2.06), white, col, sides=8, radius_top=0.04),
             dt.cylinder("ps_rim", 1.17, 0.06, (0, 0, 1.74), white, col, sides=8)]
    for k, x in enumerate((-0.75, 0.75)):
        parts.append(dt.box(f"ps_bed{k}", (0.55, 1.5, 0.07), (x, 0.15, 0.3), frame, col, bev=0.02))
        parts.append(dt.box(f"ps_pad{k}", (0.5, 1.0, 0.05), (x, 0.4, 0.36), teal, col, bev=0.02))
        parts.append(dt.box(f"ps_back{k}", (0.5, 0.55, 0.06), (x, -0.33, 0.5), teal, col, rot=(-35, 0, 0), bev=0.02))
        for sy in (-0.55, 0.8):
            parts.append(dt.box(f"ps_leg{k}{sy}", (0.5, 0.05, 0.26), (x, sy, 0.13), frame, col, bev=0.0))
    parts.append(dt.box("ps_towel", (0.45, 0.8, 0.02), (0, 1.25, 0.02), dt.material("fabric_towel", "#F2C25A"), col, rot=(0, 0, 18), bev=0.0))
    return parts, [], [], {"footprint": [3, 2], "tri_budget": [80, 2000], "ground_radius": 1.9}


# ------------------------------------------------------------------------------------------------ wildlife
def deer(col):
    fur = dt.material("fabric_fur_deer", "#9A6B45", rough=0.9)
    belly = dt.material("fabric_fur_cream", "#E8D8BC", rough=0.9)
    dark = dt.material("fabric_fur_dark", "#3A2A22", rough=0.9)
    antler = dt.material("wood_antler", "#D9C49A", rough=0.8)
    parts = [dt.blob("dr_body", (0.2, 0.42, 0.2), (0, 0.05, 0.78), fur, col, subdiv=2),
             dt.blob("dr_belly", (0.16, 0.34, 0.1), (0, 0.05, 0.66), belly, col, subdiv=1),
             dt.cylinder("dr_neck", 0.085, 0.46, (0, -0.4, 1.02), fur, col, sides=8, rot=(35, 0, 0), radius_top=0.065),
             dt.blob("dr_head", (0.1, 0.17, 0.1), (0, -0.55, 1.22), fur, col, subdiv=2, rot=(-20, 0, 0)),
             dt.blob("dr_nose", (0.05, 0.05, 0.045), (0, -0.71, 1.18), dark, col, subdiv=1),
             dt.blob("dr_tail", (0.06, 0.05, 0.07), (0, 0.47, 0.88), belly, col, subdiv=1)]
    for sx in (-1, 1):
        parts.append(dt.blob(f"dr_ear{sx}", (0.03, 0.07, 0.03), (sx * 0.1, -0.48, 1.33), fur, col, subdiv=1, rot=(0, sx * 40, 0)))
        parts.append(dt.blob(f"dr_eye{sx}", (0.018, 0.018, 0.018), (sx * 0.07, -0.63, 1.26), dark, col, subdiv=1))
        # antlers: a main beam with two tines
        parts.append(dt.cylinder(f"dr_beam{sx}", 0.018, 0.32, (sx * 0.1, -0.5, 1.46), antler, col, sides=5, rot=(-15, sx * 25, 0)))
        parts.append(dt.cylinder(f"dr_tine{sx}a", 0.014, 0.14, (sx * 0.15, -0.58, 1.5), antler, col, sides=5, rot=(40, sx * 15, 0)))
        parts.append(dt.cylinder(f"dr_tine{sx}b", 0.014, 0.12, (sx * 0.19, -0.5, 1.6), antler, col, sides=5, rot=(25, sx * 40, 0)))
        for sy in (-0.28, 0.32):
            parts.append(dt.cylinder(f"dr_leg{sx}{sy}", 0.035, 0.62, (sx * 0.11, sy, 0.33), fur, col, sides=6, radius_top=0.045))
            parts.append(dt.cylinder(f"dr_hoof{sx}{sy}", 0.036, 0.05, (sx * 0.11, sy, 0.025), dark, col, sides=6))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [100, 2000], "ground_radius": 1.0}


def fox(col):
    fur = dt.material("fabric_fur_fox", "#D9773A", rough=0.9)
    white = dt.material("fabric_fur_white", "#F2EDE4", rough=0.9)
    dark = dt.material("fabric_fur_dark", "#3A2A22", rough=0.9)
    parts = [dt.blob("fx_body", (0.12, 0.27, 0.12), (0, 0.02, 0.34), fur, col, subdiv=2),
             dt.blob("fx_chest", (0.08, 0.08, 0.08), (0, -0.2, 0.32), white, col, subdiv=1),
             dt.blob("fx_head", (0.1, 0.11, 0.09), (0, -0.33, 0.47), fur, col, subdiv=2),
             dt.cylinder("fx_snout", 0.045, 0.14, (0, -0.45, 0.44), white, col, sides=6, rot=(90, 0, 0), radius_top=0.015),
             dt.blob("fx_nose", (0.02, 0.02, 0.02), (0, -0.52, 0.44), dark, col, subdiv=1),
             dt.blob("fx_tail", (0.08, 0.24, 0.08), (0, 0.4, 0.36), fur, col, subdiv=2, rot=(20, 0, 0)),
             dt.blob("fx_tailtip", (0.06, 0.08, 0.06), (0, 0.6, 0.44), white, col, subdiv=1, rot=(20, 0, 0))]
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"fx_ear{sx}", 0.04, 0.1, (sx * 0.06, -0.31, 0.58), fur, col, sides=4, radius_top=0.0))
        parts.append(dt.blob(f"fx_eye{sx}", (0.012, 0.012, 0.012), (sx * 0.05, -0.41, 0.5), dark, col, subdiv=1))
        for sy in (-0.15, 0.18):
            parts.append(dt.cylinder(f"fx_leg{sx}{sy}", 0.025, 0.24, (sx * 0.07, sy, 0.12), dark, col, sides=6))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 1500], "ground_radius": 0.7}


def rabbit(col):
    fur = dt.material("fabric_fur_rabbit", "#C9BFB4", rough=0.9)
    white = dt.material("fabric_fur_white", "#F2EDE4", rough=0.9)
    dark = dt.material("fabric_fur_dark", "#3A2A22", rough=0.9)
    pink = dt.material("fabric_fur_pink", "#E0A2A0", rough=0.9)
    parts = [dt.blob("rb_body", (0.1, 0.14, 0.1), (0, 0.03, 0.12), fur, col, subdiv=2),
             dt.blob("rb_head", (0.07, 0.07, 0.065), (0, -0.12, 0.2), fur, col, subdiv=2),
             dt.blob("rb_tail", (0.04, 0.04, 0.04), (0, 0.17, 0.14), white, col, subdiv=1),
             dt.blob("rb_nose", (0.012, 0.012, 0.012), (0, -0.19, 0.2), pink, col, subdiv=1)]
    for sx in (-1, 1):
        parts.append(dt.blob(f"rb_ear{sx}", (0.022, 0.03, 0.09), (sx * 0.03, -0.1, 0.33), fur, col, subdiv=1, rot=(10, sx * 12, 0)))
        parts.append(dt.blob(f"rb_eye{sx}", (0.01, 0.01, 0.01), (sx * 0.04, -0.17, 0.22), dark, col, subdiv=1))
        parts.append(dt.blob(f"rb_foot{sx}", (0.03, 0.07, 0.025), (sx * 0.06, 0.05, 0.025), fur, col, subdiv=1))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 1000], "ground_radius": 0.5}


FAMILIES = {
    "mall": {"a": ("Snowfall Galleria mall", mall)},
    "palm": {"a": ("Coconut palm", palm_a), "b": ("Tall leaning palm", palm_b)},
    "beachhut": {"a": ("Tiki beach bar", beachhut)},
    "parasol": {"a": ("Beach parasol with loungers", parasol)},
    "deer": {"a": ("Reserve deer", deer)},
    "fox": {"a": ("Reserve fox", fox)},
    "rabbit": {"a": ("Reserve rabbit", rabbit)},
}
