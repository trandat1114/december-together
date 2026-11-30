"""Asset factory CLI.

blender -b --factory-startup --python tools/asset-factory/build.py -- --family cottage --variant a [--no-export] [--views iso,back]
Writes: assets/source/<family>/<id>.blend, assets/runtime/<id>.glb, assets/previews/<family>/<id>_<view>.png, <id>.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

import bpy  # noqa: E402

import dt_common as dt  # noqa: E402


def families():
    import cottage_golden
    import cottages
    fams = {"cottage": {**cottages.VARIANTS, **cottage_golden.VARIANTS}}
    import importlib
    for mod in ("props", "props2", "villagers", "village", "santa_kit", "farm", "playground", "transit", "worldv3", "flora"):
        try:
            fams.update(importlib.import_module(mod).FAMILIES)
        except ModuleNotFoundError as e:
            if e.name != mod:
                raise
    return fams


def build_one(family: str, variant: str, views: list[str], export: bool, ortho: float, target_z: float) -> dict:
    fams = families()
    title, fn = fams[family][variant]
    asset_id = f"{family}_{variant}"
    dt.reset_scene()
    col = dt.collection(asset_id)
    parts, sockets, lights, meta = fn(col)
    root = dt.empty(asset_id, (0, 0, 0), col)
    dt.parent_all(root, parts + sockets)
    asset_objs = [root] + parts + sockets
    meshes = [o for o in parts if o.type == "MESH"]
    tris = dt.triangle_count(meshes)
    lo, hi = dt.world_bounds(meshes)

    src_dir = os.path.join(ROOT, "assets", "source", family)
    prev_dir = os.path.join(ROOT, "assets", "previews", family)
    run_dir = os.path.join(ROOT, "assets", "runtime")
    for d in (src_dir, prev_dir, run_dir):
        os.makedirs(d, exist_ok=True)

    glb_path = os.path.join(run_dir, f"{asset_id}.glb")
    if export:
        dt.export_glb(glb_path, asset_objs)

    dt.preview_rig(ortho_scale=ortho, target=(0, 0, target_z), lights=lights,
                   ground_radius=meta.get("ground_radius", 3.4))
    for v in views:
        if v == "close":
            cam = bpy.context.scene.camera
            cam.data.ortho_scale = ortho * 0.5
            cam.location = (cam.location.x, cam.location.y, cam.location.z - 0.55)
        if v == "wire":
            cam = bpy.context.scene.camera
            cam.data.ortho_scale = ortho
            wire = dt.material("review_wire", "#F4E9D6", emission_hex="#F4E9D6", emission_strength=1.5)
            for o in meshes:
                wm = o.modifiers.new("ReviewWire", "WIREFRAME")
                wm.thickness = 0.008
                wm.use_replace = True
                wm.material_offset = len(o.data.materials)
                o.data.materials.append(wire)
        if v == "back":
            cam = bpy.context.scene.camera
            import math
            el = math.radians(dt.ISO_ELEV)
            yw = math.radians(225)
            d = 30.0
            cam.location = (d * math.cos(el) * math.sin(yw), -d * math.cos(el) * math.cos(yw), target_z + d * math.sin(el))
            cam.rotation_euler = (math.radians(90 - dt.ISO_ELEV), 0, yw)
        dt.render(os.path.join(prev_dir, f"{asset_id}_{v}.png"))
        if v == "close":
            cam = bpy.context.scene.camera
            cam.data.ortho_scale = ortho
            cam.location = (cam.location.x, cam.location.y, cam.location.z + 0.55)
    # remove review-only wireframe modifiers before saving the source file
    for o in meshes:
        wm = o.modifiers.get("ReviewWire")
        if wm:
            o.modifiers.remove(wm)
            o.data.materials.pop(index=len(o.data.materials) - 1)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(src_dir, f"{asset_id}.blend"), compress=True)
    info = {
        "id": asset_id,
        "title": title,
        "family": family,
        "triangles": tris,
        "bounds_blender_zup": {"min": [round(c, 3) for c in lo], "max": [round(c, 3) for c in hi]},
        "size": [round(hi.x - lo.x, 3), round(hi.y - lo.y, 3), round(hi.z - lo.z, 3)],
        "sockets": [s.name for s in sockets],
        "materials": sorted({ms.material.name for o in meshes for ms in o.material_slots if ms.material}),
        "blender": bpy.app.version_string,
        **meta,
    }
    if export and os.path.exists(glb_path):
        with open(glb_path, "rb") as f:
            data = f.read()
        info["glb_bytes"] = len(data)
        info["glb_sha256"] = hashlib.sha256(data).hexdigest()
    with open(os.path.join(prev_dir, f"{asset_id}.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=2)
    print("ASSET_INFO " + json.dumps(info))
    return info


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--family", default="cottage")
    ap.add_argument("--variant", default="all")
    ap.add_argument("--views", default="iso,back")
    ap.add_argument("--no-export", action="store_true")
    ap.add_argument("--ortho", type=float, default=7.0)
    ap.add_argument("--target-z", type=float, default=1.4)
    a = ap.parse_args(argv)
    fams = families()
    variants = list(fams[a.family].keys()) if a.variant == "all" else a.variant.split(",")
    for v in variants:
        build_one(a.family, v, a.views.split(","), not a.no_export, a.ortho, a.target_z)


if __name__ == "__main__":
    main()
