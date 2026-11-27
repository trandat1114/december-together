"""DT-14 — villagers: original chunky winter townsfolk (~1.15 units), rigged by material name for the shader.

Rig convention (engine model space, Y up == Blender Z): hip 0.42, shoulder 0.76, neck 0.86.
Material prefixes: rig_body_*, rig_head_*, rig_legl_*, rig_legr_*, rig_arml_*, rig_armr_*.
Front faces Blender -Y (engine +Z). Blender +X is the villager's left side.
"""
from __future__ import annotations

import dt_common as dt

HIP, SHOULDER, NECK = 0.42, 0.76, 0.86

SKIN = {"light": "#F0C9A8", "tan": "#D9A27A", "brown": "#9C6644", "deep": "#6E4630"}
HAIR = {"light": "#8A5A3C", "tan": "#3B2A24", "brown": "#2A1D1A", "deep": "#1E1618"}

VARIANTS = {
    #       coat        scarf      hat kind    hat        pompom     trousers   skin
    "a": ("#A54B46", "#F5F3E8", "beanie", "#426A54", "#F5F3E8", "#3A3340", "light"),
    "b": ("#426A54", "#A54B46", "beanie", "#E2A447", "#F5F3E8", "#4A3B36", "brown"),
    "c": ("#D9A04E", "#304560", "beanie", "#A54B46", "#F5F3E8", "#3A3340", "tan"),
    "d": ("#3F5A7E", "#E2A447", "earmuffs", "#A54B46", None, "#4A3B36", "deep"),
    "e": ("#D6BF9C", "#A54B46", "bowler", "#604439", None, "#3A3340", "light"),
}


