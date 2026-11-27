"""DT-14/16 — villagers: original chunky winter townsfolk (~1.15 units), rigged by material name for the shader.

Rig convention (engine model space, Y up == Blender Z): hip 0.42, knee 0.22, shoulder 0.76, neck 0.86.
Material prefixes: rig_body_*, rig_head_*, rig_legl_* / rig_legr_* (thighs), rig_shinl_* / rig_shinr_* (shins, boots),
rig_arml_*, rig_armr_*. Front faces Blender -Y (engine +Z). Blender +X is the villager's left side.
"""
from __future__ import annotations

import math

import dt_common as dt

HIP, KNEE, SHOULDER, NECK = 0.42, 0.22, 0.76, 0.86

SKIN = {"light": "#F0C9A8", "tan": "#D9A27A", "brown": "#9C6644", "deep": "#6E4630"}
HAIR = {"dark": "#2A1D1A", "brown": "#5A3A2A", "auburn": "#8A4A2E", "black": "#1E1618", "white": "#E8E4DC", "blond": "#C9A46A"}

# coat, scarf, hat (kind, colour), hair (style, colour), trousers, skin, extras
VARIANTS = {
    "a": dict(coat="#A54B46", scarf="#F5F3E8", hat=("beanie", "#426A54"), hair=("short", "brown"), trousers="#3A3340", skin="light"),
    "b": dict(coat="#426A54", scarf="#A54B46", hat=("beanie", "#E2A447"), hair=("short", "dark"), trousers="#4A3B36", skin="brown"),
    "c": dict(coat="#D9A04E", scarf="#304560", hat=("beanie", "#A54B46"), hair=("short", "dark"), trousers="#3A3340", skin="tan"),
    "d": dict(coat="#3F5A7E", scarf="#E2A447", hat=("earmuffs", "#A54B46"), hair=("bun", "black"), trousers="#4A3B36", skin="deep"),
    "e": dict(coat="#D6BF9C", scarf="#A54B46", hat=("bowler", "#604439"), hair=("short", "brown"), trousers="#3A3340", skin="light"),
    # long-haired characters (owner request): Mỹ Ngọc (f) and Thùy Trang (g) among them
    "f": dict(coat="#C9707F", scarf="#F5F3E8", hat=("beret", "#A54B46"), hair=("long", "dark"), trousers="#3A3340", skin="light", long_coat=True),
    "g": dict(coat="#5E9C8A", scarf="#A54B46", hat=("beanie", "#F1E6CF"), hair=("braids", "brown"), trousers="#3A3340", skin="tan", long_coat=True),
    "h": dict(coat="#8E7CB8", scarf="#E2A447", hat=("earmuffs", "#E8A0B0"), hair=("ponytail", "auburn"), trousers="#4A3B36", skin="light", long_coat=True),
    "i": dict(coat="#7A3B46", scarf="#9FB0C8", hat=("none", None), hair=("bun", "white"), trousers="#4A3B36", skin="light", glasses=True, shawl=True, long_coat=True),
    "j": dict(coat="#6A4A3A", scarf="#A54B46", hat=("flatcap", "#4A5468"), hair=("short", "white"), trousers="#3A3340", skin="tan", glasses=True, beard=True),
}


