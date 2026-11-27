"""DT-07 — Golden Scene props: pines (3), hero tree, lantern post, fence, gifts (3), snowman.

Faceted (flat-shaded) evergreen tiers with soft snow caps; restrained festive accents (ART_BIBLE §3).
Deterministic: every random choice comes from a seeded RNG.
"""
from __future__ import annotations

import math
import random

from mathutils import Vector

import dt_common as dt


# ------------------------------------------------------------------------------------------- helpers
def cone_tier(name, r, h, z0, mat, col, sides=8, jag=0.08, rot=0.0, offset=(0.0, 0.0), seed=0, smooth=False,
              apex_shift=(0.0, 0.0), cap=True):
    """Faceted evergreen tier: cone with a scalloped (alternating) skirt, apex slightly off-centre."""
    rng = random.Random(seed)
    ox, oy = offset
    verts = []
    for k in range(sides):
        a = rot + 2 * math.pi * k / sides
        rr = r * (1.0 + rng.uniform(-0.07, 0.07))
        z = z0 - (jag if k % 2 == 0 else 0.0) - rng.uniform(0, jag * 0.3)
        verts.append((ox + math.cos(a) * rr, oy + math.sin(a) * rr, z))
    apex = len(verts)
    verts.append((ox + apex_shift[0], oy + apex_shift[1], z0 + h))
    faces = [(k, (k + 1) % sides, apex) for k in range(sides)]
    if cap:
        faces.append(tuple(range(sides - 1, -1, -1)))
    return dt.mesh_object(name, verts, faces, mat, col, smooth=smooth)


def snow_cap(name, r, h, z0, frac, mat, col, sides=8, rot=0.0, offset=(0.0, 0.0), seed=0, lift=0.035,
             apex_shift=(0.0, 0.0)):
    """Snow resting on the upper `frac` of a tier: same slope, scalloped lower edge, sits proud of the needles."""
    rng = random.Random(seed + 101)
    ox, oy = offset
    rc = r * frac
    zc = z0 + h * (1 - frac)
    verts = []
    for k in range(sides):
        a = rot + 2 * math.pi * k / sides + math.pi / sides
        rr = rc * (1.0 + rng.uniform(-0.12, 0.1)) + lift
        z = zc + lift - (0.06 if k % 2 else 0.0) * frac
        verts.append((ox + apex_shift[0] * (1 - frac) + math.cos(a) * rr, oy + apex_shift[1] * (1 - frac) + math.sin(a) * rr, z))
    apex = len(verts)
    verts.append((ox + apex_shift[0], oy + apex_shift[1], z0 + h + lift * 1.2))
    faces = [(k, (k + 1) % sides, apex) for k in range(sides)]
    faces.append(tuple(range(sides - 1, -1, -1)))
    return dt.mesh_object(name, verts, faces, mat, col, smooth=True)


