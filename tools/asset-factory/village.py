"""DT-15 — Christmas village kit (owner feedback 2026-11-27): distinct buildings, vehicles, tree shapes, street furniture.

Village scale: doors ≈ 1.15, storey ≈ 1.35–1.5, villagers ≈ 0.86 tall (instance scale 0.72), cars ≈ 2 long.
Front faces Blender -Y (engine +Z). Original designs inspired by miniature Christmas-village craft, not copies.
"""
from __future__ import annotations

import math
import random

import bmesh
import bpy
from mathutils import Vector

import dt_common as dt

P = dt.PALETTE


def mats():
    m = dt.std_materials()
    m.update({
        "brick": dt.material("stone_brick", "#9A4E44", rough=0.95),
        "brick_dark": dt.material("stone_brick_dark", "#7A3B36", rough=0.95),
        "trim": dt.material("wood_trim_cream", "#EFE4CF", rough=0.8),
        "slate": dt.material("stone_slate_roof", "#4A5468", rough=0.9),
        "copper": dt.material("metal_copper_green", "#5E9C8A", rough=0.6, metallic=0.3),
        "gold": dt.material("metal_gold", "#E2B45A", rough=0.35, metallic=0.7),
        "blue_wood": dt.material("wood_paint_blue", "#4F6E8E", rough=0.8),
        "green_wood": dt.material("wood_paint_green", "#3E6B57", rough=0.8),
        "cream_wood": dt.material("wood_paint_cream", "#E8D9B8", rough=0.8),
        "black": dt.material("metal_black", "#24262C", rough=0.5, metallic=0.4),
        "tyre": dt.material("fabric_tyre", "#1C1C22", rough=0.9),
        "headlight": dt.material("glass_headlight", "#FFF1C9", emission_hex="#FFE9B0", emission_strength=3.0),
        "taillight": dt.material("glass_taillight", "#D9483B", emission_hex="#FF5040", emission_strength=2.0),
        "wreath": dt.material("pine_wreath", "#2F5A45", rough=0.7),
        "bread": dt.material("fabric_bread", "#C98A4B", rough=0.7),
        "cake": dt.material("fabric_cake_cream", "#F3E3C8", rough=0.7),
        "stain_red": dt.material("glass_stain_red", "#E05A4A", emission_hex="#FF6A4A", emission_strength=2.2),
        "stain_blue": dt.material("glass_stain_blue", "#5A7CE0", emission_hex="#6A8CFF", emission_strength=2.0),
        "stain_gold": dt.material("glass_stain_gold", "#F2C25A", emission_hex="#FFC85A", emission_strength=2.6),
        "warm": dt.material("glass_warm", P["candle"], rough=0.4, emission_hex=P["candle"], emission_strength=3.2),
    })
    return m


def with_frame(m, frame_key):
    """Copy of the material set where window/door frames use another material."""
    c = dict(m)
    c["wood_dark"] = m[frame_key]
    return c


def hull(name, pts, mat, col, smooth=False, bevel=0.0, seg=2):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    for p in pts:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    me.materials.append(mat)
    col.objects.link(obj)
    for p in me.polygons:
        p.use_smooth = smooth
    if bevel:
        dt.bevel(obj, bevel, seg, angle_deg=30)
    return obj


def hip_roof(prefix, w, d, eave_z, pitch, mat, snow, col, oh=0.25, t=0.1, snow_t=0.13, center=(0, 0)):
    """Hip roof (ridge along X) with a rounded snow blanket."""
    cx, cy = center
    hw, hd = w / 2 + oh, d / 2 + oh
    rise = hd * math.tan(math.radians(pitch))
    rl = max(0.05, hw - hd)  # ridge half length
    drop = oh * math.tan(math.radians(pitch))
    ez = eave_z - drop
    pts = [(cx + sx * hw, cy + sy * hd, ez) for sx in (-1, 1) for sy in (-1, 1)]
    pts += [(cx + sx * hw, cy + sy * hd, ez + t) for sx in (-1, 1) for sy in (-1, 1)]
    pts += [(cx - rl, cy, eave_z + rise - drop + t), (cx + rl, cy, eave_z + rise - drop + t)]
    parts = [hull(f"{prefix}_roof", pts, mat, col)]
    s = 0.04
    spts = [(cx + sx * (hw + s), cy + sy * (hd + s), ez + t - 0.02) for sx in (-1, 1) for sy in (-1, 1)]
    spts += [(cx + sx * (hw - 0.15), cy + sy * (hd - 0.15), ez + t + snow_t) for sx in (-1, 1) for sy in (-1, 1)]
    spts += [(cx - rl, cy, eave_z + rise - drop + t + snow_t), (cx + rl, cy, eave_z + rise - drop + t + snow_t)]
    parts.append(hull(f"{prefix}_roofsnow", spts, snow, col, smooth=True, bevel=0.06, seg=2))
    return parts, eave_z + rise - drop + t


def arched(prefix, w, h, loc, mat, col, depth=0.06, facing="-Y", segs=6):
    """Arched opening (window / door) as a thin prism facing ±Y or ±X."""
    r = w / 2
    o = dt.prism(f"{prefix}", [(-r, 0.0), (r, 0.0)] + [(math.cos(i * math.pi / segs) * r, h - r + math.sin(i * math.pi / segs) * r) for i in range(segs + 1)],
                 depth, loc, mat, col, axis="Y" if facing in ("-Y", "+Y") else "X", bev=0.0)
    return o


def awning(prefix, width, depth, top_z, front_y, x, mats_, col, colors=("fabric_red", "trim"), stripes=7):
    parts = []
    sw = width / stripes
    ang = 22
    for i in range(stripes):
        mat = mats_[colors[i % 2]]
        cx = x - width / 2 + sw * (i + 0.5)
        parts.append(dt.box(f"{prefix}_s{i}", (sw, depth, 0.04), (cx, front_y - depth / 2 * math.cos(math.radians(ang)), top_z - depth / 2 * math.sin(math.radians(ang))),
                            mat, col, rot=(ang, 0, 0), bev=0.0))
        parts.append(dt.blob(f"{prefix}_v{i}", (sw * 0.5, 0.02, 0.07), (cx, front_y - depth * math.cos(math.radians(ang)) - 0.01, top_z - depth * math.sin(math.radians(ang)) - 0.04),
                             mat, col, subdiv=1))
    parts.append(dt.snow_slab(f"{prefix}_snow", width - 0.06, depth * 0.85, 0.06, (x, front_y - depth * 0.5, top_z - depth * 0.42 * math.sin(math.radians(ang)) + 0.05),
                              (ang, 0, 0), mats_["snow"], col, round_r=0.03))
    return parts


def hanging_sign(prefix, loc, mats_, col, board="fabric_red", icon=None):
    x, y, z = loc
    parts = [dt.box(f"{prefix}_arm", (0.05, 0.55, 0.05), (x, y - 0.27, z), mats_["black"], col, bev=0.0),
             dt.box(f"{prefix}_board", (0.06, 0.42, 0.34), (x, y - 0.4, z - 0.24), mats_[board], col, bev=0.015),
             dt.box(f"{prefix}_bsnow", (0.08, 0.38, 0.03), (x, y - 0.4, z - 0.055), mats_["snow"], col, bev=0.0, smooth=True)]
    if icon == "bread":
        parts.append(dt.blob(f"{prefix}_icon", (0.05, 0.13, 0.07), (x - 0.04, y - 0.4, z - 0.24), mats_["bread"], col, subdiv=1))
    elif icon == "star":
        pts = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.11 if i % 2 == 0 else 0.05), math.sin(math.pi / 2 + i * math.pi / 5) * (0.11 if i % 2 == 0 else 0.05)) for i in range(10)]
        o = dt.prism(f"{prefix}_icon", pts, 0.03, (x - 0.045, y - 0.4, z - 0.24), mats_["gold"], col, axis="Y", bev=0.0)
        o.rotation_euler = (0, 0, math.radians(90))
        parts.append(o)
    elif icon == "letter":
        parts.append(dt.box(f"{prefix}_icon", (0.02, 0.2, 0.13), (x - 0.04, y - 0.4, z - 0.24), mats_["trim"], col, bev=0.0))
    return parts


def wreath(prefix, loc, col, m, r=0.16):
    parts = []
    x, y, z = loc
    for i in range(10):
        a = i * 2 * math.pi / 10
        parts.append(dt.blob(f"{prefix}_{i}", (0.06, 0.04, 0.06), (x + math.cos(a) * r, y, z + math.sin(a) * r), m["wreath"], col, subdiv=1))
    parts.append(dt.blob(f"{prefix}_bow", (0.06, 0.03, 0.04), (x, y - 0.02, z - r), m["fabric_red"], col, subdiv=1))
    for i in range(3):
        a = i * 2.1 + 0.6
        parts.append(dt.octa(f"{prefix}_berry{i}", 0.025, (x + math.cos(a) * r, y - 0.04, z + math.sin(a) * r), m["bulb_red"], col))
    return parts


def chimney(prefix, x, y, z0, h, mat, m, col, w=0.42):
    parts = [dt.box(f"{prefix}", (w, w, h), (x, y, z0 + h / 2), mat, col, bev=0.03)]
    parts += dt.open_flue(f"{prefix}_top", x, y, z0 + h, w, m, col)
    return parts, (x, y, z0 + h + 0.15)


def ground_snow(prefix, w, d, m, col):
    return [dt.mound(f"{prefix}_drift{i}", (rx, ry, 0.12), (x, y, 0), m["snow"], col) for i, (x, y, rx, ry) in
            enumerate(((w / 2 + 0.05, -d / 2 + 0.3, 0.3, 0.5), (-w / 2 - 0.05, d / 2 - 0.4, 0.25, 0.6), (w / 2, d / 2, 0.35, 0.3)))]


