"""DT-16 — Santa's sleigh and reindeer, rebuilt (owner feedback 2026-11-27: "reindeer too ugly, where is the sleigh").

Chibi reindeer: round body, short legs whose joints match the villager rig (hip 0.42, knee 0.22, neck 0.86) so the
gallop bends at the right places; fluffy cream chest, big glossy eyes, branching antlers, red saddle blanket with
gold trim and jingle bells. Rudolph (b) has a glowing red nose. The sleigh is a classic swan-curl sleigh: lacquered
red side panels with gold scrolls, green velvet seat, curled gold runners, a gift sack and a front lantern.
Front faces Blender -Y (engine +Z). Original designs.
"""
from __future__ import annotations

import math

from mathutils import Vector

import dt_common as dt
from village import _tapered, mats


def _smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def _chain(prefix, pts, r0, r1, mat, col, sides=6):
    """Tapered tube through a polyline (gold trims, runners, antlers)."""
    out = []
    n = len(pts) - 1
    for i in range(n):
        ra = r0 + (r1 - r0) * i / n
        rb = r0 + (r1 - r0) * (i + 1) / n
        out.append(_tapered(f"{prefix}{i}", ra, rb, pts[i], pts[i + 1], mat, col, sides=sides))
    return out


# ============================================================================================== reindeer
def _reindeer(rudolph):
    def fn(col):
        key = "rudolph" if rudolph else "deer"

        def M(part, name, hexc, **kw):
            return dt.material(f"rig_{part}_{name}_{key}", hexc, **kw)

        fur = M("body", "fur", "#9A6442", rough=0.95)
        cream = M("body", "cream", "#EBD7B4", rough=0.95)
        blanket = M("body", "blanket", "#B8423A", rough=0.7)
        trim = M("body", "trim", "#E2B45A", rough=0.35, metallic=0.6)
        collar = M("body", "collar", "#B8423A", rough=0.55)
        bell = M("body", "bell", "#F2C960", rough=0.25, metallic=0.8)
        hfur = M("head", "fur", "#9A6442", rough=0.95)
        hcream = M("head", "cream", "#EBD7B4", rough=0.9)
        antler = M("head", "antler", "#E6D2A8", rough=0.8)
        eye = M("head", "eye", "#17121A", rough=0.15)
        glint = M("head", "glint", "#FFFFFF", rough=0.2, emission_hex="#FFFFFF", emission_strength=1.5)
        earin = M("head", "earin", "#D99A8A", rough=0.9)
        nose = (dt.material("rig_head_nose_rudolph", "#E0483B", emission_hex="#FF3A2E", emission_strength=7.0) if rudolph
                else M("head", "nose", "#2A1D1A", rough=0.4))
        leg = {s: M(f"leg{s}", "fur", "#8E5A3A", rough=0.95) for s in "lr"}
        shin = {s: M(f"shin{s}", "fur", "#8E5A3A", rough=0.95) for s in "lr"}
        sock = {s: M(f"shin{s}", "sock", "#F1E6CF", rough=0.95) for s in "lr"}
        hoof = {s: M(f"shin{s}", "hoof", "#2E2428", rough=0.6) for s in "lr"}

        parts = [
            dt.blob("rd_body", (0.23, 0.40, 0.22), (0, 0.03, 0.6), fur, col, subdiv=3, seed=2, jitter=0.015),
            dt.blob("rd_belly", (0.17, 0.3, 0.09), (0, 0.05, 0.43), cream, col, subdiv=1),
            dt.blob("rd_chest", (0.17, 0.12, 0.18), (0, -0.3, 0.62), cream, col, subdiv=2, seed=5, jitter=0.1),
            dt.blob("rd_tail", (0.07, 0.07, 0.08), (0, 0.43, 0.7), cream, col, subdiv=1, seed=3, jitter=0.12),
            # saddle blanket draped over the back, gold rim, girth strap
            dt.blob("rd_blanket", (0.245, 0.23, 0.12), (0, 0.06, 0.71), blanket, col, subdiv=2),
            dt.blob("rd_blanket_rim", (0.252, 0.24, 0.035), (0, 0.06, 0.66), trim, col, subdiv=2),
        ]
        collar_ring = dt.cylinder("rd_collar", 0.118, 0.055, (0, -0.29, 0.74), collar, col, sides=14, rot=(26.6, 0, 0), smooth=True)
        parts.append(collar_ring)
        for i, x in enumerate((-0.07, 0.0, 0.07)):
            parts.append(dt.blob(f"rd_bell{i}", (0.04, 0.04, 0.045), (x, -0.4, 0.66 - abs(x) * 0.5), bell, col, subdiv=2))
        # legs: front pair rig_legl/shinl, back pair rig_legr/shinr; hip pivot 0.42, knee 0.22
        for s, y in (("l", -0.22), ("r", 0.22)):
            for sx in (-0.12, 0.12):
                parts.append(_smooth(_tapered(f"rd_thigh{s}{sx}", 0.075, 0.06, (sx, y, 0.5), (sx, y, 0.21), leg[s], col, sides=10)))
                parts.append(dt.blob(f"rd_haunch{s}{sx}", (0.085, 0.11, 0.12), (sx, y + (0.02 if s == "r" else -0.01), 0.48), leg[s], col, subdiv=2))
                parts.append(_smooth(_tapered(f"rd_shin{s}{sx}", 0.056, 0.05, (sx, y, 0.23), (sx, y, 0.07), shin[s], col, sides=10)))
                parts.append(dt.blob(f"rd_sock{s}{sx}", (0.065, 0.065, 0.045), (sx, y, 0.095), sock[s], col, subdiv=1))
                parts.append(dt.cylinder(f"rd_hoof{s}{sx}", 0.058, 0.07, (sx, y - 0.01, 0.035), hoof[s], col, sides=8, radius_top=0.052))
        # neck and head (rig_head): big glossy eyes, cream muzzle, leaf ears, branching antlers
        parts.append(_smooth(_tapered("rd_neck", 0.105, 0.085, (0, -0.25, 0.66), (0, -0.37, 0.9), hfur, col, sides=12)))
        parts.append(dt.blob("rd_head", (0.152, 0.158, 0.14), (0, -0.42, 0.99), hfur, col, subdiv=3))
        parts.append(dt.blob("rd_muzzle", (0.088, 0.1, 0.075), (0, -0.54, 0.93), hcream, col, subdiv=2))
        parts.append(dt.blob("rd_nose", (0.06, 0.05, 0.05) if rudolph else (0.045, 0.035, 0.035), (0, -0.635, 0.955), nose, col, subdiv=2))
        parts.append(dt.blob("rd_forelock", (0.07, 0.06, 0.04), (0, -0.46, 1.09), hcream, col, subdiv=1, seed=7, jitter=0.15))
        for i, sx in enumerate((-1, 1)):
            parts.append(dt.blob(f"rd_eye{i}", (0.036, 0.025, 0.042), (sx * 0.072, -0.525, 1.02), eye, col, subdiv=2))
            parts.append(dt.octa(f"rd_glint{i}", 0.011, (sx * 0.062, -0.548, 1.04), glint, col))
            parts.append(dt.blob(f"rd_ear{i}", (0.085, 0.022, 0.04), (sx * 0.15, -0.37, 1.05), hfur, col, subdiv=1, rot=(0, sx * -25, sx * 18)))
            parts.append(dt.blob(f"rd_earin{i}", (0.055, 0.012, 0.024), (sx * 0.15, -0.388, 1.05), earin, col, subdiv=1, rot=(0, sx * -25, sx * 18)))
            b0 = Vector((sx * 0.055, -0.38, 1.08))
            b1 = Vector((sx * 0.13, -0.35, 1.23))
            b2 = Vector((sx * 0.21, -0.31, 1.34))
            b3 = Vector((sx * 0.2, -0.35, 1.47))
            parts += _chain(f"rd_beam{i}_", [b0, b1, b2, b3], 0.024, 0.013, antler, col, sides=6)
            parts += _chain(f"rd_tineA{i}_", [b1, b1 + Vector((sx * 0.03, -0.1, 0.1))], 0.016, 0.01, antler, col, sides=5)
            parts += _chain(f"rd_tineB{i}_", [b2, b2 + Vector((sx * 0.1, 0.0, 0.08))], 0.015, 0.009, antler, col, sides=5)
            parts += _chain(f"rd_tineC{i}_", [b2, b2 + Vector((0.0, -0.09, 0.1))], 0.014, 0.009, antler, col, sides=5)
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [150, 2800], "ground_radius": 0.9}

    return fn