def evergreen(prefix, col, m, height, base_r, tiers, sides, seed, trunk_h=0.45, snow_frac=0.82, lean=(0.0, 0.0),
              top_r=0.18):
    """Generic stacked-tier evergreen. Returns parts and tier envelope [(z0, r, h)]."""
    rng = random.Random(seed)
    parts = []
    trunk_r = max(0.08, base_r * 0.11)
    parts.append(dt.cylinder(f"{prefix}_trunk", trunk_r, trunk_h + 0.2, (0, 0, (trunk_h + 0.2) / 2), m["wood_dark"], col,
                             sides=6, radius_top=trunk_r * 0.8))
    env = []
    # Tier heights shrink towards the top; each tier overlaps the one below by `overlap`.
    # Solve the base height so the final apex lands exactly at `height`.
    overlap = 0.48
    ks = [1.0 - 0.3 * (i / max(1, tiers - 1)) for i in range(tiers)]
    h0 = (height - trunk_h) / (sum(k * (1 - overlap) for k in ks[:-1]) + ks[-1])
    z = trunk_h
    for i in range(tiers):
        t = i / max(1, tiers - 1)
        r = base_r + (top_r - base_r) * t ** 0.9
        h = h0 * ks[i]
        rot = rng.uniform(0, math.pi)
        off = (lean[0] * t + rng.uniform(-0.04, 0.04), lean[1] * t + rng.uniform(-0.04, 0.04))
        ash = (rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05)) if i < tiers - 1 else (0.0, 0.0)
        mat = m["pine"] if i % 2 == 0 else m["pine_dark"]
        parts.append(cone_tier(f"{prefix}_tier{i}", r, h, z, mat, col, sides=sides, jag=0.07 + 0.05 * (1 - t), rot=rot,
                               offset=off, seed=seed * 10 + i, apex_shift=ash))
        if snow_frac > 0:
            frac = snow_frac if i < tiers - 1 else snow_frac * 0.7
            parts.append(snow_cap(f"{prefix}_snow{i}", r, h, z, frac, m["snow"], col, sides=sides, rot=rot,
                                  offset=off, seed=seed * 10 + i, apex_shift=ash))
        env.append((z, r, h, off))
        z += h * (1 - overlap)
    return parts, env


# ------------------------------------------------------------------------------------------- pines
def _pine(variant):
    specs = {
        "a": dict(height=3.1, base_r=1.0, tiers=4, sides=8, seed=41, lean=(0.05, -0.03)),
        "b": dict(height=2.3, base_r=0.85, tiers=3, sides=7, seed=52, lean=(-0.06, 0.02), trunk_h=0.35),
        "c": dict(height=3.9, base_r=0.95, tiers=5, sides=8, seed=63, lean=(0.03, 0.05), top_r=0.14),
    }[variant]

    def fn(col):
        m = dt.std_materials()
        parts, env = evergreen(f"pine{variant}", col, m, **specs)
        parts.append(dt.mound(f"pine{variant}_base", (specs["base_r"] * 0.55, specs["base_r"] * 0.5, 0.12), (0, 0, 0), m["snow"], col))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 450], "ground_radius": 1.6}

    return fn


