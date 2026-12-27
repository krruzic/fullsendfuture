"""Turn the Tripo weapon / power-up meshes (assets/weapons/<item>/tripo.glb) into the game's model set:
public/models/weapons/weapons.glb (one node per item, animated parts as child meshes with their pivots, muzzle
empties), public/models/weapons/weapons_mask.webp and data/weapons.json (muzzles, parts, sizes).

blender -b --python tools/blender/weapon_build.py -- [--preview <dir>]
- orient (Tripo: front +X; game: front -Y in Blender = +Z in three) and fit per axis to the greybox's bounds
  (tools/blender/weapon_greybox.py), so the greybox's muzzles and pivots land on the mesh; origin = the bottom
  centre of the mount (it sits on the roof)
- split into the animated parts: every face goes to the part of the nearest greybox primitive
- decimate to TRIS triangles per item
- Tripo items: welded, base cut, crumbs dropped, decimated as one piece with hard panel edges and face-weighted
  normals, fresh packed UVs, the Tripo colour baked on at CELL px with a 16 px margin and filled gutters (REBAKE; the
  car_build.py treatment)
- one atlas for everything (4 x 4 cells of CELL px): the red paint zone becomes a grey shade (2x = full bright) and
  the magenta glow white; the mask (half size) has r = paint (car's zone 1 colour), g = glow (the weapon's colour,
  emissive), b = bare metal (sharper, stronger highlight)
"""
import json
import math
import os
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402

ROOT = gb.ROOT
SRC = os.path.join(ROOT, "assets", "weapons")
OUT = os.path.join(ROOT, "public", "models", "weapons")
CELL = 768
COLS, ROWS = 4, 4
TRIS = {"repair": 1200, "shield": 1400, "invis": 1400, "pea": 2400, "missile": 3000, "mine": 2800, "gatling": 2800,
        "landmine": 2000, "rocket": 3000}
# animated parts kept separate; every other greybox part folds into "base"
KEEP = {
    "pea": ["barrel"],
    "ram": ["ram"],  # front plate: built procedurally (PROCEDURAL)
    "gatling": ["spin"],
    "grenade": ["drum", "barrel"],
    "missile": ["missile_0", "missile_1", "missile_2"],
    "sonic": ["dish"],
    "mine": ["gate"],
    "plasma": [],
    "rocket": ["tube", "warhead"],
    "landmine": ["spikes"],
}
# built from the greybox (flat swatches; the ram's hazard stripes are drawn into its cell)
PROCEDURAL = {"ram"}
# Tripo meshes cleaned up like the cars (tools/blender/car_build.py): welded and joined before decimating, hard
# panel edges, fresh packed UVs and the Tripo colour baked onto them with padding (the others keep Tripo's UVs)
REBAKE = {"pea", "landmine", "rocket", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "shield", "invis", "repair"}
FOLD: dict[str, str] = {}
# roof weapons lose the greybox's base plate (pad and its glow ring): cut at CUT m and dropped so the turret ring's
# bottom is the origin; the game seats that ring on each car's roof with a cowl fitted to the body (src/view/weapons.ts)
CUT = 0.145
CUT_AT = {"missile": 0.19}
# cut a little higher than the drop where the pad's top left a skin over the turret ring (the origin and muzzles stay)
CUT_EXTRA = {"plasma": 0.025, "sonic": 0.02}
ROOF = {"pea", "gatling", "grenade", "missile", "sonic", "plasma", "rocket"}


def cut_base(o, cut):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, cut), plane_no=(0, 0, 1), clear_inner=True)
    bm.to_mesh(o.data)
    bm.free()


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def split_texture(img):
    w, h = img.size
    return split_rgb(np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3])


def split_rgb(px):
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
    # b = bare metal (unpainted, unsaturated and bright: chrome, steel): the game gives it a tighter, stronger highlight
    metal = (1 - paint) * (1 - glow) * (1 - smooth(0.1, 0.25, sat)) * smooth(0.25, 0.6, mx)
    mask = np.stack([paint, glow, metal], 2)
    return alb, mask


