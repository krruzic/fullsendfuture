"""Turn the Tripo jet (assets/env/jet/tripo.glb) into Melee's set piece: src/sim/arenas/models/jet.ts (the drawn mesh
with its texture uv and lightmap charts, and the collision mesh) and public/models/arena/jet.webp (its albedo).

blender -b --python tools/blender/jet_build.py -- [--preview <dir>]
env: TRIS=5000 (drawn), COL=1800 (collision), TEX=2048
The car_build way:
- weld the glTF (split along every UV seam), turn it nose-forward, fit per axis to the greybox's box
  (tools/blender/jet_greybox.py: the game's size), the stores under the wings cut away (a roof wedged under them),
  the wings' tops flattened to one plane (they are driven on)
- low mesh: close small holes, collapse-decimate to TRIS, hard edges at panel breaks (ANGLE), face-area weighted
  normals; the collision mesh is the same welded shape decimated to COL
- new UVs (angle-based islands, packed), the Tripo colour baked from the welded high mesh (Cycles, diffuse colour,
  margin, then every empty texel filled coarse-to-fine), webp
- lightmap charts: a second angle-based unwrap, each island one chart (lightmapUV.ts packs them with the arena's),
  in metres
Prop frame (the arena's): x right, y up, nose at -z, origin on the ground under the middle.
"""
import base64
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import car_build as cb  # noqa: E402
import jet_greybox as jg  # noqa: E402
import weapon_greybox as gb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets", "env", "jet", "tripo.glb")
OUT_TS = os.path.join(ROOT, "src", "sim", "arenas", "models", "jet.ts")
OUT_TEX = os.path.join(ROOT, "public", "models", "arena", "jet.webp")
TRIS = int(os.environ.get("TRIS", 5000))
COL = int(os.environ.get("COL", 1800))
TEX = int(os.environ.get("TEX", 2048))
ANGLE = 32
# the wing's driven top: flat at the greybox height, over the planform away from the fuselage
WING_X0 = 3.2


def greybox_box():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = gb.Kit("jet")
    jg.jet(k)
    return gb.bounds(k.objs)


