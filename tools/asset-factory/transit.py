"""DT-21 transit: the two red Christmas trains (owner: "2 tàu màu đỏ").

train_a: locomotive (3.4 long). train_b: passenger car (3.6 long). Both are 1.36 wide and run on the 1.04 m gauge of
src/game/rail/railMesh.ts. Front is -Y (game +Z); the origin is at rail height (the game lifts it onto the track),
centred along the length so the bogie maths in rail.ts places it.
"""
from __future__ import annotations

import math

import dt_common as dt
from village import mats

RED = "#B8323A"
CREAM = "#F1E6CF"
GOLD = "#E2B45A"
DARK = "#2C2A36"


def _bogies(prefix, half_len, col, m):
    """Two bogies with three black wheels a side and a dark frame."""
    iron = dt.material("metal_train_iron", DARK, rough=0.6, metallic=0.5)
    parts = []
    for by in (-half_len * 0.62, half_len * 0.62):
        parts.append(dt.box(f"{prefix}_bogie{by}", (1.0, 0.9, 0.16), (0, by, 0.22), iron, col, bev=0.02))
        for sx in (-0.52, 0.52):
            for wy in (-0.3, 0.0, 0.3):
                parts.append(dt.cylinder(f"{prefix}_wheel{by}{sx}{wy}", 0.17, 0.07, (sx, by + wy, 0.17), iron, col, sides=10, rot=(0, 90, 0)))
    return parts


def _body(prefix, length, height, col, m, windows):
    body = dt.material("metal_train_red", RED, rough=0.35, metallic=0.25)
    cream = dt.material("metal_train_cream", CREAM, rough=0.4)
    gold = dt.material("metal_train_gold", GOLD, rough=0.3, metallic=0.6)
    roof = dt.material("metal_train_roof", "#3A3446", rough=0.5)
    warm = dt.material("glass_train_window", "#FFD9A0", emission_hex="#FFC27A", emission_strength=2.4)
    parts = [dt.box(f"{prefix}_body", (1.36, length, height), (0, 0, 0.38 + height / 2), body, col, bev=0.06, seg=2),
             dt.box(f"{prefix}_stripe", (1.38, length - 0.1, 0.12), (0, 0, 0.62), cream, col, bev=0.02),
             dt.box(f"{prefix}_trim", (1.39, length - 0.12, 0.04), (0, 0, 0.55), gold, col, bev=0.0),
             dt.box(f"{prefix}_roof", (1.3, length - 0.05, 0.14), (0, 0, 0.38 + height + 0.07), roof, col, bev=0.06, seg=2),
             dt.box(f"{prefix}_roofsnow", (1.1, length - 0.3, 0.06), (0, 0, 0.38 + height + 0.16), m["snow"], col, bev=0.03, seg=2, smooth=True)]
    for (y0, y1) in windows:
        for sx in (-1, 1):
            parts.append(dt.box(f"{prefix}_win{sx}{y0}", (0.03, y1 - y0, 0.42), (sx * 0.69, (y0 + y1) / 2, 0.98), warm, col, bev=0.0))
    return parts


def train_loco(col):
    """Locomotive: rounded red nose with a big headlight, a gold wreath, the cab windows and a little lamp on top."""
    m = mats()
    sm = dt.std_materials()
    L = 3.4
    parts = _bogies("tl", L / 2, col, m)
    parts += _body("tl", L, 1.05, col, m, [(0.15, 0.6), (0.8, 1.25)])
    nose = dt.material("metal_train_red", RED, rough=0.35, metallic=0.25)
    head = dt.material("glass_train_headlight", "#FFF4DA", emission_hex="#FFF0C8", emission_strength=6.0)
    parts.append(dt.blob("tl_nose", (0.68, 0.45, 0.5), (0, -L / 2 + 0.05, 0.82), nose, col, subdiv=2))
    parts.append(dt.cylinder("tl_headlight", 0.13, 0.08, (0, -L / 2 - 0.36, 1.0), head, col, sides=12, rot=(90, 0, 0)))
    parts.append(dt.box("tl_windscreen", (1.0, 0.04, 0.36), (0, -L / 2 + 0.28, 1.2), dt.material("glass_train_window", "#FFD9A0", emission_hex="#FFC27A", emission_strength=2.4), col, bev=0.0))
    parts.append(dt.box("tl_cowcatcher", (1.2, 0.35, 0.2), (0, -L / 2 - 0.25, 0.28), dt.material("metal_train_iron", DARK, rough=0.6, metallic=0.5), col, rot=(25, 0, 0), bev=0.02))
    # the wreath on the nose
    for k in range(10):
        a = k / 10 * math.tau
        parts.append(dt.blob(f"tl_wreath{k}", (0.06, 0.04, 0.06), (math.cos(a) * 0.2, -L / 2 - 0.4, 0.66 + math.sin(a) * 0.2), sm["pine_dark"] if "pine_dark" in sm else m["wreath"], col, subdiv=1))
    parts.append(dt.blob("tl_bow", (0.07, 0.03, 0.05), (0, -L / 2 - 0.42, 0.46), sm["fabric_red"], col, subdiv=1))
    parts.append(dt.cylinder("tl_lamp", 0.07, 0.12, (0, -L / 2 + 0.6, 1.6), head, col, sides=8))
    sockets = [dt.empty("socket_light_headlight", (0, -L / 2 - 0.5, 1.0), col)]
    return parts, sockets, [((0, -L / 2 - 0.5, 1.0), 20, 0.3)], {"footprint": [2, 4], "tri_budget": [300, 6000], "ground_radius": 2.0}


def train_car(col):
    """Passenger car: a row of warm windows, doors with gold handles, a garland of bulbs along the eaves."""
    m = mats()
    sm = dt.std_materials()
    L = 3.6
    parts = _bogies("tc", L / 2, col, m)
    parts += _body("tc", L, 1.05, col, m, [(-1.45, -1.0), (-0.85, -0.4), (0.4, 0.85), (1.0, 1.45)])
    door = dt.material("metal_train_door", "#8E2430", rough=0.4)
    for sx in (-1, 1):
        parts.append(dt.box(f"tc_door{sx}", (0.03, 0.5, 0.85), (sx * 0.69, 0, 0.86), door, col, bev=0.0))
        cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
        for k in range(12):
            parts.append(dt.octa(f"tc_bulb{sx}{k}", 0.035, (sx * 0.7, -L / 2 + 0.15 + k * 0.3, 1.38), sm[cycle[k % 4]], col))
    return parts, [], [], {"footprint": [2, 4], "tri_budget": [300, 6000], "ground_radius": 2.0}


FAMILIES = {"train": {"a": ("Red locomotive", train_loco), "b": ("Red passenger car", train_car)}}