# ============================================================================================== buildings
def bakery(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D, G, U = 3.6, 3.0, 1.55, 1.35
    fy = -D / 2
    parts.append(dt.box("bk_plinth", (W + 0.12, D + 0.12, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.03))
    parts.append(dt.box("bk_ground", (W, D, G - 0.2), (0, 0, 0.2 + (G - 0.2) / 2), m["cream_wood"], col, bev=0.03))
    parts.append(dt.box("bk_upper", (W, D, U), (0, 0, G + U / 2), m["brick"], col, bev=0.03))
    parts.append(dt.box("bk_cornice", (W + 0.14, D + 0.14, 0.12), (0, 0, G), m["trim"], col, bev=0.02))
    for sx in (-1, 1):
        parts.append(dt.box(f"bk_pilaster{sx}", (0.16, 0.1, G - 0.2), (sx * (W / 2 - 0.08), fy - 0.03, 0.2 + (G - 0.2) / 2), m["trim"], col))
    # big display window with loaves and a cake silhouetted against warm light
    sw, sh, sz = 1.9, 0.9, 0.85
    parts.append(dt.box("bk_shop_frame", (sw + 0.14, 0.08, sh + 0.14), (-0.55, fy - 0.02, sz), m["green_wood"], col))
    parts.append(dt.box("bk_shop_glass", (sw, 0.06, sh), (-0.55, fy - 0.01, sz), m["warm"], col, bev=0.0))
    for i in range(3):
        parts.append(dt.box(f"bk_mull{i}", (0.04, 0.07, sh), (-0.55 - sw / 2 + sw * (i + 1) / 4, fy - 0.04, sz), m["green_wood"], col, bev=0.0))
    parts.append(dt.box("bk_shelf", (sw, 0.18, 0.05), (-0.55, fy - 0.1, sz - sh / 2 + 0.1), m["wood"], col, bev=0.0))
    rng = random.Random(5)
    for i in range(6):
        x = -0.55 - sw / 2 + 0.22 + i * 0.29
        if i == 3:
            parts.append(dt.cylinder("bk_cake", 0.11, 0.12, (x, fy - 0.12, sz - sh / 2 + 0.19), m["cake"], col, sides=10))
            parts.append(dt.octa("bk_cherry", 0.03, (x, fy - 0.12, sz - sh / 2 + 0.28), m["bulb_red"], col))
        else:
            parts.append(dt.blob(f"bk_loaf{i}", (0.11, 0.06, 0.06 + rng.uniform(0, 0.02)), (x, fy - 0.12, sz - sh / 2 + 0.17), m["bread"], col, subdiv=1))
    parts.append(dt.box("bk_sill", (sw + 0.2, 0.16, 0.06), (-0.55, fy - 0.08, sz - sh / 2 - 0.08), m["trim"], col))
    parts.append(dt.box("bk_sillsnow", (sw + 0.15, 0.13, 0.04), (-0.55, fy - 0.09, sz - sh / 2 - 0.035), m["snow"], col, bev=0.0, smooth=True))
    # door with glass and step
    parts += dt.door("bk_door", 0.62, 1.15, (1.1, fy - 0.02, 0.2), "-Y", m, paint="wood_cranberry", col=col)
    parts.append(dt.box("bk_doorglass", (0.36, 0.03, 0.38), (1.1, fy - 0.08, 0.98), m["warm"], col, bev=0.0))
    parts += wreath("bk_wreath", (1.1, fy - 0.1, 1.55), col, m)
    # striped awning over the window
    parts += awning("bk_awn", sw + 0.35, 0.75, sz + sh / 2 + 0.28, fy - 0.03, -0.55, m, col)
    # upper floor: sash windows with flower boxes (snowy)
    fm = with_frame(m, "trim")
    for i, x in enumerate((-1.05, 0.0, 1.05)):
        parts += dt.window(f"bk_wu{i}", 0.46, 0.62, (x, fy - 0.02, G + 0.68), "-Y", fm, col=col)
        parts.append(dt.box(f"bk_box{i}", (0.56, 0.16, 0.12), (x, fy - 0.1, G + 0.26), m["green_wood"], col, bev=0.0))
        parts.append(dt.mound(f"bk_boxsnow{i}", (0.26, 0.07, 0.05), (x, fy - 0.1, G + 0.32), m["snow"], col, segments=6))
    # side shop window on +X
    parts += dt.window("bk_ws", 0.6, 0.6, (W / 2 + 0.02, 0.3, 0.95), "+X", with_frame(m, "green_wood"), col=col)
    parts += dt.window("bk_wsu", 0.5, 0.6, (W / 2 + 0.02, 0.3, G + 0.68), "+X", fm, col=col)
    # hip roof + dormer + chimney (oven smoke)
    roof, top = hip_roof("bk", W, D, G + U, 38, m["slate"], m["snow"], col, oh=0.22)
    parts += roof
    c, smoke = chimney("bk_chim", -1.0, 0.55, G + U - 0.2, 1.85, m["brick_dark"], m, col)
    parts += c
    sockets.append(dt.empty("socket_smoke", smoke, col))
    parts += hanging_sign("bk_sign", (W / 2 + 0.02, fy + 0.25, G - 0.05), m, col, board="cream_wood", icon="bread")
    parts += dt.string_lights("bk_lights", Vector((-W / 2, fy - 0.12, G + 0.05)), Vector((W / 2, fy - 0.12, G + 0.05)), 14, 0.08, m, col)
    parts += ground_snow("bk", W, D, m, col)
    for n, p in (("socket_light_shop", (-0.55, fy - 0.6, 0.9)), ("socket_light_door", (1.1, fy - 0.6, 1.0))):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 30, 0.3))
    return parts, sockets, lights, {"footprint": [4, 3], "tri_budget": [400, 6000], "ground_radius": 3.6}


def tudor(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D, G, U = 3.8, 3.0, 1.45, 1.3
    fy = -D / 2
    parts.append(dt.box("td_plinth", (W + 0.12, D + 0.12, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.03))
    parts.append(dt.box("td_ground", (W, D, G - 0.2), (0, 0, 0.2 + (G - 0.2) / 2), m["stone_warm"], col, bev=0.03))
    # jettied upper floor in white plaster with dark timber pattern
    parts.append(dt.box("td_jetty", (W + 0.3, D + 0.3, 0.14), (0, 0, G + 0.07), m["wood_dark"], col))
    parts.append(dt.box("td_upper", (W + 0.24, D + 0.24, U), (0, 0, G + 0.14 + U / 2), m["plaster"], col, bev=0.02))
    fyu = fy - 0.12
    for i in range(7):
        x = -W / 2 - 0.12 + i * (W + 0.24) / 6
        parts.append(dt.box(f"td_stud{i}", (0.09, 0.06, U), (x, fyu - 0.01, G + 0.14 + U / 2), m["wood_dark"], col, bev=0.0))
    for i, (x, ang) in enumerate(((-1.5, 38), (-0.85, -38), (0.85, 38), (1.5, -38))):
        parts.append(dt.box(f"td_brace{i}", (0.08, 0.06, 0.85), (x, fyu - 0.02, G + 0.6), m["wood_dark"], col, rot=(0, ang, 0), bev=0.0))
    parts.append(dt.box("td_rail", (W + 0.24, 0.07, 0.08), (0, fyu - 0.02, G + 0.14 + U - 0.05), m["wood_dark"], col, bev=0.0))
    # cross-gabled roof: main ridge along X plus a front gable
    roof = dt.gable_roof("td", D + 0.24, W + 0.24, G + 0.14 + U, 52, m["roof_dark"], m["snow"], col, axis="X", eave_oh=0.25,
                         gable_oh=0.2, drips=2, seed=61, fascia_mat=m["wood_dark"])
    parts += roof["parts"]
    gz = G + 0.14 + U
    prof = [(-0.9, gz), (0.9, gz), (0, gz + 1.25)]
    parts.append(dt.prism("td_fgable", prof, 1.4, (0.6, fy - 0.2, 0), m["plaster"], col, axis="Y", bev=0.0))
    fg = dt.gable_roof("td_fg", 1.8, 1.5, gz, 54, m["roof_dark"], m["snow"], col, axis="Y", center=(0.6, fy - 0.3), eave_oh=0.18,
                       gable_oh=0.12, drips=1, seed=63, fascia_mat=m["wood_dark"], snow_seg=1)
    parts += fg["parts"]
    parts.append(dt.box("td_fgpost", (0.08, 0.06, 1.0), (0.6, fy - 0.92, gz + 0.45), m["wood_dark"], col, bev=0.0))
    lead = with_frame(m, "wood_dark")
    parts += dt.window("td_wf", 0.5, 0.55, (0.6, fy - 0.95, gz + 0.4), "-Y", lead, col=col)
    for i, x in enumerate((-1.2, -0.3)):
        parts += dt.window(f"td_wu{i}", 0.46, 0.55, (x, fyu - 0.02, G + 0.8), "-Y", lead, col=col)
    # ground floor: arched door, leaded bay
    parts.append(arched("td_doorarch", 0.78, 1.25, (-0.9, fy - 0.01, 0.2), m["stone"], col, depth=0.08))
    parts += dt.door("td_door", 0.6, 1.1, (-0.9, fy - 0.04, 0.2), "-Y", m, paint="wood_dark", col=col)
    parts += wreath("td_wreath", (-0.9, fy - 0.12, 0.98), col, m, r=0.13)
    parts.append(dt.box("td_bay", (1.3, 0.4, 0.8), (0.75, fy - 0.2, 0.85), m["wood_dark"], col, bev=0.02))
    parts.append(dt.box("td_bayglass", (1.15, 0.06, 0.6), (0.75, fy - 0.41, 0.88), m["warm"], col, bev=0.0))
    for i in range(3):
        parts.append(dt.box(f"td_baym{i}", (0.04, 0.07, 0.6), (0.75 - 0.4 + i * 0.4, fy - 0.43, 0.88), m["wood_dark"], col, bev=0.0))
    parts.append(dt.box("td_baysnow", (1.36, 0.46, 0.06), (0.75, fy - 0.2, 1.28), m["snow"], col, bev=0.025, seg=2, smooth=True))
    parts += dt.window("td_ws", 0.5, 0.55, (W / 2 + 0.02, 0.2, 0.85), "+X", lead, col=col)
    parts += dt.window("td_wsu", 0.5, 0.55, (W / 2 + 0.14, 0.2, G + 0.8), "+X", lead, col=col)
    c, smoke = chimney("td_chim", -1.35, 0.6, G + 0.5, 2.9, m["brick"], m, col, w=0.5)
    parts += c
    sockets.append(dt.empty("socket_smoke", smoke, col))
    parts += ground_snow("td", W, D, m, col)
    for n, p in (("socket_light_door", (-0.9, fy - 0.6, 1.0)), ("socket_light_bay", (0.75, fy - 0.8, 0.9))):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 26, 0.3))
    return parts, sockets, lights, {"footprint": [4, 3], "tri_budget": [400, 6000], "ground_radius": 3.6}