def import_hi(mn, mx):
    bpy.ops.import_scene.gltf(filepath=SRC, merge_vertices=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    cb.select(*meshes)
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    a, b = cb.bbox(o)
    o.data.transform(Matrix.Translation(-(a + b) / 2))
    # the fin's top (the highest tenth) sits over the tail: turn the tail to +y (the greybox's: nose at -y)
    vs = np.array([v.co for v in o.data.vertices])
    top = vs[vs[:, 2] > vs[:, 2].max() - 0.1 * np.ptp(vs[:, 2])]
    cx, cy = top[:, 0].mean(), top[:, 1].mean()
    ang = math.atan2(cx, cy) if abs(cx) > abs(cy) else (0 if cy > 0 else math.pi)
    ang = round(ang / (math.pi / 2)) * (math.pi / 2)
    o.data.transform(Matrix.Rotation(ang, 4, "Z"))
    a, b = cb.bbox(o)
    s = Vector(((mx - mn)[i] / max((b - a)[i], 1e-6) for i in range(3)))
    o.data.transform(Matrix.Translation(-(a + b) / 2))
    o.data.transform(Matrix.Diagonal((*s, 1)))
    o.data.transform(Matrix.Translation((mn + mx) / 2))
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(o.data)
    bm.free()
    o.name = "hi"
    print(f"JET turned {math.degrees(ang):.0f} deg, fin top at ({cx:.2f}, {cy:.2f})")
    return o


def wing_faces(bm):
    """Upward faces on the wings' tops: away from the fuselage, inside the planform, near the greybox wing top."""
    out = []
    for f in bm.faces:
        c = f.calc_center_median()
        n = f.normal
        x, z = abs(c.x), -c.y  # kit frame: x out, z forward
        if n.z < 0.8 or x < WING_X0 or abs(c.z - jg.WING_TOP) > 0.3:
            continue
        r, t = jg.WING[0], jg.WING[1]
        u = (x - r[0]) / (t[0] - r[0])
        lead = r[1] + (t[1] - r[1]) * u
        trail = jg.WING[3][1] + (jg.WING[2][1] - jg.WING[3][1]) * u
        if trail - 0.3 <= z <= lead + 0.3 and u <= 1.02:
            out.append(f)
    return out


def cut_stores(o):
    """The stores under the wings (missiles on rails, 1.6 m up) go: a car's roof wedged under them; the wings' own
    undersides (2.5 m) clear every car."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    cut = [v for v in bm.verts if 6.0 < abs(v.co.x) < 11.0 and v.co.z < jg.WING_BOT - 0.08]
    bmesh.ops.delete(bm, geom=cut, context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    print(f"JET stores cut: {len(cut)} verts")


def flatten_wings(o):
    """The wings' upper skins onto one plane (their median height): a car drives and stops on them."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    fs = wing_faces(bm)
    vs = {v for f in fs for v in f.verts}
    hs = np.array([v.co.z for v in vs])
    h = float(np.median(hs)) if len(hs) else jg.WING_TOP
    print(f"JET wing top: {len(fs)} faces, heights {hs.min():.2f}..{hs.max():.2f}, median {h:.3f}")
    for v in vs:
        v.co.z = h
    bm.to_mesh(o.data)
    bm.free()
    return h


def decimated(hi, name, target, holes=True):
    lo = hi.copy()
    lo.data = hi.data.copy()
    bpy.context.scene.collection.objects.link(lo)
    lo.name = lo.data.name = name
    cb.select(lo)
    if holes:
        bm = bmesh.new()
        bm.from_mesh(lo.data)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=12)
        bm.to_mesh(lo.data)
        bm.free()
    dec = lo.modifiers.new("dec", "DECIMATE")
    dec.ratio = min(1, target / max(1, cb.tris_of(lo)))
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(lo.data)
    bm.free()
    return lo


def shade(lo):
    cb.select(lo)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(ANGLE))
    wn = lo.modifiers.new("wn", "WEIGHTED_NORMAL")
    wn.mode = "FACE_AREA"
    wn.keep_sharp = True
    wn.weight = 50
    bpy.ops.object.modifier_apply(modifier="wn")


