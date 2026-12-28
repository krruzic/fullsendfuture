"""Finds each car's windows and marks them in its zone mask (public/models/cars/<id>_mask.webp), so the body shader
(src/view/carPaint.ts) draws one plain tinted glass there in place of the interiors painted on the models' textures.

blender -b --python tools/blender/car_glass.py -- [car ...]      (car_build.py runs it after a rebuild)

A window is a rough outline on a square-on view in metres (WINDOWS, side: z, y; front / rear: x, y). Its plane is found
on the mesh, each edge moves onto the dark seal painted round the window nearby, and every texel of the mask gets its
distance to that outline: grey (all three zones alike), 0.5 on the edge, 0 and 1 at 15 mm out and in. The shader makes the
edge sharp at any size and draws a rubber seal just outside it. data/glass.json: the windows' planes and height.
RUN with REVIEW=<dir> it also draws the outlines over the albedo.
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CARS = os.path.join(ROOT, "public", "models", "cars")
DATA = os.path.join(ROOT, "data", "glass.json")
REVIEW = os.environ.get("REVIEW", "")
RAMP = 0.015
K = 400  # px a metre of the working views


def both(*half):
    """A symmetric outline from its left half, bottom to top."""
    return [*half, *[(-x, y) for x, y in half[::-1]]]


WINDOWS = {
    "vortex": [
        ("side", [(0.155, -0.245), (0.185, -0.14), (-0.145, 0.21), (-0.555, 0.21), (-0.61, -0.02), (-0.35, -0.04), (-0.325, -0.245)]),
        ("side", [(-0.66, 0.14), (-0.79, 0.13), (-0.86, 0.02), (-0.69, 0.02)]),
        ("front", both((-0.70, -0.105), (-0.52, 0.25))),
        ("rear", both((-0.51, 0.005), (-0.475, 0.22))),
    ],
    "brawler": [
        ("side", [(0.08, -0.135), (-0.335, 0.38), (-0.83, 0.38), (-0.82, -0.125)]),
        ("side", [(-0.857, 0.375), (-0.91, 0.37), (-1.06, 0.005), (-0.89, -0.108)]),
        ("front", both((-0.825, -0.11), (-0.68, 0.39))),
        ("rear", both((-0.79, -0.06), (-0.65, 0.39))),
    ],
    "pip": [
        ("side", [(0.30, 0.005), (0.31, 0.09), (-0.12, 0.445), (-0.596, 0.447), (-0.596, 0.117), (-0.48, 0.01)]),
        ("side", [(-0.74, 0.447), (-1.24, 0.46), (-1.356, 0.195), (-1.22, 0.085), (-0.73, 0.105)]),
        ("front", both((-0.75, 0.005), (-0.64, 0.467))),
        ("rear", both((-0.665, 0.04), (-0.605, 0.44))),
    ],
    "interceptor": [
        ("side", [(0.28, -0.045), (0.285, 0.045), (-0.10, 0.42), (-0.595, 0.42), (-0.638, -0.045)]),
        ("side", [(-0.685, 0.42), (-0.765, 0.425), (-0.955, 0.04), (-0.755, -0.055)]),
        ("front", both((-0.30, -0.015), (-0.37, -0.05), (-0.80, -0.055), (-0.665, 0.45), (-0.31, 0.45), (-0.25, 0.395))),
        ("rear", both((-0.82, -0.045), (-0.72, 0.455))),
    ],
    "hauler": [
        ("side", [(0.575, 0.028), (0.28, 0.575), (0.278, 0.028)]),
        ("side", [(0.234, 0.62), (-0.318, 0.62), (-0.374, 0.467), (-0.374, 0.03), (0.234, 0.03)]),
        ("front", both((-0.90, 0.06), (-0.81, 0.635))),
        ("rear", both((-0.805, 0.125), (-0.735, 0.60))),
    ],
    "stomper": [
        ("side", [(0.40, 0.335), (0.435, 0.40), (0.12, 0.782), (-0.345, 0.782), (-0.385, 0.71), (-0.395, 0.455), (-0.27, 0.335)]),
        ("front", both((-0.67, 0.374), (-0.56, 0.82))),
        ("rear", both((-0.43, 0.50), (-0.41, 0.775))),
    ],
    "glider": [
        ("side", [(0.34, -0.182), (0.355, -0.14), (-0.045, 0.117), (-0.483, 0.117), (-0.56, -0.094), (-0.49, -0.105), (-0.345, -0.182)]),
        ("front", both((-0.285, -0.16), (-0.32, -0.185), (-0.47, -0.187), (-0.32, 0.122))),
    ],
    "sandstorm": [
        ("front", both((-0.225, -0.063), (-0.275, -0.098), (-0.44, -0.078), (-0.465, -0.055), (-0.37, 0.10), (-0.2, 0.118)), (0.5, 1.1)),
    ],
    "freighter": [
        ("side", [(1.91, 0.06), (1.16, 0.85), (1.014, 0.864), (1.13, 0.20), (1.51, 0.186), (1.625, 0.066)]),
        ("front", both((-0.91, 0.035), (-0.91, 0.90))),
    ],
    "inferno": [
        ("side", [(-0.54, -0.1), (-0.715, 0.30), (-1.0, 0.30), (-1.06, -0.015), (-0.985, -0.1)]),
        ("front", both((-0.745, -0.085), (-0.65, 0.32))),
        ("rear", both((-0.74, -0.11), (-0.66, 0.32))),
    ],
    "monarch": [
        ("side", [(0.30, -0.04), (-0.06, 0.41), (-0.75, 0.41), (-0.80, -0.04)]),
        ("side", [(-0.82, 0.40), (-1.03, 0.40), (-1.17, 0.054), (-0.90, -0.035)]),
        ("front", both((-0.85, -0.046), (-0.675, 0.435))),
        ("rear", both((-0.80, -0.02), (-0.68, 0.44))),
    ],
    "apex": [("canopy", [(0.70, -0.378), (0.345, -0.25), (0.17, -0.262), (-0.17, -0.262), (-0.06, -0.352)])],
    "cabbie": [
        ("side", [(0.47, 0.025), (0.505, 0.16), (0.225, 0.60), (-0.558, 0.59), (-0.558, 0.027)]),
        ("side", [(-0.70, 0.59), (-1.23, 0.59), (-1.335, 0.23), (-1.115, 0.02), (-0.70, 0.02)]),
        ("front", both((-0.40, 0.055), (-0.46, 0.03), (-0.80, 0.025), (-0.715, 0.61))),
        ("rear", both((-0.36, 0.06), (-0.42, 0.035), (-0.80, 0.035), (-0.71, 0.60))),
    ],
}


def raster(X, Y, w, h):
    """For triangles in picture coordinates (n x 3 each): yields index, rows, columns, barycentrics of the pixels in."""
    for i in range(len(X)):
        x, y = X[i], Y[i]
        x0, x1 = int(max(0, math.floor(x.min() - 1))), int(min(w - 1, math.ceil(x.max() + 1)))
        y0, y1 = int(max(0, math.floor(y.min() - 1))), int(min(h - 1, math.ceil(y.max() + 1)))
        d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(d) < 1e-9 or x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / d
        b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / d
        yield i, y0, x0, a, b, 1 - a - b


def distance(poly, p):
    """Signed distance (in: +) of points to an outline."""
    q = np.array(poly, float)
    best, inside = np.full(p.shape[:-1], 1e9), np.zeros(p.shape[:-1], bool)
    for a, b in zip(q, np.roll(q, -1, 0)):
        e, r = b - a, p - a
        t = np.clip((r @ e) / (e @ e), 0, 1)
        best = np.minimum(best, np.linalg.norm(r - t[..., None] * e, axis=-1))
        cross = (a[1] > p[..., 1]) != (b[1] > p[..., 1])
        with np.errstate(divide="ignore", invalid="ignore"):
            inside ^= cross & (p[..., 0] < (b[0] - a[0]) * (p[..., 1] - a[1]) / (b[1] - a[1]) + a[0])
    return np.where(inside, best, -best)


def snapped(poly, lum, seen, to_px):
    """Each edge moved (up to 12 mm, square to itself) onto the darkest line along it."""
    q = np.array(poly, float)
    mid = q.mean(0)
    lines, moved = [], []
    for a, b in zip(q, np.roll(q, -1, 0)):
        e = (b - a) / np.linalg.norm(b - a)
        n = np.array([-e[1], e[0]])
        n = n if n @ (a - mid) > 0 else -n  # outward
        t = np.linspace(0.08, 0.92, 60)[:, None]
        pts = a + (b - a) * t
        best = (1e9, 0.0)
        for o in np.arange(-0.012, 0.0121, 0.002):
            c, r = to_px(pts + n * o)
            c, r = np.clip(c, 0, lum.shape[1] - 1), np.clip(r, 0, lum.shape[0] - 1)
            ok = seen[r, c]
            if ok.sum() < 12:
                continue
            best = min(best, (np.median(lum[r, c][ok]) + 0.6 * abs(o), o))
        moved.append(best[1])
        lines.append((a + n * best[1], e))
    out = []
    for (p, d), (q_, f) in zip([lines[-1], *lines[:-1]], lines):
        m = np.array([d, -f]).T
        if abs(np.linalg.det(m)) < 0.05:
            out.append(q_)
            continue
        out.append(p + d * np.linalg.solve(m, q_ - p)[0])
    return np.array(out), moved


def glaze(cid):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(CARS, f"{cid}.glb"))
    o = next(q for q in bpy.data.objects if q.type == "MESH")
    me = o.data
    me.calc_loop_triangles()
    co = np.array([o.matrix_world @ v.co for v in me.vertices])
    V = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)  # the game's frame
    T = V[np.array([t.vertices[:] for t in me.loop_triangles])]
    UV = np.array([tuple(q.uv) for q in me.uv_layers[0].data])[np.array([t.loops[:] for t in me.loop_triangles])]
    img = next(i for i in bpy.data.images if i.size[0])
    W, H = img.size
    alb = np.array(img.pixels[:], np.float32).reshape(H, W, -1)[::-1, :, :3]
    path = os.path.join(CARS, f"{cid}_mask.webp")
    old = np.asarray(Image.open(path).convert("RGB"), np.float32) / 255
    zones = old - old.min(2, keepdims=True)
    zones = np.clip(zones / np.maximum(0.05, 1 - old.min(2, keepdims=True)), 0, 1)  # (glass from an earlier run off)
    S = zones.shape[0]
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    area = np.linalg.norm(N, axis=1) / 2
    N = N / np.maximum(area[:, None] * 2, 1e-12)
    mid = T.mean(1)

    # every mask texel's place and facing on the car
    where, facing, hit = np.zeros((S, S, 3), np.float32), np.zeros((S, S, 3), np.float32), np.full((S, S), -1.0, np.float32)
    for i, y0, x0, a, b, c in raster(UV[:, :, 0] * S, (1 - UV[:, :, 1]) * S, S, S):
        near = np.minimum(np.minimum(a, b), c)
        # (a texel or two past an island's edge as well: what filtering reads)
        sl = np.s_[y0 : y0 + a.shape[0], x0 : x0 + a.shape[1]]
        px = 2 * abs((UV[i, 1, 0] - UV[i, 0, 0]) * (UV[i, 2, 1] - UV[i, 0, 1]) - (UV[i, 2, 0] - UV[i, 0, 0]) * (UV[i, 1, 1] - UV[i, 0, 1])) ** 0.5
        m = (near > -min(0.5, 2.5 / max(1.0, px * S / 2))) & (np.minimum(near, 0) > hit[sl])
        if m.any():
            hit[sl][m] = np.minimum(near, 0)[m] + 1e-6
            where[sl][m] = (a[..., None] * T[i, 0] + b[..., None] * T[i, 1] + c[..., None] * T[i, 2])[m]
            facing[sl][m] = N[i]
    on = hit > -1
    glass = np.zeros((S, S), np.float32)
    planes, tops, lows, shots = {}, [], [], []
    for view, rough, *deep_ in WINDOWS[cid]:
        flanks = (1, -1) if view in ("side", "canopy") else (1,)
        for s in flanks:
            if view == "canopy":
                face, axes = np.array([s * 0.5, 0.8, 0.2]), (2, 1)
            else:
                face, axes = {"side": (np.array([s, 0, 0]), (2, 1)), "front": (np.array([0, 0.3, 1]), (0, 1)), "rear": (np.array([0, 0.3, -1]), (0, 1))}[view]
            face = face / np.linalg.norm(face)
            uv = mid[:, axes]
            cand = (distance(rough, uv) > 0.01) & (N @ face > 0.35)
            if deep_:
                cand &= (mid[:, 2] > deep_[0][0]) & (mid[:, 2] < deep_[0][1])
            if view == "canopy":
                cand &= mid[:, 0] * s > -0.02
            if not cand.any():
                print(f"  {cid} {view}: nothing there")
                continue
            # its plane: the one most of the surface in the outline lies in
            best = (0, None)
            for i in np.flatnonzero(cand)[np.argsort(-area[cand])[:60]]:
                near = cand & (np.abs((mid - mid[i]) @ N[i]) < 0.02) & (N @ N[i] > 0.9)
                if area[near].sum() > best[0]:
                    best = (area[near].sum(), near)
            near = best[1]
            n = (N[near] * area[near, None]).sum(0)
            n /= np.linalg.norm(n)
            c = (mid[near] * area[near, None]).sum(0) / area[near].sum()
            thick, turn = (0.12, 0.2) if view == "canopy" else (0.05, 0.6)
            # (a screen bends back toward its sides)
            bend = lambda p: thick + (0.14 * np.minimum(1, np.abs(p[..., 0]) / 0.75) ** 2 if view in ("front", "rear") else 0)
            keep = (np.abs((mid - c) @ n) < bend(mid)) & (N @ n > turn)
            # the albedo of that surface square on, and the outline moved onto its seals
            lo, hi = np.min(rough, 0) - 0.06, np.max(rough, 0) + 0.06
            w, h = int((hi[0] - lo[0]) * K), int((hi[1] - lo[1]) * K)
            pic, seen, deep = np.zeros((h, w, 3), np.float32), np.zeros((h, w), bool), np.full((h, w), -1e9)
            idx = np.flatnonzero(keep)
            X, Y = (T[idx][:, :, axes[0]] - lo[0]) * K, (hi[1] - T[idx][:, :, axes[1]]) * K
            for j, y0, x0, a, b, g in raster(X, Y, w, h):
                t = idx[j]
                sl = np.s_[y0 : y0 + a.shape[0], x0 : x0 + a.shape[1]]
                z = (a[..., None] * T[t, 0] + b[..., None] * T[t, 1] + g[..., None] * T[t, 2]) @ n
                m = (a >= 0) & (b >= 0) & (g >= 0) & (z > deep[sl])
                if m.any():
                    u = a * UV[t, 0, 0] + b * UV[t, 1, 0] + g * UV[t, 2, 0]
                    v = a * UV[t, 0, 1] + b * UV[t, 1, 1] + g * UV[t, 2, 1]
                    deep[sl][m], seen[sl][m] = z[m], True
                    pic[sl][m] = alb[np.clip(((1 - v[m]) * H).astype(int), 0, H - 1), np.clip((u[m] * W).astype(int), 0, W - 1)]
            to_px = lambda p: (((p[:, 0] - lo[0]) * K).astype(int), ((hi[1] - p[:, 1]) * K).astype(int))
            poly, moved = (np.array(rough), [0]) if view == "canopy" or deep_ else snapped(rough, pic.max(2), seen, to_px)
            if s == 1:
                shots.append((view, pic, poly, lo, hi))
                print(f"  {cid} {view}: edges moved up to {max(abs(float(m)) for m in moved) * 100:.1f} cm, plane {n.round(2).tolist()}, {best[0]:.2f} m2")
            # into the mask, by the distance on the surface (the view's foreshortening taken out along its slope)
            d = np.zeros((S, S), np.float32)
            t = on & (np.abs((where - c) @ n) < bend(where)) & (facing @ n > turn * 0.5)
            if view == "canopy":
                t &= where[..., 0] * s > -0.03
            d[t] = np.clip(0.5 + distance(poly, where[t][:, axes]) / (2 * RAMP), 0, 1)
            # (the little walls a pane is let into: rubber too)
            wall = on & ~t & (np.abs((where - c) @ n) < bend(where) + 0.02) & (np.abs(facing @ n) < 0.75)
            if view == "side":
                wall &= where[..., 0] * s > 0.3
            e = distance(poly, where[wall][:, axes])
            d[wall] = np.where(np.abs(e) < 0.02, 0.3, 0)
            glass = np.maximum(glass, d)
            tops.append(poly[:, 1].max())
            lows.append(poly[:, 1].min())
            if s == 1 and view != "canopy" and (view not in planes or best[0] > planes[view][0]):
                planes[view] = (best[0], n)
    k = glass[..., None]
    # (white is glass: the zones step aside for it)
    out = np.clip(zones * (1 - k) + k, 0, 1)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(path, quality=94, method=6)
    if REVIEW:
        os.makedirs(REVIEW, exist_ok=True)
        ims = []
        for view, pic, poly, lo, hi in shots:
            I = Image.fromarray((np.clip(pic * 1.8, 0, 1) * 255).astype(np.uint8)).resize((pic.shape[1] * 2, pic.shape[0] * 2))
            pts = [((x - lo[0]) * K * 2, (hi[1] - y) * K * 2) for x, y in poly]
            ImageDraw.Draw(I).line([*pts, pts[0]], fill=(255, 60, 200), width=2)
            ims.append(I)
        R = Image.new("RGB", (sum(i.width for i in ims) + 10 * len(ims), max(i.height for i in ims)), "#303030")
        x = 0
        for i in ims:
            R.paste(i, (x, 0))
            x += i.width + 10
        R.save(os.path.join(REVIEW, f"{cid}.jpg"), quality=88)
    r = lambda v: [round(float(q), 3) for q in v]
    info = {"y": r((min(lows), max(tops))), **{v: r(n) for v, (_, n) in planes.items()}}
    print(f"CAR {cid}: {(glass > 0.5).mean():.1%} of the mask is glass, {os.path.getsize(path) // 1024} kB")
    return info


def run(cars):
    data = json.load(open(DATA)) if os.path.exists(DATA) else {}
    data["_about"] = ("The cars' windows, written by tools/blender/car_glass.py: `y` their lowest and highest point, and the way "
                      "the side (left), front and rear glass faces (car frame). A car without a view there has no such glass.")
    for c in cars:
        data[c] = glaze(c)
    with open(DATA, "w") as f:
        f.write("{\n" + ",\n".join(f"  {json.dumps(k)}: {json.dumps(v)}" for k, v in data.items()) + "\n}\n")


if __name__ == "__main__":
    run((sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) or list(WINDOWS))