def church(col):
    m = mats()
    stone = dt.material("stone_church", "#A7A1B8", rough=0.95)
    parts, sockets, lights = [], [], []
    W, L, H = 3.0, 4.6, 2.6
    parts.append(dt.box("ch_plinth", (W + 0.2, L + 0.2, 0.25), (0, 0.6, 0.125), m["stone"], col, bev=0.04))
    parts.append(dt.box("ch_nave", (W, L, H), (0, 0.6, H / 2 + 0.2), stone, col, bev=0.04))
    roof = dt.gable_roof("ch", W, L, H + 0.2, 52, m["slate"], m["snow"], col, axis="Y", center=(0, 0.6), eave_oh=0.25, gable_oh=0.22,
                         drips=2, seed=71, fascia_mat=m["wood_dark"])
    parts += roof["parts"]
    # stained-glass arched windows along the +X side
    for i, y in enumerate((-0.6, 0.6, 1.8)):
        mat = (m["stain_red"], m["stain_blue"], m["stain_gold"])[i % 3]
        parts.append(arched(f"ch_win{i}", 0.5, 1.3, (W / 2 + 0.02, y, 0.95), mat, col, depth=0.06, facing="+X"))
        parts.append(arched(f"ch_winf{i}", 0.62, 1.42, (W / 2 + 0.005, y, 0.9), stone, col, depth=0.05, facing="+X"))
    # tower at the front (-Y) with belfry and copper spire
    TW, TH = 1.5, 4.6
    ty = -L / 2 + 0.6 - TW / 2 + 0.1
    parts.append(dt.box("ch_tower", (TW, TW, TH), (0, ty, TH / 2 + 0.2), stone, col, bev=0.04))
    parts.append(dt.box("ch_belt", (TW + 0.1, TW + 0.1, 0.12), (0, ty, TH - 1.1), m["stone"], col, bev=0.02))
    for f, (fx, fy_) in (("-Y", (0, ty - TW / 2 - 0.01)), ("+X", (TW / 2 + 0.01, ty))):
        parts.append(arched(f"ch_belfry{f}", 0.55, 0.85, (fx, fy_, TH - 0.95), m["black"], col, depth=0.05, facing=f))
    parts.append(dt.box("ch_towertop", (TW + 0.16, TW + 0.16, 0.14), (0, ty, TH + 0.27), m["stone"], col, bev=0.02))
    parts.append(dt.cylinder("ch_spire", TW * 0.62, 2.6, (0, ty, TH + 0.34 + 1.3), m["copper"], col, sides=8, radius_top=0.02, rot=(0, 0, 22.5)))
    parts.append(dt.cylinder("ch_spiresnow", TW * 0.5, 0.7, (0, ty, TH + 0.34 + 0.55), m["snow"], col, sides=8, radius_top=TW * 0.36, rot=(0, 0, 22.5), smooth=True))
    star = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.2 if i % 2 == 0 else 0.09), math.sin(math.pi / 2 + i * math.pi / 5) * (0.2 if i % 2 == 0 else 0.09)) for i in range(10)]
    st = dt.prism("ch_star", star, 0.05, (0, ty, TH + 3.1), m["gold"], col, axis="Y", bev=0.0)
    st.rotation_euler = (0, 0, math.radians(45))
    parts.append(st)
    # big arched double door + steps + rose window
    fy = ty - TW / 2
    parts.append(arched("ch_doorframe", 0.95, 1.45, (0, fy - 0.02, 0.25), m["stone"], col, depth=0.08))
    parts.append(arched("ch_door", 0.78, 1.32, (0, fy - 0.05, 0.25), m["wood_cranberry"], col, depth=0.06))
    parts += wreath("ch_wreath", (0, fy - 0.1, 1.1), col, m, r=0.15)
    for i in range(3):
        parts.append(dt.box(f"ch_step{i}", (1.4 - i * 0.2, 0.3, 0.12), (0, fy - 0.55 + i * 0.15, 0.06 + i * 0.12), m["stone"], col, bev=0.02))
    parts.append(dt.cylinder("ch_rose", 0.32, 0.06, (0, fy - 0.02, 2.4), m["stain_gold"], col, sides=12, rot=(90, 0, 0)))
    parts.append(dt.cylinder("ch_roseframe", 0.38, 0.05, (0, fy - 0.005, 2.4), m["stone"], col, sides=12, rot=(90, 0, 0)))
    # festive lights (owner: "trang hoàng lộng lẫy có đèn trang trí"): scalloped strings under both eaves and up
    # the back gable, strings down the tower corners, a spiral up the spire, a lit garland arch over the door
    p52 = math.radians(52)
    eave_z = H + 0.2
    ex = W / 2 + 0.25 * math.cos(p52) + 0.04
    ez = eave_z - 0.25 * math.sin(p52) - 0.05
    ridge = eave_z + (W / 2) * math.tan(p52)
    y0, y1 = ty + TW / 2 + 0.05, L / 2 + 0.6 + 0.2
    for sx in (-1, 1):
        for k in range(4):
            a = Vector((sx * ex, y0 + (y1 - y0) * k / 4, ez))
            b = Vector((sx * ex, y0 + (y1 - y0) * (k + 1) / 4, ez))
            parts += dt.string_lights(f"ch_eave{sx}_{k}", a, b, 7, 0.14, m, col)
        parts += dt.string_lights(f"ch_rake{sx}", Vector((sx * ex, y1 + 0.03, ez)), Vector((0, y1 + 0.03, ridge + 0.08)), 10, 0.02, m, col)
    for cxs in (-1, 1):
        for cys in (-1, 1):
            parts += dt.string_lights(f"ch_tc{cxs}{cys}", Vector((cxs * (TW / 2 + 0.03), ty + cys * (TW / 2 + 0.03), TH - 1.2)),
                                      Vector((cxs * (TW / 2 + 0.03), ty + cys * (TW / 2 + 0.03), 0.45)), 11, 0.0, m, col)
    cycle = ["bulb_red", "bulb_amber", "bulb_green", "bulb_amber"]
    sz0 = TH + 0.4
    for i in range(36):
        t = i / 35
        rr = TW * 0.6 * (1 - t) + 0.06
        a = t * 3.5 * 2 * math.pi
        parts.append(dt.octa(f"ch_spirebulb{i}", 0.045, (math.cos(a) * rr, ty + math.sin(a) * rr, sz0 + t * 2.3), m[cycle[i % 4]], col))
    fir = dt.material("pine_garland", "#2F5E4A", rough=0.9)
    for i in range(15):
        a = math.pi * i / 14
        p = (math.cos(a) * 0.62, fy - 0.12, 1.08 + math.sin(a) * 0.72)
        parts.append(dt.blob(f"ch_garland{i}", (0.085, 0.06, 0.085), p, fir, col, subdiv=1))
        if i % 2 == 0:
            parts.append(dt.octa(f"ch_garbulb{i}", 0.04, (p[0], p[1] - 0.07, p[2]), m[cycle[i % 4]], col))
    parts += ground_snow("ch", W, L, m, col)
    for n, p in (("socket_light_door", (0, fy - 0.9, 1.0)), ("socket_light_side", (W / 2 + 0.6, 0.6, 1.4))):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 30, 0.3))
    return parts, sockets, lights, {"footprint": [4, 6], "tri_budget": [400, 9000], "ground_radius": 4.4}


