"""DT-17 — playground (owner request: "add swings people can play on"). A wooden A-frame with two swings.

swingframe_a: static frame (two A-legs, top bar with snow). swingseat_a: one seat + two ropes, on the pelvis bone
(rig_pelvis_*) so the shader swings it about the bar (RIG.SWING, pivot 2.0) in sync with its rider.
Seat origin sits on the ground right under its hanging point; seats hang at x = ±0.65 from the frame origin.
"""
from __future__ import annotations

import math

from mathutils import Vector

import dt_common as dt
from village import _tapered, mats

BAR_Z = 2.0
SEAT_Z = 0.45
SEAT_X = 0.65


def swingframe(col):
    m = mats()
    wood = dt.material("wood_swing_post", "#7A5238", rough=0.85)
    paint = dt.material("wood_swing_red", "#B8423A", rough=0.6)
    parts = [dt.cylinder("sf_bar", 0.06, 2.2, (0, 0, BAR_Z), paint, col, sides=10, rot=(0, 90, 0), smooth=True)]
    for sx in (-1, 1):
        top = Vector((sx * 1.08, 0, BAR_Z))
        for sy in (-1, 1):
            foot = Vector((sx * 1.25, sy * 0.62, 0.0))
            parts.append(_tapered(f"sf_leg{sx}{sy}", 0.055, 0.05, foot, top, wood, col, sides=8))
        parts.append(dt.box(f"sf_brace{sx}", (0.06, 0.9, 0.06), (sx * 1.2, 0, 0.75), wood, col, bev=0.0))
        parts.append(dt.blob(f"sf_cap{sx}", (0.08, 0.08, 0.08), (sx * 1.1, 0, BAR_Z), paint, col, subdiv=2))
        parts.append(dt.mound(f"sf_drift{sx}", (0.35, 0.75, 0.08), (sx * 1.25, 0, 0), m["snow"], col, segments=10))
    parts.append(dt.snow_slab("sf_barsnow", 2.1, 0.13, 0.06, (0, 0, BAR_Z + 0.07), (0, 0, 0), m["snow"], col))
    for i, sx in enumerate((-SEAT_X, SEAT_X)):
        parts.append(dt.cylinder(f"sf_hook{i}", 0.03, 0.06, (sx, 0, BAR_Z - 0.06), m["black"], col, sides=6))
    parts.append(dt.mound("sf_trodden", (1.2, 0.6, 0.02), (0, 0, 0), dt.material("snow_trodden", "#C9D6E4"), col, segments=12))
    return parts, [], [], {"footprint": [3, 2], "tri_budget": [80, 1200], "ground_radius": 1.6}


def swingseat(col):
    rope = dt.material("rig_pelvis_rope", "#D9C29A", rough=0.9)
    seat = dt.material("rig_pelvis_seat", "#8A5A3C", rough=0.8)
    snow = dt.material("rig_pelvis_snow", "#DCE7F1", rough=1.0)
    parts = [dt.box("ss_seat", (0.5, 0.22, 0.045), (0, 0, SEAT_Z), seat, col, bev=0.015)]
    for sx in (-0.21, 0.21):
        parts.append(dt.cylinder(f"ss_rope{sx}", 0.012, BAR_Z - SEAT_Z, (sx, 0, (BAR_Z + SEAT_Z) / 2), rope, col, sides=5))
    parts.append(dt.box("ss_snow", (0.16, 0.12, 0.02), (0.13, 0.02, SEAT_Z + 0.03), snow, col, bev=0.0, smooth=True))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [20, 300], "ground_radius": 0.4}


