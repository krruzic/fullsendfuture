"""Turn a Tripo car body (assets/cars/<id>/<SRC>.glb) into the game model public/models/<OUT>/<id>.glb.

blender -b --python tools/blender/car_build.py -- [car_id ...] [--preview <dir>]
env: SRC=tripo|tripo_hd (source mesh, default: tripo_hd where it exists), OUT=cars, TRIS=11000, TEX=2048
- weld the glTF (it arrives split along every UV seam: decimating that tore the islands apart = the cracks and
  jagged edges), orient (Tripo: nose +X; game: nose -Y in Blender = +Z in three), fit per axis to the greybox body
  box (so the wheel wells sit on the physics wheels), origin = the physics centre of mass; cut Tripo's own
  suspension arms where the game draws its own (CUT)
- low mesh: close small holes, collapse-decimate to TRIS, hard edges at panel breaks (ANGLE) and face-area weighted
  normals so flat panels shade flat
- new UVs (angle-based islands, packed), the Tripo colour baked from the welded high mesh (Cycles, diffuse colour,
  16 px margin, then every empty texel filled coarse-to-fine so no mip shows a seam)
- split the bake into an albedo (the 3 paint zones turned to a grey shade, 2x = full bright, TEX px) and a zone mask
  (r, g, b = zone 1, 2, 3 weights, 1024 px), webp: <id>.glb carries the albedo, <id>_mask.webp the mask
- export with Draco; optional preview renders with placeholder wheels on the physics wheel positions
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import car_greybox as gb  # noqa: E402

ROOT = gb.ROOT
OUT = os.path.join(ROOT, "public", "models", os.environ.get("OUT", "cars"))
TRIS = {}
# Tripo's own suspension arms that miss the wheels, cut away (the game draws arms that follow the wheels, cars.json
# `arms`): game frame |x| > x, |z - zc| < dz, y < ytop
HOLES = {"apex": 48}
CUT = {"apex": [(0.2, 1.65, 0.3, -0.3), (0.3, -1.35, 0.2, -0.3)]}
TEX = int(os.environ.get("TEX", 2048))
MASK = 1024
ANGLE = float(os.environ.get("ANGLE", 32))
SRC = os.environ.get("SRC", "")


def source(cid):
    d = os.path.join(ROOT, "assets", "cars", cid)
    name = SRC or ("tripo_hd" if os.path.exists(os.path.join(d, "tripo_hd.glb")) else "tripo")
    return os.path.join(d, f"{name}.glb")


def greybox_box(cid):
    k = gb.build(cid)
    dg = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for o in k.objs:
        ev = o.evaluated_get(dg)
        for v in ev.to_mesh().vertices:
            w = o.matrix_world @ v.co
            mn = Vector(map(min, mn, w))
            mx = Vector(map(max, mx, w))
        ev.to_mesh_clear()
    return mn, mx, k.geo


def bbox(o):
    vs = np.array([o.matrix_world @ v.co for v in o.data.vertices])
    return Vector(vs.min(0)), Vector(vs.max(0))


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def split_texture(img):
    """albedo (paint zones -> grey shade / 2) and mask (zone weights) from the Tripo colour texture."""
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    mx = px.max(2)
    mn = px.min(2)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    r, g, b = px[:, :, 0], px[:, :, 1], px[:, :, 2]
    d = np.maximum(mx - mn, 1e-4)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    base = smooth(0.32, 0.55, sat) * smooth(0.06, 0.16, mx)

    def win(lo, hi, soft=10):
        if lo < 0:
            return np.maximum(win(lo + 360, 360, soft), win(0, hi, soft))
        return smooth(lo - soft, lo, hue) * (1 - smooth(hi, hi + soft, hue))

    zones = [base * win(-22, 18), base * win(80, 165), base * win(195, 290)]
    mask = np.stack(zones, 2)
    total = mask.sum(2, keepdims=True)
    mask = np.where(total > 1, mask / np.maximum(total, 1e-4), mask)
    shade = np.zeros((h, w), np.float32)
    for z in range(3):
        sel = zones[z] > 0.6
        ref = np.percentile(mx[sel], 85) if sel.sum() > 50 else 0.8
        shade += zones[z] * np.clip(mx / max(ref, 0.2), 0, 1.6)
    wsum = mask.sum(2)
    shade = np.where(wsum > 1e-3, shade / np.maximum(wsum, 1e-3), 0)
    grey = shade * 0.5
    alb = px * (1 - wsum[:, :, None]) + grey[:, :, None] * wsum[:, :, None]
    return alb, mask


def image_from(name, arr, size):
    h, w = arr.shape[:2]
    im = bpy.data.images.new(name, w, h, alpha=False)
    rgba = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2)
    im.pixels[:] = rgba.ravel()
    if w != size:
        im.scale(size, size)
    return im


def tris_of(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def select(*objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def import_hi(cid, mn, mx):
    """The Tripo mesh, welded (glTF splits every UV seam into loose islands), turned and fitted to the greybox box."""
    bpy.ops.import_scene.gltf(filepath=source(cid), merge_vertices=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    select(*meshes)
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, "Z"))
    a, b = bbox(o)
    s = Vector(((mx - mn)[i] / max((b - a)[i], 1e-6) for i in range(3)))
    o.data.transform(Matrix.Translation(-(a + b) / 2))
    o.data.transform(Matrix.Diagonal((*s, 1)))
    o.data.transform(Matrix.Translation((mn + mx) / 2))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    cut = [v for v in bm.verts if any(abs(v.co.x) > x and abs(-v.co.y - zc) < dz and v.co.z < yt
                                      for x, zc, dz, yt in CUT.get(cid, []))]
    bmesh.ops.delete(bm, geom=cut, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.name = "hi"
    return o


def make_lo(cid, hi, target):
    """Collapse-decimate a copy of the welded mesh to the budget, close small holes, hard edges at panel breaks
    (angle) and face-weighted normals so flat panels shade flat."""
    lo = hi.copy()
    lo.data = hi.data.copy()
    bpy.context.scene.collection.objects.link(lo)
    lo.name = lo.data.name = "body"
    select(lo)
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    edges = [e for e in bm.edges if e.is_boundary]
    bmesh.ops.holes_fill(bm, edges=edges, sides=HOLES.get(cid, 12))
    bm.to_mesh(lo.data)
    bm.free()
    dec = lo.modifiers.new("dec", "DECIMATE")
    dec.ratio = min(1, target / max(1, tris_of(lo)))
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(ANGLE))
    wn = lo.modifiers.new("wn", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.keep_sharp = True
    wn.weight = 50
    bpy.ops.object.modifier_apply(modifier="wn")
    return lo


def unwrap(lo):
    """Fresh UVs for the bake: angle-based islands, packed with a gutter."""
    me = lo.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    select(lo)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.6)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake(hi, lo, size):
    """The Tripo colour, from the welded high mesh onto the low mesh's new UVs (diffuse colour only, 16 px margin)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    img = bpy.data.images.new("bake", size, size, alpha=True, float_buffer=True)
    img.generated_color = (0, 0, 0, 0)
    m = bpy.data.materials.new("car")
    m.use_nodes = True
    lo.data.materials.clear()
    lo.data.materials.append(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.nodes.active = tex
    bk = sc.render.bake
    bk.use_selected_to_active = True
    bk.cage_extrusion = 0.03
    bk.max_ray_distance = 0.12
    bk.margin = 16
    bk.margin_type = "EXTEND"
    bk.use_pass_direct = bk.use_pass_indirect = False
    bk.use_pass_color = True
    select(hi, lo, active=lo)
    bpy.ops.object.bake(type="DIFFUSE")
    hi.hide_render = True
    return m, tex, img


def push_pull(rgb, valid):
    """Fill every texel outside the UV islands (and their bake margin) from the nearest islands, coarse to fine, so
    no mip level ever blends in an empty gutter (the white / dark seams)."""
    if valid.all() or not valid.any():
        return rgb
    w = valid.astype(np.float32)[:, :, None]
    if rgb.shape[0] <= 1:
        return rgb
    h2 = rgb.shape[0] // 2
    acc = (rgb * w).reshape(h2, 2, h2, 2, 3).sum((1, 3))
    cnt = w.reshape(h2, 2, h2, 2, 1).sum((1, 3))
    small = np.where(cnt > 0, acc / np.maximum(cnt, 1e-6), 0)
    small = push_pull(small, cnt[:, :, 0] > 0)
    up = small.repeat(2, 0).repeat(2, 1)
    return np.where(valid[:, :, None], rgb, up)


def build(cid, preview):
    mn, mx, geo = greybox_box(cid)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_hi(cid, mn, mx)
    tris0 = tris_of(hi)
    target = int(os.environ.get("TRIS", 0)) or TRIS.get(cid, 11000)
    print(f"CAR {cid} from {os.path.basename(source(cid))}")
    lo = make_lo(cid, hi, target)
    tris = tris_of(lo)
    unwrap(lo)
    m, tex, img = bake(hi, lo, TEX)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(TEX, TEX, 4)
    c = np.clip(px[:, :, :3], 0, 1)
    px[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    px[:, :, :3] = push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    px[:, :, 3] = 1
    img.pixels[:] = px.ravel()
    alb, mask = split_texture(img)
    bpy.data.objects.remove(hi)
    albedo = image_from(f"{cid}_albedo", alb, TEX)
    tex.image = albedo
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Metallic"].default_value = 0
    bsdf.inputs["Roughness"].default_value = 0.5
    mim = image_from(f"{cid}_mask", mask, MASK)
    mim.filepath_raw = os.path.join(OUT, f"{cid}_mask.webp")
    mim.file_format = "WEBP"
    os.makedirs(OUT, exist_ok=True)
    mim.save(quality=90)
    o = lo
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, f"{cid}.glb"),
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=88,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_texcoord_quantization=12,
        export_draco_normal_quantization=10,
        export_apply=True,
        use_selection=False,
    )
    print(f"CAR {cid} tris {tris0} -> {tris}, size {tuple(round(v, 2) for v in (mx - mn))}")
    if preview:
        render_preview(cid, o, geo, preview)
    import car_unbar  # (the bars the game mounts itself: src/view/specials.ts STOCK)

    if cid in car_unbar.BARS and OUT == car_unbar.CARS:
        car_unbar.strip(cid)
    import car_glass  # (its windows, marked in the mask)

    if cid in car_glass.WINDOWS and OUT == car_glass.CARS:
        car_glass.run([cid])
        import car_lamps  # (and its lamps: data/carlights.json)

        car_lamps.run([cid])