# ------------------------------------------------------------------------------------------- hero tree
def hero_tree(col, grand=False):
    m = dt.std_materials()
    parts, env = evergreen("hero", col, m, height=6.0, base_r=2.0, tiers=7, sides=12, seed=77, trunk_h=0.55,
                           snow_frac=0.48 if grand else 0.62, top_r=0.32)
    sockets, lights = [], []
    rng = random.Random(2512)
    # warm garland: a spiral of small bulbs following the tier envelope
    turns, n = 3.6, 64
    z_lo, z_hi = env[0][0] + 0.15, env[-1][0] + env[-1][2] * 0.55
    for i in range(n):
        t = i / (n - 1)
        z = z_lo + (z_hi - z_lo) * t
        # envelope radius at height z (outer surface of the tier that covers z)
        r = 0.3
        for (z0, rr, h, off) in env:
            if z0 - 0.1 <= z <= z0 + h:
                r = max(r, rr * (1 - (z - z0) / h))
        a = t * turns * 2 * math.pi + 0.6
        p = Vector((math.cos(a) * (r + 0.04), math.sin(a) * (r + 0.04), z))
        parts.append(dt.octa(f"hero_bulb{i}", 0.06, p, m["bulb_amber"], col))
    if grand:
        # the town square tree (owner: "lộng lẫy, có đèn trang trí"): a second, multicolour garland wound the other
        # way, a red ribbon spiral, a ring of bulbs round every tier skirt
        cycle = ["bulb_red", "bulb_green", "bulb_amber", "bulb_red", "bulb_amber"]
        ribbon = dt.material("fabric_ribbon_red", "#C0392B", rough=0.5)
        for i in range(84):
            t = i / 83
            z = z_lo + (z_hi - z_lo) * t
            r = 0.3
            for (z0, rr, h, off) in env:
                if z0 - 0.1 <= z <= z0 + h:
                    r = max(r, rr * (1 - (z - z0) / h))
            a = -t * 4.2 * 2 * math.pi + 2.2
            parts.append(dt.octa(f"hero_mbulb{i}", 0.065, Vector((math.cos(a) * (r + 0.05), math.sin(a) * (r + 0.05), z)), m[cycle[i % len(cycle)]], col))
        for i in range(70):
            t = i / 69
            z = z_lo + 0.3 + (z_hi - z_lo - 0.3) * t
            r = 0.3
            for (z0, rr, h, off) in env:
                if z0 - 0.1 <= z <= z0 + h:
                    r = max(r, rr * (1 - (z - z0) / h))
            a = t * 2.4 * 2 * math.pi + 4.0
            parts.append(dt.box(f"hero_ribbon{i}", (0.16, 0.05, 0.1), (math.cos(a) * (r + 0.03), math.sin(a) * (r + 0.03), z), ribbon, col, bev=0.0))
        for ti, (z0, rr, h, off) in enumerate(env[:-1]):
            n = max(8, int(rr * 9))
            for j in range(n):
                a = j / n * 2 * math.pi + ti * 0.4
                p = (off[0] + math.cos(a) * (rr + 0.02), off[1] + math.sin(a) * (rr + 0.02), z0 - 0.02)
                parts.append(dt.octa(f"hero_skirtbulb{ti}_{j}", 0.05, p, m[cycle[(j + ti) % len(cycle)]], col))
    # baubles on the tier skirts
    palette = ["fabric_red", "brass", "bulb_red", "fabric_red", "brass", "bulb_green"]
    k = 0
    for ti, (z0, rr, h, off) in enumerate(env[:-1]):
        count = max(2, int(rr * (5.5 if grand else 3.2)))
        for j in range(count):
            a = rng.uniform(0, 2 * math.pi)
            fz = rng.uniform(0.05, 0.4)
            rad = rr * (1 - fz) + 0.05
            p = (off[0] + math.cos(a) * rad, off[1] + math.sin(a) * rad, z0 + h * fz - 0.06)
            mat = m[palette[k % len(palette)]]
            parts.append(dt.blob(f"hero_bauble{k}", (0.11, 0.11, 0.11), p, mat, col, subdiv=1))
            k += 1
    # star: flat five-point prism, warm emissive
    top = env[-1][0] + env[-1][2]
    star_mat = dt.material("glass_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=3.2)
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = (0.62 if grand else 0.5) if i % 2 == 0 else (0.27 if grand else 0.22)
        pts.append((math.cos(a) * r, math.sin(a) * r))
    star = dt.prism("hero_star", pts, 0.12, (0, 0, top + (0.5 if grand else 0.4)), star_mat, col, axis="Y", bev=0.0)
    star.rotation_euler = (0, 0, math.radians(45))  # face normal -> (+X, -Y): towards the isometric camera
    parts.append(star)
    # wooden planter + snow skirt
    parts.append(dt.cylinder("hero_planter", 0.55, 0.4, (0, 0, 0.2), m["wood"], col, sides=8, radius_top=0.6, bev=0.02))
    parts.append(dt.mound("hero_skirt", (1.9, 1.9, 0.18), (0, 0, 0), m["snow"], col, segments=12))
    for name, z, e, rad in (("socket_light_tree_low", 1.2, 60, 0.5), ("socket_light_tree_mid", 2.8, 40, 0.4),
                            ("socket_light_tree_top", top + 0.3, 30, 0.3)):
        sockets.append(dt.empty(name, (0.0, -0.4, z) if "top" not in name else (0, 0, z), col))
        lights.append(((0.9, -0.9, z), e, rad))
    return parts, sockets, lights, {"footprint": [4, 4], "tri_budget": [1500, 4000], "ground_radius": 3.0}


# ------------------------------------------------------------------------------------------- lantern
def lantern(col):
    m = dt.std_materials()
    iron = dt.material("metal_iron", "#2C3340", rough=0.6, metallic=0.5)
    parts = [
        dt.box("lan_base", (0.36, 0.36, 0.22), (0, 0, 0.11), m["stone"], col, bev=0.03),
        dt.cylinder("lan_post", 0.055, 1.25, (0, 0, 0.82), iron, col, sides=6),
        dt.box("lan_collar", (0.16, 0.16, 0.06), (0, 0, 1.44), iron, col),
        dt.box("lan_glass", (0.2, 0.2, 0.26), (0, 0, 1.6), m["lamp"], col),
    ]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.box(f"lan_bar{sx}{sy}", (0.03, 0.03, 0.28), (sx * 0.1, sy * 0.1, 1.6), iron, col))
    parts.append(dt.prism("lan_roof", [(-0.17, 0), (0.17, 0), (0, 0.14)], 0.34, (0, 0, 1.73), iron, col, axis="Y", bev=0.0))
    parts.append(dt.mound("lan_snow", (0.17, 0.18, 0.06), (0, 0, 1.84), m["snow"], col, segments=8))
    parts.append(dt.mound("lan_basesnow", (0.2, 0.2, 0.05), (0, 0, 0.22), m["snow"], col, segments=8))
    sockets = [dt.empty("socket_light_lamp", (0, 0, 1.6), col)]
    return parts, sockets, [((0.0, -0.2, 1.55), 35, 0.2)], {"footprint": [1, 1], "tri_budget": [24, 250], "ground_radius": 1.2}