def pigeon(col):
    """Built at the villager rig scale (instance scale ≈ 0.3): legs on the hip/knee bones, head pecks about the
    neck, wings on the arm bones flap when flying (RIG.PECK with tint alpha = flight)."""
    grey = dt.material("rig_body_pigeon", "#8E95AA", rough=0.85)
    dark = dt.material("rig_body_pigeon_dark", "#5E6478", rough=0.85)
    neck = dt.material("rig_head_pigeon_neck", "#5F7E70", rough=0.4, metallic=0.2)
    neck2 = dt.material("rig_head_pigeon_neck2", "#7A5E8C", rough=0.4, metallic=0.2)
    head = dt.material("rig_head_pigeon", "#9AA1B6", rough=0.85)
    beak = dt.material("rig_head_pigeon_beak", "#3A3438", rough=0.5)
    cere = dt.material("rig_head_pigeon_cere", "#E8E4DC", rough=0.8)
    eye = dt.material("rig_head_pigeon_eye", "#E07A2E", rough=0.3)
    leg = {"l": dt.material("rig_legl_pigeon", "#D9756E", rough=0.7), "r": dt.material("rig_legr_pigeon", "#D9756E", rough=0.7)}
    wing = {"l": dt.material("rig_arml_pigeon", "#7E859A", rough=0.85), "r": dt.material("rig_armr_pigeon", "#7E859A", rough=0.85)}
    bar = {"l": dt.material("rig_arml_pigeon_bar", "#2E3038", rough=0.85), "r": dt.material("rig_armr_pigeon_bar", "#2E3038", rough=0.85)}
    parts = [
        dt.blob("pg_body", (0.24, 0.42, 0.24), (0, 0.04, 0.6), grey, col, subdiv=2),
        dt.blob("pg_breast", (0.2, 0.18, 0.2), (0, -0.2, 0.66), neck2, col, subdiv=2),
        dt.box("pg_tail", (0.2, 0.36, 0.05), (0, 0.48, 0.62), dark, col, rot=(-12, 0, 0), bev=0.02),
        dt.box("pg_tailbar", (0.205, 0.06, 0.055), (0, 0.6, 0.6), dt.material("rig_body_pigeon_band", "#2E3038"), col, rot=(-12, 0, 0), bev=0.0),
        dt.blob("pg_neck", (0.13, 0.13, 0.16), (0, -0.28, 0.84), neck, col, subdiv=2),
        dt.blob("pg_head", (0.12, 0.13, 0.12), (0, -0.36, 1.0), head, col, subdiv=2),
        dt.cylinder("pg_beak", 0.03, 0.12, (0, -0.52, 0.98), beak, col, sides=6, radius_top=0.008, rot=(90, 0, 0)),
        dt.blob("pg_cere", (0.03, 0.03, 0.02), (0, -0.47, 1.0), cere, col, subdiv=1),
    ]
    for sx, s_ in ((1, "l"), (-1, "r")):
        parts.append(dt.blob(f"pg_eye{s_}", (0.02, 0.02, 0.02), (sx * 0.085, -0.42, 1.03), eye, col, subdiv=1))
        # folded wing hinged at the shoulder bone (0.205, 0.76)
        parts.append(dt.blob(f"pg_wing{s_}", (0.07, 0.36, 0.17), (sx * 0.2, 0.06, 0.66), wing[s_], col, subdiv=2))
        parts.append(dt.box(f"pg_bar{s_}a", (0.03, 0.05, 0.14), (sx * 0.265, 0.12, 0.64), bar[s_], col, bev=0.0))
        parts.append(dt.box(f"pg_bar{s_}b", (0.03, 0.05, 0.14), (sx * 0.265, 0.24, 0.63), bar[s_], col, bev=0.0))
        parts.append(_tapered(f"pg_leg{s_}", 0.03, 0.022, (sx * 0.1, 0.0, 0.42), (sx * 0.1, -0.02, 0.06), leg[s_], col, sides=5))
        for k, a in enumerate((-30, 0, 30)):
            d = Vector((math.sin(math.radians(a)) * 0.11, -math.cos(math.radians(a)) * 0.11, 0))
            base = Vector((sx * 0.1, -0.02, 0.03))
            parts.append(_tapered(f"pg_toe{s_}{k}", 0.018, 0.01, base, base + d, leg[s_], col, sides=4))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 1200], "ground_radius": 0.4}


def _bicycle(paint_hex):
    """Chibi town bicycle (≈0.95 long at villager scale): saddle 0.53, rear rack with a cushion for a passenger
    riding side-saddle, front basket, gold bell, lamp. Wheels radius 0.21 centred at y = ±0.34."""
    def fn(col):
        m = mats()
        paint = dt.material(f"metal_bike_paint_{paint_hex[1:]}", paint_hex, rough=0.35, metallic=0.3)
        chrome = dt.material("metal_chrome", "#C9CFDA", rough=0.25, metallic=0.9)
        tyre = m["tyre"]
        leather = dt.material("fabric_saddle", "#5A3A2A", rough=0.6)
        wicker = dt.material("wood_wicker", "#B8894E", rough=0.9)
        cushion = dt.material("fabric_cushion_plaid", "#A54B46", rough=0.9)
        parts = []
        R = 0.21
        for wy in (-0.34, 0.34):
            ring = [Vector((0, wy + math.sin(a) * R, R + math.cos(a) * R)) for a in [k / 16 * math.tau for k in range(17)]]
            for k in range(16):
                parts.append(_tapered(f"bk_tyre{wy}_{k}", 0.026, 0.026, ring[k], ring[k + 1], tyre, col, sides=6))
            rim = [Vector((0, wy + math.sin(a) * (R - 0.03), R + math.cos(a) * (R - 0.03))) for a in [k / 12 * math.tau for k in range(13)]]
            for k in range(12):
                parts.append(_tapered(f"bk_rim{wy}_{k}", 0.009, 0.009, rim[k], rim[k + 1], chrome, col, sides=4))
            for k in range(4):
                a = k / 4 * math.pi
                d = Vector((0, math.sin(a) * (R - 0.03), math.cos(a) * (R - 0.03)))
                c = Vector((0, wy, R))
                parts.append(_tapered(f"bk_spoke{wy}_{k}", 0.004, 0.004, c - d, c + d, chrome, col, sides=3))
            parts.append(dt.cylinder(f"bk_hub{wy}", 0.03, 0.06, (0, wy, R), chrome, col, sides=8, rot=(0, 90, 0)))
        bb = Vector((0, 0.0, 0.26))
        seat = Vector((0, 0.08, 0.5))
        head_top = Vector((0, -0.25, 0.55))
        head_bot = Vector((0, -0.27, 0.45))
        rear = Vector((0, 0.34, R))
        front = Vector((0, -0.34, R))
        for name, a, b, r in (("seat", bb, seat, 0.022), ("top", seat + Vector((0, -0.02, -0.02)), head_top, 0.02), ("down", bb, head_bot, 0.024),
                              ("chainstay", bb, rear, 0.016), ("seatstay", seat + Vector((0, 0, -0.04)), rear, 0.014),
                              ("fork", head_bot, front, 0.017), ("head", head_bot, head_top, 0.024)):
            parts.append(_tapered(f"bk_{name}", r, r, a, b, paint, col, sides=8))
        # crank and pedals
        parts.append(dt.cylinder("bk_chainring", 0.06, 0.012, (0.03, 0.0, 0.26), chrome, col, sides=12, rot=(0, 90, 0)))
        for sx, dz in ((1, 0.07), (-1, -0.07)):
            parts.append(_tapered(f"bk_crank{sx}", 0.01, 0.01, (sx * 0.05, 0.0, 0.26), (sx * 0.05, 0.0, 0.26 + dz), chrome, col, sides=4))
            parts.append(dt.box(f"bk_pedal{sx}", (0.07, 0.04, 0.015), (sx * 0.08, 0.0, 0.26 + dz), m["black"], col, bev=0.0))
        # handlebar, grips, bell, lamp
        stem_top = Vector((0, -0.25, 0.62))
        parts.append(_tapered("bk_stem", 0.016, 0.016, head_top, stem_top, chrome, col, sides=6))
        bar = [Vector((-0.18, -0.21, 0.63)), Vector((-0.08, -0.25, 0.62)), Vector((0.08, -0.25, 0.62)), Vector((0.18, -0.21, 0.63))]
        for k in range(3):
            parts.append(_tapered(f"bk_bar{k}", 0.012, 0.012, bar[k], bar[k + 1], chrome, col, sides=6))
        for sx in (-1, 1):
            parts.append(dt.cylinder(f"bk_grip{sx}", 0.018, 0.07, (sx * 0.2, -0.205, 0.63), dt.material("fabric_grip", "#3A2C28"), col, sides=6, rot=(0, 90, 0)))
        parts.append(dt.blob("bk_bell", (0.025, 0.025, 0.018), (0.1, -0.25, 0.645), m["gold"], col, subdiv=2))
        parts.append(dt.box("bk_lamp", (0.05, 0.04, 0.05), (0, -0.3, 0.52), m["headlight"], col, bev=0.0))
        # saddle
        parts.append(dt.blob("bk_saddle", (0.05, 0.1, 0.022), (0, 0.08, 0.52), leather, col, subdiv=2))
        # rear rack with a cushion (passenger sits side-saddle) and struts to the axle
        parts.append(dt.box("bk_rack", (0.15, 0.26, 0.015), (0, 0.3, 0.43), chrome, col, bev=0.0))
        parts.append(dt.box("bk_cushion", (0.16, 0.24, 0.035), (0, 0.3, 0.455), cushion, col, bev=0.012, seg=2, smooth=True))
        for sx in (-1, 1):
            parts.append(_tapered(f"bk_rackstrut{sx}", 0.008, 0.008, (sx * 0.06, 0.4, 0.43), (sx * 0.03, 0.34, R), chrome, col, sides=4))
        # front basket with a little present
        parts.append(dt.box("bk_basket", (0.2, 0.14, 0.12), (0, -0.39, 0.5), wicker, col, bev=0.015))
        parts.append(dt.box("bk_gift", (0.09, 0.08, 0.08), (0.03, -0.39, 0.58), m["fabric_red"], col, rot=(0, 0, 15), bev=0.0))
        parts.append(dt.box("bk_ribbon", (0.1, 0.02, 0.085), (0.03, -0.39, 0.585), m["gold"], col, rot=(0, 0, 15), bev=0.0))
        # mudguards
        for wy in (-0.34, 0.34):
            arc = [Vector((0, wy + math.sin(a) * (R + 0.04), R + math.cos(a) * (R + 0.04))) for a in [math.radians(d) for d in range(-60, 61, 20)]]
            for k in range(len(arc) - 1):
                parts.append(_tapered(f"bk_guard{wy}_{k}", 0.02, 0.02, arc[k], arc[k + 1], paint, col, sides=4))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [100, 2400], "ground_radius": 0.7}

    return fn


