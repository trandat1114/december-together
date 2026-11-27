"""DT-05 — three visually distinct golden-cottage blockouts (deterministic, seeded).

A  Hearth Gable    — front-facing steep gable, plaster + timber frame, cranberry roof, door canopy.
B  Lodge Porch     — wide low log cabin, side gable, covered porch with string lights, exterior chimney.
C  Crooked Lantern — narrow two-storey storybook house, jettied leaning upper floor, steep pine roof, dormer.
"""
from __future__ import annotations

import math

from mathutils import Vector

import dt_common as dt


def _drifts(prefix, specs, mats, col):
    """Low snow drifts hugging the base of walls: (x, y, rx, ry, rz)."""
    return [dt.mound(f"{prefix}_drift{i}", (rx, ry, rz), (x, y, 0.0), mats["snow"], col)
            for i, (x, y, rx, ry, rz) in enumerate(specs)]


# ------------------------------------------------------------------------------------------- A
def cottage_a(col):
    m = dt.std_materials()
    parts, sockets, lights = [], [], []
    W, D, EAVE, PITCH = 2.4, 2.2, 1.75, 50.0
    # plinth + body (pentagon prism, ridge along Y, gable to the front)
    parts.append(dt.box("a_plinth", (W + 0.16, D + 0.16, 0.24), (0, 0, 0.12), m["stone"], col, bev=0.04))
    rise = (W / 2) * math.tan(math.radians(PITCH))
    prof = [(-W / 2, 0.22), (W / 2, 0.22), (W / 2, EAVE), (0, EAVE + rise), (-W / 2, EAVE)]
    parts.append(dt.prism("a_body", prof, D, (0, 0, 0), m["plaster"], col, axis="Y", bev=0.02))
    # timber frame: corner posts, sill/top plates, braces on visible side
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(dt.box(f"a_post_{sx}{sy}", (0.14, 0.14, EAVE - 0.2), (sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), 0.22 + (EAVE - 0.22) / 2),
                                m["wood_dark"], col, bev=0.02))
    for sy in (-1, 1):
        parts.append(dt.box(f"a_plate_y{sy}", (W + 0.06, 0.12, 0.12), (0, sy * (D / 2 + 0.0), EAVE - 0.04), m["wood_dark"], col))
    for sx in (-1, 1):
        parts.append(dt.box(f"a_plate_x{sx}", (0.12, D + 0.06, 0.12), (sx * (W / 2 + 0.0), 0, EAVE - 0.04), m["wood_dark"], col))
        parts.append(dt.box(f"a_belt_x{sx}", (0.1, D, 0.1), (sx * (W / 2 + 0.01), 0, 0.62), m["wood_dark"], col))
    # braces on +X side
    for i, (y0, ang) in enumerate(((-0.55, 38), (0.55, -38))):
        parts.append(dt.box(f"a_brace{i}", (0.08, 0.78, 0.09), (W / 2 + 0.03, y0, 1.18), m["wood_dark"], col, rot=(ang, 0, 0)))
    # gable trim: tie beam + bargeboards are the roof planks; add king post under attic window
    parts.append(dt.box("a_tie", (W + 0.04, 0.12, 0.12), (0, -D / 2 - 0.01, EAVE + 0.02), m["wood_dark"], col))
    # roof + snow
    roof = dt.gable_roof("a", W, D, EAVE, PITCH, m["roof_cranberry"], m["snow"], col, axis="Y",
                         eave_oh=0.26, gable_oh=0.2, drips=4, seed=11)
    parts += roof["parts"]
    # front: door left, window right, attic window
    fy = -D / 2 - 0.02
    parts += dt.door("a_door", 0.62, 1.12, (-0.48, fy, 0.24), "-Y", m, paint="wood_cranberry", col=col)
    parts += dt.window("a_wf", 0.56, 0.6, (0.55, fy, 1.05), "-Y", m, col=col, shutters="wood_pine")
    parts += dt.window("a_wattic", 0.4, 0.44, (0, fy, EAVE + 0.62), "-Y", m, col=col, sill_snow=True)
    # door canopy (mini gable on brackets)
    can = dt.gable_roof("a_can", 0.95, 0.5, 1.5, 38, m["roof_cranberry"], m["snow"], col, axis="Y",
                        center=(-0.48, fy - 0.24), eave_oh=0.08, gable_oh=0.04, thickness=0.06, snow_t=0.09, drips=0)
    parts += can["parts"]
    for sx in (-1, 1):
        parts.append(dt.box(f"a_bracket{sx}", (0.07, 0.42, 0.07), (-0.48 + sx * 0.38, fy - 0.2, 1.4), m["wood_dark"], col, rot=(-30, 0, 0)))
    # lantern by the door
    parts.append(dt.box("a_lantern_arm", (0.05, 0.22, 0.05), (0.04, fy - 0.1, 1.5), m["wood_dark"], col))
    parts.append(dt.box("a_lantern", (0.13, 0.13, 0.2), (0.04, fy - 0.2, 1.36), m["lamp"], col, bev=0.02))
    parts.append(dt.box("a_lantern_cap", (0.18, 0.18, 0.05), (0.04, fy - 0.2, 1.48), m["brass"], col, bev=0.015))
    # right side windows
    rx = W / 2 + 0.02
    parts += dt.window("a_ws1", 0.5, 0.56, (rx, -0.45, 1.08), "+X", m, col=col)
    parts += dt.window("a_ws2", 0.5, 0.56, (rx, 0.55, 1.08), "+X", m, col=col)
    # chimney (back-left, through the left slope)
    cx, cy = -0.6, 0.5
    parts.append(dt.box("a_chimney", (0.46, 0.46, 2.3), (cx, cy, 2.45), m["stone_warm"], col, bev=0.03))
    parts.append(dt.box("a_chimney_cap", (0.56, 0.56, 0.1), (cx, cy, 3.62), m["stone"], col, bev=0.02))
    parts.append(dt.blob("a_chimney_snow", (0.26, 0.26, 0.07), (cx - 0.08, cy, 3.69), m["snow"], col, subdiv=2, seed=5))
    sockets.append(dt.empty("socket_smoke", (cx, cy, 3.75), col))
    # drifts
    parts += _drifts("a", [(1.05, -0.95, 0.5, 0.35, 0.16), (-1.25, 0.2, 0.25, 0.8, 0.14), (0.9, 1.12, 0.6, 0.22, 0.12)], m, col)
    # warm light sockets (runtime spill) + preview lights
    for name, p, e in (("socket_light_door", (-0.2, fy - 0.45, 1.25), 30), ("socket_light_win_front", (0.55, fy - 0.35, 1.0), 18),
                       ("socket_light_win_side", (rx + 0.35, 0.05, 1.0), 26)):
        sockets.append(dt.empty(name, p, col))
        lights.append((p, e, 0.25))
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [400, 1800]}


