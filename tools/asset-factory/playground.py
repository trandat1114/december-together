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


FAMILIES = {"swingframe": {"a": ("Swing frame", swingframe)}, "swingseat": {"a": ("Swing seat", swingseat)},
            "pigeon": {"a": ("Pigeon", pigeon)}}