def choirstand(col):
    """Carol stage for the town square (owner: replace the brazier with a carol-singing choir vignette): a curved
    painted shell with a fir garland and festive bulbs, a gold star, four music stands for the singers (who stand at
    x = -0.93, -0.31, 0.31, 0.93, y = -0.75, facing -Y = game +Z) and two lantern posts. Front is -Y."""
    m = mats()
    sm = dt.std_materials()
    shell = dt.material("wood_choir_shell", "#7E2F2B", rough=0.7)
    trim = dt.material("wood_choir_trim", "#E2B45A", rough=0.35, metallic=0.5)
    fir = dt.material("pine_garland", "#2F5E4A", rough=0.9)
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    sheet = dt.material("paper_sheet", "#F3EEDC", rough=0.9)
    parts, sockets, lights = [], [], []
    R, H = 1.9, 2.3
    # low platform the shell stands on, and the curved shell of vertical boards (an arc behind the singers)
    parts.append(dt.box("cs_plinth", (3.9, 1.1, 0.1), (0, 0.45, 0.05), m["wood_dark"], col, bev=0.02))
    n = 13
    for i in range(n):
        a = math.radians(-62 + 124 * i / (n - 1))
        # the shell wraps round the singers: centre at the back, wings forward
        x, y = math.sin(a) * R, math.cos(a) * R - R + 1.0
        h = H * (0.78 + 0.22 * math.cos(a * 1.4))
        b = dt.box(f"cs_board{i}", (0.33, 0.07, h), (x, y, h / 2 + 0.1), shell, col, bev=0.01)
        b.rotation_euler = (0, 0, -a)
        parts.append(b)
        t = dt.box(f"cs_cap{i}", (0.34, 0.1, 0.06), (x, y, h + 0.13), trim, col, bev=0.0)
        t.rotation_euler = (0, 0, -a)
        parts.append(t)
    # garland swags and bulbs along the shell top, a star over the centre
    cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
    for i in range(25):
        a = math.radians(-60 + 120 * i / 24)
        x, y = math.sin(a) * (R - 0.08), math.cos(a) * (R - 0.08) - R + 1.0
        z = H * (0.78 + 0.22 * math.cos(a * 1.4)) + 0.04 - 0.12 * abs(math.sin(i * math.pi / 4))
        parts.append(dt.blob(f"cs_gar{i}", (0.1, 0.08, 0.08), (x, y - 0.06, z), fir, col, subdiv=1))
        parts.append(dt.octa(f"cs_bulb{i}", 0.045, (x, y - 0.14, z - 0.05), sm[cycle[i % 4]], col))
    star = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.26 if i % 2 == 0 else 0.11), math.sin(math.pi / 2 + i * math.pi / 5) * (0.26 if i % 2 == 0 else 0.11)) for i in range(10)]
    st = dt.prism("cs_star", star, 0.06, (0, 0.95, H + 0.55), dt.material("glass_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=3.2), col, axis="Y", bev=0.0)
    parts.append(st)
    # four music stands in front of the singers, sheets tilted towards them
    for i, x in enumerate((-0.93, -0.31, 0.31, 0.93)):
        y = -1.25
        parts.append(dt.cylinder(f"cs_ms_pole{i}", 0.018, 0.95, (x, y, 0.5), iron, col, sides=6))
        for k in range(3):
            a = math.radians(90 + k * 120)
            foot = Vector((x + math.cos(a) * 0.2, y + math.sin(a) * 0.2, 0.0))
            parts.append(_tapered(f"cs_ms_leg{i}{k}", 0.012, 0.012, foot, Vector((x, y, 0.2)), iron, col, sides=4))
        desk = dt.box(f"cs_ms_desk{i}", (0.42, 0.03, 0.3), (x, y + 0.02, 1.02), iron, col, bev=0.0)
        desk.rotation_euler = (math.radians(-25), 0, 0)
        parts.append(desk)
        page = dt.box(f"cs_ms_sheet{i}", (0.36, 0.01, 0.26), (x, y + 0.04, 1.03), sheet, col, bev=0.0)
        page.rotation_euler = (math.radians(-25), 0, 0)
        parts.append(page)
    # lantern posts at both ends
    for sx in (-1, 1):
        x, y = sx * 2.05, -0.2
        parts.append(dt.cylinder(f"cs_lp{sx}", 0.04, 1.7, (x, y, 0.85), iron, col, sides=6))
        parts.append(dt.box(f"cs_lglass{sx}", (0.18, 0.18, 0.24), (x, y, 1.82), m["lamp"], col))
        parts.append(dt.prism(f"cs_lroof{sx}", [(-0.14, 0), (0.14, 0), (0, 0.12)], 0.3, (x, y, 1.94), iron, col, axis="Y", bev=0.0))
        sockets.append(dt.empty(f"socket_light_choir{sx}", (x, y, 1.82), col))
        lights.append(((x, y, 1.82), 20, 0.25))
    parts.append(dt.mound("cs_trodden", (2.2, 1.2, 0.02), (0, -0.7, 0), dt.material("snow_trodden", "#C9D6E4"), col, segments=12))
    return parts, sockets, lights, {"footprint": [4, 2], "tri_budget": [400, 5000], "ground_radius": 2.4}


def carousel(col):
    """Christmas-market carousel (owner: the main island needs more vignettes): a round platform with six horses on
    gold poles, a mirrored centre column, a red-and-cream striped canopy with a scalloped valance of bulbs and a star.
    Origin at the centre; the game turns the whole thing slowly."""
    m = mats()
    sm = dt.std_materials()
    gold = dt.material("metal_carousel_gold", "#E2B45A", rough=0.35, metallic=0.6)
    red = dt.material("wood_carousel_red", "#B8323A", rough=0.6)
    cream = dt.material("wood_carousel_cream", "#F1E6CF", rough=0.6)
    mirror = dt.material("glass_carousel_mirror", "#C9D6E4", rough=0.15, emission_hex="#FFE2A8", emission_strength=1.2)
    R = 2.3
    parts = [dt.cylinder("cr_base", R, 0.25, (0, 0, 0.125), m["wood_dark"], col, sides=18),
             dt.cylinder("cr_rim", R + 0.03, 0.06, (0, 0, 0.25), gold, col, sides=18),
             dt.cylinder("cr_step", R + 0.25, 0.1, (0, 0, 0.05), m["stone"], col, sides=18),
             dt.cylinder("cr_column", 0.42, 2.5, (0, 0, 1.5), mirror, col, sides=10),
             dt.cylinder("cr_colcap", 0.5, 0.12, (0, 0, 2.75), gold, col, sides=10),
             dt.cylinder("cr_roof", R + 0.35, 1.2, (0, 0, 3.4), red, col, sides=18, radius_top=0.12),
             dt.cylinder("cr_roofsnow", 0.85, 0.42, (0, 0, 3.82), m["snow"], col, sides=18, radius_top=0.1, smooth=True),
             dt.cylinder("cr_valance", R + 0.36, 0.32, (0, 0, 2.66), cream, col, sides=18)]
    # cream stripes on the canopy
    for k in range(18):
        a = math.radians(k * 20)
        rim = Vector((math.cos(a) * (R + 0.37), math.sin(a) * (R + 0.37), 2.8))
        apex = Vector((math.cos(a) * 0.14, math.sin(a) * 0.14, 3.98))
        parts.append(_tapered(f"cr_stripe{k}", 0.09 if k % 2 == 0 else 0.035, 0.02, rim, apex, cream if k % 2 == 0 else gold, col, sides=4))
    cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
    for k in range(30):
        a = 2 * math.pi * k / 30
        parts.append(dt.octa(f"cr_bulb{k}", 0.055, (math.cos(a) * (R + 0.4), math.sin(a) * (R + 0.4), 2.52), sm[cycle[k % 4]], col))
    for k in range(12):
        a = 2 * math.pi * k / 12
        parts.append(dt.octa(f"cr_topbulb{k}", 0.05, (math.cos(a) * 1.2, math.sin(a) * 1.2, 3.42), sm[cycle[(k + 1) % 4]], col))
    star = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.28 if i % 2 == 0 else 0.12), math.sin(math.pi / 2 + i * math.pi / 5) * (0.28 if i % 2 == 0 else 0.12)) for i in range(10)]
    parts.append(dt.prism("cr_star", star, 0.06, (0, 0, 4.25), dt.material("glass_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=3.2), col, axis="Y", bev=0.0))
    # six gold twisted poles (the horses are separate entities that ride up and down them)
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.26
        x, y = math.cos(a) * 1.55, math.sin(a) * 1.55
        parts.append(dt.cylinder(f"cr_pole{k}", 0.032, 2.45, (x, y, 1.47), gold, col, sides=6))
        for b in range(5):
            parts.append(dt.cylinder(f"cr_polering{k}_{b}", 0.045, 0.04, (x, y, 0.55 + b * 0.45), gold, col, sides=6))
    # painted panels round the column, a second little crown and lights on the column
    for k in range(10):
        a = 2 * math.pi * k / 10
        panel = dt.box(f"cr_panel{k}", (0.26, 0.03, 0.5), (math.cos(a) * 0.43, math.sin(a) * 0.43, 1.9), red if k % 2 else cream, col, bev=0.0)
        panel.rotation_euler = (0, 0, a + math.pi / 2)
        parts.append(panel)
        parts.append(dt.octa(f"cr_colbulb{k}", 0.04, (math.cos(a) * 0.47, math.sin(a) * 0.47, 2.25), sm[cycle[k % 4]], col))
    parts.append(dt.cylinder("cr_crown", 0.6, 0.3, (0, 0, 4.1), gold, col, sides=12, radius_top=0.35))
    for k in range(18):
        a = 2 * math.pi * (k + 0.5) / 18
        flap = dt.prism(f"cr_scallop{k}", [(-0.42, 0), (0.42, 0), (0, -0.2)], 0.03, (math.cos(a) * (R + 0.37), math.sin(a) * (R + 0.37), 2.5), red if k % 2 else cream, col, axis="Y", bev=0.0)
        flap.rotation_euler = (0, 0, a + math.pi / 2)
        parts.append(flap)
    coats = []
    for k in range(0):
        a = 2 * math.pi * k / 6 + 0.26
        x, y = math.cos(a) * 1.55, math.sin(a) * 1.55
        h = 0.95 + (0.18 if k % 2 else 0.0)
        parts.append(dt.cylinder(f"cr_pole{k}", 0.03, 2.4, (x, y, 1.45), gold, col, sides=6))
        coat = dt.material(f"wood_horse_{k}", coats[k], rough=0.6)
        body = dt.blob(f"cr_horse{k}", (0.13, 0.34, 0.14), (x, y, h), coat, col, subdiv=2)
        body.rotation_euler = (0, 0, a)
        parts.append(body)
        hx, hy = x + math.cos(a + math.pi / 2) * 0.3, y + math.sin(a + math.pi / 2) * 0.3
        parts.append(dt.blob(f"cr_head{k}", (0.08, 0.15, 0.1), (hx, hy, h + 0.22), coat, col, subdiv=2))
        parts.append(dt.blob(f"cr_saddle{k}", (0.14, 0.12, 0.04), (x, y, h + 0.13), red, col, subdiv=1))
        for s1 in (-1, 1):
            for s2 in (-1, 1):
                lx = x + math.cos(a + math.pi / 2) * 0.2 * s1 + math.cos(a) * 0.06 * s2
                ly = y + math.sin(a + math.pi / 2) * 0.2 * s1 + math.sin(a) * 0.06 * s2
                parts.append(dt.cylinder(f"cr_leg{k}{s1}{s2}", 0.025, 0.36, (lx, ly, h - 0.2), coat, col, sides=5))
    sockets = [dt.empty("socket_light_carousel", (0, 0, 2.2), col)]
    return parts, sockets, [((0, 0, 2.2), 40, 0.4)], {"footprint": [5, 5], "tri_budget": [400, 6000], "ground_radius": 2.8}


def cafetable(col):
    """Outdoor cocoa table for two: round top on a pedestal, two chairs facing each other (seats at x = ±0.62,
    height 0.45, facing the table), a candle lantern and two mugs."""
    m = mats()
    sm = dt.std_materials()
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    wood = dt.material("wood_cafe", "#8A5A3C", rough=0.7)
    parts = [dt.cylinder("ct_top", 0.42, 0.05, (0, 0, 0.72), wood, col, sides=14),
             dt.cylinder("ct_topsnow", 0.36, 0.03, (0, 0, 0.76), m["snow"], col, sides=14, smooth=True),
             dt.cylinder("ct_post", 0.04, 0.7, (0, 0, 0.36), iron, col, sides=6),
             dt.cylinder("ct_foot", 0.22, 0.04, (0, 0, 0.02), iron, col, sides=10),
             dt.box("ct_lantern", (0.09, 0.09, 0.14), (0.05, 0.12, 0.84), m["lamp"], col),
             dt.box("ct_lanterncap", (0.11, 0.11, 0.03), (0.05, 0.12, 0.925), iron, col)]
    for k, (x, y) in enumerate(((-0.14, -0.08), (0.16, -0.12))):
        parts.append(dt.cylinder(f"ct_mug{k}", 0.04, 0.08, (x, y, 0.79), sm["fabric_red"], col, sides=8))
    for sx in (-1, 1):
        x = sx * 0.62
        parts.append(dt.box(f"ct_seat{sx}", (0.36, 0.36, 0.05), (x, 0, 0.45), wood, col, bev=0.01))
        parts.append(dt.box(f"ct_back{sx}", (0.05, 0.36, 0.42), (x + sx * 0.17, 0, 0.68), wood, col, bev=0.01))
        for a in (-1, 1):
            for b in (-1, 1):
                parts.append(dt.cylinder(f"ct_cleg{sx}{a}{b}", 0.018, 0.45, (x + a * 0.14, b * 0.14, 0.22), iron, col, sides=5))
    return parts, [dt.empty("socket_light_cafe", (0.05, 0.12, 0.84), col)], [((0.05, 0.12, 0.84), 8, 0.15)], {"footprint": [2, 1], "tri_budget": [100, 1500], "ground_radius": 1.0}


def _rail(prefix, a, b, r, mat, col, sides=6):
    return _tapered(prefix, r, r, Vector(a), Vector(b), mat, col, sides=sides)


def slide(col):
    """Playground slide (owner: a slide instead of one swing): ladder at the back (+Y), platform 1.3 high with rails,
    a red chute down to the front (-Y = game +Z), snow on the platform. Ladder foot at y = +1.25, chute end y = -1.75."""
    m = mats()
    blue = dt.material("metal_slide_blue", "#3E6FA8", rough=0.45, metallic=0.3)
    red = dt.material("metal_slide_red", "#C8323C", rough=0.35, metallic=0.2)
    yellow = dt.material("wood_slide_yellow", "#E2B45A", rough=0.6)
    H = 1.3
    parts = []
    for sx in (-0.32, 0.32):
        parts.append(_rail(f"sl_post{sx}a", (sx, 0.55, 0), (sx, 0.55, H + 0.55), 0.04, blue, col))
        parts.append(_rail(f"sl_post{sx}b", (sx, -0.05, 0), (sx, -0.05, H + 0.55), 0.04, blue, col))
        parts.append(_rail(f"sl_ladder{sx}", (sx, 1.25, 0), (sx, 0.6, H), 0.03, blue, col))
        parts.append(_rail(f"sl_rail{sx}", (sx, 0.55, H + 0.5), (sx, -0.05, H + 0.5), 0.025, yellow, col))
        parts.append(_rail(f"sl_chuteside{sx}", (sx * 0.85, -0.1, H + 0.05), (sx * 0.85, -1.75, 0.28), 0.03, red, col))
    for k in range(5):
        t = (k + 0.5) / 5
        parts.append(_rail(f"sl_rung{k}", (-0.32, 1.25 - 0.65 * t, H * t), (0.32, 1.25 - 0.65 * t, H * t), 0.022, yellow, col))
    parts.append(dt.box("sl_deck", (0.74, 0.7, 0.06), (0, 0.25, H), yellow, col, bev=0.01))
    parts.append(dt.box("sl_decksnow", (0.66, 0.6, 0.04), (0, 0.25, H + 0.05), m["snow"], col, bev=0.015, seg=2, smooth=True))
    parts.append(dt.prism("sl_roof", [(-0.45, 0), (0.45, 0), (0, 0.32)], 0.74, (0, 0.25, H + 0.55), red, col, axis="Y", bev=0.0))
    chute = dt.box("sl_chute", (0.5, 1.95, 0.05), (0, -0.92, (H + 0.28) / 2 + 0.02), red, col, bev=0.01)
    chute.rotation_euler = (math.atan2(H - 0.28, 1.65), 0, 0)
    parts.append(chute)
    parts.append(dt.box("sl_lip", (0.5, 0.3, 0.05), (0, -1.85, 0.27), red, col, bev=0.01))
    parts.append(dt.mound("sl_trodden", (0.8, 1.6, 0.02), (0, -0.2, 0), dt.material("snow_trodden", "#C9D6E4"), col, segments=12))
    return parts, [], [], {"footprint": [1, 3], "tri_budget": [150, 2500], "ground_radius": 1.9}


def seesaw(col):
    """Seesaw: a striped plank on a red pivot, handles at both ends (the game rocks it)."""
    m = mats()
    red = dt.material("metal_slide_red", "#C8323C", rough=0.35, metallic=0.2)
    plank = dt.material("wood_slide_yellow", "#E2B45A", rough=0.6)
    parts = [dt.box("ss_pivot", (0.24, 0.3, 0.42), (0, 0, 0.21), red, col, bev=0.03),
             dt.box("ss_plank", (0.26, 2.6, 0.06), (0, 0, 0.45), plank, col, bev=0.015),
             dt.box("ss_snow", (0.22, 2.4, 0.03), (0, 0, 0.49), m["snow"], col, bev=0.012, smooth=True)]
    for sy in (-1, 1):
        parts.append(_rail(f"ss_handle{sy}", (-0.12, sy * 1.05, 0.48), (0.12, sy * 1.05, 0.48), 0.02, red, col))
        parts.append(_rail(f"ss_handlepost{sy}", (0, sy * 1.05, 0.46), (0, sy * 1.05, 0.68), 0.018, red, col))
    return parts, [], [], {"footprint": [1, 3], "tri_budget": [60, 800], "ground_radius": 1.4}


def springrider(variant):
    """Spring rider (a little reindeer or a duck on a coil spring) for the play area."""
    def fn(col):
        m = mats()
        body_hex = "#9A6442" if variant == "a" else "#F2C94C"
        body = dt.material(f"plastic_rider_{variant}", body_hex, rough=0.45)
        spring = dt.material("metal_spring", "#B9C2CF", rough=0.3, metallic=0.8)
        parts = [dt.cylinder("sr_base", 0.28, 0.06, (0, 0, 0.03), dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5), col, sides=10)]
        for k in range(6):
            parts.append(dt.cylinder(f"sr_coil{k}", 0.11, 0.035, (0, 0, 0.1 + k * 0.055), spring, col, sides=8))
        parts.append(dt.blob("sr_body", (0.16, 0.32, 0.16), (0, 0, 0.55), body, col, subdiv=2))
        parts.append(dt.blob("sr_head", (0.11, 0.13, 0.12), (0, -0.33, 0.75), body, col, subdiv=2))
        parts.append(_rail("sr_handle", (-0.14, -0.22, 0.72), (0.14, -0.22, 0.72), 0.018, dt.material("metal_slide_red", "#C8323C", rough=0.35, metallic=0.2), col))
        if variant == "a":
            for sx in (-1, 1):
                parts.append(_rail(f"sr_antler{sx}", (sx * 0.05, -0.33, 0.85), (sx * 0.14, -0.3, 1.02), 0.015, dt.material("wood_antler", "#E6D2A8"), col))
            parts.append(dt.blob("sr_nose", (0.04, 0.04, 0.04), (0, -0.46, 0.74), m["bulb_red"], col, subdiv=1))
        else:
            parts.append(dt.blob("sr_beak", (0.06, 0.07, 0.03), (0, -0.46, 0.73), dt.material("plastic_beak", "#E08A2A"), col, subdiv=1))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [60, 900], "ground_radius": 0.6}
    return fn


def candycart(col):
    """Cotton-candy cart (owner): pink-and-white striped awning on poles, a spinning-bowl machine, pink and blue
    floss clouds on sticks in a rack, wheels, a warm lamp. Front is -Y."""
    m = mats()
    pink = dt.material("fabric_candy_pink", "#F4A6C8", rough=0.9)
    blue = dt.material("fabric_candy_blue", "#9CC9F0", rough=0.9)
    white = dt.material("wood_candy_white", "#F7F1E8", rough=0.6)
    redw = dt.material("wood_candy_red", "#D64A6A", rough=0.6)
    steel = dt.material("metal_spring", "#B9C2CF", rough=0.3, metallic=0.8)
    parts = [dt.box("cc_body", (1.3, 0.7, 0.75), (0, 0, 0.6), white, col, bev=0.03),
             dt.box("cc_trim", (1.32, 0.72, 0.08), (0, 0, 0.98), redw, col, bev=0.01),
             dt.cylinder("cc_bowl", 0.26, 0.16, (-0.25, 0, 1.1), steel, col, sides=12, radius_top=0.3),
             dt.blob("cc_floss", (0.22, 0.22, 0.1), (-0.25, 0, 1.2), pink, col, subdiv=2, seed=4, jitter=0.15)]
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"cc_wheel{sx}", 0.2, 0.06, (sx * 0.5, 0.36, 0.2), dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5), col, sides=10, rot=(0, 90, 0)))
        parts.append(_rail(f"cc_pole{sx}", (sx * 0.6, 0.3, 1.0), (sx * 0.6, 0.3, 1.95), 0.025, redw, col))
    for k in range(8):
        x = -0.6 + k * 0.17
        parts.append(dt.box(f"cc_awning{k}", (0.17, 0.95, 0.04), (x + 0.085, -0.05, 1.98), pink if k % 2 == 0 else white, col, rot=(-12, 0, 0), bev=0.0))
        parts.append(dt.prism(f"cc_flap{k}", [(-0.085, 0), (0.085, 0), (0, -0.12)], 0.02, (x + 0.085, -0.52, 1.9), pink if k % 2 == 0 else white, col, axis="Y", bev=0.0))
    for k in range(5):
        x = 0.1 + k * 0.11
        parts.append(_rail(f"cc_stick{k}", (x, -0.1, 0.98), (x, -0.1, 1.28), 0.008, white, col, sides=4))
        parts.append(dt.blob(f"cc_cloud{k}", (0.09, 0.09, 0.11), (x, -0.1, 1.36), pink if k % 2 == 0 else blue, col, subdiv=2, seed=k, jitter=0.12))
    parts.append(dt.box("cc_lamp", (0.12, 0.12, 0.16), (0.55, -0.3, 1.8), m["lamp"], col))
    parts.append(dt.box("cc_sign", (0.7, 0.03, 0.22), (0, -0.36, 0.72), pink, col, bev=0.01))
    return parts, [dt.empty("socket_light_shop", (0.55, -0.3, 1.8), col)], [((0.55, -0.3, 1.8), 14, 0.2)], {"footprint": [2, 1], "tri_budget": [200, 2600], "ground_radius": 1.2}