def resize(arr, size):
    h, w = arr.shape[:2]
    im = bpy.data.images.new("tmp", w, h, alpha=False)
    im.pixels[:] = np.concatenate([arr, np.ones((h, w, 1), np.float32)], 2).ravel()
    im.scale(size, size)
    out = np.array(im.pixels[:], dtype=np.float32).reshape(size, size, 4)[:, :, :3]
    bpy.data.images.remove(im)
    return out


def grey_info(item):
    k = gb.build(item)
    mn, mx = gb.bounds(k.objs)
    dg = bpy.context.evaluated_depsgraph_get()
    prims = []
    for o in k.objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.transform(o.matrix_world)
        part = FOLD.get(o["part"], o["part"])
        if item in KEEP and part not in KEEP[item]:
            part = "base"
        if item not in KEEP:
            part = "icon"
        prims.append((part, BVHTree.FromBMesh(bm)))
        ev.to_mesh_clear()
    return dict(mn=mn, mx=mx, prims=prims, pivots=k.pivots, points=k.points)


def import_tripo(item):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, item, "tripo.glb"))
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [x for x in bpy.context.scene.objects if x.type != "MESH"]:
        bpy.data.objects.remove(e)
    o.data.transform(Matrix.Rotation(-math.pi / 2, 4, "Z"))
    return o


def open_magazine(o):
    """Tripo filled the mine dropper's magazine in (its front view shows no depth): cut the block out between the side
    walls down to the back plate and line the hole with the plate's stripes and dark walls. Coordinates before the
    greybox's MINE_TILT: x, t up the plate, z out of it (rear = negative)."""
    X, T0, T1, Z0, Z1 = 0.345, -0.07, 0.385, -0.078, -0.33
    lean = Matrix.Rotation(math.radians(gb.MINE_TILT), 4, "X")
    o.data.transform(lean.inverted())
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for co, no in (((X, 0, 0), (1, 0, 0)), ((-X, 0, 0), (1, 0, 0)), ((0, 0, T0), (0, 0, 1)), ((0, -Z0, 0), (0, 1, 0))):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    inside = [f for f in bm.faces if (c := f.calc_center_median()) and abs(c.x) < X and c.z > T0 and c.y > -Z0]
    bmesh.ops.delete(bm, geom=inside, context="FACES")
    uv = bm.loops.layers.uv.active
    n = 10

    def panel(at, slot):
        """An n x n grid over (u, v) in 0..1."""
        vs = [[bm.verts.new(gb.B(*at(i / n, j / n))) for j in range(n + 1)] for i in range(n + 1)]
        for i in range(n):
            for j in range(n):
                f = bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
                f.material_index = slot
                for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                    l[uv].uv = (a / n, b / n)

    plate, dark = len(o.data.materials), len(o.data.materials) + 1
    panel(lambda u, v: (X - 2 * X * u, T0 + (T1 - T0) * v, Z0), plate)
    panel(lambda u, v: (X - 2 * X * u, T0, Z1 * 0.75 + (Z0 - Z1 * 0.75) * v), dark)
    panel(lambda u, v: (X, T0 + (T1 - 0.04 - T0) * v, Z1 + (Z0 - Z1) * u), dark)
    panel(lambda u, v: (-X, T0 + (T1 - 0.04 - T0) * v, Z0 + (Z1 - Z0) * u), dark)
    bm.to_mesh(o.data)
    bm.free()
    o.data.transform(lean)
    w, h = 512, 336
    yy, xx = np.mgrid[0:h, 0:w]
    band = np.floor(((X - 2 * X * xx / w) + T0 + (T1 - T0) * yy / h) / 0.13) % 2
    stripes = np.where(band[:, :, None] > 0, (0.75, 0.55, 0.05), (0.13, 0.13, 0.135))
    for name, px in (("stripes", stripes), ("dark", np.full((8, 8, 3), 0.17))):
        img = bpy.data.images.new(name, px.shape[1], px.shape[0])
        img.pixels[:] = np.concatenate([px, np.ones((*px.shape[:2], 1))], 2).astype(np.float32).ravel()
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = img
        bsdf = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        o.data.materials.append(m)