# ------------------------------------------------------------------------------------------- fence
def fence(col):
    m = dt.std_materials()
    parts = []
    L = 2.0
    for i, x in enumerate((-L / 2 + 0.06, L / 2 - 0.06)):
        parts.append(dt.box(f"fen_post{i}", (0.13, 0.13, 0.82), (x, 0, 0.41), m["wood_dark"], col, rot=(0, 0, 8 * (1 - 2 * i))))
        parts.append(dt.mound(f"fen_postsnow{i}", (0.1, 0.1, 0.06), (x, 0, 0.82), m["snow"], col, segments=6))
    parts.append(dt.box("fen_rail_top", (L, 0.07, 0.1), (0, 0, 0.66), m["wood"], col, rot=(1.5, 0, 0)))
    parts.append(dt.box("fen_rail_low", (L, 0.07, 0.1), (0, 0, 0.32), m["wood"], col, rot=(0, -1.2, 0)))
    parts.append(dt.box("fen_rail_snow", (L - 0.1, 0.09, 0.05), (0, 0, 0.73), m["snow"], col, bev=0.0, smooth=True))
    for i in range(4):
        x = -0.55 + i * 0.37
        parts.append(dt.box(f"fen_picket{i}", (0.09, 0.05, 0.62), (x, 0.05, 0.31), m["wood"], col, rot=(0, (i % 2) * 3 - 1.5, 0)))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 250], "ground_radius": 1.5}


# ------------------------------------------------------------------------------------------- gifts
def _gift(variant):
    spec = {
        "a": ("wood_cranberry", "brass", (0.5, 0.42, 0.36)),
        "b": ("wood_pine", "fabric_red", (0.36, 0.36, 0.44)),
        "c": ("plaster", "wood_pine", (0.44, 0.3, 0.24)),
    }[variant]

    def fn(col):
        m = dt.std_materials()
        box_m, rib_m = m[spec[0]], m[spec[1]]
        sx, sy, sz = spec[2]
        parts = [
            dt.box(f"gift{variant}_box", (sx, sy, sz), (0, 0, sz / 2), box_m, col, bev=0.02),
            dt.box(f"gift{variant}_lid", (sx + 0.04, sy + 0.04, 0.07), (0, 0, sz - 0.015), box_m, col, bev=0.015),
            dt.box(f"gift{variant}_ribx", (sx + 0.05, 0.07, sz + 0.02), (0, 0, sz / 2 + 0.005), rib_m, col, bev=0.0),
            dt.box(f"gift{variant}_riby", (0.07, sy + 0.05, sz + 0.02), (0, 0, sz / 2 + 0.005), rib_m, col, bev=0.0),
        ]
        for i, ang in enumerate((35, -35)):
            parts.append(dt.blob(f"gift{variant}_bow{i}", (0.1, 0.05, 0.06), (0.06 * (1 - 2 * i), 0, sz + 0.06), rib_m, col,
                                 subdiv=1, rot=(0, ang, 0)))
        parts.append(dt.mound(f"gift{variant}_snow", (sx * 0.32, sy * 0.3, 0.035), (-sx * 0.12, sy * 0.1, sz + 0.035), m["snow"], col, segments=6))
        return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 250], "ground_radius": 0.9}

    return fn