def villager(variant):
    coat, scarf, hat_kind, hat, pom, trousers, skin = VARIANTS[variant]

    def fn(col):
        def m(name, hexc, **kw):
            return dt.material(f"{name}_{variant}", hexc, **kw)

        dark = dt.mix_hex(coat, "#182336", 0.4)
        body = m("rig_body_coat", coat, rough=0.9)
        trim = m("rig_body_trim", dark, rough=0.9)
        fur = m("rig_body_collar", "#F5F3E8", rough=1.0)
        scarf_m = m("rig_body_scarf", scarf, rough=0.95)
        parts = []
        # ---- legs (pivot at hip): trousers, boot, sole, cuff
        for side, sx in (("l", 1), ("r", -1)):
            legm = m(f"rig_leg{side}_trousers", trousers)
            boot = m(f"rig_leg{side}_boot", "#3A2C28")
            sole = m(f"rig_leg{side}_sole", "#1E1A1C")
            cuff = m(f"rig_leg{side}_cuff", "#F5F3E8", rough=1.0)
            parts.append(dt.cylinder(f"v_leg{side}", 0.07, HIP - 0.12, (sx * 0.09, 0, 0.12 + (HIP - 0.12) / 2), legm, col, sides=8))
            parts.append(dt.box(f"v_boot{side}", (0.14, 0.21, 0.11), (sx * 0.09, -0.03, 0.07), boot, col, bev=0.03, seg=2))
            parts.append(dt.box(f"v_sole{side}", (0.15, 0.22, 0.03), (sx * 0.09, -0.03, 0.015), sole, col, bev=0.0))
            parts.append(dt.cylinder(f"v_cuff{side}", 0.085, 0.045, (sx * 0.09, 0, 0.14), cuff, col, sides=8, smooth=True))
        # ---- coat (bell), hem, collar, placket, buttons, pockets
        parts.append(dt.cylinder("v_coat", 0.26, 0.5, (0, 0, 0.32 + 0.25), body, col, sides=12, radius_top=0.17, smooth=True))
        parts.append(dt.cylinder("v_hem", 0.268, 0.055, (0, 0, 0.345), trim, col, sides=12, smooth=True))
        parts.append(dt.box("v_placket", (0.035, 0.02, 0.42), (0, -0.215, 0.56), trim, col, rot=(-10, 0, 0), bev=0.0))
        for i, z in enumerate((0.47, 0.58, 0.69)):
            parts.append(dt.blob(f"v_button{i}", (0.02, 0.012, 0.02), (0.035, -0.236 + (z - 0.47) * 0.17, z),
                                 m("rig_body_button", "#BA9459", rough=0.5, metallic=0.4), col, subdiv=1))
        for i, sx in enumerate((-0.13, 0.13)):
            parts.append(dt.box(f"v_pocket{i}", (0.09, 0.02, 0.07), (sx, -0.235, 0.43), trim, col, rot=(-12, 0, sx * -60), bev=0.0))
        parts.append(dt.cylinder("v_collar", 0.19, 0.06, (0, 0, 0.79), fur, col, sides=12, smooth=True))
        # ---- scarf: ring + two tails
        parts.append(dt.cylinder("v_scarf", 0.175, 0.075, (0, 0, 0.835), scarf_m, col, sides=12, smooth=True))
        parts.append(dt.box("v_scarf_t1", (0.075, 0.035, 0.24), (0.075, -0.18, 0.68), scarf_m, col, rot=(10, 0, -8), bev=0.012, seg=1))
        parts.append(dt.box("v_scarf_t2", (0.07, 0.035, 0.18), (0.125, -0.165, 0.71), scarf_m, col, rot=(14, 0, 12), bev=0.012, seg=1))
        # ---- arms (pivot at shoulder): sleeve, cuff, mitten with thumb
        for side, sx in (("l", 1), ("r", -1)):
            sleeve = m(f"rig_arm{side}_sleeve", coat, rough=0.9)
            mit = m(f"rig_arm{side}_mitten", scarf)
            parts.append(dt.cylinder(f"v_arm{side}", 0.055, 0.34, (sx * 0.235, 0, SHOULDER - 0.165), sleeve, col, sides=8,
                                     rot=(0, sx * -12, 0), radius_top=0.062, smooth=True))
            parts.append(dt.cylinder(f"v_armcuff{side}", 0.064, 0.04, (sx * 0.268, 0, SHOULDER - 0.32), m(f"rig_arm{side}_cuff", "#F5F3E8"), col,
                                     sides=8, rot=(0, sx * -12, 0), smooth=True))
            parts.append(dt.blob(f"v_mitten{side}", (0.06, 0.055, 0.07), (sx * 0.28, 0, SHOULDER - 0.38), mit, col, subdiv=1))
            parts.append(dt.blob(f"v_thumb{side}", (0.022, 0.022, 0.03), (sx * 0.26, -0.045, SHOULDER - 0.36), mit, col, subdiv=1))
        # ---- head (pivot at neck): chibi-sized
        skin_m = m("rig_head_skin", SKIN[skin], rough=0.8)
        hair_m = m("rig_head_hair", HAIR[skin])
        hc = NECK + 0.17
        parts.append(dt.blob("v_head", (0.19, 0.18, 0.18), (0, 0, hc), skin_m, col, subdiv=3))
        for i, sx in enumerate((-0.065, 0.065)):
            parts.append(dt.blob(f"v_eye{i}", (0.022, 0.012, 0.028), (sx, -0.168, hc + 0.02), m("rig_head_eyes", "#241C26", rough=0.4), col, subdiv=1))
            parts.append(dt.blob(f"v_shine{i}", (0.007, 0.004, 0.007), (sx + 0.008, -0.178, hc + 0.032), m("rig_head_shine", "#FFFFFF", rough=0.2), col, subdiv=1))
            parts.append(dt.blob(f"v_cheek{i}", (0.034, 0.012, 0.022), (sx * 1.5, -0.152, hc - 0.035),
                                 m("rig_head_cheek", dt.mix_hex(SKIN[skin], "#D86A62", 0.5), rough=0.8), col, subdiv=1))
        parts.append(dt.blob("v_nose", (0.025, 0.022, 0.022), (0, -0.182, hc - 0.012), skin_m, col, subdiv=1))
        parts.append(dt.box("v_mouth", (0.04, 0.01, 0.01), (0, -0.172, hc - 0.07), m("rig_head_mouth", "#7A3A3A"), col, bev=0.0))
        hat_m = m("rig_head_hat", hat, rough=0.95)
        if hat_kind == "beanie":
            parts.append(dt.blob("v_fringe", (0.185, 0.16, 0.045), (0, -0.02, hc + 0.065), hair_m, col, subdiv=1))
            parts.append(dt.cylinder("v_hat", 0.195, 0.15, (0, 0.005, hc + 0.13), hat_m, col, sides=12, radius_top=0.12, smooth=True))
            parts.append(dt.cylinder("v_hatcuff", 0.2, 0.06, (0, 0.005, hc + 0.07), m("rig_head_hatcuff", dt.mix_hex(hat, "#182336", 0.2)), col, sides=12, smooth=True))
            parts.append(dt.blob("v_pom", (0.065, 0.065, 0.065), (0, 0.005, hc + 0.24), m("rig_head_pom", pom), col, subdiv=1, jitter=0.08, seed=3))
            top = hc + 0.3
        elif hat_kind == "earmuffs":
            parts.append(dt.blob("v_hair", (0.2, 0.19, 0.13), (0, 0.02, hc + 0.07), hair_m, col, subdiv=2))
            parts.append(dt.blob("v_bun", (0.08, 0.08, 0.08), (0, 0.08, hc + 0.18), hair_m, col, subdiv=1))
            for i, sx in enumerate((-0.19, 0.19)):
                parts.append(dt.blob(f"v_muff{i}", (0.04, 0.065, 0.065), (sx, 0.01, hc), hat_m, col, subdiv=1))
            parts.append(dt.cylinder("v_muffband", 0.19, 0.025, (0, 0.01, hc + 0.02), hat_m, col, sides=12, rot=(90, 0, 90)))
            top = hc + 0.26
        else:  # bowler
            parts.append(dt.blob("v_hair", (0.19, 0.18, 0.1), (0, 0.03, hc + 0.06), hair_m, col, subdiv=2))
            parts.append(dt.cylinder("v_brim", 0.25, 0.025, (0, 0, hc + 0.12), hat_m, col, sides=14, smooth=True))
            parts.append(dt.cylinder("v_crown", 0.15, 0.14, (0, 0, hc + 0.2), hat_m, col, sides=14, radius_top=0.13, smooth=True))
            parts.append(dt.cylinder("v_band", 0.153, 0.035, (0, 0, hc + 0.15), m("rig_head_band", "#A54B46"), col, sides=14))
            top = hc + 0.27
        return parts, [], [((0.6, -0.9, 1.0), 6, 0.2)], {"footprint": [1, 1], "tri_budget": [150, 1500], "ground_radius": 0.8,
                                                         "height": round(top, 3)}

    return fn


FAMILIES = {"villager": {v: (f"Villager {v.upper()}", villager(v)) for v in VARIANTS}}
