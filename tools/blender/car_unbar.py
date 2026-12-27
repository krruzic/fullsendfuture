"""Takes the roof light bar that came with a body off it (public/models/cars/<id>.glb) and closes the roof: the game mounts its
own (tools/blender/skin_props.py). Run by car_build.py after a rebuild, or alone:

blender -b --python tools/blender/car_unbar.py -- [car ...]

Triangles are cut on the rectangle's sides, what stands inside it goes, and the hole is filled with a sheet that follows the
roof's crown from the front cut to the rear one. Its uvs point at the clean roof ahead of or behind the bar, so paint,
liveries and shade run on across it. A body whose bar is gone already is left alone.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CARS = os.path.join(ROOT, "public", "models", "cars")
# the rectangle (half x, rear z, front z), the roof's lowest y in it, above what a bar still stands, and the clean strip
# of roof (z from .. to) the patch takes its texture from
BARS = {
    "interceptor": dict(x=0.655, z=(-0.675, -0.235), low=0.47, bar=0.60, clean=(-0.21, -0.12)),
    "hauler": dict(x=0.675, z=(0.095, 0.315), low=0.69, bar=0.79, clean=(-0.12, 0.05)),
}


def clip(poly, axis, at, keep_above):
    """The part of a polygon (rows: x y z, normal, uv) on one side of a plane, and the part on the other."""
    d = (poly[:, axis] - at) * (1 if keep_above else -1)
    out, rest = [], []
    for i in range(len(poly)):
        a, b, da, db = poly[i], poly[(i + 1) % len(poly)], d[i], d[(i + 1) % len(poly)]
        (out if da >= 0 else rest).append(a)
        if (da >= 0) != (db >= 0):
            m = a + (b - a) * (da / (da - db))
            m[axis] = at
            out.append(m), rest.append(m)
    return np.array(out), np.array(rest)


def fan(poly):
    return [np.array([poly[0], poly[i], poly[i + 1]]) for i in range(1, len(poly) - 1)] if len(poly) >= 3 else []


def strip(cid):
    B, path = BARS[cid], os.path.join(CARS, f"{cid}.glb")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    o = next(q for q in bpy.data.objects if q.type == "MESH")
    me = o.data
    me.calc_loop_triangles()
    co = np.array([o.matrix_world @ v.co for v in me.vertices])
    co = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)  # to the game's frame
    nor = np.array([tuple(q.vector) for q in me.corner_normals])
    nor = np.stack([nor[:, 0], nor[:, 2], -nor[:, 1]], 1)
    uv = np.array([tuple(q.uv) for q in me.uv_layers[0].data])
    lt = np.array([t.loops[:] for t in me.loop_triangles])
    vt = np.array([t.vertices[:] for t in me.loop_triangles])
    T = np.concatenate([co[vt], nor[lt], uv[lt]], -1)  # triangles x 3 x 8
    X, (z0, z1) = B["x"], B["z"]
    c = T[:, :, :3]
    inside = (np.abs(c[:, :, 0].mean(1)) < X) & (c[:, :, 2].mean(1) > z0) & (c[:, :, 2].mean(1) < z1)
    if not (inside & (c[:, :, 1].max(1) > B["bar"])).any():
        print(f"{cid}: no bar on it")
        return
    near = (c[:, :, 1].min(1) > B["low"]) & (c[:, :, 0].min(1) < X) & (c[:, :, 0].max(1) > -X) & (c[:, :, 2].min(1) < z1) & (c[:, :, 2].max(1) > z0)
    keep = list(T[~near])
    gone = 0
    for t in T[near]:
        rest = t
        for axis, at, above in ((0, X, True), (0, -X, False), (2, z1, True), (2, z0, False)):
            if len(rest) < 3:
                break
            out, rest = clip(rest, axis, at, above)
            keep += fan(out)
        gone += len(rest) >= 3
    K = np.array(keep)

    # the hole's rim: the cut points that lie on the rectangle and on the roof (its outer skin: the highest there)
    P = K.reshape(-1, 8)
    e = 2e-5
    on = lambda a, v: np.abs(P[:, a] - v) < e
    inx, inz = np.abs(P[:, 0]) < X + e, (P[:, 2] > z0 - e) & (P[:, 2] < z1 + e)
    rims = {}
    for name, m, along in (("front", on(2, z1) & inx, 0), ("rear", on(2, z0) & inx, 0), ("left", on(0, X) & inz, 2), ("right", on(0, -X) & inz, 2)):
        q = P[m & (P[:, 4] > 0.2)]
        q = q[np.argsort(q[:, along])]
        pts = []
        for r in q:
            if pts and abs(r[along] - pts[-1][along]) < 1e-4:
                if r[1] > pts[-1][1]:
                    pts[-1] = r
            else:
                pts.append(r)
        rims[name] = np.array(pts)
    line = lambda n, a: (lambda v: np.interp(v, rims[n][:, a], rims[n][:, 1]))
    fr, re = line("front", 0), line("rear", 0)
    rim = np.concatenate([rims[n] for n in ("front", "rear", "left", "right")])
    _, one = np.unique(np.round(rim[:, [0, 2]], 4), axis=0, return_index=True)
    rim = rim[one]
    gx, gz = np.meshgrid(np.linspace(-X, X, 15)[1:-1], np.linspace(z0, z1, 5)[1:-1])
    s = (gz - z0) / (z1 - z0)
    grid = np.stack([gx, re(gx) * (1 - s) + fr(gx) * s, gz], -1).reshape(-1, 3)
    pts = np.concatenate([rim[:, :3], grid])
    # (round the rim in order: the sheet's edge)
    ang = np.argsort(np.arctan2((rim[:, 2] - (z0 + z1) / 2) / (z1 - z0), rim[:, 0] / X / 2))
    edges = [(int(a), int(b)) for a, b in zip(ang, np.roll(ang, -1))]
    v2, _, faces, *_ = delaunay_2d_cdt([Vector((float(p[0]), float(p[2]))) for p in pts], edges, [], 1, 1e-6)
    v2 = np.array([tuple(v) for v in v2])
    y = np.array([pts[np.argmin(((pts[:, [0, 2]] - v) ** 2).sum(1)), 1] for v in v2])
    # uv: how the roof's own island runs in x and z, held on its clean strip
    Q = K.reshape(-1, 8)
    ca, cb = B["clean"]
    tri = K[(K[:, :, 4].min(1) > 0.9) & (K[:, :, 1].min(1) > B["low"]) & (np.abs(K[:, :, 0]).max(1) < X + 0.05)
            & (K[:, :, 2].min(1) < cb + 0.05) & (K[:, :, 2].max(1) > ca - 0.05)]
    A = tri.reshape(-1, 8)
    M, res, *_ = np.linalg.lstsq(np.stack([A[:, 0], A[:, 2], np.ones(len(A))], 1), A[:, 6:8], rcond=None)
    off = np.abs(np.stack([A[:, 0], A[:, 2], np.ones(len(A))], 1) @ M - A[:, 6:8]).max()
    zz = ca + (v2[:, 1] - z0) / (z1 - z0) * (cb - ca)
    puv = np.stack([v2[:, 0] * 0.94, zz, np.ones(len(v2))], 1) @ M
    vp = np.stack([v2[:, 0], y, v2[:, 1]], 1)
    n = np.zeros_like(vp)
    new = []
    for f in faces:
        a, b, c_ = vp[f[0]], vp[f[1]], vp[f[2]]
        g = np.cross(b - a, c_ - a)
        f = list(f) if g[1] > 0 else list(f)[::-1]
        for i in f:
            n[i] += np.abs(g[1]) * np.array([0, 1, 0]) + (g if g[1] > 0 else -g)
        new.append(f)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    for i, v in enumerate(vp):  # (at the rim it shades as the roof beside it)
        d = np.abs(rim[:, :3] - v).sum(1)
        if d.min() < 1e-3:
            n[i] = rim[d.argmin(), 3:6]
    patch = np.array([[np.concatenate([vp[i], n[i], puv[i]]) for i in f] for f in new])
    K = np.concatenate([K, patch])

    # back into one mesh: the same corner is the same vertex
    flat = K.reshape(-1, 8)
    _, first, idx = np.unique(np.round(flat, 5), axis=0, return_index=True, return_inverse=True)
    F = idx.reshape(-1, 3)
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]
    V = flat[first]
    flip = lambda q: np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1)
    m2 = bpy.data.meshes.new(me.name)
    m2.from_pydata([tuple(v) for v in flip(V[:, :3])], [], [tuple(int(i) for i in f) for f in F])
    loops = np.empty(len(m2.loops), np.int64)
    m2.loops.foreach_get("vertex_index", loops)
    m2.uv_layers.new(name="UVMap").data.foreach_set("uv", V[loops, 6:8].ravel())
    m2.polygons.foreach_set("use_smooth", [True] * len(m2.polygons))
    m2.normals_split_custom_set_from_vertices([tuple(v) for v in flip(V[:, 3:6])])
    for mat in me.materials:
        m2.materials.append(mat)
    o.data = m2
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_image_format="AUTO",
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                              export_draco_position_quantization=14, export_draco_texcoord_quantization=12,
                              export_draco_normal_quantization=10)
    print(f"CAR {cid}: bar off ({gone} pieces), {len(patch)} triangles of roof on, uv fit {off:.4f}, {len(F)} triangles, "
          f"{os.path.getsize(path) // 1024} kB; roof {fr(0):.3f} / {re(0):.3f} at x 0, {fr(0.6):.3f} / {re(0.6):.3f} at 0.6")


if __name__ == "__main__":
    for c in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) or BARS:
        strip(c)
