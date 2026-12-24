"""Turn HIRISE's Tripo props (assets/env/hirise/<prop>/tripo.glb; tools/hiprops.ts) into arena set pieces:
src/sim/arenas/models/hirise.ts (per prop the drawn mesh with its texture uv and lightmap charts, and the collision
mesh) and public/models/arena/hirise.webp (one 2048 atlas, a 1024 quadrant per prop; alpha < 1 = glowing: the
greybox's `glow` parts where the baked colour is bright).

blender -b --python tools/blender/hirise_build.py -- [--preview <dir>]; then magick /tmp/opencode/hirise_atlas.png -quality 88
-define webp:alpha-quality=100 public/models/arena/hirise.webp and npx prettier --write src/sim/arenas/models/hirise.ts
The jet's way (jet_build.py): weld the glTF, turn its front to the greybox's (-y), fit per axis to the greybox's box
(tools/blender/hirise_greybox.py: the game's size), close small holes, collapse-decimate, hard edges at panel breaks,
new packed UVs, the Tripo colour baked from the welded mesh, a second unwrap for the lightmap charts.
Prop frame (the arena's): x right, y up, front at +z, origin on the ground under the middle.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
import car_build as cb  # noqa: E402
import hirise_greybox as hg  # noqa: E402
import jet_build as jb  # noqa: E402
import weapon_greybox as gb  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "assets", "env", "hirise")
OUT_TS = os.path.join(ROOT, "src", "sim", "arenas", "models", "hirise.ts")
OUT_TEX = os.path.join(ROOT, "public", "models", "arena", "hirise.webp")
TEX = 1024
# prop: drawn triangles, collision triangles, atlas quadrant (x, y from the top left), extra turn (deg about up)
# prop: drawn triangles, collision triangles, its rectangle in the atlas (x, y, w, h in 512 px cells from the top
# left), extra turn (deg about up)
PROPS = {
    "booth": (1600, 300, (0, 0, 2, 2), 0),
    "paystation": (500, 80, (2, 0, 2, 2), 0),
    "liftcage": (3200, 400, (0, 2, 2, 2), 0),
    "sedan": (900, 110, (2, 2, 2, 1), 0),
    "van": (900, 110, (2, 3, 2, 1), 0),
}


# cars: the height (m) where the body ends and the cabin starts (their collision is two hulls)
CUT = {"sedan": 0.86, "van": 1.02}


def greybox(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = gb.Kit(name)
    hg.PROPS[name](k)
    mn, mx = gb.bounds(k.objs)
    glow = []
    for o in k.objs:
        if o["zone"] == "glow":
            a, b = gb.bounds([o])
            glow.append((np.array(a) - 0.1, np.array(b) + 0.1))
    return mn, mx, glow


def import_hi(name, mn, mx, turn):
    bpy.ops.import_scene.gltf(filepath=os.environ.get("GLB_" + name.upper(), os.path.join(SRC, name, "tripo.glb")), merge_vertices=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    cb.select(*meshes)
    if len(meshes) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.parent = None
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.transform(Matrix.Rotation(-math.pi / 2 + math.radians(turn), 4, "Z"))
    a, b = cb.bbox(o)
    print(f"PROP {name} tripo box {tuple(round(v, 3) for v in (b - a))} greybox {tuple(round(v, 2) for v in (mx - mn))}")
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
    return o


def glow_mask(lo, uv0, glow, px, thresh):
    """Texels of faces inside the greybox's glow parts, where the baked colour is bright: 1 = glowing."""
    me = lo.data
    mask = np.zeros((TEX, TEX), dtype=bool)
    lum = px[:, :, :3] @ np.array([0.3, 0.6, 0.1], dtype=np.float32)
    for p in me.polygons:
        c = np.array(p.center)
        if not any((c >= a).all() and (c <= b).all() for a, b in glow):
            continue
        q = np.array([uv0[li] for li in p.loop_indices]) * TEX
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, TEX - 1), min(y1, TEX - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (q[1][1] - q[2][1]) * (q[0][0] - q[2][0]) + (q[2][0] - q[1][0]) * (q[0][1] - q[2][1])
        if abs(d) < 1e-9:
            continue
        w0 = ((q[1][1] - q[2][1]) * (xs - q[2][0]) + (q[2][0] - q[1][0]) * (ys - q[2][1])) / d
        w1 = ((q[2][1] - q[0][1]) * (xs - q[2][0]) + (q[0][0] - q[2][0]) * (ys - q[2][1])) / d
        inside = (w0 >= -0.02) & (w1 >= -0.02) & (w0 + w1 <= 1.02)
        mask[y0:y1 + 1, x0:x1 + 1] |= inside
    return mask & (lum > thresh)


def box_unwrap(lo):
    """Lightmap charts by box projection: faces grouped by their dominant normal axis, each connected group one chart,
    its coordinates the faces projected along that axis (metres). Small groups fold into six catch-all charts."""
    me = lo.data
    n = len(me.polygons)
    axis = []
    for p in me.polygons:
        a = int(np.argmax(np.abs(p.normal)))
        axis.append(a * 2 + (1 if p.normal[a] < 0 else 0))
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    edges = {}
    for p in me.polygons:
        for k in p.edge_keys:
            edges.setdefault(k, []).append(p.index)
    for fs in edges.values():
        for f in fs[1:]:
            if axis[f] == axis[fs[0]]:
                parent[find(f)] = find(fs[0])
    area = {}
    for p in me.polygons:
        area[find(p.index)] = area.get(find(p.index), 0) + p.area
    big = sorted((r for r in area if area[r] > 0.04), key=lambda r: -area[r])[:60]
    ids = {r: 6 + i for i, r in enumerate(big)}
    island = [ids.get(find(p.index), axis[p.index]) for p in me.polygons]
    uv = np.zeros((len(me.loops), 2))
    for p in me.polygons:
        a = axis[p.index] // 2
        u, v = [(1, 2), (0, 2), (0, 1)][a]
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv[li] = (co[u], co[v])
    print(f"PROP lightmap: {len(set(island))} charts")
    return uv, island


def hull_col(hi, name, cut, target):
    """A car's collision: two convex hulls (the body up to `cut` m, the cabin above it), decimated."""
    parts = []
    for lo_y, hi_y in ((-1, cut + 0.04), (cut - 0.04, 9)):
        bm = bmesh.new()
        for v in hi.data.vertices:
            if lo_y <= v.co.z <= hi_y:
                bm.verts.new(v.co)
        r = bmesh.ops.convex_hull(bm, input=bm.verts)
        junk = list({e for e in r["geom_interior"] + r["geom_unused"] if isinstance(e, bmesh.types.BMVert)})
        bmesh.ops.delete(bm, geom=junk, context="VERTS")
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        parts.append(jb.decimated(o, name + "_h", target // 2, holes=False))
        bpy.data.objects.remove(o)
    cb.select(*parts)
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def to_prop(co):
    """Blender (kit frame: front at -y) -> the arena prop frame (x right, y up, front at +z)."""
    return (co[0], co[2], -co[1])


def arrays(lo, col, uv0, lm, island, quad):
    me = lo.data
    nrm = np.zeros(len(me.loops) * 3)
    me.corner_normals.foreach_get("vector", nrm)
    nrm = nrm.reshape(-1, 3)
    verts = {}
    vp, vn, vu, vl, idx, isl = [], [], [], [], [], []
    for p in me.polygons:
        assert len(p.loop_indices) == 3
        corners = []
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            P = tuple(int(round(c * 1000)) for c in to_prop(co))
            N = tuple(int(round(c * 127)) for c in to_prop(nrm[li]))
            u = (min(max(uv0[li][0], 0), 1) * quad[2] + quad[0]) / 4
            v = (min(max(1 - uv0[li][1], 0), 1) * quad[3] + quad[1]) / 4
            U = (int(round(u * 65535)), int(round(v * 65535)))
            L = (int(round(lm[li][0] * 500)), int(round(lm[li][1] * 500)))
            key = (P, N, U, L)
            if key not in verts:
                verts[key] = len(vp)
                vp.append(P)
                vn.append(N)
                vu.append(U)
                vl.append(L)
            corners.append(verts[key])
        idx.extend(corners)
        isl.append(island[p.index])
    cm = col.data
    cp = [tuple(int(round(c * 1000)) for c in to_prop(v.co)) for v in cm.vertices]
    ci = [v for p in cm.polygons for v in p.vertices]
    assert len(vp) < 65536
    b64 = jb.b64
    return (
        f'  tex: "hirise",\n'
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
    ), len(vp), len(idx) // 3, len(ci) // 3


def build(name, atlas, preview):
    tris, ncol, quad, turn = PROPS[name]
    mn, mx, glow = greybox(name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = import_hi(name, mn, mx, turn)
    t0 = cb.tris_of(hi)
    lo = jb.decimated(hi, name, tris)
    col = hull_col(hi, name + "_col", CUT[name], ncol) if name in CUT else jb.decimated(hi, name + "_col", ncol)
    jb.shade(lo)
    cb.unwrap(lo)
    img = jb.bake(hi, lo, TEX)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(TEX, TEX, 4)
    c = np.clip(px[:, :, :3], 0, 1)
    px[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    px[:, :, :3] = cb.push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    me = lo.data
    uv0 = np.zeros(len(me.loops) * 2)
    me.uv_layers["UVMap"].data.foreach_get("uv", uv0)
    uv0 = uv0.reshape(-1, 2)
    m = glow_mask(lo, uv0, glow, px, 0.42) if name in ("booth", "paystation") else np.zeros((TEX, TEX), dtype=bool)
    px[:, :, 3] = np.where(m, 0.0, 1.0)
    # into the atlas (rows bottom-up): its rectangle from the top left, box-filtered down when it is smaller
    C = TEX // 2
    w, h = quad[2] * C, quad[3] * C
    small = px.reshape(h, TEX // h, w, TEX // w, 4).mean((1, 3))
    r0 = 2 * TEX - (quad[1] * C + h)
    atlas[r0:r0 + h, quad[0] * C:quad[0] * C + w] = small
    lm, island = box_unwrap(lo)
    body, nv, nt, nc = arrays(lo, col, uv0, lm, island, quad)
    print(f"PROP {name}: tris {t0} -> {nt} drawn ({nv} verts), {nc} collision; glow texels {int(m.sum())}")
    if preview:
        os.makedirs(preview, exist_ok=True)
        bpy.data.objects.remove(hi)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(preview, f"{name}.blend"))
    return body


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    atlas = np.zeros((2 * TEX, 2 * TEX, 4), dtype=np.float32)
    atlas[:, :, :3] = 0.4
    atlas[:, :, 3] = 1
    out = (
        "// Generated by tools/blender/hirise_build.py (HIRISE's Tripo props, docs/arenas.md \"HIRISE\"): don't edit.\n"
        "// Little-endian base64: pos int16 mm, nrm int8 /127, uv uint16 /65535 (the atlas), lm int16 /500 m\n"
        "// (lightmap chart coordinates), isl uint16 (chart per triangle), idx uint16; col: the collision mesh.\n"
        'import type { MeshModel } from "../../arena.ts";\n'
    )
    for name in PROPS:
        if not os.path.exists(os.path.join(SRC, name, "tripo.glb")):
            print(f"PROP {name}: no tripo.glb, skipped")
            continue
        body = build(name, atlas, preview)
        out += f"\nexport const {name.upper()}: MeshModel = {{\n{body}}};\n"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    img = bpy.data.images.new("atlas", 2 * TEX, 2 * TEX, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels[:] = atlas.ravel()
    os.makedirs(os.path.dirname(OUT_TEX), exist_ok=True)
    png = os.path.join("/tmp/opencode", "hirise_atlas.png")
    img.filepath_raw = png
    img.file_format = "PNG"
    img.save()
    with open(OUT_TS, "w") as f:
        f.write(out)
    print(f"PROP wrote {OUT_TS} ({os.path.getsize(OUT_TS) // 1024} KB) and {png}")


if __name__ == "__main__":
    main()