def fresh_hazard(px):
    """Hazard paint that reads from the chase camera: the worn yellow and black stripes pulled apart."""
    mx, mn = px.max(2), px.min(2)
    k = smooth(0.35, 0.6, (mx - mn) / np.maximum(mx, 1e-4)) * smooth(0.25, 0.45, mx) * (px[:, :, 0] > px[:, :, 2])
    yellow = np.array((1.0, 0.74, 0.06), np.float32) * np.clip(mx * 1.35, 0, 1)[:, :, None]
    return px * (1 - k[:, :, None]) + yellow * k[:, :, None]


def push_pull(rgb, valid):
    """Fill texels outside the baked islands from the nearest islands, coarse to fine (no gutter seams in mips)."""
    if valid.all() or not valid.any() or rgb.shape[0] <= 1:
        return rgb
    w = valid.astype(np.float32)[:, :, None]
    h2 = rgb.shape[0] // 2
    acc = (rgb * w).reshape(h2, 2, h2, 2, 3).sum((1, 3))
    cnt = w.reshape(h2, 2, h2, 2, 1).sum((1, 3))
    small = np.where(cnt > 0, acc / np.maximum(cnt, 1e-6), 0)
    small = push_pull(small, cnt[:, :, 0] > 0)
    return np.where(valid[:, :, None], rgb, small.repeat(2, 0).repeat(2, 1))


def select(*objs, active=None):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]


