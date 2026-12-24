"""Turn the Tripo projectile meshes (assets/projectiles/<item>/tripo.glb, tools/projgen.ts) into the game's set:
public/models/projectiles/projectiles.glb (per item a mesh `<item>` and a lighter `<item>_lod1`, nose along +z),
projectiles_mask.webp (r = paint: the weapon's colour, g = glow) and data/projectiles.json (size, tris, points).

blender -b --python tools/blender/proj_build.py -- [--preview <dir>]
- orient (Tripo: front +X; game: +z forward) and fit per axis to the greybox's bounds (tools/blender/proj_greybox.py)
  so its named points (tip, nozzle, light) land on the mesh; origin = the centre
- join the pieces, weld, decimate to TRIS (LOD1 at LOD1 of that), sharp edges by angle
- fresh UVs (smart project, padded islands) and the Tripo texture baked onto them (Cycles, selected to active),
  split into albedo (the red paint zone as a grey shade, magenta glow as white) and the mask; one atlas of 2 x 2
  cells
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402
import proj_greybox as pg  # noqa: E402

ROOT = gb.ROOT
SRC = os.path.join(ROOT, "assets", "projectiles")
OUT = os.path.join(ROOT, "public", "models", "projectiles")
CELL = 512
TRIS = {"grenade": 900, "rocket": 1100, "missile": 1300, "casing": 260}
LOD1 = 0.4


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def split_texture(px):
    """(h, w, 3) linear pixels -> albedo (paint as a grey shade, glow as near white) and mask (r paint, g glow); the
    same split as the roof weapons (tools/blender/weapon_build.py)."""
    mx = px.max(2)
    mn = px.min(2)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    r, g, b = px[:, :, 0], px[:, :, 1], px[:, :, 2]
    d = np.maximum(mx - mn, 1e-4)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    redh = np.maximum(1 - smooth(14, 26, hue), smooth(335, 347, hue))
    paint = smooth(0.35, 0.55, sat) * smooth(0.06, 0.16, mx) * redh
    magh = smooth(270, 285, hue) * (1 - smooth(325, 337, hue))
    glow = smooth(0.12, 0.3, sat) * smooth(0.3, 0.5, mx) * magh
    ref = np.percentile(mx[paint > 0.6], 85) if (paint > 0.6).sum() > 50 else 0.8
    shade = np.clip(mx / max(ref, 0.2), 0, 1.6) * 0.5
    alb = px * (1 - paint[:, :, None]) + shade[:, :, None] * paint[:, :, None]
    core = np.clip(0.55 + 0.45 * mn / np.maximum(mx, 1e-3), 0, 1)
    alb = alb * (1 - glow[:, :, None]) + core[:, :, None] * glow[:, :, None]
    return alb, np.stack([paint, glow, np.zeros_like(paint)], 2)


def image(name, arr):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    im.pixels[:] = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2).ravel()
    return im


def pixels(im):
    w, h = im.size
    return np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]


def emit_material(name, im):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    tx = nt.nodes.new("ShaderNodeTexImage")
    tx.image = im
    em = nt.nodes.new("ShaderNodeEmission")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(tx.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return m


def target_material(name, im):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    tx = m.node_tree.nodes.new("ShaderNodeTexImage")
    tx.image = im
    m.node_tree.nodes.active = tx
    return m


def select(objs, active):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def import_tripo(item):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, item, "tripo.glb"))
    new = set(bpy.context.scene.objects) - before
    meshes = [o for o in new if o.type == "MESH"]
    select(meshes, meshes[0])
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [x for x in new if x.type != "MESH"]:
        bpy.data.objects.remove(e)
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, "Z"))
    return o


def fit(o, mn, mx):
    vs = np.array([v.co for v in o.data.vertices])
    a, b = Vector(vs.min(0)), Vector(vs.max(0))
    s = Vector(((mx - mn)[i] / max((b - a)[i], 1e-6) for i in range(3)))
    o.data.transform(Matrix.Translation(-(a + b) / 2))
    o.data.transform(Matrix.Diagonal((*s, 1)))
    o.data.transform(Matrix.Translation((mn + mx) / 2))


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def low_copy(hi, name, target, size):
    lo = hi.copy()
    lo.data = hi.data.copy()
    lo.name = lo.data.name = name
    bpy.context.collection.objects.link(lo)
    select([lo], lo)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=size * 0.002)
    bpy.ops.object.mode_set(mode="OBJECT")
    t0 = tris(lo)
    if t0 > target:
        d = lo.modifiers.new("dec", "DECIMATE")
        d.ratio = max(0.01, target / t0)
        d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    while lo.data.uv_layers:
        lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.uv_layers.new(name="UVMap")
    lo.data.materials.clear()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.02, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")
    return lo


def bake(hi, lo, hi_mat, res, size):
    """The hi mesh's emission (its texture) onto lo's UVs -> (res, res, 3)."""
    im = bpy.data.images.new(f"bake_{lo.name}", res, res, alpha=False, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    hi.data.materials.clear()
    hi.data.materials.append(hi_mat)
    lo.data.materials.clear()
    lo.data.materials.append(target_material(f"t_{lo.name}", im))
    select([hi, lo], lo)
    bpy.ops.object.bake(type="EMIT", use_selected_to_active=True, cage_extrusion=size * 0.03,
                        max_ray_distance=size * 0.1, margin=6, margin_type="EXTEND")
    return pixels(im)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    atlas = np.zeros((2 * CELL, 2 * CELL, 3), np.float32) + 0.5
    mask = np.zeros((2 * CELL, 2 * CELL, 3), np.float32)
    meta = {}
    keep = []
    grey = {}
    for item in pg.ITEMS:
        k = pg.build(item)
        grey[item] = (*gb.bounds(k.objs), dict(k.points))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    for i, item in enumerate(pg.ITEMS):
        mn, mx, points = grey[item]
        size = max(mx - mn)
        hi = import_tripo(item)
        fit(hi, mn, mx)
        tex = next(n for n in hi.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE").image
        tex.colorspace_settings.name = "Non-Color"
        alb, msk = split_texture(pixels(tex))
        hi_alb = emit_material(f"{item}_alb", image(f"{item}_alb", alb))
        hi_msk = emit_material(f"{item}_msk", image(f"{item}_msk", msk))
        lo = low_copy(hi, item, TRIS[item], size)
        a = bake(hi, lo, hi_alb, CELL, size)
        m = bake(hi, lo, hi_msk, CELL, size)
        cx, cy = i % 2, i // 2
        atlas[cy * CELL : (cy + 1) * CELL, cx * CELL : (cx + 1) * CELL] = a
        mask[cy * CELL : (cy + 1) * CELL, cx * CELL : (cx + 1) * CELL] = m
        lod = low_copy(lo, f"{item}_lod1", int(TRIS[item] * LOD1), size)
        # LOD1 gets its own half-size cell, baked from LOD0's baked texture
        a1 = bake(lo, lod, emit_material(f"{item}_a1", image(f"{item}_a1", a)), CELL // 2, size)
        m1 = bake(lo, lod, emit_material(f"{item}_m1", image(f"{item}_m1", m)), CELL // 2, size)
        meta[item] = {"lo": lo, "lod": lod, "cell": (cx, cy), "a1": a1, "m1": m1}
        bpy.data.objects.remove(hi)
        pts = {n: list(v) for n, v in points.items()}
        meta[item]["json"] = {
            "size": [round(v, 3) for v in (mx.x - mn.x, mx.z - mn.z, mx.y - mn.y)],
            "tris": tris(lo),
            "lod1": tris(lod),
            "points": pts,
        }
        keep += [lo, lod]
        print(f"PROJ {item} tris {tris(lo)} lod1 {tris(lod)} size {meta[item]['json']['size']}")
    # the atlas: 2 x 2 cells for LOD0 over a strip of 4 half-size cells for LOD1
    H = 2 * CELL + CELL // 2
    full = np.zeros((H, 2 * CELL, 3), np.float32) + 0.5
    fmask = np.zeros((H, 2 * CELL, 3), np.float32)
    # numpy rows run bottom-up like Blender pixels: LOD0 cells on top (rows CELL/2..), LOD1 strip at the bottom
    full[CELL // 2 :] = atlas
    fmask[CELL // 2 :] = mask
    for i, item in enumerate(pg.ITEMS):
        d = meta[item]
        cx, cy = d["cell"]
        u0, v0 = cx * CELL / (2 * CELL), (CELL // 2 + cy * CELL) / H
        for l in d["lo"].data.uv_layers.active.data:
            l.uv = (u0 + l.uv[0] * 0.5, v0 + l.uv[1] * CELL / H)
        full[0 : CELL // 2, i * CELL // 2 : (i + 1) * CELL // 2] = d["a1"]
        fmask[0 : CELL // 2, i * CELL // 2 : (i + 1) * CELL // 2] = d["m1"]
        u0 = i * (CELL // 2) / (2 * CELL)
        for l in d["lod"].data.uv_layers.active.data:
            l.uv = (u0 + l.uv[0] * 0.25, l.uv[1] * (CELL // 2) / H)
    os.makedirs(OUT, exist_ok=True)
    alb_img = bpy.data.images.new("projectiles", 2 * CELL, H, alpha=False)
    alb_img.pixels[:] = np.concatenate([full, np.ones((H, 2 * CELL, 1), np.float32)], 2).ravel()
    m_img = bpy.data.images.new("projectiles_mask", 2 * CELL, H, alpha=False)
    m_img.pixels[:] = np.concatenate([fmask, np.ones((H, 2 * CELL, 1), np.float32)], 2).ravel()
    m_img.filepath_raw = os.path.join(OUT, "projectiles_mask.webp")
    m_img.file_format = "WEBP"
    m_img.save(quality=92)
    mat = bpy.data.materials.new("projectiles")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    tx = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tx.image = alb_img
    mat.node_tree.links.new(tx.outputs["Color"], bsdf.inputs["Base Color"])
    for o in [x for x in bpy.context.scene.objects if x not in keep]:
        bpy.data.objects.remove(o)
    for o in keep:
        o.data.materials.clear()
        o.data.materials.append(mat)
    select(keep, keep[0])
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "projectiles.glb"),
        export_format="GLB",
        use_selection=True,
        export_image_format="WEBP",
        export_image_quality=90,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_texcoord_quantization=12,
        export_draco_normal_quantization=10,
    )
    with open(os.path.join(ROOT, "data", "projectiles.json"), "w") as f:
        about = ("Projectile models (docs/weapons.md \"Projectiles\"), written by tools/blender/proj_build.py: per item "
                 "its size (x, y, z m), triangles (LOD0, LOD1) and points (tip, nozzle, light) in its frame (x left, y "
                 "up, z forward = the nose, origin = the centre).")
        rows = ",\n".join(f'    "{k}": {json.dumps(v["json"])}' for k, v in meta.items())
        f.write('{\n  "_about": ' + json.dumps(about) + ',\n  "items": {\n' + rows + "\n  }\n}\n")
    if preview:
        render_preview(keep, preview)


def render_preview(objs, outdir):
    os.makedirs(outdir, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x = sc.render.resolution_y = 384
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    files = []
    for r in objs:
        for o in objs:
            o.hide_render = o is not r
        ext = max(r.dimensions)
        for j, d in enumerate([Vector((1.2, -1.0, 0.7)), Vector((1.6, 0, 0.1)), Vector((-1.2, 1.0, 0.6))]):
            cam.location = d * ext * 1.3
            cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
            f = os.path.join(outdir, f"{r.name}_{j}.png")
            sc.render.filepath = f
            bpy.ops.render.render(write_still=True)
            files.append(f)
    os.system(f"magick montage {' '.join(files)} -tile 6x -geometry +0+0 {os.path.join(outdir, 'all.jpg')}")


main()