def build_person(col, v, key, santa=False):
    """Shared body builder for villagers and Santa."""
    def m(name, hexc, **kw):
        return dt.material(f"{name}_{key}", hexc, **kw)

    coat = v["coat"]
    dark = dt.mix_hex(coat, "#182336", 0.4)
    body = m("rig_body_coat", coat, rough=0.9)
    trim = m("rig_body_trim", dark if not santa else "#F5F3E8", rough=0.9)
    fur = m("rig_body_collar", "#F5F3E8", rough=1.0)
    scarf_m = m("rig_body_scarf", v["scarf"], rough=0.95)
    parts = []
    girth = 1.18 if santa else 1.0
    # ---- legs: thighs (pivot hip) and shins with boots (pivot knee)
    for side, sx in (("l", 1), ("r", -1)):
        thigh = m(f"rig_leg{side}_trousers", v["trousers"])
        shin = m(f"rig_shin{side}_trousers", v["trousers"])
        boot = m(f"rig_shin{side}_boot", "#2A2226" if santa else "#3A2C28")
        sole = m(f"rig_shin{side}_sole", "#1E1A1C")
        cuff = m(f"rig_shin{side}_cuff", "#F5F3E8", rough=1.0)
        parts.append(dt.cylinder(f"v_thigh{side}", 0.072, HIP - KNEE + 0.02, (sx * 0.09, 0, KNEE + (HIP - KNEE) / 2), thigh, col, sides=8))
        parts.append(dt.cylinder(f"v_shin{side}", 0.066, KNEE - 0.1, (sx * 0.09, 0, 0.1 + (KNEE - 0.1) / 2), shin, col, sides=8))
        parts.append(dt.box(f"v_boot{side}", (0.14, 0.21, 0.12), (sx * 0.09, -0.03, 0.075), boot, col, bev=0.03, seg=2))
        parts.append(dt.box(f"v_sole{side}", (0.15, 0.22, 0.03), (sx * 0.09, -0.03, 0.015), sole, col, bev=0.0))
        parts.append(dt.cylinder(f"v_cuff{side}", 0.084, 0.045, (sx * 0.09, 0, 0.145), cuff, col, sides=8, smooth=True))
    # ---- coat (bell), hem, placket, buttons, pockets, collar
    hem_z = 0.26 if v.get("long_coat") else 0.32
    height = 0.82 - hem_z
    parts.append(dt.cylinder("v_coat", 0.26 * girth, height, (0, 0, hem_z + height / 2), body, col, sides=12, radius_top=0.17 * (1.05 if santa else 1), smooth=True))
    parts.append(dt.cylinder("v_hem", 0.268 * girth, 0.06, (0, 0, hem_z + 0.025), trim if not santa else fur, col, sides=12, smooth=True))
    if santa:
        parts.append(dt.cylinder("v_belt", 0.245 * girth, 0.07, (0, 0, 0.5), m("rig_body_belt", "#1E1A1C"), col, sides=12, smooth=True))
        parts.append(dt.box("v_buckle", (0.12, 0.03, 0.08), (0, -0.29, 0.5), m("rig_body_buckle", "#E2B45A", rough=0.3, metallic=0.7), col, bev=0.0))
        parts.append(dt.box("v_furline", (0.06, 0.03, 0.42), (0, -0.27, 0.5), fur, col, rot=(-12, 0, 0), bev=0.0))
    else:
        parts.append(dt.box("v_placket", (0.035, 0.02, 0.42), (0, -0.215, 0.56), trim, col, rot=(-10, 0, 0), bev=0.0))
        for i, z in enumerate((0.47, 0.58, 0.69)):
            parts.append(dt.blob(f"v_button{i}", (0.02, 0.012, 0.02), (0.035, -0.236 + (z - 0.47) * 0.17, z),
                                 m("rig_body_button", "#BA9459", rough=0.5, metallic=0.4), col, subdiv=1))
        for i, sx in enumerate((-0.13, 0.13)):
            parts.append(dt.box(f"v_pocket{i}", (0.09, 0.02, 0.07), (sx, -0.235, 0.43), trim, col, rot=(-12, 0, sx * -60), bev=0.0))
    parts.append(dt.cylinder("v_collar", 0.19, 0.06, (0, 0, 0.79), fur, col, sides=12, smooth=True))
    if v.get("shawl"):
        parts.append(dt.cylinder("v_shawl", 0.24, 0.16, (0, 0, 0.74), scarf_m, col, sides=12, radius_top=0.16, smooth=True))
    elif not santa:
        parts.append(dt.cylinder("v_scarf", 0.175, 0.075, (0, 0, 0.835), scarf_m, col, sides=12, smooth=True))
        parts.append(dt.box("v_scarf_t1", (0.075, 0.035, 0.24), (0.075, -0.18, 0.68), scarf_m, col, rot=(10, 0, -8), bev=0.012, seg=1))
        parts.append(dt.box("v_scarf_t2", (0.07, 0.035, 0.18), (0.125, -0.165, 0.71), scarf_m, col, rot=(14, 0, 12), bev=0.012, seg=1))
    # ---- arms (pivot shoulder): sleeve, cuff, mitten + thumb
    for side, sx in (("l", 1), ("r", -1)):
        sleeve = m(f"rig_arm{side}_sleeve", coat, rough=0.9)
        mit = m(f"rig_arm{side}_mitten", "#F5F3E8" if santa else v["scarf"])
        parts.append(dt.cylinder(f"v_arm{side}", 0.055, 0.34, (sx * 0.235 * (1.06 if santa else 1), 0, SHOULDER - 0.165), sleeve, col, sides=8,
                                 rot=(0, sx * -12, 0), radius_top=0.062, smooth=True))
        parts.append(dt.cylinder(f"v_armcuff{side}", 0.066, 0.045, (sx * 0.27, 0, SHOULDER - 0.32), m(f"rig_arm{side}_cuff", "#F5F3E8"), col,
                                 sides=8, rot=(0, sx * -12, 0), smooth=True))
        parts.append(dt.blob(f"v_mitten{side}", (0.06, 0.055, 0.07), (sx * 0.28, 0, SHOULDER - 0.38), mit, col, subdiv=1))
        parts.append(dt.blob(f"v_thumb{side}", (0.022, 0.022, 0.03), (sx * 0.26, -0.045, SHOULDER - 0.36), mit, col, subdiv=1))
    # ---- head (pivot neck): chibi-sized
    skin_m = m("rig_head_skin", SKIN[v["skin"]], rough=0.8)
    hstyle, hcol = v["hair"]
    hair_m = m("rig_head_hair", HAIR[hcol], rough=0.85)
    hc = NECK + 0.17
    parts.append(dt.blob("v_head", (0.19, 0.18, 0.18), (0, 0, hc), skin_m, col, subdiv=3))
    for i, sx in enumerate((-0.065, 0.065)):
        parts.append(dt.blob(f"v_eye{i}", (0.022, 0.012, 0.028), (sx, -0.168, hc + 0.02), m("rig_head_eyes", "#241C26", rough=0.4), col, subdiv=1))
        parts.append(dt.blob(f"v_shine{i}", (0.007, 0.004, 0.007), (sx + 0.008, -0.178, hc + 0.032), m("rig_head_shine", "#FFFFFF", rough=0.2), col, subdiv=1))
        parts.append(dt.blob(f"v_cheek{i}", (0.034, 0.012, 0.022), (sx * 1.5, -0.152, hc - 0.035),
                             m("rig_head_cheek", dt.mix_hex(SKIN[v["skin"]], "#D86A62", 0.5), rough=0.8), col, subdiv=1))
    parts.append(dt.blob("v_nose", (0.025, 0.022, 0.022), (0, -0.182, hc - 0.012), skin_m, col, subdiv=1))
    if not v.get("beard") and not santa:
        parts.append(dt.box("v_mouth", (0.04, 0.01, 0.01), (0, -0.172, hc - 0.07), m("rig_head_mouth", "#7A3A3A"), col, bev=0.0))
    if v.get("glasses"):
        g = m("rig_head_glasses", "#2A2226", rough=0.4)
        for i, sx in enumerate((-0.065, 0.065)):
            parts.append(dt.cylinder(f"v_lens{i}", 0.04, 0.012, (sx, -0.178, hc + 0.02), g, col, sides=8, rot=(90, 0, 0)))
            parts.append(dt.cylinder(f"v_lensin{i}", 0.03, 0.014, (sx, -0.179, hc + 0.02), m("rig_head_lensglass", "#CFE2EE", rough=0.2), col, sides=8, rot=(90, 0, 0)))
        parts.append(dt.box("v_bridge", (0.05, 0.01, 0.01), (0, -0.18, hc + 0.03), g, col, bev=0.0))
    if v.get("beard") or santa:
        beard = m("rig_head_beard", "#F2EEE6", rough=1.0)
        parts.append(dt.blob("v_beard", (0.17 if santa else 0.13, 0.1, 0.17 if santa else 0.1), (0, -0.12, hc - (0.14 if santa else 0.09)), beard, col, subdiv=2, seed=3, jitter=0.06))
        parts.append(dt.blob("v_moustache", (0.09, 0.04, 0.03), (0, -0.175, hc - 0.04), beard, col, subdiv=1))
    # ---- hair styles (owner request: long hair characters)
    if hstyle in ("long", "braids", "ponytail", "bun", "short"):
        parts.append(dt.blob("v_haircap", (0.2, 0.195, 0.14), (0, 0.02, hc + 0.07), hair_m, col, subdiv=2))
        parts.append(dt.blob("v_fringe", (0.16, 0.06, 0.05), (0, -0.13, hc + 0.1), hair_m, col, subdiv=1))
    if hstyle == "long":
        parts.append(dt.blob("v_hairback", (0.19, 0.1, 0.33), (0, 0.11, hc - 0.16), hair_m, col, subdiv=2, seed=11, jitter=0.04))
        for i, sx in enumerate((-0.165, 0.165)):
            parts.append(dt.blob(f"v_lock{i}", (0.06, 0.07, 0.24), (sx, 0.0, hc - 0.12), hair_m, col, subdiv=2))
    elif hstyle == "braids":
        ribbon = m("rig_head_ribbon", "#A54B46")
        for i, sx in enumerate((-0.16, 0.16)):
            for k in range(5):
                parts.append(dt.blob(f"v_braid{i}_{k}", (0.05, 0.05, 0.055), (sx * (1.12 - k * 0.04), 0.06 - k * 0.035, hc - 0.08 - k * 0.085), hair_m, col, subdiv=1))
            parts.append(dt.blob(f"v_ribbon{i}", (0.045, 0.02, 0.03), (sx * 0.95, -0.1, hc - 0.48), ribbon, col, subdiv=1))
            parts.append(dt.blob(f"v_tip{i}", (0.035, 0.035, 0.05), (sx * 0.93, -0.1, hc - 0.53), hair_m, col, subdiv=1))
    elif hstyle == "ponytail":
        parts.append(dt.blob("v_tie", (0.04, 0.04, 0.04), (0, 0.18, hc + 0.06), m("rig_head_ribbon", "#E2A447"), col, subdiv=1))
        parts.append(dt.blob("v_tail", (0.07, 0.08, 0.22), (0, 0.24, hc - 0.1), hair_m, col, subdiv=2, seed=5, jitter=0.05))
    elif hstyle == "bun":
        parts.append(dt.blob("v_bun", (0.08, 0.08, 0.08), (0, 0.1, hc + 0.18), hair_m, col, subdiv=1))
    # ---- hats
    kind, hatc = v["hat"]
    top = hc + 0.22
    if santa:
        red = m("rig_head_santahat", "#B8423A")
        parts.append(dt.cylinder("v_hat", 0.2, 0.34, (0, 0.04, hc + 0.27), red, col, sides=10, radius_top=0.03, rot=(14, 0, 0)))
        parts.append(dt.cylinder("v_hatfur", 0.21, 0.07, (0, 0, hc + 0.12), fur, col, sides=12, smooth=True))
        parts.append(dt.blob("v_pom", (0.06, 0.06, 0.06), (0, 0.0, hc + 0.45), fur, col, subdiv=1))
        top = hc + 0.45
    elif kind == "beanie":
        hm = m("rig_head_hat", hatc, rough=0.95)
        parts.append(dt.cylinder("v_hat", 0.198, 0.15, (0, 0.005, hc + 0.13), hm, col, sides=12, radius_top=0.12, smooth=True))
        parts.append(dt.cylinder("v_hatcuff", 0.203, 0.06, (0, 0.005, hc + 0.07), m("rig_head_hatcuff", dt.mix_hex(hatc, "#182336", 0.2)), col, sides=12, smooth=True))
        parts.append(dt.blob("v_pom", (0.065, 0.065, 0.065), (0, 0.005, hc + 0.24), m("rig_head_pom", "#F5F3E8"), col, subdiv=1, jitter=0.08, seed=3))
        top = hc + 0.3
    elif kind == "beret":
        hm = m("rig_head_hat", hatc, rough=0.95)
        parts.append(dt.blob("v_beret", (0.21, 0.2, 0.06), (0.03, 0.02, hc + 0.16), hm, col, subdiv=2, rot=(0, -10, 0)))
        parts.append(dt.octa("v_beret_tip", 0.025, (0.03, 0.02, hc + 0.22), hm, col))
        top = hc + 0.24
    elif kind == "earmuffs":
        hm = m("rig_head_hat", hatc, rough=0.95)
        for i, sx in enumerate((-0.19, 0.19)):
            parts.append(dt.blob(f"v_muff{i}", (0.04, 0.065, 0.065), (sx, 0.01, hc), hm, col, subdiv=1))
        parts.append(dt.cylinder("v_muffband", 0.19, 0.025, (0, 0.01, hc + 0.02), hm, col, sides=12, rot=(90, 0, 90)))
        top = hc + 0.26
    elif kind == "bowler":
        hm = m("rig_head_hat", hatc, rough=0.95)
        parts.append(dt.cylinder("v_brim", 0.25, 0.025, (0, 0, hc + 0.12), hm, col, sides=14, smooth=True))
        parts.append(dt.cylinder("v_crown", 0.15, 0.14, (0, 0, hc + 0.2), hm, col, sides=14, radius_top=0.13, smooth=True))
        parts.append(dt.cylinder("v_band", 0.153, 0.035, (0, 0, hc + 0.15), m("rig_head_band", "#A54B46"), col, sides=14))
        top = hc + 0.27
    elif kind == "flatcap":
        hm = m("rig_head_hat", hatc, rough=0.95)
        parts.append(dt.blob("v_cap", (0.2, 0.2, 0.07), (0, 0.01, hc + 0.13), hm, col, subdiv=2))
        parts.append(dt.box("v_capbrim", (0.2, 0.12, 0.025), (0, -0.17, hc + 0.1), hm, col, rot=(-12, 0, 0), bev=0.0))
        top = hc + 0.2
    return parts, top


def villager(variant):
    v = VARIANTS[variant]

    def fn(col):
        parts, top = build_person(col, v, variant)
        return parts, [], [((0.6, -0.9, 1.0), 6, 0.2)], {"footprint": [1, 1], "tri_budget": [150, 2000], "ground_radius": 0.8, "height": round(top, 3)}

    return fn


def santa(col):
    v = dict(coat="#B8423A", scarf="#F5F3E8", hat=("santa", None), hair=("none", "white"), trousers="#B8423A", skin="light")
    parts, top = build_person(col, v, "santa", santa=True)
    return parts, [], [((0.6, -0.9, 1.0), 6, 0.2)], {"footprint": [1, 1], "tri_budget": [150, 1800], "ground_radius": 0.8, "height": round(top, 3)}


FAMILIES = {"villager": {k: (f"Villager {k.upper()}", villager(k)) for k in VARIANTS}, "santa": {"a": ("Santa", santa)}}