def cathedral(col):
    """Town-square cathedral (owner 2026-11-27: "wider, not taller; sparkle more"). Cross plan with a broad transept,
    twin front towers with copper spires and stars, an apse, glowing stained glass and a big rose window; every
    eave, rake and ridge strung with bulbs (they twinkle in the shader), icicle lights on the front eaves, spiral
    lights up both spires and a lit garland arch over the door. Front is -Y."""
    m = mats()
    stone = dt.material("stone_church", "#A7A1B8", rough=0.95)
    white = dt.material("glass_bulb_white", "#F4F1E6", emission_hex="#FFF4DA", emission_strength=5.5)
    B = {"r": m["bulb_red"], "a": m["bulb_amber"], "g": m["bulb_green"], "w": white}
    cyc = ["r", "w", "a", "g", "w", "a"]
    parts, sockets, lights = [], [], []
    n_bulb = [0]

    def bulb(p, key=None, size=0.055):
        k = key or cyc[n_bulb[0] % len(cyc)]
        parts.append(dt.octa(f"cb_b{n_bulb[0]}", size, p, B[k], col))
        n_bulb[0] += 1

    def string(a, b, count, sag=0.0, key=None, size=0.055):
        a, b = Vector(a), Vector(b)
        for i in range(count):
            t = (i + 0.5) / count
            p = a.lerp(b, t)
            p.z -= sag * 4 * t * (1 - t)
            bulb(tuple(p), key, size)

    W, H = 5.0, 3.2
    ny0, ny1 = -3.4, 4.6
    nyc, L = (ny0 + ny1) / 2, ny1 - ny0
    TX, TD, TY = 9.6, 2.8, 1.9
    PITCH = 46
    p = math.radians(PITCH)
    rise_n = (W / 2) * math.tan(p)
    rise_t = (TD / 2) * math.tan(p)
    eave = H + 0.2
    # body: plinths, nave, transept, attic gables, apse
    parts.append(dt.box("cb_plinth", (W + 0.3, L + 0.3, 0.25), (0, nyc, 0.125), m["stone"], col, bev=0.04))
    parts.append(dt.box("cb_tplinth", (TX + 0.3, TD + 0.3, 0.25), (0, TY, 0.125), m["stone"], col, bev=0.04))
    parts.append(dt.box("cb_nave", (W, L, H), (0, nyc, H / 2 + 0.2), stone, col, bev=0.04))
    parts.append(dt.box("cb_transept", (TX, TD, H), (0, TY, H / 2 + 0.2), stone, col, bev=0.04))
    parts.append(dt.prism("cb_nattic", [(-W / 2, 0), (W / 2, 0), (0, rise_n)], L - 0.02, (0, nyc, eave), stone, col, axis="Y", bev=0.0))
    parts.append(dt.prism("cb_tattic", [(-TD / 2, 0), (TD / 2, 0), (0, rise_t)], TX - 0.02, (0, TY, eave), stone, col, axis="X", bev=0.0))
    nroof = dt.gable_roof("cbn", W, L, eave, PITCH, m["slate"], m["snow"], col, axis="Y", center=(0, nyc), eave_oh=0.25, gable_oh=0.2,
                          drips=3, seed=81, fascia_mat=m["wood_dark"])
    troof = dt.gable_roof("cbt", TD, TX, eave, PITCH, m["slate"], m["snow"], col, axis="X", center=(0, TY), eave_oh=0.25, gable_oh=0.2,
                          drips=3, seed=83, fascia_mat=m["wood_dark"])
    parts += nroof["parts"] + troof["parts"]
    ridge_n, ridge_t = nroof["ridge_z"], troof["ridge_z"]
    AR = W / 2 - 0.25
    parts.append(dt.cylinder("cb_apse", AR, H, (0, ny1, H / 2 + 0.2), stone, col, sides=14))
    parts.append(dt.cylinder("cb_apseroof", AR + 0.25, 1.7, (0, ny1, eave + 0.85), m["slate"], col, sides=14, radius_top=0.12))
    parts.append(dt.cylinder("cb_apsesnow", AR + 0.2, 0.9, (0, ny1, eave + 0.55), m["snow"], col, sides=14, radius_top=AR * 0.55, smooth=True))
    # stained glass: nave sides, transept ends, apse
    glass = (m["stain_red"], m["stain_blue"], m["stain_gold"])
    k = 0
    for sx in (-1, 1):
        f = "+X" if sx > 0 else "-X"
        for y in (-1.9, -0.55, 3.95):
            parts.append(arched(f"cb_win{sx}{k}", 0.6, 1.75, (sx * (W / 2 + 0.02), y, 0.95), glass[k % 3], col, depth=0.06, facing=f))
            parts.append(arched(f"cb_winf{sx}{k}", 0.74, 1.88, (sx * (W / 2 + 0.005), y, 0.9), m["stone"], col, depth=0.05, facing=f))
            k += 1
        parts.append(arched(f"cb_twin{sx}", 1.0, 2.3, (sx * (TX / 2 + 0.02), TY, 0.7), glass[(k + 1) % 3], col, depth=0.06, facing=f))
        parts.append(arched(f"cb_twinf{sx}", 1.16, 2.45, (sx * (TX / 2 + 0.005), TY, 0.64), m["stone"], col, depth=0.05, facing=f))
        parts.append(dt.cylinder(f"cb_trose{sx}", 0.42, 0.06, (sx * (TX / 2 + 0.02), TY, eave + 0.55), m["stain_gold"], col, sides=12, rot=(0, 90, 0)))
    # twin towers with belfries, spires and stars
    TW, TH = 1.9, 6.4
    tyc = ny0 - 0.15
    star_mat = dt.material("glass_star", dt.PALETTE["candle"], rough=0.3, emission_hex=dt.PALETTE["amber"], emission_strength=3.5)
    star_pts = [(math.cos(math.pi / 2 + i * math.pi / 5) * (0.3 if i % 2 == 0 else 0.13), math.sin(math.pi / 2 + i * math.pi / 5) * (0.3 if i % 2 == 0 else 0.13)) for i in range(10)]
    for sx in (-1, 1):
        tx = sx * (W / 2 + TW / 2 - 0.4)
        parts.append(dt.box(f"cb_tower{sx}", (TW, TW, TH), (tx, tyc, TH / 2 + 0.2), stone, col, bev=0.04))
        parts.append(dt.box(f"cb_tbelt{sx}", (TW + 0.12, TW + 0.12, 0.14), (tx, tyc, TH - 1.3), m["stone"], col, bev=0.02))
        parts.append(dt.box(f"cb_ttop{sx}", (TW + 0.18, TW + 0.18, 0.16), (tx, tyc, TH + 0.28), m["stone"], col, bev=0.02))
        side = "+X" if sx > 0 else "-X"
        parts.append(arched(f"cb_belF{sx}", 0.62, 0.95, (tx, tyc - TW / 2 - 0.01, TH - 1.15), m["black"], col, depth=0.05, facing="-Y"))
        parts.append(arched(f"cb_belS{sx}", 0.62, 0.95, (tx + sx * (TW / 2 + 0.01), tyc, TH - 1.15), m["black"], col, depth=0.05, facing=side))
        parts.append(arched(f"cb_tlan{sx}", 0.42, 1.25, (tx, tyc - TW / 2 - 0.01, 2.4), m["stain_blue"], col, depth=0.05, facing="-Y"))
        parts += wreath(f"cb_twr{sx}", (tx, tyc - TW / 2 - 0.08, 1.55), col, m, r=0.18)
        sz0 = TH + 0.36
        parts.append(dt.cylinder(f"cb_spire{sx}", TW * 0.6, 3.2, (tx, tyc, sz0 + 1.6), m["copper"], col, sides=8, radius_top=0.02, rot=(0, 0, 22.5)))
        parts.append(dt.cylinder(f"cb_spiresnow{sx}", TW * 0.5, 0.8, (tx, tyc, sz0 + 0.6), m["snow"], col, sides=8, radius_top=TW * 0.34, rot=(0, 0, 22.5), smooth=True))
        st = dt.prism(f"cb_star{sx}", star_pts, 0.07, (tx, tyc, sz0 + 3.45), star_mat, col, axis="Y", bev=0.0)
        st.rotation_euler = (0, 0, math.radians(45))
        parts.append(st)
        # lights: tower corners, a square ring on the belt and the top, spire spiral
        for cxs in (-1, 1):
            for cys in (-1, 1):
                string((tx + cxs * (TW / 2 + 0.03), tyc + cys * (TW / 2 + 0.03), TH - 1.4), (tx + cxs * (TW / 2 + 0.03), tyc + cys * (TW / 2 + 0.03), 0.45), 16)
        for z in (TH - 1.2, TH + 0.4):
            h = TW / 2 + 0.1
            corners = [(tx - h, tyc - h), (tx + h, tyc - h), (tx + h, tyc + h), (tx - h, tyc + h)]
            for i in range(4):
                a, b = corners[i], corners[(i + 1) % 4]
                string((a[0], a[1], z), (b[0], b[1], z), 6, 0.05)
        for i in range(48):
            t = i / 47
            rr = TW * 0.58 * (1 - t) + 0.05
            a = t * 4.0 * 2 * math.pi + (0 if sx < 0 else math.pi)
            bulb((tx + math.cos(a) * rr, tyc + math.sin(a) * rr, sz0 + 0.1 + t * 2.9))
    # front: door, steps, rose window, garland arch
    fy = ny0
    parts.append(arched("cb_doorframe", 1.6, 2.4, (0, fy - 0.02, 0.25), m["stone"], col, depth=0.08))
    parts.append(arched("cb_door", 1.3, 2.2, (0, fy - 0.05, 0.25), m["wood_cranberry"], col, depth=0.06))
    parts += wreath("cb_wreath", (0, fy - 0.1, 1.75), col, m, r=0.2)
    for i in range(3):
        parts.append(dt.box(f"cb_step{i}", (2.6 - i * 0.3, 0.35, 0.12), (0, fy - 0.6 + i * 0.17, 0.06 + i * 0.12), m["stone"], col, bev=0.02))
    parts.append(dt.cylinder("cb_rose", 0.78, 0.06, (0, fy - 0.02, eave + 1.0), m["stain_gold"], col, sides=16, rot=(90, 0, 0)))
    parts.append(dt.cylinder("cb_roseframe", 0.9, 0.05, (0, fy - 0.005, eave + 1.0), m["stone"], col, sides=16, rot=(90, 0, 0)))
    for i in range(16):
        a = 2 * math.pi * i / 16
        bulb((math.cos(a) * 0.98, fy - 0.08, eave + 1.0 + math.sin(a) * 0.98), "w" if i % 2 else "a", 0.045)
    fir = dt.material("pine_garland", "#2F5E4A", rough=0.9)
    for i in range(19):
        a = math.pi * i / 18
        pp = (math.cos(a) * 0.95, fy - 0.12, 1.45 + math.sin(a) * 1.05)
        parts.append(dt.blob(f"cb_garland{i}", (0.1, 0.07, 0.1), pp, fir, col, subdiv=1))
        bulb((pp[0], pp[1] - 0.08, pp[2]))
    # strings along every eave (scalloped), the rakes and the ridges
    ex = W / 2 + 0.25 * math.cos(p) + 0.04
    ez = eave - 0.25 * math.sin(p) - 0.05
    for sx in (-1, 1):
        for (y0, y1) in ((tyc + TW / 2 + 0.05, TY - TD / 2 - 0.3), (TY + TD / 2 + 0.3, ny1 + 0.2)):
            segs = max(1, int(round((y1 - y0) / 1.1)))
            for s in range(segs):
                string((sx * ex, y0 + (y1 - y0) * s / segs, ez), (sx * ex, y0 + (y1 - y0) * (s + 1) / segs, ez), 7, 0.14)
        tex = TX / 2 + 0.22
        tey = TD / 2 + 0.25 * math.cos(p) + 0.04
        for yy in (TY - tey, TY + tey):
            segs = 3
            for s in range(segs):
                xa = sx * (W / 2 + 0.3 + (tex - W / 2 - 0.3) * s / segs)
                xb = sx * (W / 2 + 0.3 + (tex - W / 2 - 0.3) * (s + 1) / segs)
                string((xa, yy, ez), (xb, yy, ez), 7, 0.14)
        string((sx * (tex + 0.03), TY - tey, ez), (sx * (tex + 0.03), TY, ridge_t + 0.08), 9, 0.02)
        string((sx * (tex + 0.03), TY + tey, ez), (sx * (tex + 0.03), TY, ridge_t + 0.08), 9, 0.02)
        string((sx * ex, ny1 + 0.24, ez), (0, ny1 + 0.24, ridge_n + 0.08), 12, 0.02)
        string((sx * ex, fy - 0.24, ez), (0, fy - 0.24, ridge_n + 0.08), 12, 0.02)
    string((0, tyc + TW / 2, ridge_n + 0.2), (0, ny1, ridge_n + 0.2), 30, 0.0)
    string((-TX / 2, TY, ridge_t + 0.2), (TX / 2, TY, ridge_t + 0.2), 34, 0.0)
    # icicle lights hanging from the front eaves of the transept (cold white, uneven lengths)
    rng = random.Random(1225)
    for sx in (-1, 1):
        x = sx * (W / 2 + 0.4)
        while abs(x) < TX / 2 + 0.1:
            drops = rng.choice((1, 2, 2, 3))
            for d in range(drops):
                bulb((x, TY - TD / 2 - 0.32, ez - 0.08 - d * 0.14), "w", 0.04)
            x += sx * 0.24
    parts += ground_snow("cb", W + 2, L, m, col)
    for n, pp in (("socket_light_door", (0, fy - 1.2, 1.1)), ("socket_light_rose", (0, fy - 0.8, eave + 1.0)),
                  ("socket_light_side_l", (-TX / 2 - 0.7, TY, 1.4)), ("socket_light_side_r", (TX / 2 + 0.7, TY, 1.4))):
        sockets.append(dt.empty(n, pp, col))
        lights.append((pp, 34, 0.3))
    return parts, sockets, lights, {"footprint": [10, 10], "tri_budget": [800, 16000], "ground_radius": 6.5}


