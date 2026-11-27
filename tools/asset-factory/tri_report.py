"""Per-object triangle report for a saved asset .blend:
blender -b <file.blend> --python tools/asset-factory/tri_report.py
"""
import bpy

dg = bpy.context.evaluated_depsgraph_get()
rows = []
for o in bpy.data.objects:
    if o.type != "MESH" or o.name.startswith("Preview"):
        continue
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    rows.append((len(me.loop_triangles), o.name))
    ev.to_mesh_clear()
rows.sort(reverse=True)
groups: dict[str, int] = {}
for n, name in rows:
    key = name.split("_")[1] if "_" in name else name
    key = "".join(c for c in key if not c.isdigit())
    groups[key] = groups.get(key, 0) + n
print("TRI_TOTAL", sum(n for n, _ in rows))
print("TRI_GROUPS", sorted(groups.items(), key=lambda kv: -kv[1])[:14])
print("TRI_TOP", rows[:14])