# ------------------------------------------------------------------------------------------- snowman
def snowman(col):
    m = dt.std_materials()
    coal = dt.material("stone_coal", "#1E2229", rough=0.9)
    carrot = dt.material("fabric_carrot", "#D9773A", rough=0.8)
    parts = [
        dt.blob("sm_base", (0.48, 0.48, 0.42), (0, 0, 0.36), m["snow"], col, subdiv=2, seed=1, jitter=0.03),
        dt.blob("sm_mid", (0.35, 0.35, 0.32), (0.02, 0, 0.98), m["snow"], col, subdiv=2, seed=2, jitter=0.03),
        dt.blob("sm_head", (0.25, 0.25, 0.24), (0.03, -0.01, 1.47), m["snow"], col, subdiv=2, seed=3, jitter=0.02),
        dt.cylinder("sm_nose", 0.045, 0.24, (0.03, -0.33, 1.47), carrot, col, sides=6, rot=(90, 0, 0), radius_top=0.005),
    ]
    for i, x in enumerate((-0.09, 0.12)):
        parts.append(dt.octa(f"sm_eye{i}", 0.035, (x, -0.21, 1.55), coal, col))
    for i, z in enumerate((1.08, 0.92, 0.6)):
        parts.append(dt.octa(f"sm_button{i}", 0.035, (0.02, -0.34 + (0.02 if i < 2 else -0.08), z), coal, col))
    # scarf: ring + hanging tail
    parts.append(dt.cylinder("sm_scarf", 0.27, 0.1, (0.03, 0, 1.26), m["fabric_red"], col, sides=10, smooth=False))
    parts.append(dt.box("sm_scarf_tail", (0.11, 0.05, 0.34), (0.16, -0.24, 1.1), m["fabric_red"], col, rot=(10, 0, -12)))
    # knitted hat
    parts.append(dt.cylinder("sm_hat", 0.2, 0.2, (0.03, -0.01, 1.68), m["wood_pine"], col, sides=8, radius_top=0.06))
    parts.append(dt.blob("sm_pompom", (0.07, 0.07, 0.07), (0.03, -0.01, 1.8), m["snow"], col, subdiv=1))
    # twig arms
    for i, (sx, ang) in enumerate(((-1, 35), (1, -35))):
        parts.append(dt.box(f"sm_arm{i}", (0.55, 0.04, 0.04), (sx * 0.52, 0, 1.08), m["wood_dark"], col, rot=(0, ang, 0)))
        parts.append(dt.box(f"sm_twig{i}", (0.16, 0.03, 0.03), (sx * 0.78, 0, 1.3), m["wood_dark"], col, rot=(0, ang - sx * 40, 0)))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [150, 600], "ground_radius": 1.1}


