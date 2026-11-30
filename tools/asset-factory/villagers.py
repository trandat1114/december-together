"""DT-14/17 — villagers: original chunky winter townsfolk (~1.15 units), skeleton v2 by material name for the shader.

Skeleton (engine model space, Y up == Blender Z): hip 0.42, knee 0.22, waist 0.5, shoulder 0.76 (x ±0.205),
elbow 0.59, neck 0.86. Material prefixes pick the bone:
  rig_pelvis_* (hips, lower coat)  rig_body_* (chest, upper coat)  rig_head_*  rig_hair_* (long hair, secondary)
  rig_skirt_* (skirt / coat tail, secondary)  rig_legl_* / rig_legr_* (thighs)  rig_shinl_* / rig_shinr_* (shins, boots)
  rig_arml_* / rig_armr_* (upper arms)  rig_forearml_* / rig_forearmr_* (forearms, mittens, held tools)
Front faces Blender -Y (engine +Z). Blender +X is the villager's left side.
"""
from __future__ import annotations

import math

import dt_common as dt

HIP, KNEE, WAIST, SHOULDER, ELBOW, NECK = 0.42, 0.22, 0.5, 0.76, 0.59, 0.86
# Coplanar rule (docs/MODEL_CHECKLIST.md, tools/asset-factory/coplanar_check.mjs): overlapping parts never share a
# face plane; keep >= 2 mm between caps / sides of different parts. The lower coat's top is pulled in by this much.
COAT_TUCK = 0.004

SKIN = {"fair": "#F8DFCF", "light": "#F0C9A8", "tan": "#D9A27A", "brown": "#9C6644", "deep": "#6E4630"}
HAIR = {"dark": "#2A1D1A", "brown": "#5A3A2A", "auburn": "#8A4A2E", "black": "#1E1618", "white": "#E8E4DC", "blond": "#C9A46A"}

# coat, scarf, hat (kind, colour), hair (style, colour), trousers, skin, extras
VARIANTS = {
    "a": dict(coat="#A54B46", scarf="#F5F3E8", hat=("beanie", "#426A54"), hair=("short", "brown"), trousers="#3A3340", skin="light"),
    "b": dict(coat="#426A54", scarf="#A54B46", hat=("beanie", "#E2A447"), hair=("short", "dark"), trousers="#4A3B36", skin="brown"),
    "c": dict(coat="#D9A04E", scarf="#304560", hat=("beanie", "#A54B46"), hair=("short", "dark"), trousers="#3A3340", skin="tan"),
    "d": dict(coat="#3F5A7E", scarf="#E2A447", hat=("earmuffs", "#A54B46"), hair=("bun", "black"), trousers="#4A3B36", skin="deep"),
    "e": dict(coat="#D6BF9C", scarf="#A54B46", hat=("bowler", "#604439"), hair=("short", "brown"), trousers="#3A3340", skin="light"),
    # Mỹ Ngọc (f): fair-skinned girl, rose coat, long dark hair, cranberry beret
    "f": dict(coat="#C9707F", scarf="#F5F3E8", hat=("beret", "#A54B46"), hair=("long", "dark"), trousers="#3A3340", skin="fair", long_coat=True),
    # Thùy Trang (g), owner brief: pink fur coat, red skirt, white boots, white wool earmuffs, long straight hair, fair skin
    "g": dict(coat="#F2A2BE", scarf="#F7F4EE", hat=("earmuffs", "#F7F4EE"), hair=("straight", "dark"), trousers="#F3E7E2", skin="fair",
              fur_coat=True, skirt="#C8323C", boots="#F7F4EE"),
    "h": dict(coat="#8E7CB8", scarf="#E2A447", hat=("earmuffs", "#E8A0B0"), hair=("ponytail", "auburn"), trousers="#4A3B36", skin="light", long_coat=True),
    "i": dict(coat="#7A3B46", scarf="#9FB0C8", hat=("none", None), hair=("bun", "white"), trousers="#4A3B36", skin="light", glasses=True, shawl=True, long_coat=True),
    "j": dict(coat="#6A4A3A", scarf="#A54B46", hat=("flatcap", "#4A5468"), hair=("short", "white"), trousers="#3A3340", skin="tan", glasses=True, beard=True),
    # snow shoveller: work jacket, beanie, a shovel held in the right hand (moves with the forearm)
    "k": dict(coat="#C0703A", scarf="#426A54", hat=("beanie", "#304560"), hair=("short", "brown"), trousers="#3A3340", skin="light", shovel=True),
    # skaters on the frozen ponds: lace-up skate boots with steel blades (owner request: proper ice skates)
    "l": dict(coat="#C8323C", scarf="#F5F3E8", hat=("beanie", "#F5F3E8"), hair=("ponytail", "brown"), trousers="#3A3340", skin="fair", skates="#F7F4EE"),
    "m": dict(coat="#3E6B57", scarf="#E2A447", hat=("beanie", "#A54B46"), hair=("short", "dark"), trousers="#2E3440", skin="light", skates="#2A2226"),
    # church choir (owner: carolers dressed for the church): burgundy cassock to the ankles, white surplice, ruff + bow, hymn book
    "n": dict(coat="#8E2230", scarf="#8E2230", hat=("none", None), hair=("long", "dark"), trousers="#2A2226", skin="light", robe=True),
    "o": dict(coat="#8E2230", scarf="#8E2230", hat=("none", None), hair=("short", "brown"), trousers="#2A2226", skin="tan", robe=True),
    "p": dict(coat="#8E2230", scarf="#8E2230", hat=("none", None), hair=("bun", "black"), trousers="#2A2226", skin="deep", robe=True),
    "q": dict(coat="#8E2230", scarf="#8E2230", hat=("none", None), hair=("short", "dark"), trousers="#2A2226", skin="fair", robe=True, glasses=True),
}