def carouselhorse(col):
    """One carousel horse (white; the game tints each one), centred on its pole, facing -Y; saddle top at z 0.18.
    Origin at the saddle height level minus 0.18 so the game can bob it on its pole."""
    coat = dt.material("wood_horse_white", "#F4F0EA", rough=0.55)
    mane = dt.material("wood_horse_mane", "#D9B860", rough=0.5)
    saddle = dt.material("fabric_horse_saddle", "#B8323A", rough=0.6)
    gold = dt.material("metal_carousel_gold", "#E2B45A", rough=0.35, metallic=0.6)
    parts = [dt.blob("ch_body", (0.14, 0.36, 0.15), (0, 0, 0), coat, col, subdiv=2),
             dt.blob("ch_chest", (0.13, 0.12, 0.14), (0, -0.28, 0.04), coat, col, subdiv=2)]
    neck = _tapered("ch_neck", 0.08, 0.06, Vector((0, -0.3, 0.06)), Vector((0, -0.42, 0.32)), coat, col, sides=8)
    parts.append(neck)
    parts.append(dt.blob("ch_head", (0.07, 0.17, 0.09), (0, -0.5, 0.33), coat, col, subdiv=2))
    parts.append(dt.blob("ch_mane", (0.04, 0.18, 0.07), (0, -0.36, 0.3), mane, col, subdiv=1))
    parts.append(dt.blob("ch_tail", (0.04, 0.12, 0.1), (0, 0.42, 0.0), mane, col, subdiv=1))
    for sx in (-1, 1):
        parts.append(dt.blob(f"ch_ear{sx}", (0.02, 0.02, 0.05), (sx * 0.04, -0.44, 0.43), coat, col, subdiv=1))
    parts.append(dt.blob("ch_saddle", (0.15, 0.15, 0.05), (0, 0.02, 0.14), saddle, col, subdiv=1))
    parts.append(dt.box("ch_rein", (0.16, 0.02, 0.02), (0, -0.48, 0.3), gold, col, bev=0.0))
    # galloping legs: front pair reaching forward, back pair tucked
    for sx in (-1, 1):
        parts.append(_tapered(f"ch_fleg{sx}", 0.035, 0.03, Vector((sx * 0.07, -0.24, -0.06)), Vector((sx * 0.07, -0.42, -0.22)), coat, col, sides=6))
        parts.append(_tapered(f"ch_bleg{sx}", 0.04, 0.03, Vector((sx * 0.07, 0.24, -0.06)), Vector((sx * 0.07, 0.34, -0.3)), coat, col, sides=6))
        parts.append(dt.blob(f"ch_hoof{sx}", (0.03, 0.035, 0.03), (sx * 0.07, -0.43, -0.24), gold, col, subdiv=1))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [100, 1600], "ground_radius": 0.5}