def drop_crumbs(o, keep=0.004):
    """Delete loose islands smaller than `keep` of the faces (Tripo crumbs, slivers left by the base cut)."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.faces.ensure_lookup_table()
    seen, kill, n = set(), [], len(bm.faces)
    for f in bm.faces:
        if f.index in seen:
            continue
        isl, stack = [], [f]
        seen.add(f.index)
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        if len(isl) < keep * n:
            kill += isl
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bm.to_mesh(o.data)
    bm.free()


def rebake(item, hi, size=CELL):
    """car_build's cleanup: weld the high mesh, decimate a copy as one piece (holes closed, hard edges at panel breaks,
    face-weighted normals), unwrap it fresh and bake the Tripo colour onto it (16 px margin, gutters filled).
    Returns the low mesh and its colour (h, w, 3, linear)."""
    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(hi.data)
    bm.free()
    if item in ROOF:
        cut_base(hi, CUT_AT.get(item, CUT) + CUT_EXTRA.get(item, 0))
    drop_crumbs(hi)
    lo = hi.copy()
    lo.data = hi.data.copy()
    bpy.context.scene.collection.objects.link(lo)
    select(lo)
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=12)
    bm.to_mesh(lo.data)
    bm.free()
    dec = lo.modifiers.new("dec", "DECIMATE")
    dec.ratio = min(1, TRIS.get(item, 2400) / max(1, tris_of([lo])))
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(32))
    wn = lo.modifiers.new("wn", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.keep_sharp = True
    wn.weight = 50
    bpy.ops.object.modifier_apply(modifier="wn")
    me = lo.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01, area_weight=0.6)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    img = bpy.data.images.new("bake", size, size, alpha=True, float_buffer=True)
    img.generated_color = (0, 0, 0, 0)
    m = bpy.data.materials.new("bake")
    m.use_nodes = True
    lo.data.materials.clear()
    lo.data.materials.append(m)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    m.node_tree.nodes.active = tex
    bk = sc.render.bake
    bk.use_selected_to_active = True
    bk.cage_extrusion = 0.02
    bk.max_ray_distance = 0.08
    bk.margin = 16
    bk.margin_type = "EXTEND"
    bk.use_pass_direct = bk.use_pass_indirect = False
    bk.use_pass_color = True
    select(hi, lo, active=lo)
    bpy.ops.object.bake(type="DIFFUSE")
    px = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
    rgb = push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    # the bake is linear; the atlas (and split_rgb's thresholds) are sRGB like Tripo's own texture
    rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(np.maximum(rgb, 0), 1 / 2.4) - 0.055)
    bpy.data.objects.remove(hi)
    lo.name = "tripo"
    return lo, rgb


def fit(o, mn, mx):
    vs = np.array([v.co for v in o.data.vertices])
    a, b = Vector(vs.min(0)), Vector(vs.max(0))
    s = Vector(((mx - mn)[i] / max((b - a)[i], 1e-6) for i in range(3)))
    o.data.transform(Matrix.Translation(-(a + b) / 2))
    o.data.transform(Matrix.Diagonal((*s, 1)))
    o.data.transform(Matrix.Translation((mn + mx) / 2))


def split_parts(o, prims):
    """Assign each face to the part of the nearest greybox primitive; separate into one object per part."""
    me = o.data
    names = sorted({p for p, _ in prims})
    if len(names) == 1:
        o.name = names[0]
        return [o]
    idx = []
    for f in me.polygons:
        c = f.center
        best, bd = names[0], 1e9
        for part, t in prims:
            hit = t.find_nearest(c)
            if hit[0] is not None and hit[3] < bd:
                best, bd = part, hit[3]
        idx.append(names.index(best))
    bm = bmesh.new()
    bm.from_mesh(me)
    out = []
    for k, name in enumerate(names):
        sel = [i for i, v in enumerate(idx) if v == k]
        if not sel:
            continue
        nb = bm.copy()
        nb.faces.ensure_lookup_table()
        keep = set(sel)
        bmesh.ops.delete(nb, geom=[f for f in nb.faces if f.index not in keep], context="FACES")
        nm = bpy.data.meshes.new(name)
        nb.to_mesh(nm)
        nb.free()
        for m in me.materials:
            nm.materials.append(m)
        ob = bpy.data.objects.new(name, nm)
        bpy.context.collection.objects.link(ob)
        out.append(ob)
    bm.free()
    bpy.data.objects.remove(o)
    return out


def tris_of(objs):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)


def decimate(objs, target):
    t0 = tris_of(objs)
    if t0 <= target:
        return
    for o in objs:
        bpy.context.view_layer.objects.active = o
        d = o.modifiers.new("dec", "DECIMATE")
        d.ratio = max(0.02, target / t0)
        d.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.ops.object.modifier_apply(modifier="dec")
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))


SWATCH = {"paint": ((0.5,) * 3, (1, 0, 0)), "glow": ((0.95,) * 3, (0, 1, 0)), "metal": ((0.42, 0.43, 0.46), (0, 0, 0.6)),
          "dark": ((0.08, 0.08, 0.09), (0, 0, 0)), "chrome": ((0.8, 0.82, 0.85), (0, 0, 1)),
          "white": ((0.9, 0.9, 0.9), (0, 0, 0))}


def hazard_stripes(w, h, period=46):
    """Yellow / black 45 degree stripes, 4x supersampled edges (linear colour)."""
    ss = 4
    yy, xx = np.mgrid[0 : h * ss, 0 : w * ss] / ss
    band = (((xx + yy) / (period / 2)).astype(int) % 2).astype(np.float32)
    band = band.reshape(h, ss, w, ss).mean((1, 3))
    yellow = np.array((1.0, 0.72, 0.02), np.float32)
    black = np.array((0.025, 0.025, 0.028), np.float32)
    return black * band[:, :, None] + yellow * (1 - band[:, :, None])


def procedural(item):
    """No Tripo mesh: the greybox itself, joined. Each zone's faces map onto a flat swatch in the cell's bottom half;
    hazard faces get a planar (x, y) map onto the stripes in the top half (232 px a metre both ways, so the stripes
    stay at 45 degrees)."""
    k = gb.build(item)
    names = list(SWATCH)
    for o in k.objs:
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)
        me = o.data
        if not me.uv_layers:
            me.uv_layers.new()
        uv = me.uv_layers.active.data
        if o["zone"] == "hazard":
            for li, l in enumerate(me.loops):
                w = o.matrix_world @ me.vertices[l.vertex_index].co
                uv[li].uv = (0.5 + w.x / 2.2, 0.75 + w.z / 2.2)
            continue
        z = names.index(o["zone"])
        for l in uv:
            l.uv = ((z % 3 + 0.5) / 3, (z // 3 + 0.5) / 4)
    bpy.ops.object.select_all(action="DESELECT")
    for o in k.objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = k.objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    alb = np.zeros((CELL, CELL, 3), np.float32)
    msk = np.zeros((CELL, CELL, 3), np.float32)
    sw, sh = CELL // 3 + 1, CELL // 4
    for z, n in enumerate(names):
        x0, y0 = (z % 3) * (CELL // 3), (z // 3) * sh
        alb[y0 : y0 + sh, x0 : x0 + sw] = SWATCH[n][0]
        msk[y0 : y0 + sh, x0 : x0 + sw] = SWATCH[n][1]
    alb[CELL // 2 :, :] = hazard_stripes(CELL, CELL // 2)
    return o, alb, msk


def build_item(item, cell, atlas, mask, scene_items):
    info = grey_info(item)
    if item not in PROCEDURAL and os.path.exists(os.path.join(SRC, item, "tripo.glb")):
        o = import_tripo(item)
        fit(o, info["mn"], info["mx"])
        if item in REBAKE:
            if item == "mine":
                open_magazine(o)
            o, rgb = rebake(item, o)
            if item == "mine":
                rgb = fresh_hazard(rgb)
            alb, msk = split_rgb(rgb)
        else:
            tex = next(n for n in o.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE")
            alb, msk = split_texture(tex.image)
    else:
        o, alb, msk = procedural(item)
    cx, cy = cell % COLS, cell // COLS
    # cell (cx, cy) with row 0 at the top of the image; numpy rows run bottom-up like Blender pixels
    y0 = (ROWS - 1 - cy) * CELL
    atlas[y0 : y0 + CELL, cx * CELL : (cx + 1) * CELL] = resize(alb, CELL)
    mask[y0 : y0 + CELL, cx * CELL : (cx + 1) * CELL] = resize(msk, CELL)
    uv = o.data.uv_layers.active.data
    pad = 1.5 / CELL
    for l in uv:
        u, v = l.uv
        u = pad + (1 - 2 * pad) * u
        v = pad + (1 - 2 * pad) * v
        l.uv = ((cx + u) / COLS, (ROWS - 1 - cy + v) / ROWS)
    o.data.materials.clear()
    cut = CUT_AT.get(item, CUT)
    if item in ROOF and item not in REBAKE:
        cut_base(o, cut)
    parts = split_parts(o, info["prims"])
    decimate(parts, TRIS.get(item, 2400))
    if item in ROOF:
        drop = Matrix.Translation((0, 0, -cut))
        for p in parts:
            p.data.transform(drop)
        info["pivots"] = {k: {**v, "at": (v["at"][0], v["at"][1] - cut, v["at"][2])} for k, v in info["pivots"].items()}
        info["points"] = {k: (v[0], round(v[1] - cut, 4), v[2]) for k, v in info["points"].items()}
        info["mn"] = info["mn"].copy()
        info["mn"].z = 0.0
        info["mx"] = info["mx"].copy()
        info["mx"].z -= cut
    for p in parts:
        p.name = p.data.name = f"{item}.{p.name}"
    root = bpy.data.objects.new(item, None)
    bpy.context.collection.objects.link(root)
    out_parts = {}
    for p in parts:
        piv = info["pivots"].get(p.name.split(".", 1)[1])
        at = gb.B(*piv["at"]) if piv else Vector((0, 0, 0))
        p.data.transform(Matrix.Translation(-at))
        p.location = at
        p.parent = root
        name = p.name.split(".", 1)[1]
        out_parts[name] = {"at": [round(v, 4) for v in (piv["at"] if piv else (0, 0, 0))],
                           "axis": list(piv["axis"]) if piv else [0, 0, 1], "tris": tris_of([p])}
    for name, c in info["points"].items():
        e = bpy.data.objects.new(f"{item}.{name}", None)
        bpy.context.collection.objects.link(e)
        e.location = gb.B(*c)
        e.parent = root
    mn, mx = info["mn"], info["mx"]
    size = [round(v, 3) for v in (mx.x - mn.x, mx.z - mn.z, mx.y - mn.y)]
    scene_items[item] = {
        "cell": cell,
        "size": size,
        "muzzles": {k: list(v) for k, v in sorted(info["points"].items())},
        "parts": out_parts,
        "tris": tris_of(parts),
    }
    print(f"WEAPON {item} tris {scene_items[item]['tris']} parts {list(out_parts)} size {size}")
    # keep the built objects for the final scene
    return [root] + parts + [c for c in root.children if c.type == "EMPTY"]


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = None
    if "--preview" in argv:
        preview = argv[argv.index("--preview") + 1]
        os.makedirs(preview, exist_ok=True)
    items = gb.ITEMS
    atlas = np.zeros((ROWS * CELL, COLS * CELL, 3), np.float32) + 0.5
    mask = np.zeros((ROWS * CELL, COLS * CELL, 3), np.float32)
    meta = {}
    tmp = os.path.join("/tmp/opencode", "weapon_parts")
    os.makedirs(tmp, exist_ok=True)
    for item in items:
        objs = build_item(item, gb.ITEMS.index(item), atlas, mask, meta)
        # stash each item as its own .blend datablock set, rebuilt into one scene below
        bpy.ops.object.select_all(action="DESELECT")
        for ob in objs:
            ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(tmp, f"{item}.glb"), export_format="GLB",
                                  use_selection=True, export_materials="NONE", export_apply=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    alb_img = bpy.data.images.new("weapons", COLS * CELL, ROWS * CELL, alpha=False)
    alb_img.pixels[:] = np.concatenate([atlas, np.ones((ROWS * CELL, COLS * CELL, 1), np.float32)], 2).ravel()
    m_img = bpy.data.images.new("weapons_mask", COLS * CELL, ROWS * CELL, alpha=False)
    m_img.pixels[:] = np.concatenate([mask, np.ones((ROWS * CELL, COLS * CELL, 1), np.float32)], 2).ravel()
    m_img.scale(COLS * CELL // 2, ROWS * CELL // 2)  # the mask is smooth: half the atlas resolution is plenty
    m_img.filepath_raw = os.path.join(OUT, "weapons_mask.webp")
    m_img.file_format = "WEBP"
    m_img.save(quality=92)
    mat = bpy.data.materials.new("weapons")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    tx = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tx.image = alb_img
    mat.node_tree.links.new(tx.outputs["Color"], bsdf.inputs["Base Color"])
    for item in items:
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(tmp, f"{item}.glb"))
        for ob in set(bpy.context.scene.objects) - before:
            if ob.type == "MESH":
                ob.data.materials.clear()
                ob.data.materials.append(mat)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, "weapons.glb"),
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=90,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14,
        export_draco_texcoord_quantization=12,
        export_draco_normal_quantization=10,
    )
    with open(os.path.join(ROOT, "data", "weapons.json"), "w") as f:
        about = ("Weapon / power-up models (docs/weapons.md), written by tools/blender/weapon_build.py: per item its "
                 "atlas cell, size (x, y, z m), muzzles and animated parts (pivot `at`, axis) in the item's frame (x "
                 "left, y up, z forward, origin = bottom centre of the mount).")
        rows = ",\n".join(f'    "{k}": {json.dumps(v)}' for k, v in meta.items())
        f.write('{\n  "_about": ' + json.dumps(about) + ',\n  "items": {\n' + rows + "\n  }\n}\n")
    if preview:
        render_preview(items, preview)


def render_preview(items, outdir):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "TEXTURE"
    sc.render.resolution_x = sc.render.resolution_y = 384
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    roots = [o for o in sc.objects if o.parent is None and o.name in items]
    files = []
    for r in roots:
        for o in roots:
            o.hide_render = o is not r
            for c in o.children_recursive:
                c.hide_render = o is not r
        for i, d in enumerate([Vector((2.0, -2.6, 1.6)), Vector((3.2, 0, 0.3))]):
            cam.location = d
            cam.rotation_euler = (Vector((0, 0, 0.4)) - d).to_track_quat("-Z", "Y").to_euler()
            f = os.path.join(outdir, f"{r.name}_{i}.png")
            sc.render.filepath = f
            bpy.ops.render.render(write_still=True)
            files.append(f)
    os.system(f"magick montage {' '.join(files)} -tile 6x -geometry +0+0 {os.path.join(outdir, 'all.jpg')}")


main()