def render_preview(cid, body, geo, outdir):
    sc = bpy.context.scene
    for z, r in ((geo["zf"], geo["rf"]), (geo["zb"], geo["rr"])):
        for sx in (1, -1):
            bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=r * 0.8, location=gb.B(sx * geo["wx"], geo["yc"], z))
            c = bpy.context.active_object
            c.rotation_euler = (0, math.pi / 2, 0)
            c.data.materials.append(gb.mat("dark"))
    bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0, geo["ground"]))
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "TEXTURE"
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.render.image_settings.file_format = "PNG"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    files = []
    for i, (pos, ortho) in enumerate([((5.5, -6.5, 3.0), False), ((9, 0, 0.0), True), ((-5.5, 6.5, 2.5), False)]):
        cam.location = pos
        cam.rotation_euler = (Vector((0, 0, 0)) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "ORTHO" if ortho else "PERSP"
        cam.data.ortho_scale = 6.2
        f = os.path.join(outdir, f"{cid}_{i}.png")
        sc.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    os.system(f"magick montage {' '.join(files)} -tile 3x1 -geometry +0+0 {os.path.join(outdir, cid + '.png')}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = None
    if "--preview" in argv:
        i = argv.index("--preview")
        preview = argv[i + 1]
        os.makedirs(preview, exist_ok=True)
        del argv[i : i + 2]
    for cid in argv or list(gb.BUILDERS):
        build(cid, preview)


if __name__ == "__main__":
    main()