def postoffice(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D, G, U = 3.8, 2.8, 1.5, 1.4
    fy = -D / 2
    parts.append(dt.box("po_plinth", (W + 0.14, D + 0.14, 0.25), (0, 0, 0.125), m["stone"], col, bev=0.03))
    parts.append(dt.box("po_body", (W, D, G + U - 0.25), (0, 0, 0.25 + (G + U - 0.25) / 2), m["brick"], col, bev=0.03))
    for sx in (-1, 1):
        for i in range(5):
            z = 0.4 + i * 0.52
            parts.append(dt.box(f"po_quoin{sx}{i}", (0.22 if i % 2 else 0.3, 0.06, 0.22), (sx * (W / 2 - 0.1), fy - 0.03, z), m["trim"], col, bev=0.0))
    parts.append(dt.box("po_band", (W + 0.08, D + 0.08, 0.1), (0, 0, G), m["trim"], col, bev=0.0))
    parts.append(dt.box("po_cornice", (W + 0.24, D + 0.24, 0.16), (0, 0, G + U), m["trim"], col, bev=0.02))
    fm = with_frame(m, "trim")
    for i, x in enumerate((-1.25, 1.25)):
        parts += dt.window(f"po_wg{i}", 0.55, 0.75, (x, fy - 0.02, 0.95), "-Y", fm, col=col)
    for i, x in enumerate((-1.25, 0.0, 1.25)):
        parts += dt.window(f"po_wu{i}", 0.5, 0.7, (x, fy - 0.02, G + 0.62), "-Y", fm, col=col)
    # door with fanlight + portico + clock
    parts += dt.door("po_door", 0.66, 1.15, (0, fy - 0.02, 0.25), "-Y", m, paint="green_wood", col=col)
    parts.append(dt.cylinder("po_fan", 0.33, 0.05, (0, fy - 0.03, 1.42), m["warm"], col, sides=12, rot=(90, 0, 0)))
    for sx in (-1, 1):
        parts.append(dt.cylinder(f"po_col{sx}", 0.06, 1.3, (sx * 0.5, fy - 0.35, 0.9), m["trim"], col, sides=8))
    parts.append(dt.box("po_portico", (1.25, 0.5, 0.1), (0, fy - 0.3, 1.58), m["trim"], col, bev=0.02))
    parts.append(dt.box("po_porticosnow", (1.2, 0.45, 0.06), (0, fy - 0.3, 1.65), m["snow"], col, bev=0.025, seg=2, smooth=True))
    parts.append(dt.cylinder("po_clock", 0.26, 0.06, (0, fy - 0.03, G + U + 0.4), m["cream_wood"], col, sides=14, rot=(90, 0, 0)))
    parts.append(dt.cylinder("po_clockrim", 0.3, 0.05, (0, fy - 0.01, G + U + 0.4), m["gold"], col, sides=14, rot=(90, 0, 0)))
    parts.append(dt.box("po_hand1", (0.025, 0.02, 0.17), (0, fy - 0.07, G + U + 0.47), m["black"], col, bev=0.0))
    parts.append(dt.box("po_hand2", (0.13, 0.02, 0.025), (0.06, fy - 0.07, G + U + 0.4), m["black"], col, bev=0.0))
    parts.append(dt.box("po_pediment", (1.0, 0.12, 0.7), (0, fy + 0.02, G + U + 0.4), m["brick"], col, bev=0.02))
    roof, top = hip_roof("po", W, D, G + U + 0.08, 28, m["slate"], m["snow"], col, oh=0.15)
    parts += roof
    for sx in (-1, 1):
        c, _ = chimney(f"po_chim{sx}", sx * 1.45, 0.4, G + U - 0.1, 1.5, m["brick_dark"], m, col, w=0.36)
        parts += c
    # red pillar post box at the kerb side
    parts.append(dt.cylinder("po_box", 0.16, 0.62, (1.45, fy - 0.85, 0.31), m["fabric_red"], col, sides=10))
    parts.append(dt.blob("po_boxtop", (0.18, 0.18, 0.08), (1.45, fy - 0.85, 0.63), m["fabric_red"], col, subdiv=2))
    parts.append(dt.mound("po_boxsnow", (0.12, 0.12, 0.05), (1.45, fy - 0.85, 0.68), m["snow"], col, segments=6))
    parts += hanging_sign("po_sign", (W / 2 + 0.02, fy + 0.3, G - 0.1), m, col, board="green_wood", icon="letter")
    parts += ground_snow("po", W, D, m, col)
    for n, p in (("socket_light_door", (0, fy - 0.7, 1.1)),):
        sockets.append(dt.empty(n, p, col))
        lights.append((p, 30, 0.3))
    return parts, sockets, lights, {"footprint": [4, 3], "tri_budget": [400, 6000], "ground_radius": 3.6}


def toyshop(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D, G = 3.2, 2.8, 1.55
    fy = -D / 2
    parts.append(dt.box("ts_plinth", (W + 0.12, D + 0.12, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.03))
    rise = (W / 2) * math.tan(math.radians(50))
    prof = [(-W / 2, 0.2), (W / 2, 0.2), (W / 2, G + 1.1), (0, G + 1.1 + rise), (-W / 2, G + 1.1)]
    parts.append(dt.prism("ts_body", prof, D, (0, 0, 0), m["green_wood"], col, axis="Y", bev=0.02))
    # clapboard lines
    for i in range(8):
        z = 0.45 + i * 0.3
        parts.append(dt.box(f"ts_clap{i}", (W + 0.02, 0.025, 0.03), (0, fy - 0.01, z), m["pine_dark"], col, bev=0.0))
    roof = dt.gable_roof("ts", W, D, G + 1.1, 50, m["roof_cranberry"], m["snow"], col, axis="Y", eave_oh=0.25, gable_oh=0.25, drips=2,
                         seed=81, fascia_mat=m["trim"])
    parts += roof["parts"]
    # gingerbread trim under the front eave
    for i in range(9):
        t = (i + 0.5) / 9
        x = -W / 2 - 0.1 + t * (W + 0.2)
        z = G + 1.1 + (1 - abs(x) / (W / 2)) * rise - 0.12
        parts.append(dt.octa(f"ts_ging{i}", 0.06, (x, fy - 0.3, z), m["trim"], col))
    # projecting bay shop window full of toys
    parts.append(dt.box("ts_bay", (1.7, 0.5, 1.0), (-0.45, fy - 0.25, 0.85), m["trim"], col, bev=0.02))
    parts.append(dt.box("ts_bayglass", (1.5, 0.06, 0.78), (-0.45, fy - 0.51, 0.88), m["warm"], col, bev=0.0))
    toys = [("bulb_red", (0.09, 0.09, 0.09)), ("brass", (0.08, 0.12, 0.08)), ("bulb_green", (0.07, 0.07, 0.11)), ("fabric_red", (0.1, 0.08, 0.08)), ("bulb_amber", (0.08, 0.08, 0.08))]
    for i, (mk, r) in enumerate(toys):
        parts.append(dt.blob(f"ts_toy{i}", r, (-1.05 + i * 0.3, fy - 0.56, 0.62), m[mk], col, subdiv=1))
    parts.append(dt.box("ts_baysnow", (1.78, 0.58, 0.07), (-0.45, fy - 0.25, 1.39), m["snow"], col, bev=0.03, seg=2, smooth=True))
    parts += dt.door("ts_door", 0.58, 1.12, (0.95, fy - 0.02, 0.2), "-Y", m, paint="wood_cranberry", col=col)
    for sx in (-1, 1):  # candy-cane posts
        parts.append(dt.cylinder(f"ts_cane{sx}", 0.05, 1.15, (0.95 + sx * 0.45, fy - 0.15, 0.78), m["trim"], col, sides=8))
        for k in range(4):
            parts.append(dt.cylinder(f"ts_canes{sx}{k}", 0.055, 0.08, (0.95 + sx * 0.45, fy - 0.15, 0.35 + k * 0.28), m["fabric_red"], col, sides=8))
    parts += dt.window("ts_wu", 0.62, 0.62, (0, fy - 0.02, G + 0.6), "-Y", with_frame(m, "trim"), col=col, shutters="wood_cranberry")
    parts.append(dt.cylinder("ts_round", 0.2, 0.06, (0, fy - 0.02, G + 1.6), m["warm"], col, sides=12, rot=(90, 0, 0)))
    parts += dt.window("ts_ws", 0.55, 0.6, (W / 2 + 0.02, 0.2, 0.9), "+X", with_frame(m, "trim"), col=col)
    parts += hanging_sign("ts_sign", (W / 2 + 0.02, fy + 0.25, G - 0.1), m, col, board="fabric_red", icon="star")
    parts += wreath("ts_wreath", (0.95, fy - 0.1, 1.5), col, m, r=0.12)
    c, smoke = chimney("ts_chim", -0.9, 0.6, G + 1.0, 1.9, m["stone_warm"], m, col, w=0.36)
    parts += c
    sockets.append(dt.empty("socket_smoke", smoke, col))
    parts += ground_snow("ts", W, D, m, col)
    sockets.append(dt.empty("socket_light_shop", (-0.45, fy - 0.9, 0.9), col))
    lights.append(((-0.45, fy - 0.9, 0.9), 30, 0.3))
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [400, 6000], "ground_radius": 3.3}


def bluecottage(col):
    m = mats()
    parts, sockets, lights = [], [], []
    W, D, G = 3.0, 2.6, 1.5
    fy = -D / 2
    parts.append(dt.box("bc_plinth", (W + 0.12, D + 0.12, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.03))
    parts.append(dt.box("bc_body", (W, D, G - 0.2), (0, 0, 0.2 + (G - 0.2) / 2), m["blue_wood"], col, bev=0.02))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.box(f"bc_corner{sx}{sy}", (0.1, 0.1, G - 0.2), (sx * (W / 2), sy * (D / 2), 0.2 + (G - 0.2) / 2), m["trim"], col))
    rise = (D / 2) * math.tan(math.radians(48))
    for sx in (-1, 1):
        parts.append(dt.prism(f"bc_gable{sx}", [(-D / 2, G), (D / 2, G), (0, G + rise)], 0.1, (sx * W / 2, 0, 0), m["blue_wood"], col, axis="X", bev=0.0))
    roof = dt.gable_roof("bc", D, W, G, 48, m["roof_cranberry"], m["snow"], col, axis="X", eave_oh=0.3, gable_oh=0.22, drips=2, seed=91, fascia_mat=m["trim"])
    parts += roof["parts"]
    fm = with_frame(m, "trim")
    parts += dt.window("bc_w1", 0.5, 0.6, (-0.8, fy - 0.02, 0.9), "-Y", fm, col=col, shutters="trim")
    parts += dt.door("bc_door", 0.58, 1.12, (0.55, fy - 0.02, 0.2), "-Y", m, paint="wood_cranberry", col=col)
    parts += dt.window("bc_ws", 0.5, 0.6, (W / 2 + 0.02, 0.1, 0.9), "+X", fm, col=col)
    parts.append(dt.cylinder("bc_round", 0.18, 0.06, (W / 2 + 0.06, 0, G + 0.55), m["warm"], col, sides=12, rot=(0, 90, 0)))
    # small porch with lantern and a bench
    parts.append(dt.box("bc_porch", (1.3, 0.8, 0.12), (0.55, fy - 0.4, 0.2), m["wood"], col, bev=0.02))
    for sx in (-1, 1):
        parts.append(dt.box(f"bc_ppost{sx}", (0.08, 0.08, 1.05), (0.55 + sx * 0.58, fy - 0.75, 0.78), m["trim"], col))
    parts.append(dt.box("bc_proof", (1.45, 0.95, 0.06), (0.55, fy - 0.42, 1.36), m["roof_cranberry"], col, rot=(-16, 0, 0)))
    parts.append(dt.snow_slab("bc_psnow", 1.45, 0.9, 0.09, (0.55, fy - 0.42, 1.43), (-16, 0, 0), m["snow"], col))
    parts.append(dt.box("bc_lantern", (0.12, 0.12, 0.18), (0.08, fy - 0.15, 1.15), m["lamp"], col))
    parts += wreath("bc_wreath", (0.55, fy - 0.08, 1.12), col, m, r=0.12)
    c, smoke = chimney("bc_chim", -0.75, 0.3, G + 0.2, 1.5, m["stone_warm"], m, col, w=0.36)
    parts += c
    sockets.append(dt.empty("socket_smoke", smoke, col))
    parts += ground_snow("bc", W, D, m, col)
    sockets.append(dt.empty("socket_light_door", (0.4, fy - 0.7, 1.0), col))
    lights.append(((0.4, fy - 0.7, 1.0), 26, 0.3))
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [400, 6000], "ground_radius": 3.2}


# ============================================================================================== vehicles
def _wheels(prefix, m, col, xs, ys, r=0.17):
    parts = []
    for x in xs:
        for y in ys:
            parts.append(dt.cylinder(f"{prefix}_wh{x}{y}", r, 0.12, (x, y, r), m["tyre"], col, sides=10, rot=(0, 90, 0)))
            parts.append(dt.cylinder(f"{prefix}_hub{x}{y}", r * 0.45, 0.13, (x, y, r), m["trim"], col, sides=8, rot=(0, 90, 0)))
    return parts


def van(col):
    m = mats()
    parts = []
    body = m["cream_wood"]
    parts.append(dt.box("vn_body", (0.95, 1.5, 0.75), (0, 0.15, 0.62), body, col, bev=0.08, seg=2, smooth=False))
    parts.append(dt.box("vn_cab", (0.95, 0.65, 0.55), (0, -0.85, 0.52), body, col, bev=0.08, seg=2))
    parts.append(dt.box("vn_hood", (0.85, 0.35, 0.32), (0, -1.15, 0.43), m["fabric_red"], col, bev=0.06, seg=2))
    parts.append(dt.box("vn_stripe", (0.97, 1.52, 0.08), (0, 0.15, 0.55), m["fabric_red"], col, bev=0.0))
    parts.append(dt.box("vn_windscreen", (0.8, 0.05, 0.26), (0, -1.0, 0.68), dt.material("glass_cab", "#9FB6C8", rough=0.2), col, rot=(-20, 0, 0), bev=0.0))
    for sx in (-1, 1):
        parts.append(dt.box(f"vn_side{sx}", (0.04, 0.4, 0.22), (sx * 0.48, -0.85, 0.66), dt.material("glass_cab", "#9FB6C8", rough=0.2), col, bev=0.0))
        parts.append(dt.blob(f"vn_icon{sx}", (0.02, 0.2, 0.11), (sx * 0.49, 0.2, 0.75), m["bread"], col, subdiv=1))
        parts.append(dt.cylinder(f"vn_head{sx}", 0.07, 0.05, (sx * 0.3, -1.33, 0.48), m["headlight"], col, sides=8, rot=(90, 0, 0)))
        parts.append(dt.box(f"vn_tail{sx}", (0.1, 0.03, 0.08), (sx * 0.38, 0.91, 0.45), m["taillight"], col, bev=0.0))
    parts.append(dt.box("vn_bumper", (0.9, 0.08, 0.08), (0, -1.34, 0.3), m["trim"], col, bev=0.0))
    parts.append(dt.snow_slab("vn_roofsnow", 0.85, 1.35, 0.07, (0, 0.18, 1.02), (0, 0, 0), m["snow"], col, round_r=0.03))
    parts += _wheels("vn", m, col, (-0.45, 0.45), (-0.95, 0.55))
    return parts, [dt.empty("socket_light_head", (0, -1.6, 0.45), col)], [], {"footprint": [1, 3], "tri_budget": [100, 2000], "ground_radius": 1.6}


def car(col):
    m = mats()
    red = dt.material("metal_car_red", "#B83A35", rough=0.35, metallic=0.2)
    parts = []
    parts.append(dt.box("cr_body", (0.9, 1.85, 0.36), (0, 0, 0.42), red, col, bev=0.1, seg=2))
    cab_pts = [(-0.4, -0.45, 0.6), (0.4, -0.45, 0.6), (-0.4, 0.55, 0.6), (0.4, 0.55, 0.6), (-0.34, -0.25, 0.92), (0.34, -0.25, 0.92), (-0.34, 0.45, 0.92), (0.34, 0.45, 0.92)]
    parts.append(hull("cr_cab", cab_pts, red, col, bevel=0.04))
    glass = dt.material("glass_cab", "#9FB6C8", rough=0.2)
    parts.append(dt.box("cr_wind", (0.66, 0.04, 0.24), (0, -0.37, 0.78), glass, col, rot=(-40, 0, 0), bev=0.0))
    for sx in (-1, 1):
        parts.append(dt.box(f"cr_sidewin{sx}", (0.03, 0.62, 0.2), (sx * 0.385, 0.12, 0.77), glass, col, bev=0.0))
        parts.append(dt.cylinder(f"cr_head{sx}", 0.07, 0.05, (sx * 0.3, -0.93, 0.44), m["headlight"], col, sides=8, rot=(90, 0, 0)))
        parts.append(dt.box(f"cr_tail{sx}", (0.12, 0.03, 0.07), (sx * 0.32, 0.93, 0.45), m["taillight"], col, bev=0.0))
        parts.append(dt.box(f"cr_fender{sx}", (0.12, 0.55, 0.12), (sx * 0.45, -0.55, 0.3), m["black"], col, bev=0.04, seg=2))
    parts.append(dt.box("cr_bumper", (0.92, 0.07, 0.08), (0, -0.96, 0.3), m["trim"], col, bev=0.0))
    # a freshly cut Christmas tree tied on the roof
    tree = dt.cylinder("cr_tree", 0.2, 1.3, (0, 0.1, 1.06), m["pine"], col, sides=7, rot=(90, 0, 0), radius_top=0.02)
    parts.append(tree)
    parts.append(dt.cylinder("cr_treesnow", 0.14, 0.9, (0, 0.0, 1.17), m["snow"], col, sides=7, rot=(90, 0, 0), radius_top=0.02, smooth=True))
    for y in (-0.15, 0.3):
        parts.append(dt.box(f"cr_rope{y}", (0.72, 0.04, 0.04), (0, y, 1.0), m["fabric_red"], col, bev=0.0))
    parts += _wheels("cr", m, col, (-0.45, 0.45), (-0.55, 0.55), r=0.16)
    return parts, [dt.empty("socket_light_head", (0, -1.2, 0.45), col)], [], {"footprint": [1, 2], "tri_budget": [100, 2000], "ground_radius": 1.5}


def bus(col):
    m = mats()
    green = dt.material("metal_bus_green", "#3F7A5E", rough=0.4, metallic=0.2)
    parts = []
    L = 3.2
    parts.append(dt.box("bs_body", (1.05, L, 0.95), (0, 0, 0.72), green, col, bev=0.14, seg=2))
    parts.append(dt.box("bs_skirt", (1.07, L + 0.02, 0.18), (0, 0, 0.32), m["cream_wood"], col, bev=0.04))
    parts.append(dt.box("bs_roof", (0.96, L - 0.1, 0.1), (0, 0, 1.22), m["cream_wood"], col, bev=0.05, seg=2))
    for sx in (-1, 1):
        for i in range(5):
            parts.append(dt.box(f"bs_win{sx}{i}", (0.03, 0.42, 0.32), (sx * 0.53, -1.05 + i * 0.52, 0.92), m["warm"], col, bev=0.0))
        parts.append(dt.cylinder(f"bs_head{sx}", 0.08, 0.05, (sx * 0.35, -L / 2 - 0.02, 0.5), m["headlight"], col, sides=8, rot=(90, 0, 0)))
        parts.append(dt.box(f"bs_tail{sx}", (0.12, 0.03, 0.1), (sx * 0.38, L / 2 + 0.01, 0.5), m["taillight"], col, bev=0.0))
    parts.append(dt.box("bs_front", (0.86, 0.04, 0.38), (0, -L / 2 - 0.01, 0.92), dt.material("glass_cab", "#9FB6C8", rough=0.2), col, bev=0.0))
    parts += wreath("bs_wreath", (0, -L / 2 - 0.05, 0.6), col, m, r=0.1)
    parts.append(dt.snow_slab("bs_snow", 0.9, L - 0.3, 0.08, (0, 0, 1.3), (0, 0, 0), m["snow"], col, round_r=0.035))
    parts += _wheels("bs", m, col, (-0.5, 0.5), (-1.05, 1.05), r=0.2)
    return parts, [dt.empty("socket_light_head", (0, -2.0, 0.5), col)], [], {"footprint": [1, 3], "tri_budget": [100, 2500], "ground_radius": 2.2}


# ============================================================================================== trees (more shapes)
def _round_tree(variant):
    spec = {"a": (3, 77, 1.2), "b": (4, 83, 1.0)}[variant]

    def fn(col):
        m = dt.std_materials()
        leaf_a = dt.material("pine_round_a", "#3E6E57", rough=0.8)
        leaf_b = dt.material("pine_round_b", "#4E7E5E", rough=0.8)
        bark = dt.material("wood_bark_round", "#6A4A3A", rough=0.9)
        n, seed, H = spec
        rng = random.Random(seed)
        parts = []
        # twisted trunk in 3 segments
        pts = [Vector((0, 0, -0.05)), Vector((0.12, 0.05, 0.6 * H)), Vector((-0.08, 0.02, 1.15 * H)), Vector((0.05, -0.04, 1.6 * H))]
        for i in range(3):
            parts.append(_tapered(f"rt_trunk{i}", 0.14 - i * 0.03, 0.11 - i * 0.03, pts[i], pts[i + 1], bark, col))
        canopy_pts = []
        for i in range(n):
            a = i * 2 * math.pi / n + rng.uniform(-0.3, 0.3)
            rr = rng.uniform(0.35, 0.55)
            r = rng.uniform(0.55, 0.75)
            c = Vector((math.cos(a) * rr, math.sin(a) * rr, 1.75 * H + rng.uniform(-0.15, 0.35)))
            canopy_pts.append((c, r))
            # branch to each blob
            parts.append(_tapered(f"rt_br{i}", 0.06, 0.04, pts[2] + Vector((0, 0, 0.1)), c - Vector((0, 0, r * 0.5)), bark, col))
        canopy_pts.append((Vector((0, 0, 2.15 * H)), 0.65))
        for i, (c, r) in enumerate(canopy_pts):
            blob = dt.blob(f"rt_can{i}", (r, r * 0.95, r * 0.82), c, leaf_a if i % 2 else leaf_b, col, subdiv=2, seed=seed + i, jitter=0.1)
            for p in blob.data.polygons:
                p.use_smooth = False
            parts.append(blob)
            parts.append(dt.blob(f"rt_snow{i}", (r * 0.82, r * 0.78, r * 0.32), c + Vector((-0.04, 0.02, r * 0.55)), m["snow"], col, subdiv=2, seed=seed + 20 + i, jitter=0.1))
        parts.append(dt.mound("rt_base", (0.6, 0.6, 0.1), (0, 0, 0), m["snow"], col, segments=10))
        return parts, [], [], {"footprint": [2, 2], "tri_budget": [80, 1200], "ground_radius": 1.6}

    return fn


def _tapered(name, r0, r1, a, b, mat, col, sides=6):
    a, b = Vector(a), Vector(b)
    d = b - a
    obj = dt.cylinder(name, r0, d.length, (0, 0, 0), mat, col, sides=sides, radius_top=r1)
    obj.location = (a + b) / 2
    obj.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return obj


def poplar(col):
    m = dt.std_materials()
    leaf = dt.material("pine_poplar", "#2F5D4A", rough=0.8)
    parts = [dt.cylinder("pp_trunk", 0.08, 0.7, (0, 0, 0.35), m["wood_dark"], col, sides=6)]
    body = dt.blob("pp_body", (0.55, 0.55, 1.5), (0, 0, 2.0), leaf, col, subdiv=2, seed=4, jitter=0.07)
    for p in body.data.polygons:
        p.use_smooth = False
    parts.append(body)
    parts.append(dt.blob("pp_snow", (0.36, 0.36, 0.45), (-0.05, 0.03, 3.25), m["snow"], col, subdiv=2, seed=6, jitter=0.1))
    for i, (x, y, z) in enumerate(((0.35, -0.3, 2.4), (-0.4, 0.2, 1.8), (0.2, 0.35, 1.3))):
        parts.append(dt.blob(f"pp_streak{i}", (0.16, 0.12, 0.1), (x, y, z), m["snow"], col, subdiv=1, seed=i))
    parts.append(dt.mound("pp_base", (0.4, 0.4, 0.08), (0, 0, 0), m["snow"], col, segments=8))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [80, 1200], "ground_radius": 1.0}