# ------------------------------------------------------------------------------------------- B
def cottage_b(col):
    m = dt.std_materials()
    parts, sockets, lights = [], [], []
    BW, BD, BY = 3.0, 1.8, 0.35  # body width (X), depth (Y), centre y
    EAVE, PITCH = 1.42, 33.0
    parts.append(dt.box("b_plinth", (BW + 0.2, BD + 0.2, 0.18), (0, BY, 0.09), m["stone"], col, bev=0.04))
    parts.append(dt.box("b_core", (BW - 0.1, BD - 0.1, EAVE - 0.1), (0, BY, (EAVE + 0.1) / 2 + 0.05), m["wood_dark"], col, bev=0.0))
    # stacked logs with alternating corner offsets
    r = 0.105
    n_logs = 6
    for i in range(n_logs):
        z = 0.24 + i * 0.2
        ext = 0.18
        if i % 2 == 0:
            for sy in (-1, 1):
                parts.append(dt.cylinder(f"b_logx{i}{sy}", r, BW + 2 * ext, (0, BY + sy * BD / 2, z), m["wood"], col, sides=6, rot=(0, 90, 0)))
        else:
            for sx in (-1, 1):
                parts.append(dt.cylinder(f"b_logy{i}{sx}", r, BD + 2 * ext, (sx * BW / 2, BY, z), m["wood"], col, sides=6, rot=(90, 0, 0)))
        # the other pair sits half a log lower: fill gaps with flush logs (no overhang) on the opposite walls
        if i % 2 == 0:
            for sx in (-1, 1):
                parts.append(dt.cylinder(f"b_logyf{i}{sx}", r, BD - 0.02, (sx * BW / 2, BY, z + 0.1), m["wood"], col, sides=6, rot=(90, 0, 0)))
        else:
            for sy in (-1, 1):
                parts.append(dt.cylinder(f"b_logxf{i}{sy}", r, BW - 0.02, (0, BY + sy * BD / 2, z + 0.1), m["wood"], col, sides=6, rot=(0, 90, 0)))
    # gable ends (vertical boards) on +-X
    rise = (BD / 2 + 0.05) * math.tan(math.radians(PITCH))
    gprof = [(-BD / 2 - 0.05, EAVE), (BD / 2 + 0.05, EAVE), (0, EAVE + rise)]
    for sx in (-1, 1):
        parts.append(dt.prism(f"b_gable{sx}", [(u + BY * 0, z) for (u, z) in gprof], 0.12, (sx * BW / 2, BY, 0), m["wood_dark"], col, axis="X", bev=0.015))
    roof = dt.gable_roof("b", BD + 0.1, BW, EAVE, PITCH, m["roof_dark"], m["snow"], col, axis="X", center=(0, BY),
                         eave_oh=0.3, gable_oh=0.22, drips=5, seed=21)
    parts += roof["parts"]
    # porch: deck, posts, lean-to roof with snow, string lights
    py0, py1 = BY - BD / 2, BY - BD / 2 - 0.85
    parts.append(dt.box("b_deck", (BW + 0.3, 0.9, 0.12), (0, (py0 + py1) / 2, 0.2), m["wood"], col, bev=0.02))
    parts.append(dt.box("b_deck_step", (0.9, 0.32, 0.1), (0, py1 - 0.12, 0.08), m["wood"], col, bev=0.02))
    for i, x in enumerate((-BW / 2 + 0.05, 0.0, BW / 2 - 0.05)):
        parts.append(dt.box(f"b_post{i}", (0.12, 0.12, 0.98), (x, py1 + 0.1, 0.75), m["wood_dark"], col, bev=0.02))
    beam_z = 1.24
    parts.append(dt.box("b_beam", (BW + 0.2, 0.13, 0.13), (0, py1 + 0.1, beam_z), m["wood_dark"], col))
    lean = math.degrees(math.atan2(EAVE - 0.05 - beam_z, py0 - py1))
    run = math.hypot(py0 - py1 + 0.25, EAVE - beam_z)
    parts.append(dt.box("b_porch_roof", (BW + 0.4, run, 0.07), (0, (py0 + py1) / 2 - 0.1, (EAVE + beam_z) / 2 + 0.06), m["roof_dark"], col, rot=(-lean, 0, 0)))
    parts.append(dt.snow_slab("b_porch_snow", BW + 0.36, run - 0.02, 0.1, (0, (py0 + py1) / 2 - 0.1, (EAVE + beam_z) / 2 + 0.14), (-lean, 0, 0), m["snow"], col))
    parts += dt.snow_drips("b_porch_drip", Vector((-BW / 2, py1 - 0.13, beam_z + 0.06)), Vector((BW / 2, py1 - 0.13, beam_z + 0.06)), 5, 0.065, m["snow"], col, seed=23)
    parts += dt.string_lights("b_bulb", Vector((-BW / 2 - 0.05, py1 + 0.02, beam_z - 0.08)), Vector((BW / 2 + 0.05, py1 + 0.02, beam_z - 0.08)), 14, 0.07, m, col)
    # front windows + door
    fy = py0 - 0.02
    parts += dt.door("b_door", 0.6, 1.05, (0, fy, 0.26), "-Y", m, paint="wood_pine", col=col)
    parts += dt.window("b_wl", 0.62, 0.5, (-0.92, fy, 0.86), "-Y", m, col=col, shutters="wood_cranberry", sill_snow=False)
    parts += dt.window("b_wr", 0.62, 0.5, (0.92, fy, 0.86), "-Y", m, col=col, shutters="wood_cranberry", sill_snow=False)
    # exterior stone chimney on +X gable
    cx = BW / 2 + 0.3
    parts.append(dt.box("b_chim_base", (0.5, 0.7, 1.3), (cx, BY + 0.1, 0.65), m["stone"], col, bev=0.04))
    parts.append(dt.box("b_chim_shoulder", (0.42, 0.56, 0.22), (cx - 0.02, BY + 0.1, 1.38), m["stone"], col, bev=0.04, rot=(0, -18, 0)))
    parts.append(dt.box("b_chim_stack", (0.38, 0.46, 1.45), (cx - 0.04, BY + 0.1, 2.15), m["stone"], col, bev=0.03))
    parts.append(dt.blob("b_chim_snow", (0.22, 0.26, 0.06), (cx - 0.04, BY + 0.1, 2.9), m["snow"], col, subdiv=2, seed=6))
    sockets.append(dt.empty("socket_smoke", (cx - 0.04, BY + 0.1, 2.95), col))
    # firewood stack on porch (left)
    for i, (dx, dz) in enumerate(((0, 0), (0.17, 0), (0.34, 0), (0.085, 0.15), (0.255, 0.15), (0.17, 0.3))):
        parts.append(dt.cylinder(f"b_firewood{i}", 0.08, 0.5, (-BW / 2 + 0.25 + dx, (py0 + py1) / 2 + 0.05, 0.34 + dz), m["wood"], col, sides=6, rot=(90, 0, 0)))
    parts += _drifts("b", [(-1.7, 0.6, 0.3, 0.9, 0.15), (1.4, py1 - 0.25, 0.5, 0.3, 0.12), (-1.25, py1 - 0.3, 0.45, 0.25, 0.1)], m, col)
    for name, p, e in (("socket_light_porch", (0.0, py1 - 0.1, 1.0), 45), ("socket_light_win_l", (-0.92, fy - 0.3, 0.85), 15),
                       ("socket_light_win_r", (0.92, fy - 0.3, 0.85), 15)):
        sockets.append(dt.empty(name, p, col))
        lights.append((p, e, 0.3))
    return parts, sockets, lights, {"footprint": [4, 3], "tri_budget": [400, 1800]}