def bake(hi, lo, size):
    """The Tripo colour from the welded high mesh onto the low mesh's uvs (cb.bake's, at the jet's scale)."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 4
    img = bpy.data.images.new("bake", size, size, alpha=True, float_buffer=True)
    img.generated_color = (0, 0, 0, 0)
    m = bpy.data.materials.new("jet")
    m.use_nodes = True
    lo.data.materials.clear()
    lo.data.materials.append(m)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = img
    m.node_tree.nodes.active = tex
    bk = sc.render.bake
    bk.use_selected_to_active = True
    bk.cage_extrusion = 0.15
    bk.max_ray_distance = 0.6
    bk.margin = 16
    bk.margin_type = "EXTEND"
    bk.use_pass_direct = bk.use_pass_indirect = False
    bk.use_pass_color = True
    cb.select(hi, lo, active=lo)
    bpy.ops.object.bake(type="DIFFUSE")
    return img


def lm_unwrap(lo):
    """Lightmap charts: an angle-based unwrap into its own layer, islands found by shared uv edges, scaled to metres."""
    me = lo.data
    layer = me.uv_layers.new(name="lm")
    me.uv_layers.active = layer
    cb.select(lo)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.zeros(len(me.loops) * 2)
    layer.data.foreach_get("uv", uv)
    uv = np.nan_to_num(uv.reshape(-1, 2))
    # scale: 3D area over uv area
    a3 = sum(p.area for p in me.polygons)
    a2 = 0.0
    for p in me.polygons:
        q = [uv[li] for li in p.loop_indices]
        for i in range(1, len(q) - 1):
            a2 += abs((q[i][0] - q[0][0]) * (q[i + 1][1] - q[0][1]) - (q[i + 1][0] - q[0][0]) * (q[i][1] - q[0][1])) / 2
    k = math.sqrt(a3 / max(a2, 1e-12))
    # islands: faces joined across an edge where both corners' uvs agree
    parent = list(range(len(me.polygons)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    edge_faces = {}
    for p in me.polygons:
        n = len(p.vertices)
        for j in range(n):
            a, b = p.vertices[j], p.vertices[(j + 1) % n]
            la, lb = p.loop_indices[j], p.loop_indices[(j + 1) % n]
            key = (min(a, b), max(a, b))
            ua, ub = (uv[la], uv[lb]) if a < b else (uv[lb], uv[la])
            edge_faces.setdefault(key, []).append((p.index, ua, ub))
    for fs in edge_faces.values():
        for i in range(1, len(fs)):
            f0, a0, b0 = fs[0]
            f1, a1, b1 = fs[i]
            if np.abs(a0 - a1).max() < 1e-5 and np.abs(b0 - b1).max() < 1e-5:
                parent[find(f0)] = find(f1)
    roots = {}
    island = [roots.setdefault(find(p.index), len(roots)) for p in me.polygons]
    print(f"JET lightmap: {len(roots)} islands, {k:.1f} m per uv unit, uv {uv.min():.3f}..{uv.max():.3f}, area {a3:.2f} / {a2:.5f}")
    return uv * k, island


def b64(arr):
    return base64.b64encode(np.ascontiguousarray(arr).tobytes()).decode()


def to_prop(co):
    """Blender (greybox kit frame: nose at -y) -> the arena prop frame (x right, y up, nose at -z)."""
    # kit (x, y, z) = (bx, bz, -by); the prop is the kit turned 180 deg about y: (-x, y, -z)
    return (-co[0], co[2], co[1])


def export(lo, col, uv0, lm, island, tex_name):
    me = lo.data
    nrm = np.zeros(len(me.loops) * 3)
    me.corner_normals.foreach_get("vector", nrm)
    nrm = nrm.reshape(-1, 3)
    verts = {}
    vp, vn, vu, vl = [], [], [], []
    idx, isl = [], []
    for p in me.polygons:
        assert len(p.loop_indices) == 3
        corners = []
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            P = tuple(int(round(c * 1000)) for c in to_prop(co))
            N = tuple(int(round(c * 127)) for c in to_prop(nrm[li]))
            U = (int(round(min(max(uv0[li][0], 0), 1) * 65535)), int(round(min(max(1 - uv0[li][1], 0), 1) * 65535)))
            L = (int(round(lm[li][0] * 500)), int(round(lm[li][1] * 500)))
            key = (P, N, U, L)
            if key not in verts:
                verts[key] = len(vp)
                vp.append(P)
                vn.append(N)
                vu.append(U)
                vl.append(L)
            corners.append(verts[key])
        # the prop frame mirrors x and z (a 180 deg turn about y keeps the winding)
        idx.extend(corners)
        isl.append(island[p.index])
    cm = col.data
    cp = [tuple(int(round(c * 1000)) for c in to_prop(v.co)) for v in cm.vertices]
    ci = [v for p in cm.polygons for v in p.vertices]
    assert len(vp) < 65536
    os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)
    with open(OUT_TS, "w") as f:
        f.write(
            "// Generated by tools/blender/jet_build.py (the Tripo jet, docs/arenas.md \"Melee\"): don't edit.\n"
            "// Little-endian base64: pos int16 mm, nrm int8 /127, uv uint16 /65535 (texture), lm int16 /500 m\n"
            "// (lightmap chart coordinates), isl uint16 (chart per triangle), idx uint16; col: the collision mesh.\n"
            'import type { MeshModel } from "../../arena.ts";\n\n'
            "export const JET: MeshModel = {\n"
            f'  tex: "{tex_name}",\n'
            f"  verts: {len(vp)},\n"
            f"  tris: {len(idx) // 3},\n"
            f'  pos: "{b64(np.array(vp, dtype="<i2"))}",\n'
            f'  nrm: "{b64(np.array(vn, dtype="<i1"))}",\n'
            f'  uv: "{b64(np.array(vu, dtype="<u2"))}",\n'
            f'  lm: "{b64(np.array(vl, dtype="<i2"))}",\n'
            f'  isl: "{b64(np.array(isl, dtype="<u2"))}",\n'
            f'  idx: "{b64(np.array(idx, dtype="<u2"))}",\n'
            f"  colVerts: {len(cp)},\n"
            f"  colTris: {len(ci) // 3},\n"
            f'  colPos: "{b64(np.array(cp, dtype="<i2"))}",\n'
            f'  colIdx: "{b64(np.array(ci, dtype="<u2"))}",\n'
            "};\n"
        )
    print(f"JET wrote {OUT_TS}: {len(vp)} verts, {len(idx) // 3} tris, {len(set(isl))} charts; collision "
          f"{len(cp)} verts, {len(ci) // 3} tris ({os.path.getsize(OUT_TS) // 1024} KB)")


def probe():
    mn, mx = greybox_box()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_hi(mn, mx)
    bm = bmesh.new()
    bm.from_mesh(hi.data)
    bm.normal_update()
    for xa, xb in ((2, 4), (4, 7), (7, 10), (10, 13), (13, 15)):
        hs = [f.calc_center_median().z for f in bm.faces if f.normal.z > 0.8 and xa <= abs(f.calc_center_median().x) < xb
              and 1.5 < f.calc_center_median().z < 4.5]
        zs = [-f.calc_center_median().y for f in bm.faces if f.normal.z > 0.8 and xa <= abs(f.calc_center_median().x) < xb
              and 1.5 < f.calc_center_median().z < 4.5]
        if hs:
            print(f"PROBE |x| {xa}-{xb}: {len(hs)} up faces, y {np.percentile(hs, 5):.2f} / {np.median(hs):.2f} / "
                  f"{np.percentile(hs, 95):.2f}, z {min(zs):.1f}..{max(zs):.1f}")
    a, b = cb.bbox(hi)
    print("PROBE bbox", tuple(round(v, 2) for v in a), tuple(round(v, 2) for v in b))


def main():
    if "--probe" in sys.argv:
        return probe()
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    mn, mx = greybox_box()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_hi(mn, mx)
    cut_stores(hi)
    h = flatten_wings(hi)
    tris0 = cb.tris_of(hi)
    lo = decimated(hi, "jet", TRIS)
    flatten_wings(lo)
    col = decimated(hi, "jet_col", COL)
    flatten_wings(col)
    shade(lo)
    cb.unwrap(lo)
    img = bake(hi, lo, TEX)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(TEX, TEX, 4)
    c = np.clip(px[:, :, :3], 0, 1)
    px[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    px[:, :, :3] = cb.push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    px[:, :, 3] = 1
    img.pixels[:] = px.ravel()
    os.makedirs(os.path.dirname(OUT_TEX), exist_ok=True)
    img.filepath_raw = OUT_TEX
    img.file_format = "WEBP"
    img.save(quality=86)
    me = lo.data
    uv0 = np.zeros(len(me.loops) * 2)
    me.uv_layers["UVMap"].data.foreach_get("uv", uv0)
    uv0 = uv0.reshape(-1, 2)
    lm, island = lm_unwrap(lo)
    export(lo, col, uv0, lm, island, "jet")
    print(f"JET tris {tris0} -> {cb.tris_of(lo)} drawn, {cb.tris_of(col)} collision; wing top {h:.3f}; "
          f"size {tuple(round(v, 2) for v in (mx - mn))}")
    if preview:
        os.makedirs(preview, exist_ok=True)
        bpy.data.objects.remove(hi)
        col.hide_render = True
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(preview, "jet_build.blend"))


if __name__ == "__main__":
    main()