def topiary(col):
    """Street planter: wooden box, clipped cone evergreen with warm fairy lights and a little snow (orderly street trees)."""
    m = dt.std_materials()
    leaf = dt.material("pine_topiary", "#355F4C", rough=0.8)
    parts = [dt.box("tp_box", (0.7, 0.7, 0.5), (0, 0, 0.25), m["wood_dark"], col, bev=0.03),
             dt.box("tp_rim", (0.78, 0.78, 0.06), (0, 0, 0.51), m["wood"], col, bev=0.0),
             dt.mound("tp_soil", (0.3, 0.3, 0.05), (0, 0, 0.52), m["snow"], col, segments=8)]
    cone = dt.cylinder("tp_cone", 0.38, 1.4, (0, 0, 0.52 + 0.7), leaf, col, sides=10, radius_top=0.02)
    parts.append(cone)
    parts.append(dt.cylinder("tp_snow", 0.17, 0.5, (0, 0, 1.75), m["snow"], col, sides=10, radius_top=0.02, smooth=True))
    for i in range(16):
        t = i / 16
        z = 0.65 + t * 1.15
        r = 0.38 * (1 - (z - 0.52) / 1.4) + 0.02
        a = t * 3 * 2 * math.pi
        parts.append(dt.octa(f"tp_bulb{i}", 0.03, (math.cos(a) * r, math.sin(a) * r, z), m["bulb_amber"], col))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 0.8}