def campfire(col):
    """Campfire for the picnic lawn: a ring of snow-capped stones, crossed logs and a fire (flame material flickers)."""
    m = mats()
    flame = dt.material("flame_campfire", "#FFB04A", rough=1.0, emission_hex="#FF8A2A", emission_strength=6.0)
    ember = dt.material("flame_ember", "#FF5A2A", rough=1.0, emission_hex="#FF4A1A", emission_strength=4.0)
    log = dt.material("wood_log", "#6A4A3A", rough=0.9)
    parts = []
    for k in range(11):
        a = 2 * math.pi * k / 11
        parts.append(dt.blob(f"cf_stone{k}", (0.13, 0.11, 0.09), (math.cos(a) * 0.55, math.sin(a) * 0.55, 0.06), m["stone"], col, subdiv=1, seed=k, jitter=0.2))
    for k in range(4):
        a = math.pi * k / 4
        parts.append(_tapered(f"cf_log{k}", 0.06, 0.05, Vector((math.cos(a) * 0.38, math.sin(a) * 0.38, 0.05)), Vector((-math.cos(a) * 0.38, -math.sin(a) * 0.38, 0.12)), log, col, sides=6))
    parts.append(dt.blob("cf_embers", (0.25, 0.25, 0.05), (0, 0, 0.06), ember, col, subdiv=1))
    for k, (x, y, h, r) in enumerate(((0, 0, 0.55, 0.17), (0.09, 0.05, 0.38, 0.1), (-0.08, -0.06, 0.42, 0.11), (0.02, -0.1, 0.3, 0.08))):
        parts.append(dt.cylinder(f"cf_flame{k}", r, h, (x, y, 0.1 + h / 2), flame, col, sides=6, radius_top=0.01))
    return parts, [dt.empty("socket_light_fire", (0, 0, 0.5), col)], [((0, 0, 0.5), 60, 0.6)], {"footprint": [1, 1], "tri_budget": [100, 1200], "ground_radius": 0.8}