def _snowballs(prefix, m, col, stages, seed=11):
    """The stacked balls of a snowman (stages 1..3); slightly lumpy, rolled-snow trodden ring at the foot."""
    balls = [((0.5, 0.5, 0.43), (0, 0, 0.37)), ((0.36, 0.36, 0.33), (0.02, 0, 1.0)), ((0.25, 0.25, 0.24), (0.03, -0.01, 1.5))]
    parts = []
    for k in range(stages):
        r, p = balls[k]
        parts.append(dt.blob(f"{prefix}_ball{k}", r, p, m["snow"], col, subdiv=2, seed=seed + k, jitter=0.035))
    parts.append(dt.mound(f"{prefix}_ring", (0.75, 0.75, 0.04), (0, 0, 0), dt.material("snow_trodden", "#C9D6E4"), col, segments=12))
    return parts


def snowman_tophat(col):
    """Classic snowman: black top hat with a red band, green scarf, coal smile, broom under one twig arm."""
    m = dt.std_materials()
    coal = dt.material("stone_coal", "#1E2229", rough=0.9)
    carrot = dt.material("fabric_carrot", "#D9773A", rough=0.8)
    felt = dt.material("fabric_felt_black", "#22242C", rough=0.8)
    green = dt.material("fabric_scarf_green", "#2F6B4F", rough=0.9)
    parts = _snowballs("smb", m, col, 3, seed=21)
    parts.append(dt.cylinder("smb_nose", 0.05, 0.26, (0.03, -0.34, 1.5), carrot, col, sides=6, rot=(90, 0, 0), radius_top=0.005))
    for i, x in enumerate((-0.09, 0.13)):
        parts.append(dt.octa(f"smb_eye{i}", 0.038, (x, -0.21, 1.58), coal, col))
    for i in range(5):
        a = math.radians(-40 + 20 * i)
        parts.append(dt.octa(f"smb_smile{i}", 0.025, (0.03 + math.sin(a) * 0.12, -0.23, 1.42 - math.cos(a) * 0.04), coal, col))
    for i, z in enumerate((1.12, 0.96, 0.66, 0.46)):
        parts.append(dt.octa(f"smb_button{i}", 0.038, (0.02, -0.35 + (0.02 if z > 0.8 else -0.1), z), coal, col))
    parts.append(dt.cylinder("smb_hatbrim", 0.27, 0.035, (0.03, -0.01, 1.71), felt, col, sides=12))
    parts.append(dt.cylinder("smb_hat", 0.18, 0.34, (0.03, -0.01, 1.89), felt, col, sides=12))
    parts.append(dt.cylinder("smb_hatband", 0.185, 0.06, (0.03, -0.01, 1.77), m["fabric_red"], col, sides=12))
    parts.append(dt.blob("smb_holly", (0.05, 0.03, 0.04), (0.14, -0.14, 1.79), m["bulb_red"], col, subdiv=1))
    parts.append(dt.cylinder("smb_scarf", 0.28, 0.11, (0.03, 0, 1.28), green, col, sides=10))
    parts.append(dt.box("smb_scarftail", (0.12, 0.05, 0.4), (-0.14, -0.25, 1.1), green, col, rot=(12, 0, 10)))
    for i, (sx, ang) in enumerate(((-1, 30), (1, -40))):
        parts.append(dt.box(f"smb_arm{i}", (0.58, 0.045, 0.045), (sx * 0.55, 0, 1.1), m["wood_dark"], col, rot=(0, ang, 0)))
        parts.append(dt.box(f"smb_twig{i}", (0.17, 0.03, 0.03), (sx * 0.82, 0, 1.33), m["wood_dark"], col, rot=(0, ang - sx * 40, 0)))
    # a broom leaning in the right arm
    parts.append(dt.cylinder("smb_broom", 0.025, 1.5, (0.62, -0.1, 0.78), m["wood"], col, sides=6, rot=(0, 14, 0)))
    parts.append(dt.cylinder("smb_bristles", 0.13, 0.34, (0.79, -0.1, 0.12), dt.material("wood_straw", "#C9A35A", rough=1.0), col, sides=8, radius_top=0.05, rot=(0, 14, 0)))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [150, 1600], "ground_radius": 1.1}


