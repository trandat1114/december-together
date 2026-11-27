"""Golden cottage candidate — "Crooked Lantern" (refined from blockout C, borrowing A's canopy/shutters and
B's string lights). Two-storey storybook cottage: warm stone ground floor, jettied plaster upper floor that
leans slightly, steep front gable with a round window, dormer on the right slope, crooked chimney.
"""
from __future__ import annotations

import math

from mathutils import Vector

import dt_common as dt


def _drifts(prefix, specs, mats, col):
    return [dt.mound(f"{prefix}_drift{i}", (rx, ry, rz), (x, y, 0.0), mats["snow"], col)
            for i, (x, y, rx, ry, rz) in enumerate(specs)]


def cottage_golden(col):
    m = dt.std_materials()
    parts, sockets, lights = [], [], []
    GW, GD, GH = 1.9, 1.9, 1.2          # ground floor (warm stone)
    UW, UD, UH = 2.14, 2.1, 0.98        # upper floor (jettied plaster + timber)
    PITCH, LEAN = 54.0, 3.0
    parts.append(dt.box("g_plinth", (GW + 0.14, GD + 0.14, 0.2), (0, 0, 0.1), m["stone"], col, bev=0.04))
    parts.append(dt.box("g_ground", (GW, GD, GH - 0.2), (0, 0, 0.2 + (GH - 0.2) / 2), m["stone_warm"], col, bev=0.04))
    for i in range(3):  # quoins on the camera-facing corner
        z = 0.38 + i * 0.3
        w = 0.28 if i % 2 == 0 else 0.2
        parts.append(dt.box(f"g_quoin{i}", (w, 0.05, 0.19), (GW / 2 - w / 2 + 0.03, -GD / 2 - 0.02, z), m["stone"], col))
        parts.append(dt.box(f"g_quoinx{i}", (0.05, 0.48 - w, 0.19), (GW / 2 + 0.02, -GD / 2 + (0.48 - w) / 2, z), m["stone"], col))

    # upper floor + roof: front gable (ridge along Y), leaning together toward +X
    pivot = dt.empty("g_lean_pivot", (0, 0, GH), col, rot=(0, LEAN, 0))
    up = []
    up.append(dt.box("g_jetty", (UW + 0.1, UD + 0.1, 0.16), (0, 0, 0.08), m["wood_dark"], col, bev=0.02))
    rise = (UW / 2) * math.tan(math.radians(PITCH))
    prof = [(-UW / 2, 0.16), (UW / 2, 0.16), (UW / 2, UH), (0, UH + rise), (-UW / 2, UH)]
    up.append(dt.prism("g_upper", prof, UD, (0, 0, 0), m["plaster"], col, axis="Y", bev=0.02))
    for sx in (-1, 1):
        for sy in (-1, 1):
            up.append(dt.box(f"g_post{sx}{sy}", (0.12, 0.12, UH - 0.16),
                             (sx * (UW / 2 - 0.01), sy * (UD / 2 - 0.01), 0.16 + (UH - 0.16) / 2), m["wood_dark"], col))
    up.append(dt.box("g_tie_front", (UW + 0.04, 0.1, 0.1), (0, -UD / 2 - 0.01, UH - 0.02), m["wood_dark"], col))
    up.append(dt.box("g_plate_side", (0.1, UD + 0.04, 0.1), (UW / 2 + 0.01, 0, UH - 0.03), m["wood_dark"], col))
    up.append(dt.box("g_rail_side", (0.08, UD + 0.02, 0.08), (UW / 2 + 0.01, 0, 0.4), m["wood_dark"], col))
    for i, (yy, ang) in enumerate(((-0.6, 40), (0.6, -40))):
        up.append(dt.box(f"g_brace{i}", (0.07, 0.6, 0.08), (UW / 2 + 0.03, yy, 0.62), m["wood_dark"], col, rot=(ang, 0, 0)))
    roof = dt.gable_roof("g", UW, UD, UH, PITCH, m["roof_pine"], m["snow"], col, axis="Y", eave_oh=0.26, gable_oh=0.24,
                         drips=2, seed=31, fascia_mat=m["wood_dark"])
    up += roof["parts"]
    # dormer on the right (+X) slope, facing +X
    dzb = UH + 0.42
    dxp = UW / 2 - 0.36
    up.append(dt.box("g_dormer", (0.74, 0.62, 0.58), (dxp, 0.3, dzb + 0.29), m["plaster"], col, bev=0.02))
    dorm = dt.gable_roof("g_dorm", 0.62, 0.78, dzb + 0.58, 44, m["roof_pine"], m["snow"], col, axis="X",
                         center=(dxp + 0.02, 0.3), eave_oh=0.1, gable_oh=0.08, thickness=0.07, snow_t=0.12, drips=1,
                         seed=37, fascia_mat=m["wood_dark"], snow_seg=1)
    up += dorm["parts"]
    up += dt.window("g_wdorm", 0.3, 0.32, (dxp + 0.39, 0.3, dzb + 0.27), "+X", m, col=col, sill_snow=True)
    # front facade (upper): two shuttered windows + round gable window
    fy = -UD / 2 - 0.02
    up += dt.window("g_wu1", 0.44, 0.5, (-0.48, fy, 0.6), "-Y", m, col=col, shutters="wood_cranberry")
    up += dt.window("g_wu2", 0.44, 0.5, (0.5, fy, 0.6), "-Y", m, col=col, shutters="wood_cranberry")
    up.append(dt.cylinder("g_round_frame", 0.22, 0.08, (0, fy, UH + 0.5), m["wood_dark"], col, sides=12, rot=(90, 0, 0)))
    up.append(dt.cylinder("g_round_glass", 0.16, 0.09, (0, fy - 0.01, UH + 0.5), m["glass"], col, sides=12, rot=(90, 0, 0)))
    up.append(dt.box("g_round_mull", (0.3, 0.06, 0.035), (0, fy - 0.04, UH + 0.5), m["wood_dark"], col))
    up += dt.window("g_wus", 0.44, 0.46, (UW / 2 + 0.02, -0.45, 0.6), "+X", m, col=col)
    # festive string lights along the jetty, front face
    up += dt.string_lights("g_bulb", Vector((-UW / 2 - 0.03, -UD / 2 - 0.1, 0.02)),
                           Vector((UW / 2 + 0.03, -UD / 2 - 0.1, 0.02)), 11, 0.1, m, col)
    for o in up:
        if o.parent is None:
            o.parent = pivot
    parts += up

    # ground floor: cranberry door with canopy, window, wall lantern
    gy = -GD / 2 - 0.02
    parts += dt.door("g_door", 0.56, 0.94, (0.36, gy, 0.2), "-Y", m, paint="wood_cranberry", col=col)
    can = dt.gable_roof("g_can", 0.84, 0.44, 1.3, 36, m["roof_pine"], m["snow"], col, axis="Y",
                        center=(0.36, gy - 0.22), eave_oh=0.06, gable_oh=0.03, thickness=0.06, snow_t=0.1, drips=0,
                        fascia_mat=m["wood_dark"], snow_seg=1)
    parts += can["parts"]
    for sx in (-1, 1):
        parts.append(dt.box(f"g_bracket{sx}", (0.06, 0.38, 0.06), (0.36 + sx * 0.33, gy - 0.18, 1.2), m["wood_dark"], col, rot=(-32, 0, 0)))
    parts += dt.window("g_wg", 0.44, 0.44, (-0.46, gy, 0.72), "-Y", m, col=col)
    parts += dt.window("g_wgs", 0.44, 0.44, (GW / 2 + 0.02, 0.3, 0.72), "+X", m, col=col)
    parts.append(dt.box("g_lantern_arm", (0.05, 0.24, 0.05), (-0.08, gy - 0.1, 1.06), m["wood_dark"], col))
    parts.append(dt.box("g_lantern", (0.14, 0.14, 0.2), (-0.08, gy - 0.22, 0.91), m["lamp"], col))
    parts.append(dt.box("g_lantern_cap", (0.2, 0.2, 0.05), (-0.08, gy - 0.22, 1.03), m["brass"], col))
    # crooked chimney through the left slope, behind the ridge
    parts.append(dt.box("g_chimney", (0.44, 0.44, 3.3), (-0.5, 0.48, 1.95), m["stone"], col, bev=0.03, rot=(0, -2.5, 0)))
    parts.append(dt.box("g_chimney_cap", (0.54, 0.54, 0.1), (-0.58, 0.48, 3.63), m["stone_warm"], col, bev=0.02, rot=(0, -2.5, 0)))
    parts.append(dt.mound("g_chimney_snow", (0.25, 0.25, 0.1), (-0.6, 0.48, 3.68), m["snow"], col))
    sockets.append(dt.empty("socket_smoke", (-0.6, 0.48, 3.78), col))
    parts += _drifts("g", [(0.98, -0.92, 0.42, 0.34, 0.15), (-1.05, -0.35, 0.22, 0.6, 0.13), (1.02, 0.7, 0.26, 0.48, 0.12)], m, col)
    for name, p, e in (("socket_light_door", (0.2, gy - 0.5, 0.95), 32), ("socket_light_win_up", (0.0, fy - 0.5, 1.9), 16),
                       ("socket_light_win_side", (GW / 2 + 0.45, 0.0, 1.3), 22)):
        sockets.append(dt.empty(name, p, col))
        lights.append((p, e, 0.25))
    parts.append(pivot)
    return parts, sockets, lights, {"footprint": [3, 3], "tri_budget": [400, 1800]}


VARIANTS = {"golden": ("Crooked Lantern (golden candidate)", cottage_golden)}