# ============================================================================================== street furniture
def streetlamp(col):
    m = mats()
    parts = [dt.box("sl_base", (0.28, 0.28, 0.25), (0, 0, 0.125), m["black"], col, bev=0.03),
             dt.cylinder("sl_post", 0.045, 2.05, (0, 0, 1.25), m["black"], col, sides=8),
             dt.box("sl_arm", (0.75, 0.04, 0.04), (0, 0, 2.2), m["black"], col, bev=0.0)]
    for sx in (-1, 1):
        x = sx * 0.34
        parts.append(dt.box(f"sl_glass{sx}", (0.16, 0.16, 0.24), (x, 0, 2.02), m["lamp"], col, bev=0.0))
        parts.append(dt.cylinder(f"sl_cap{sx}", 0.13, 0.08, (x, 0, 2.18), m["black"], col, sides=6, radius_top=0.03))
        parts.append(dt.mound(f"sl_snow{sx}", (0.09, 0.09, 0.04), (x, 0, 2.21), m["snow"], col, segments=6))
    parts.append(dt.octa("sl_finial", 0.05, (0, 0, 2.32), m["gold"], col))
    parts.append(dt.box("sl_garland", (0.05, 0.05, 0.6), (0.02, 0, 1.4), m["wreath"], col, rot=(0, 18, 0), bev=0.0))
    parts.append(dt.blob("sl_bow", (0.06, 0.03, 0.05), (0, -0.05, 1.7), m["fabric_red"], col, subdiv=1))
    sockets = [dt.empty("socket_light_lamp", (0, 0, 2.0), col)]
    return parts, sockets, [((0.0, -0.4, 2.0), 30, 0.3)], {"footprint": [1, 1], "tri_budget": [24, 800], "ground_radius": 1.2}