def logbench(col):
    """A split-log bench for the campfire circle, seat top at 0.42, front is -Y."""
    m = mats()
    log = dt.material("wood_log", "#6A4A3A", rough=0.9)
    cut = dt.material("wood_logcut", "#C9A374", rough=0.8)
    parts = [dt.cylinder("lb_log", 0.2, 1.3, (0, 0, 0.24), log, col, sides=10, rot=(0, 90, 0)),
             dt.box("lb_top", (1.28, 0.3, 0.04), (0, 0, 0.42), cut, col, bev=0.01),
             dt.box("lb_snow", (1.0, 0.18, 0.03), (0.1, 0.05, 0.45), m["snow"], col, bev=0.012, smooth=True)]
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"lb_end{sx}", 0.19, 0.02, (sx * 0.65, 0, 0.24), cut, col, sides=10, rot=(0, 90, 0)))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [60, 600], "ground_radius": 0.8}


FAMILIES = {"swingframe": {"a": ("Swing frame", swingframe)}, "swingseat": {"a": ("Swing seat", swingseat)},
            "choirstand": {"a": ("Carol choir stand", choirstand)},
            "carousel": {"a": ("Christmas carousel", carousel)}, "cafetable": {"a": ("Cocoa table for two", cafetable)},
            "slide": {"a": ("Playground slide", slide)}, "seesaw": {"a": ("Seesaw", seesaw)},
            "springrider": {"a": ("Spring rider (reindeer)", springrider("a")), "b": ("Spring rider (duck)", springrider("b"))},
            "candycart": {"a": ("Cotton-candy cart", candycart)}, "carouselhorse": {"a": ("Carousel horse", carouselhorse)},
            "campfire": {"a": ("Campfire ring", campfire)}, "logbench": {"a": ("Log bench", logbench)},
            "pigeon": {"a": ("Pigeon", pigeon)},
            "bicycle": {"a": ("Bicycle (red)", _bicycle("#B8423A")), "b": ("Bicycle (teal)", _bicycle("#3E8A80"))}}