# ============================================================================================== sleigh
SIDE = [(-0.70, 0.30), (0.66, 0.30), (0.80, 0.42), (0.86, 0.66), (0.84, 0.92), (0.74, 1.06), (0.58, 1.10), (0.46, 1.03),
        (0.36, 0.92), (0.10, 0.84), (-0.35, 0.80), (-0.62, 0.86), (-0.82, 0.98), (-0.97, 0.94), (-1.0, 0.72), (-0.9, 0.44)]
CORE = [(-0.68, 0.30), (0.64, 0.30), (0.78, 0.42), (0.82, 0.66), (0.8, 0.9), (0.7, 1.02), (0.56, 1.05), (0.44, 0.98),
        (0.36, 0.74), (0.1, 0.62), (-0.35, 0.6), (-0.62, 0.66), (-0.82, 0.74), (-0.92, 0.66), (-0.86, 0.44)]


def sleigh(col):
    m = mats()
    red = dt.material("wood_sleigh_red", "#BE3F37", rough=0.4)
    inner = dt.material("wood_sleigh_inner", "#7E2B2A", rough=0.6)
    gold = m["gold"]
    velvet = dt.material("fabric_velvet_green", "#2F5A45", rough=0.9)
    sack = dt.material("fabric_sack", "#9A6A44", rough=0.95)
    parts = [dt.prism("slg_core", CORE, 0.74, (0, 0, 0), inner, col, axis="X", bev=0.03, seg=2)]
    for sx in (-1, 1):
        parts.append(dt.prism(f"slg_side{sx}", SIDE, 0.07, (sx * 0.4, 0, 0), red, col, axis="X", bev=0.02, seg=2))
        top = [Vector((sx * 0.44, y, z + 0.01)) for (y, z) in SIDE[3:] + SIDE[:1]]
        parts += _chain(f"slg_trim{sx}_", top, 0.026, 0.026, gold, col, sides=6)
        # gold scroll on the panel
        cx, cz = -0.3, 0.58
        arc = [Vector((sx * 0.445, cx + math.cos(a) * 0.14, cz + math.sin(a) * 0.12)) for a in [math.radians(d) for d in range(200, -100, -45)]]
        parts += _chain(f"slg_scroll{sx}_", arc, 0.02, 0.012, gold, col, sides=5)
        parts.append(dt.blob(f"slg_boss{sx}", (0.02, 0.05, 0.05), (sx * 0.45, 0.3, 0.62), gold, col, subdiv=2))
        # curled runners and struts
        run = [Vector((sx * 0.33, y, z)) for (y, z) in ((0.82, 0.18), (0.66, 0.05), (-0.6, 0.05), (-0.98, 0.08), (-1.14, 0.2), (-1.17, 0.4), (-1.07, 0.52), (-0.95, 0.47))]
        parts += _chain(f"slg_run{sx}_", run, 0.036, 0.026, gold, col, sides=6)
        for y in (-0.48, 0.06, 0.56):
            parts.append(dt.cylinder(f"slg_strut{sx}{y}", 0.024, 0.26, (sx * 0.33, y, 0.18), gold, col, sides=6))
    # seat and backrest (Santa sits at y≈0.18)
    parts.append(dt.box("slg_seat", (0.72, 0.42, 0.09), (0, 0.2, 0.69), velvet, col, bev=0.035, seg=2, smooth=True))
    parts.append(dt.box("slg_back", (0.72, 0.1, 0.34), (0, 0.44, 0.9), velvet, col, rot=(-14, 0, 0), bev=0.035, seg=2, smooth=True))
    # gift sack overflowing with presents behind the seat
    parts.append(dt.blob("slg_sack", (0.3, 0.27, 0.32), (0, 0.66, 1.2), sack, col, subdiv=3, seed=4, jitter=0.07))
    parts.append(dt.cylinder("slg_tie", 0.1, 0.05, (0, 0.68, 1.5), gold, col, sides=8))
    gifts = ((-0.24, 0.52, 1.2, "fabric_red", "gold", 20), (0.26, 0.78, 1.14, "green_wood", "fabric_red", -15),
             (0.06, 0.88, 1.42, "gold", "green_wood", 35), (-0.1, 0.4, 1.4, "blue_wood", "gold", 8))
    for i, (x, y, z, c, rib, a) in enumerate(gifts):
        s = 0.17 - i * 0.015
        parts.append(dt.box(f"slg_gift{i}", (s, s, s), (x, y, z), m[c], col, rot=(0, 0, a), bev=0.0))
        parts.append(dt.box(f"slg_ribA{i}", (s + 0.01, 0.03, s + 0.01), (x, y, z), m[rib], col, rot=(0, 0, a), bev=0.0))
        parts.append(dt.box(f"slg_ribB{i}", (0.03, s + 0.01, s + 0.01), (x, y, z), m[rib], col, rot=(0, 0, a), bev=0.0))
    # lantern on a curled hook at the front
    hook = [Vector((0, -0.84, 0.92)), Vector((0, -0.9, 1.18)), Vector((0, -1.02, 1.24)), Vector((0, -1.08, 1.16))]
    parts += _chain("slg_hook", hook, 0.02, 0.016, gold, col, sides=5)
    parts.append(dt.box("slg_lantern", (0.12, 0.12, 0.15), (0, -1.08, 1.03), m["lamp"], col, bev=0.0))
    parts.append(dt.box("slg_lantern_cap", (0.15, 0.15, 0.04), (0, -1.08, 1.12), gold, col, bev=0.0))
    sockets = [dt.empty("socket_light_lantern", (0, -1.08, 1.03), col)]
    return parts, sockets, [((0, -1.08, 1.03), 30, 0.3)], {"footprint": [1, 2], "tri_budget": [200, 2600], "ground_radius": 1.4}


FAMILIES = {
    "sleigh": {"a": ("Santa's sleigh", sleigh)},
    "reindeer": {"a": ("Reindeer", _reindeer(False)), "b": ("Rudolph", _reindeer(True))},
}