def busstop(col):
    m = mats()
    parts = []
    for sx in (-1, 1):
        parts.append(dt.box(f"bt_post{sx}", (0.07, 0.07, 1.6), (sx * 0.85, 0.3, 0.8), m["green_wood"], col, bev=0.0))
    parts.append(dt.box("bt_back", (1.8, 0.05, 1.0), (0, 0.32, 0.85), dt.material("glass_cab", "#9FB6C8", rough=0.2), col, bev=0.0))
    parts.append(dt.box("bt_roof", (2.0, 0.8, 0.08), (0, 0.05, 1.65), m["green_wood"], col, rot=(-8, 0, 0), bev=0.02))
    parts.append(dt.snow_slab("bt_snow", 1.95, 0.75, 0.08, (0, 0.05, 1.72), (-8, 0, 0), m["snow"], col, round_r=0.03))
    parts.append(dt.box("bt_bench", (1.4, 0.3, 0.06), (0, 0.15, 0.45), m["wood"], col, bev=0.0))
    parts.append(dt.box("bt_sign", (0.05, 0.05, 2.0), (1.1, -0.2, 1.0), m["black"], col, bev=0.0))
    parts.append(dt.cylinder("bt_disc", 0.2, 0.04, (1.1, -0.2, 2.0), m["fabric_red"], col, sides=12, rot=(90, 0, 0)))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 800], "ground_radius": 1.5}


def gardenbed(col):
    """Raised wooden garden bed under snow with a few winter cabbages poking out (orderly plots)."""
    m = mats()
    cab = dt.material("pine_cabbage", "#5F8A6A", rough=0.8)
    parts = []
    for i, (sx, sy, w, d) in enumerate(((0, -0.9, 1.9, 0.1), (0, 0.9, 1.9, 0.1), (-0.9, 0, 0.1, 1.9), (0.9, 0, 0.1, 1.9))):
        parts.append(dt.box(f"gb_side{i}", (w, d, 0.28), (sx, sy, 0.14), m["wood"], col, bev=0.0))
    parts.append(dt.box("gb_snow", (1.72, 1.72, 0.2), (0, 0, 0.2), m["snow"], col, bev=0.06, seg=2, smooth=True))
    rng = random.Random(3)
    for i in range(5):
        parts.append(dt.blob(f"gb_cab{i}", (0.13, 0.13, 0.09), (rng.uniform(-0.55, 0.55), rng.uniform(-0.55, 0.55), 0.31), cab, col, subdiv=1, seed=i, jitter=0.15))
    return parts, [], [], {"footprint": [2, 2], "tri_budget": [24, 800], "ground_radius": 1.4}


def picket(col):
    m = mats()
    parts = [dt.box("pk_rail1", (2.0, 0.04, 0.06), (0, 0.02, 0.28), m["trim"], col, bev=0.0),
             dt.box("pk_rail2", (2.0, 0.04, 0.06), (0, 0.02, 0.55), m["trim"], col, bev=0.0)]
    for i in range(9):
        x = -0.92 + i * 0.23
        parts.append(dt.box(f"pk_p{i}", (0.09, 0.03, 0.68), (x, 0, 0.34), m["trim"], col, bev=0.0))
        parts.append(dt.prism(f"pk_t{i}", [(-0.045, 0.68), (0.045, 0.68), (0, 0.76)], 0.03, (x, 0, 0), m["trim"], col, axis="Y", bev=0.0))
    parts.append(dt.box("pk_snow", (1.95, 0.07, 0.04), (0, 0.02, 0.6), m["snow"], col, bev=0.0, smooth=True))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 800], "ground_radius": 1.3}


def snowball(col):
    m = dt.std_materials()
    return [dt.blob("sb", (0.07, 0.07, 0.07), (0, 0, 0.07), m["snow"], col, subdiv=1)], [], [], {"footprint": [1, 1], "tri_budget": [8, 100], "ground_radius": 0.3}


def cup(col):
    m = mats()
    return [dt.cylinder("cp", 0.045, 0.08, (0, 0, 0.04), m["fabric_red"], col, sides=8),
            dt.cylinder("cp_cocoa", 0.04, 0.01, (0, 0, 0.081), m["bread"], col, sides=8)], [], [], {"footprint": [1, 1], "tri_budget": [8, 100], "ground_radius": 0.3}


FAMILIES = {
    "bakery": {"a": ("Bakery", bakery)},
    "tudor": {"a": ("Tudor house", tudor)},
    "church": {"a": ("Chapel", church), "b": ("Town cathedral (cross plan, twin spires, festive lights)", cathedral)},
    "postoffice": {"a": ("Post office", postoffice)},
    "toyshop": {"a": ("Toy shop", toyshop)},
    "bluecottage": {"a": ("Blue cottage", bluecottage)},
    "van": {"a": ("Bakery van", van)},
    "car": {"a": ("Car with a tree", car)},
    "bus": {"a": ("Village bus", bus)},
    "roundtree": {"a": ("Round tree A", _round_tree("a")), "b": ("Round tree B", _round_tree("b"))},
    "poplar": {"a": ("Poplar", poplar)},
    "topiary": {"a": ("Topiary planter", topiary)},
    "streetlamp": {"a": ("Street lamp", streetlamp)},
    "busstop": {"a": ("Bus stop", busstop)},
    "gardenbed": {"a": ("Garden bed", gardenbed)},
    "picket": {"a": ("Picket fence", picket)},
    "snowball": {"a": ("Snowball", snowball)},
    "cup": {"a": ("Cocoa cup", cup)},
}


def snowfort(col):
    """Curved wall of packed snow blocks with a stash of snowballs behind it (snowball fight cover)."""
    m = mats()
    parts = []
    rng = random.Random(12)
    for row in range(2):
        for i in range(6 - row):
            a = math.radians(-50 + (i + 0.5 * row) * 20)
            r = 1.1
            x, y = math.sin(a) * r, -math.cos(a) * r + 0.6
            parts.append(dt.box(f"sf_block{row}_{i}", (0.36, 0.26, 0.24), (x, y, 0.12 + row * 0.24), m["snow"], col,
                                rot=(0, 0, math.degrees(a) + rng.uniform(-6, 6)), bev=0.06, seg=2, smooth=True))
    for i in range(6):
        parts.append(dt.blob(f"sf_ball{i}", (0.07, 0.07, 0.07), (-0.3 + (i % 3) * 0.15, 0.75 + (i // 3) * 0.12, 0.07 + (i // 3) * 0.1), m["snow"], col, subdiv=1))
    return parts, [], [], {"footprint": [2, 1], "tri_budget": [24, 800], "ground_radius": 1.4}


FAMILIES["snowfort"] = {"a": ("Snow fort", snowfort)}


# ============================================================================================== Santa's flight
def sparkle(col):
    gold = dt.material("glass_sparkle", "#FFE9B0", emission_hex="#FFD27A", emission_strength=5.0)
    parts = [dt.prism("spk_a", [(-0.12, 0), (0, -0.03), (0.12, 0), (0, 0.03)], 0.02, (0, 0, 0), gold, col, axis="Y", bev=0.0),
             dt.prism("spk_b", [(-0.03, 0), (0, -0.12), (0.03, 0), (0, 0.12)], 0.02, (0, 0, 0), gold, col, axis="Y", bev=0.0)]
    for p in parts:
        p.location = (0, 0, 0.0)
        p.rotation_euler = (0, 0, math.radians(45))
    return parts, [], [], {"footprint": [1, 1], "tri_budget": [8, 100], "ground_radius": 0.3}


FAMILIES["sparkle"] = {"a": ("Sparkle", sparkle)}