# ------------------------------------------------------------------------------------------- C
def cottage_c(col):
    """Golden candidate (round 1+): Crooked Lantern, refined with A's canopy/shutters and B's string lights."""
    m = dt.std_materials()
    parts, sockets, lights = [], [], []
    GW, GD, GH = 1.9, 1.9, 1.2          # ground floor (warm stone)
    UW, UD, UH = 2.2, 2.1, 1.0          # upper floor (jettied plaster + timber)
    PITCH, LEAN = 56.0, 3.5
    parts.append(dt.box("c_plinth", (GW + 0.14, GD + 0.14, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.04))
    parts.append(dt.box("c_ground", (GW, GD, GH - 0.2), (0, 0, 0.2 + (GH - 0.2) / 2), m["stone_warm"], col, bev=0.04))
    # corner quoins on the visible front-right corner (stone rhythm without texture noise)
    for i in range(3):
        z = 0.38 + i * 0.32
        w = 0.3 if i % 2 == 0 else 0.22
        parts.append(dt.box(f"c_quoin{i}", (w, 0.06, 0.2), (GW / 2 - w / 2 + 0.03, -GD / 2 - 0.02, z), m["stone"], col))
        parts.append(dt.box(f"c_quoinx{i}", (0.06, 0.52 - w, 0.2), (GW / 2 + 0.02, -GD / 2 + (0.52 - w) / 2, z), m["stone"], col))
    # upper floor + roof lean as one group around the jetty line
    pivot = dt.empty("c_lean_pivot", (0, 0, GH), col, rot=(0, LEAN, 0))
    up = []
    up.append(dt.box("c_jetty", (UW + 0.1, UD + 0.1, 0.16), (0, 0, 0.08), m["wood_dark"], col, bev=0.02))
    rise = (UD / 2) * math.tan(math.radians(PITCH))
    prof = [(-UD / 2, 0.16), (UD / 2, 0.16), (UD / 2, UH), (0, UH + rise), (-UD / 2, UH)]
    up.append(dt.prism("c_upper", prof, UW, (0, 0, 0), m["plaster"], col, axis="X", bev=0.02))
    for sx in (-1, 1):
        for sy in (-1, 1):
            up.append(dt.box(f"c_post{sx}{sy}", (0.12, 0.12, UH - 0.16), (sx * (UW / 2 - 0.01), sy * (UD / 2 - 0.01), 0.16 + (UH - 0.16) / 2), m["wood_dark"], col))
    up.append(dt.box("c_rail_front", (UW + 0.02, 0.08, 0.08), (0, -UD / 2 - 0.01, 0.36), m["wood_dark"], col))
    up.append(dt.box("c_rail_side", (0.08, UD + 0.02, 0.08), (UW / 2 + 0.01, 0, 0.36), m["wood_dark"], col))
    up.append(dt.box("c_plate_front", (UW + 0.04, 0.1, 0.1), (0, -UD / 2 - 0.01, UH - 0.03), m["wood_dark"], col))
    up.append(dt.box("c_plate_side", (0.1, UD + 0.04, 0.1), (UW / 2 + 0.01, 0, UH - 0.03), m["wood_dark"], col))
    up.append(dt.box("c_brace_side", (0.07, 0.62, 0.08), (UW / 2 + 0.03, 0.62, 0.62), m["wood_dark"], col, rot=(-40, 0, 0)))
    roof = dt.gable_roof("c", UD, UW, UH, PITCH, m["roof_pine"], m["snow"], col, axis="X", eave_oh=0.26, gable_oh=0.22,
                         drips=2, seed=31, fascia_mat=m["wood_dark"])
    up += roof["parts"]
    # dormer on the front slope
    dz0 = UH + 0.42
    dy = -UD / 2 + 0.34
    up.append(dt.box("c_dormer", (0.64, 0.78, 0.6), (0.3, dy, dz0 + 0.3), m["plaster"], col, bev=0.02))
    dorm = dt.gable_roof("c_dorm", 0.64, 0.78, dz0 + 0.6, 44, m["roof_pine"], m["snow"], col, axis="Y",
                         center=(0.3, dy - 0.02), eave_oh=0.1, gable_oh=0.08, thickness=0.07, snow_t=0.12, drips=1,
                         seed=37, fascia_mat=m["wood_dark"])
    up += dorm["parts"]
    up += dt.window("c_wdorm", 0.32, 0.34, (0.3, dy - 0.4, dz0 + 0.28), "-Y", m, col=col, sill_snow=True)
    # upper windows front + side, round gable window on +X
    fy = -UD / 2 - 0.02
    up += dt.window("c_wu1", 0.46, 0.5, (-0.5, fy, 0.62), "-Y", m, col=col, shutters="wood_cranberry")
    up += dt.window("c_wu2", 0.34, 0.5, (0.66, fy, 0.62), "-Y", m, col=col)
    up += dt.window("c_wus", 0.5, 0.5, (UW / 2 + 0.02, -0.2, 0.62), "+X", m, col=col, shutters="wood_cranberry")
    up.append(dt.cylinder("c_round_frame", 0.23, 0.08, (UW / 2 + 0.03, 0, UH + 0.5), m["wood_dark"], col, sides=12, rot=(0, 90, 0)))
    up.append(dt.cylinder("c_round_glass", 0.17, 0.09, (UW / 2 + 0.04, 0, UH + 0.5), m["glass"], col, sides=12, rot=(0, 90, 0)))
    # festive string lights hanging under the jetty on the front
    up += dt.string_lights("c_bulb", Vector((-UW / 2 - 0.02, -UD / 2 - 0.09, -0.02)), Vector((UW / 2 + 0.02, -UD / 2 - 0.09, -0.02)), 11, 0.09, m, col)
    for o in up:
        if o.parent is None:
            o.parent = pivot
    parts += up
    # ground floor: door with canopy, window, wall lantern
    gy = -GD / 2 - 0.02
    parts += dt.door("c_door", 0.58, 0.96, (0.38, gy, 0.2), "-Y", m, paint="wood_cranberry", col=col)
    can = dt.gable_roof("c_can", 0.86, 0.46, 1.32, 36, m["roof_pine"], m["snow"], col, axis="Y",
                        center=(0.38, gy - 0.23), eave_oh=0.06, gable_oh=0.03, thickness=0.06, snow_t=0.1, drips=0,
                        fascia_mat=m["wood_dark"])
    parts += can["parts"]
    for sx in (-1, 1):
        parts.append(dt.box(f"c_bracket{sx}", (0.06, 0.4, 0.06), (0.38 + sx * 0.34, gy - 0.19, 1.22), m["wood_dark"], col, rot=(-32, 0, 0)))
    parts += dt.window("c_wg", 0.42, 0.44, (-0.5, gy, 0.74), "-Y", m, col=col)
    parts += dt.window("c_wgs", 0.42, 0.44, (GW / 2 + 0.02, 0.32, 0.72), "+X", m, col=col)
    parts.append(dt.box("c_lantern_arm", (0.05, 0.24, 0.05), (-0.08, gy - 0.1, 1.08), m["wood_dark"], col))
    parts.append(dt.box("c_lantern", (0.14, 0.14, 0.22), (-0.08, gy - 0.22, 0.92), m["lamp"], col))
    parts.append(dt.box("c_lantern_cap", (0.2, 0.2, 0.05), (-0.08, gy - 0.22, 1.05), m["brass"], col))
    # crooked chimney at back-left
    parts.append(dt.box("c_chimney", (0.46, 0.46, 3.6), (-0.64, 0.52, 2.05), m["stone"], col, bev=0.03, rot=(0, -3, 0)))
    parts.append(dt.box("c_chimney_cap", (0.56, 0.56, 0.1), (-0.73, 0.52, 3.88), m["stone_warm"], col, bev=0.02, rot=(0, -3, 0)))
    parts.append(dt.blob("c_chimney_snow", (0.25, 0.25, 0.07), (-0.75, 0.52, 3.95), m["snow"], col, subdiv=2, seed=7))
    sockets.append(dt.empty("socket_smoke", (-0.75, 0.52, 4.02), col))
    parts += _drifts("c", [(0.95, -0.9, 0.42, 0.36, 0.15), (-1.05, -0.5, 0.24, 0.62, 0.13), (0.98, 0.75, 0.3, 0.5, 0.12)], m, col)
    for name, p, e in (("socket_light_door", (0.2, gy - 0.5, 0.95), 32), ("socket_light_win_up", (-0.4, fy - 0.45, 1.9), 14),
                       ("socket_light_win_side", (GW / 2 + 0.45, 0.25, 1.3), 22)):
        sockets.append(dt.empty(name, p, col))
        lights.append((p, e, 0.25))
    parts.append(pivot)
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [400, 1800]}


VARIANTS = {"a": ("Hearth Gable", cottage_a), "b": ("Lodge Porch", cottage_b), "c": ("Crooked Lantern", cottage_c)}