def snowman_kid(col):
    """Kid-built snowman: two balls, bucket hat, pink earmuffs, button eyes, short stick arms with mittens."""
    m = dt.std_materials()
    coal = dt.material("stone_coal", "#1E2229", rough=0.9)
    carrot = dt.material("fabric_carrot", "#D9773A", rough=0.8)
    pail = dt.material("metal_pail_blue", "#4F7FB8", rough=0.4, metallic=0.4)
    pink = dt.material("fabric_earmuff_pink", "#E8A0B0", rough=0.9)
    parts = [dt.blob("smc_base", (0.42, 0.42, 0.37), (0, 0, 0.32), m["snow"], col, subdiv=2, seed=31, jitter=0.04),
             dt.blob("smc_head", (0.3, 0.3, 0.28), (0.02, 0, 0.86), m["snow"], col, subdiv=2, seed=32, jitter=0.03),
             dt.mound("smc_ring", (0.6, 0.6, 0.04), (0, 0, 0), dt.material("snow_trodden", "#C9D6E4"), col, segments=12)]
    parts.append(dt.cylinder("smc_nose", 0.045, 0.2, (0.02, -0.36, 0.86), carrot, col, sides=6, rot=(90, 0, 0), radius_top=0.005))
    for i, x in enumerate((-0.1, 0.12)):
        parts.append(dt.cylinder(f"smc_eye{i}", 0.04, 0.03, (x, -0.26, 0.95), coal, col, sides=8, rot=(90, 0, 0)))
    parts.append(dt.cylinder("smc_pail", 0.2, 0.22, (0.02, 0, 1.2), pail, col, sides=10, radius_top=0.16, rot=(8, 0, 0)))
    for sx in (-1, 1):
        parts.append(dt.blob(f"smc_muff{sx}", (0.08, 0.06, 0.08), (0.02 + sx * 0.29, 0, 0.9), pink, col, subdiv=1))
        parts.append(dt.box(f"smc_arm{sx}", (0.36, 0.035, 0.035), (sx * 0.5, 0, 0.42), m["wood_dark"], col, rot=(0, -sx * 25, 0)))
        parts.append(dt.blob(f"smc_mitten{sx}", (0.07, 0.05, 0.07), (sx * 0.67, 0, 0.5), m["fabric_red"], col, subdiv=1))
    for i, z in enumerate((0.48, 0.3)):
        parts.append(dt.cylinder(f"smc_button{i}", 0.035, 0.03, (0.0, -0.4 + (0.02 if i == 0 else -0.02), z), m["fabric_red"], col, sides=8, rot=(90, 0, 0)))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [120, 1400], "ground_radius": 0.9}


def snowman_stage(stages):
    """Snowman being built: just the rolled base ball (1) or base + middle (2); the activity swaps these in."""
    def fn(col):
        m = dt.std_materials()
        return _snowballs(f"sms{stages}", m, col, stages, seed=41 + stages), [], [], {"footprint": [1, 1], "tri_budget": [60, 900], "ground_radius": 0.9}
    return fn


FAMILIES = {
    "pine": {"a": ("Pine A", _pine("a")), "b": ("Pine B (small)", _pine("b")), "c": ("Pine C (tall)", _pine("c"))},
    "herotree": {"a": ("Hero tree", hero_tree), "b": ("Town-square tree (grand lights)", lambda col: hero_tree(col, grand=True))},
    "lantern": {"a": ("Lantern post", lantern)},
    "fence": {"a": ("Rail fence", fence)},
    "gift": {"a": ("Gift A", _gift("a")), "b": ("Gift B", _gift("b")), "c": ("Gift C", _gift("c"))},
    "snowman": {"a": ("Snowman", snowman), "b": ("Snowman, top hat and broom", snowman_tophat), "c": ("Kid-built snowman (bucket hat)", snowman_kid),
                "d": ("Snowman build stage 1 (base ball)", snowman_stage(1)), "e": ("Snowman build stage 2 (two balls)", snowman_stage(2))},
}