def build_person(col, v, key, santa=False):
    """Shared body builder for villagers and Santa (skeleton v2)."""
    def m(name, hexc, **kw):
        return dt.material(f"{name}_{key}", hexc, **kw)

    coat = v["coat"]
    dark = dt.mix_hex(coat, "#182336", 0.4)
    fur_coat = v.get("fur_coat", False)
    up = m("rig_body_coat", coat, rough=0.95 if fur_coat else 0.9)
    low = m("rig_pelvis_coat", coat, rough=0.95 if fur_coat else 0.9)
    trim_up = m("rig_body_trim", dark if not santa else "#F5F3E8", rough=0.9)
    trim_low = m("rig_pelvis_trim", dark if not santa else "#F5F3E8", rough=0.9)
    fur = m("rig_body_collar", "#F5F3E8", rough=1.0)
    fur_low = m("rig_pelvis_fur", "#F5F3E8", rough=1.0)
    scarf_m = m("rig_body_scarf", v["scarf"], rough=0.95)
    parts = []
    girth = 1.18 if santa else 1.0
    # ---- legs: thighs (pivot hip) and shins with boots (pivot knee)
    boot_hex = v.get("boots") or ("#2A2226" if santa else "#3A2C28")
    tall_boots = bool(v.get("boots"))
    for side, sx in (("l", 1), ("r", -1)):
        thigh = m(f"rig_leg{side}_trousers", v["trousers"])
        shin = m(f"rig_shin{side}_trousers", v["trousers"])
        boot = m(f"rig_shin{side}_boot", boot_hex, rough=0.7)
        sole = m(f"rig_shin{side}_sole", "#1E1A1C" if not tall_boots else "#C9C2BC")
        cuff = m(f"rig_shin{side}_cuff", "#F5F3E8", rough=1.0)
        parts.append(dt.cylinder(f"v_thigh{side}", 0.07, HIP - KNEE + 0.04, (sx * 0.09, 0, KNEE + (HIP - KNEE) / 2 + 0.01), thigh, col, sides=10, smooth=True))
        parts.append(dt.cylinder(f"v_shin{side}", 0.064, KNEE - 0.06, (sx * 0.09, 0, 0.1 + (KNEE - 0.1) / 2), shin, col, sides=10, smooth=True))
        if v.get("skates"):
            skate = m(f"rig_shin{side}_skate", v["skates"], rough=0.6)
            steel = m(f"rig_shin{side}_blade", "#D6DCE6", rough=0.2, metallic=0.9)
            lace = m(f"rig_shin{side}_lace", "#C9C2BC" if v["skates"] != "#F7F4EE" else "#B8423A", rough=0.8)
            # boot shaft sleeves the thigh: 5 mm wider than the trousers (r 0.07) and topped at 0.235, below the shin's
            # top cap (0.24), so no face is shared with the thigh or the shin (was r 0.07 to 0.24: z-fought at the knee)
            parts.append(dt.cylinder(f"v_skateleg{side}", 0.075, 0.145, (sx * 0.09, 0, 0.1625), skate, col, sides=10, smooth=True))
            parts.append(dt.box(f"v_skate{side}", (0.13, 0.22, 0.09), (sx * 0.09, -0.03, 0.105), skate, col, bev=0.035, seg=2))
            parts.append(dt.box(f"v_skatelace{side}", (0.03, 0.12, 0.012), (sx * 0.09, -0.08, 0.152), lace, col, rot=(-18, 0, 0), bev=0.0))
            parts.append(dt.box(f"v_skatesole{side}", (0.12, 0.22, 0.02), (sx * 0.09, -0.03, 0.055), m(f"rig_shin{side}_skatesole", "#3A2C28"), col, bev=0.0))
            # steel blade on two posts, toe curling up with a little pick
            parts.append(dt.box(f"v_blade{side}", (0.012, 0.3, 0.022), (sx * 0.09, -0.035, 0.012), steel, col, bev=0.0))
            parts.append(dt.box(f"v_bladetoe{side}", (0.012, 0.05, 0.022), (sx * 0.09, -0.195, 0.03), steel, col, rot=(40, 0, 0), bev=0.0))
            for k, y in enumerate((-0.11, 0.06)):
                parts.append(dt.box(f"v_bladepost{side}{k}", (0.016, 0.03, 0.035), (sx * 0.09, y, 0.035), steel, col, bev=0.0))
            continue
        if tall_boots:
            parts.append(dt.cylinder(f"v_bootleg{side}", 0.072, 0.17, (sx * 0.09, 0, 0.13), boot, col, sides=10, smooth=True))
            parts.append(dt.box(f"v_boot{side}", (0.14, 0.21, 0.1), (sx * 0.09, -0.03, 0.06), boot, col, bev=0.035, seg=2))
            parts.append(dt.blob(f"v_bootfur{side}", (0.085, 0.085, 0.035), (sx * 0.09, 0, 0.215), m(f"rig_shin{side}_bootfur", "#FFFFFF", rough=1.0), col, subdiv=2, seed=2, jitter=0.15))
        else:
            parts.append(dt.box(f"v_boot{side}", (0.14, 0.21, 0.12), (sx * 0.09, -0.03, 0.075), boot, col, bev=0.03, seg=2))
            parts.append(dt.cylinder(f"v_cuff{side}", 0.084, 0.045, (sx * 0.09, 0, 0.145), cuff, col, sides=8, smooth=True))
        parts.append(dt.box(f"v_sole{side}", (0.15, 0.22, 0.03), (sx * 0.09, -0.03, 0.015), sole, col, bev=0.0))
    # ---- torso: lower coat on the pelvis bone, upper coat on the chest (bends at the waist)
    top_r = 0.17 * (1.05 if santa else 1)
    robe = v.get("robe", False)
    if robe:
        # cassock to the ankles on the skirt bone (it flares as they walk), white surplice over it with a lace hem
        hem_z = 0.4
        cassock = m("rig_skirt_cassock", coat, rough=0.85)
        parts.append(dt.cylinder("v_cassock", 0.25, 0.4, (0, 0, 0.3), cassock, col, sides=14, radius_top=0.2, smooth=True))
        # hem 3 mm below the cassock's bottom (0.1) so the two bottom caps never share a plane
        parts.append(dt.cylinder("v_cassockhem", 0.255, 0.03, (0, 0, 0.112), m("rig_skirt_cassockhem", dt.mix_hex(coat, "#182336", 0.35)), col, sides=14, smooth=True))
        white = m("rig_pelvis_surplice", "#F7F4EE", rough=0.9)
        parts.append(dt.cylinder("v_surplice_low", 0.275, WAIST - 0.36 + 0.02, (0, 0, 0.36 + (WAIST - 0.36 + 0.02) / 2), white, col, sides=14, radius_top=0.2, smooth=True))
        parts.append(dt.cylinder("v_surplice_lace", 0.28, 0.03, (0, 0, 0.37), m("rig_pelvis_lace", "#E8E0D0", rough=1.0), col, sides=14, smooth=True))
        parts.append(dt.cylinder("v_hips", 0.2, 0.08, (0, 0, 0.47), white, col, sides=12, smooth=True))
    elif v.get("skirt"):
        # waist-length fluffy jacket over a flared skirt
        hem_z = 0.47
        sk = m("rig_skirt_skirt", v["skirt"], rough=0.85)
        parts.append(dt.cylinder("v_skirt", 0.27, 0.22, (0, 0, 0.36), sk, col, sides=14, radius_top=0.19, smooth=True))
        parts.append(dt.cylinder("v_skirthem", 0.275, 0.025, (0, 0, 0.26), m("rig_skirt_hem", dt.mix_hex(v["skirt"], "#182336", 0.35)), col, sides=14, smooth=True))
        parts.append(dt.cylinder("v_hips", 0.2, 0.1, (0, 0, 0.46), low, col, sides=12, smooth=True))
    else:
        hem_z = 0.26 if v.get("long_coat") else 0.32
        r_at = lambda z: 0.26 * girth + (top_r - 0.26 * girth) * (z - hem_z) / (0.82 - hem_z)
        # the lower coat overlaps the upper one by 2 cm (WAIST..WAIST+0.02) so the waist never gapes when the spine
        # bends; its top is pulled in by COAT_TUCK so that band sits inside v_coatup instead of on the same cone
        parts.append(dt.cylinder("v_coatlow", 0.26 * girth, WAIST - hem_z + 0.02, (0, 0, hem_z + (WAIST - hem_z + 0.02) / 2), low, col, sides=12,
                                 radius_top=r_at(WAIST + 0.02) - COAT_TUCK, smooth=True))
        parts.append(dt.cylinder("v_hem", 0.268 * girth, 0.06, (0, 0, hem_z + 0.025), trim_low if not santa else fur_low, col, sides=12, smooth=True))
    if fur_coat:
        # pink fur jacket: soft bumpy body, big fluffy collar, cuffs and hem
        body = dt.blob("v_coatup", (0.215, 0.2, 0.2), (0, 0, 0.64), up, col, subdiv=3, seed=7, jitter=0.03)
        parts.append(body)
        for i in range(10):
            a = i / 10 * math.tau
            parts.append(dt.blob(f"v_fluffhem{i}", (0.065, 0.065, 0.05), (math.cos(a) * 0.2, math.sin(a) * 0.19, hem_z + 0.02), m("rig_pelvis_coatfur", dt.mix_hex(coat, "#FFFFFF", 0.35), rough=1.0), col, subdiv=1, seed=i, jitter=0.2))
        parts.append(dt.blob("v_furcollar", (0.2, 0.19, 0.07), (0, 0, 0.8), m("rig_body_coatfur", dt.mix_hex(coat, "#FFFFFF", 0.35), rough=1.0), col, subdiv=2, seed=3, jitter=0.12))
        for i, (sx, z) in enumerate(((0.0, 0.56), (0.0, 0.67))):
            parts.append(dt.blob(f"v_button{i}", (0.022, 0.012, 0.022), (sx, -0.205, z), m("rig_body_button", "#FFFFFF", rough=0.3), col, subdiv=1))
    elif robe:
        parts.append(dt.cylinder("v_coatup", 0.205, 0.82 - WAIST, (0, 0, WAIST + (0.82 - WAIST) / 2), m("rig_body_surplice", "#F7F4EE", rough=0.9), col, sides=12, radius_top=top_r, smooth=True))
        # pleated ruff collar and a burgundy bow
        for i in range(12):
            a = i / 12 * math.tau
            parts.append(dt.blob(f"v_ruff{i}", (0.05, 0.05, 0.035), (math.cos(a) * 0.15, math.sin(a) * 0.15, 0.82), m("rig_body_ruff", "#FFFFFF", rough=1.0), col, subdiv=1))
        bow = m("rig_body_bow", coat, rough=0.6)
        for sx in (-1, 1):
            parts.append(dt.blob(f"v_bow{sx}", (0.045, 0.02, 0.03), (sx * 0.04, -0.19, 0.77), bow, col, subdiv=1))
        parts.append(dt.blob("v_bowknot", (0.02, 0.02, 0.02), (0, -0.2, 0.77), bow, col, subdiv=1))
    else:
        r_at = lambda z: 0.26 * girth + (top_r - 0.26 * girth) * (z - (0.26 if v.get("long_coat") else 0.32)) / (0.82 - (0.26 if v.get("long_coat") else 0.32))
        parts.append(dt.cylinder("v_coatup", r_at(WAIST), 0.82 - WAIST, (0, 0, WAIST + (0.82 - WAIST) / 2), up, col, sides=12, radius_top=top_r, smooth=True))
    if santa:
        parts.append(dt.cylinder("v_belt", 0.245 * girth, 0.07, (0, 0, 0.5), m("rig_pelvis_belt", "#1E1A1C"), col, sides=12, smooth=True))
        parts.append(dt.box("v_buckle", (0.12, 0.03, 0.08), (0, -0.29, 0.5), m("rig_pelvis_buckle", "#E2B45A", rough=0.3, metallic=0.7), col, bev=0.0))
        parts.append(dt.box("v_furline", (0.06, 0.03, 0.26), (0, -0.25, 0.64), fur, col, rot=(-12, 0, 0), bev=0.0))
        parts.append(dt.box("v_furline_low", (0.06, 0.03, 0.2), (0, -0.29, 0.38), fur_low, col, rot=(-12, 0, 0), bev=0.0))
    elif not fur_coat and not robe:
        parts.append(dt.box("v_placket", (0.035, 0.02, 0.27), (0, -0.2, 0.64), trim_up, col, rot=(-10, 0, 0), bev=0.0))
        parts.append(dt.box("v_placket_low", (0.035, 0.02, 0.16), (0, -0.235, 0.42), trim_low, col, rot=(-10, 0, 0), bev=0.0))
        for i, z in enumerate((0.47, 0.58, 0.69)):
            # buttons on the lower coat follow its tuck so they stay sewn on
            tuck = COAT_TUCK * (z - hem_z) / (WAIST + 0.02 - hem_z) if z < WAIST else 0.0
            parts.append(dt.blob(f"v_button{i}", (0.02, 0.012, 0.02), (0.035, -0.236 + (z - 0.47) * 0.17 + tuck, z),
                                 m("rig_pelvis_button" if z < WAIST else "rig_body_button", "#BA9459", rough=0.5, metallic=0.4), col, subdiv=1))
        for i, sx in enumerate((-0.13, 0.13)):
            parts.append(dt.box(f"v_pocket{i}", (0.09, 0.02, 0.07), (sx, -0.235, 0.43), trim_low, col, rot=(-12, 0, sx * -60), bev=0.0))
    if not fur_coat and not robe:
        # collar top 5 mm above the coat's top cap (0.82): the coat cap is buried inside instead of z-fighting it
        parts.append(dt.cylinder("v_collar", 0.19, 0.065, (0, 0, 0.7925), fur, col, sides=12, smooth=True))
    if v.get("shawl"):
        # shawl top at 0.815, inside the coat and below the collar top (was 0.82: three caps on one plane)
        parts.append(dt.cylinder("v_shawl", 0.24, 0.155, (0, 0, 0.7375), scarf_m, col, sides=12, radius_top=0.16, smooth=True))
    elif not santa and not fur_coat and not robe:
        parts.append(dt.cylinder("v_scarf", 0.175, 0.075, (0, 0, 0.835), scarf_m, col, sides=12, smooth=True))
        parts.append(dt.box("v_scarf_t1", (0.075, 0.035, 0.24), (0.075, -0.18, 0.68), scarf_m, col, rot=(10, 0, -8), bev=0.012, seg=1))
        parts.append(dt.box("v_scarf_t2", (0.07, 0.035, 0.18), (0.125, -0.165, 0.71), scarf_m, col, rot=(14, 0, 12), bev=0.012, seg=1))
    # ---- arms: upper arm (pivot shoulder) and forearm with cuff + mitten (pivot elbow)
    for side, sx in (("l", 1), ("r", -1)):
        ax = sx * 0.235 * (1.06 if santa else 1)
        sleeve_u = m(f"rig_arm{side}_sleeve", coat, rough=0.9)
        sleeve_f = m(f"rig_forearm{side}_sleeve", coat, rough=0.9)
        mit = m(f"rig_forearm{side}_mitten", "#F5F3E8" if santa else v["scarf"])
        parts.append(dt.blob(f"v_shoulder{side}", (0.07, 0.07, 0.07), (ax - sx * 0.01, 0, SHOULDER - 0.01), sleeve_u, col, subdiv=2))
        parts.append(dt.cylinder(f"v_arm{side}", 0.058, SHOULDER - ELBOW + 0.03, (ax, 0, (SHOULDER + ELBOW) / 2), sleeve_u, col, sides=10, radius_top=0.064, smooth=True))
        parts.append(dt.blob(f"v_elbow{side}", (0.058, 0.058, 0.05), (ax, 0, ELBOW), sleeve_f, col, subdiv=2))
        parts.append(dt.cylinder(f"v_fore{side}", 0.054, ELBOW - 0.43, (ax + sx * 0.01, 0, (ELBOW + 0.43) / 2), sleeve_f, col, sides=10, radius_top=0.057, smooth=True))
        cuff_m = m(f"rig_forearm{side}_cuff", dt.mix_hex(coat, "#FFFFFF", 0.35) if fur_coat else "#F5F3E8", rough=1.0)
        if fur_coat:
            parts.append(dt.blob(f"v_armcuff{side}", (0.075, 0.075, 0.04), (ax + sx * 0.012, 0, 0.44), cuff_m, col, subdiv=2, seed=5, jitter=0.15))
        else:
            parts.append(dt.cylinder(f"v_armcuff{side}", 0.066, 0.045, (ax + sx * 0.012, 0, 0.44), cuff_m, col, sides=8, smooth=True))
        if robe:
            # bare hands holding the hymn book (left hand carries the book)
            mit = m(f"rig_forearm{side}_hand", SKIN[v["skin"]], rough=0.8)
            if side == "l":
                parts.append(dt.box("v_hymnbook", (0.1, 0.035, 0.13), (ax - 0.02, -0.06, 0.39), m("rig_forearml_book", "#5A1E26", rough=0.6), col, bev=0.008))
                parts.append(dt.box("v_hymnpages", (0.09, 0.03, 0.115), (ax - 0.02, -0.075, 0.39), m("rig_forearml_pages", "#F3EEDC", rough=0.9), col, bev=0.0))
        parts.append(dt.blob(f"v_mitten{side}", (0.058, 0.052, 0.068), (ax + sx * 0.015, 0, 0.38), mit, col, subdiv=2))
        parts.append(dt.blob(f"v_thumb{side}", (0.021, 0.021, 0.03), (ax - sx * 0.005, -0.045, 0.4), mit, col, subdiv=1))
    if v.get("shovel"):
        wood = m("rig_forearmr_handle", "#8A6A50", rough=0.8)
        blade = m("rig_forearmr_blade", "#4F6E8E", rough=0.5, metallic=0.3)
        hx = -0.25
        a = (hx, -0.02, 0.39)
        b = (hx + 0.06, -0.42, 0.06)
        from village import _tapered
        parts.append(_tapered("v_shovel_handle", 0.016, 0.016, a, b, wood, col, sides=6))
        # grip bottom 2 mm above the cuff's bottom cap (0.4175)
        parts.append(dt.box("v_shovel_grip", (0.09, 0.025, 0.025), (hx, -0.01, 0.432), wood, col, bev=0.0))
        parts.append(dt.box("v_shovel_blade", (0.2, 0.17, 0.025), (hx + 0.06, -0.5, 0.04), blade, col, rot=(-15, 0, 0), bev=0.0))
        parts.append(dt.box("v_shovel_snow", (0.16, 0.12, 0.03), (hx + 0.06, -0.5, 0.065), m("rig_forearmr_snow", "#DCE7F1", rough=1.0), col, rot=(-15, 0, 0), bev=0.0, smooth=True))
    # ---- head (pivot neck): chibi-sized
    skin_m = m("rig_head_skin", SKIN[v["skin"]], rough=0.8)
    hstyle, hcol = v["hair"]
    hair_m = m("rig_head_hair", HAIR[hcol], rough=0.85)
    long_m = m("rig_hair_hair", HAIR[hcol], rough=0.85)  # secondary bone: swings and trails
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
            # glass: same front face as before (y -0.186), back 2 mm in front of the frame's back (-0.172)
            parts.append(dt.cylinder(f"v_lensin{i}", 0.03, 0.012, (sx, -0.180, hc + 0.02), m("rig_head_lensglass", "#CFE2EE", rough=0.2), col, sides=8, rot=(90, 0, 0)))
        parts.append(dt.box("v_bridge", (0.05, 0.01, 0.01), (0, -0.18, hc + 0.03), g, col, bev=0.0))
    if v.get("beard") or santa:
        beard = m("rig_head_beard", "#F2EEE6", rough=1.0)
        parts.append(dt.blob("v_beard", (0.17 if santa else 0.13, 0.1, 0.17 if santa else 0.1), (0, -0.12, hc - (0.14 if santa else 0.09)), beard, col, subdiv=2, seed=3, jitter=0.06))
        parts.append(dt.blob("v_moustache", (0.09, 0.04, 0.03), (0, -0.175, hc - 0.04), beard, col, subdiv=1))
    # ---- hair styles: cap and fringe ride the head; long parts hang from the crown on the hair bone
    if hstyle in ("long", "straight", "braids", "ponytail", "bun", "short"):
        parts.append(dt.blob("v_haircap", (0.2, 0.195, 0.14), (0, 0.02, hc + 0.07), hair_m, col, subdiv=2))
        if hstyle == "straight":
            parts.append(dt.box("v_bangs", (0.3, 0.07, 0.07), (0, -0.14, hc + 0.1), hair_m, col, bev=0.03, seg=2, smooth=True))
        else:
            parts.append(dt.blob("v_fringe", (0.16, 0.06, 0.05), (0, -0.13, hc + 0.1), hair_m, col, subdiv=1))
    if hstyle == "long":
        parts.append(dt.blob("v_hairback", (0.19, 0.1, 0.33), (0, 0.11, hc - 0.16), long_m, col, subdiv=2, seed=11, jitter=0.04))
        for i, sx in enumerate((-0.165, 0.165)):
            parts.append(dt.blob(f"v_lock{i}", (0.06, 0.07, 0.24), (sx, 0.0, hc - 0.12), long_m, col, subdiv=2))
    elif hstyle == "straight":
        # long straight hair to the waist, side curtains framing the face
        parts.append(dt.blob("v_hairback", (0.2, 0.085, 0.44), (0, 0.1, hc - 0.25), long_m, col, subdiv=3, seed=12, jitter=0.01))
        parts.append(dt.box("v_hairends", (0.3, 0.06, 0.05), (0, 0.11, hc - 0.66), long_m, col, bev=0.02, seg=2, smooth=True))
        for i, sx in enumerate((-0.168, 0.168)):
            parts.append(dt.blob(f"v_curtain{i}", (0.05, 0.06, 0.34), (sx, -0.035, hc - 0.2), long_m, col, subdiv=2))
    elif hstyle == "braids":
        ribbon = m("rig_hair_ribbon", "#A54B46")
        for i, sx in enumerate((-0.16, 0.16)):
            for k in range(5):
                parts.append(dt.blob(f"v_braid{i}_{k}", (0.05, 0.05, 0.055), (sx * (1.12 - k * 0.04), 0.06 - k * 0.035, hc - 0.08 - k * 0.085), long_m, col, subdiv=1))
            parts.append(dt.blob(f"v_ribbon{i}", (0.045, 0.02, 0.03), (sx * 0.95, -0.1, hc - 0.48), ribbon, col, subdiv=1))
            parts.append(dt.blob(f"v_tip{i}", (0.035, 0.035, 0.05), (sx * 0.93, -0.1, hc - 0.53), long_m, col, subdiv=1))
    elif hstyle == "ponytail":
        parts.append(dt.blob("v_tie", (0.04, 0.04, 0.04), (0, 0.18, hc + 0.06), m("rig_head_ribbon", "#E2A447"), col, subdiv=1))
        parts.append(dt.blob("v_tail", (0.07, 0.08, 0.22), (0, 0.24, hc - 0.1), long_m, col, subdiv=2, seed=5, jitter=0.05))
    elif hstyle == "bun":
        parts.append(dt.blob("v_bun", (0.08, 0.08, 0.08), (0, 0.1, hc + 0.18), hair_m, col, subdiv=1))
    # ---- hats
    kind, hatc = v["hat"]
    top = hc + 0.22
    if santa:
        red = m("rig_head_santahat", "#B8423A")
        parts.append(dt.cylinder("v_hat", 0.2, 0.34, (0, 0.04, hc + 0.27), red, col, sides=10, radius_top=0.03, rot=(14, 0, 0)))
        parts.append(dt.cylinder("v_hatfur", 0.21, 0.07, (0, 0, hc + 0.12), m("rig_head_fur", "#F5F3E8", rough=1.0), col, sides=12, smooth=True))
        parts.append(dt.blob("v_pom", (0.06, 0.06, 0.06), (0, 0.0, hc + 0.45), m("rig_head_fur", "#F5F3E8", rough=1.0), col, subdiv=1))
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
        hm = m("rig_head_hat", hatc, rough=1.0)
        wool = v.get("fur_coat", False)
        for i, sx in enumerate((-0.19, 0.19)):
            if wool:
                parts.append(dt.blob(f"v_muff{i}", (0.055, 0.08, 0.08), (sx * 1.02, 0.01, hc), hm, col, subdiv=2, seed=i + 4, jitter=0.12))
            else:
                parts.append(dt.blob(f"v_muff{i}", (0.04, 0.065, 0.065), (sx, 0.01, hc), hm, col, subdiv=1))
        # headband: an arc over the hair (a flat disc used to cut through the hair cap)
        from mathutils import Vector
        from village import _tapered
        r_band = 0.232
        arc = [Vector((math.cos(math.radians(d)) * r_band * 0.86, 0.015, hc + 0.02 + math.sin(math.radians(d)) * r_band)) for d in range(0, 181, 20)]
        for k in range(len(arc) - 1):
            parts.append(_tapered(f"v_muffband{k}", 0.022 if wool else 0.017, 0.022 if wool else 0.017, arc[k], arc[k + 1], hm, col, sides=6))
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
        return parts, [], [((0.6, -0.9, 1.0), 6, 0.2)], {"footprint": [1, 1], "tri_budget": [150, 3800], "ground_radius": 0.8, "height": round(top, 3)}

    return fn


def santa(col):
    v = dict(coat="#B8423A", scarf="#F5F3E8", hat=("santa", None), hair=("none", "white"), trousers="#B8423A", skin="light")
    parts, top = build_person(col, v, "santa", santa=True)
    return parts, [], [((0.6, -0.9, 1.0), 6, 0.2)], {"footprint": [1, 1], "tri_budget": [150, 2400], "ground_radius": 0.8, "height": round(top, 3)}


FAMILIES = {"villager": {k: (f"Villager {k.upper()}", villager(k)) for k in VARIANTS}, "santa": {"a": ("Santa", santa)}}
