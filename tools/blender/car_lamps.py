"""Finds each car's lamps and writes them to data/carlights.json, which the body shader (src/view/carPaint.ts: the lenses),
the halos and the light on the road (src/view/carLamps.ts) and the headlights' beams (src/view/arenaLights.ts) read.

blender -b --python tools/blender/car_lamps.py -- [car ...]      (car_build.py runs it after a rebuild)

The lamps are painted on the models' textures, not parts of their own. LAMPS has a rough box round the left one of each
pair on a square-on view (x, y, half width, half height in metres, car frame; x 0: one lamp in the middle). The box is
fitted to the bright lens found there and its depth measured, so that a push bar in front of it stays unlit. `made`: the
model has no lamp there, the box is drawn as it is given.
"""
import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from car_glass import CARS, ROOT, WINDOWS, raster  # noqa: E402

DATA = os.path.join(ROOT, "data", "carlights.json")
K = 400

# kind, (x, y, half w, half h), corner radius, and: slope (height gained a metre outward), made, light (its colour),
# lens (flutes: upright ribs, bowl: a round reflector, bar: one strip, grid: small squares, slats: lit between louvres,
# blade: the edge of a thin plate); way: where it shines, if not where its surface faces
LAMPS = {
    "vortex": ("cool", [
        ("head", (0.605, -0.348, 0.20, 0.033), 0.015, {"lens": "bar"}),
        ("tail", (0, -0.23, 0.77, 0.026), 0.012, {"lens": "bar"}),
    ]),
    "brawler": ("warm", [
        ("head", (0.695, -0.305, 0.15, 0.056), 0.012, {"lens": "flutes"}),
        ("tail", (0.645, -0.297, 0.215, 0.048), 0.012, {"lens": "grid"}),
    ]),
    "pip": ("warm", [
        ("head", (0.54, -0.23, 0.137, 0.058), 0.014, {"lens": "flutes"}),
        ("head", (0.727, -0.23, 0.032, 0.056), 0.012, {"lens": "flutes"}),
        ("tail", (0.60, -0.18, 0.096, 0.095), 0.014, {"lens": "grid"}),
        ("reverse", (0.765, -0.23, 0.035, 0.04), 0.01, {"lens": "flutes", "made": True}),
    ]),
    "interceptor": ("cool", [
        ("head", (0.655, -0.262, 0.195, 0.048), 0.014, {"lens": "flutes"}),
        ("tail", (0.635, -0.224, 0.222, 0.05), 0.014, {"lens": "grid"}),
    ]),
    "hauler": ("warm", [
        ("head", (0.675, -0.17, 0.165, 0.033), 0.012, {"lens": "flutes"}),
        ("tail", (0.905, -0.27, 0.075, 0.13), 0.014, {"lens": "grid"}),
    ]),
    "stomper": ("warm", [
        ("head", (0.55, 0.147, 0.135, 0.036), 0.012, {"lens": "flutes"}),
        ("tail", (0.64, 0.13, 0.078, 0.08), 0.016, {"lens": "grid"}),
    ]),
    "glider": ("cool", [
        ("head", (0.70, -0.507, 0.12, 0.036), 0.012, {"lens": "bar"}),
        ("head", (0.885, -0.507, 0.036, 0.036), 0.01, {"lens": "bar"}),
        ("tail", (0.80, -0.27, 0.145, 0.058), 0.014, {"lens": "slats", "made": True}),
    ]),
    "sandstorm": ("cool", [
        ("head", (0.51, -0.36, 0.105, 0.04), 0.015, {"lens": "bar", "slope": 0.2}),
        ("head", (0.29, 0.76, 0.10, 0.045), 0.012, {"lens": "flutes"}),
        ("tail", (0.295, -0.393, 0.10, 0.042), 0.014, {"lens": "grid"}),
    ]),
    "freighter": ("cool", [
        ("head", (0.63, -0.275, 0.16, 0.05), 0.014, {"lens": "flutes"}),
        ("tail", (0.908, 0.14, 0.06, 0.275), 0.016, {"lens": "grid"}),
    ]),
    "inferno": ("warm", [
        ("head", (0.595, -0.232, 0.108, 0.108), 0.108, {"lens": "bowl"}),
        ("tail", (0.59, -0.355, 0.145, 0.043), 0.014, {"lens": "grid"}),
    ]),
    "monarch": ("warm", [
        ("head", (0.735, -0.232, 0.145, 0.036), 0.012, {"lens": "flutes"}),
        ("head", (0.74, -0.565, 0.075, 0.026), 0.01, {"lens": "flutes"}),
        ("tail", (0.87, -0.02, 0.026, 0.068), 0.01, {"lens": "grid"}),
        ("tail", (0.87, -0.175, 0.026, 0.06), 0.01, {"lens": "grid", "made": True}),
    ]),
    "apex": ("cool", [
        ("head", (0.056, -0.625, 0.044, 0.044), 0.044, {"lens": "bowl", "made": True}),
        ("head", (0.752, -0.665, 0.02, 0.115), 0.004, {"lens": "blade", "made": True, "way": [0.1, 0.3, 0.95]}),
        ("tail", (0, -0.617, 0.042, 0.026), 0.008, {"lens": "grid", "made": True}),
        ("tail", (0.61, -0.12, 0.02, 0.17), 0.004, {"lens": "blade", "made": True}),
    ]),
    "cabbie": ("warm", [
        ("head", (0.66, -0.2, 0.115, 0.065), 0.014, {"lens": "flutes"}),
        ("tail", (0.66, -0.158, 0.12, 0.075), 0.014, {"lens": "grid"}),
        ("reverse", (0.655, -0.39, 0.09, 0.02), 0.01, {"lens": "bar", "made": True}),
    ]),
}


def load(cid):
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
    return T, UV, np.array(img.pixels[:], np.float32).reshape(H, W, -1)[::-1, :, :3]


def surface(T, N, UV, alb, way, box):
    """Every spot of the car facing `way` inside a box: x, y, z, how bright its paint is, its normal."""
    x0, x1, y0, y1 = box
    idx = np.flatnonzero(
        (N[:, 2] * way > 0.2) & (T[:, :, 0].max(1) > x0) & (T[:, :, 0].min(1) < x1) & (T[:, :, 1].max(1) > y0) & (T[:, :, 1].min(1) < y1)
    )
    H, W = alb.shape[:2]
    out = []
    X, Y = (T[idx][:, :, 0] - x0) * K, (y1 - T[idx][:, :, 1]) * K
    for j, r0, c0, a, b, c in raster(X, Y, int((x1 - x0) * K), int((y1 - y0) * K)):
        t = idx[j]
        m = (a >= 0) & (b >= 0) & (c >= 0)
        if not m.any():
            continue
        w = np.stack([a[m], b[m], c[m]], 1)
        p, uv = w @ T[t], w @ UV[t]
        lum = alb[np.clip(((1 - uv[:, 1]) * H).astype(int), 0, H - 1), np.clip((uv[:, 0] * W).astype(int), 0, W - 1), 1]
        out.append(np.column_stack([p, lum, np.repeat(N[t][None], len(p), 0)]))
    return np.concatenate(out) if out else np.zeros((0, 7))


def measure(cid):
    T, UV, alb = load(cid)
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    N /= np.maximum(np.linalg.norm(N, axis=1)[:, None], 1e-12)
    light, lamps = LAMPS[cid]
    out = []
    for kind, (x, y, hw, hh), r, more in lamps:
        way = 1 if kind == "head" else -1
        made, slope = more.get("made", False), more.get("slope", 0)
        pad = 0 if made else 0.025
        S = surface(T, N, UV, alb, way, (x - hw - pad, x + hw + pad, y - hh - pad - abs(slope) * hw, y + hh + pad + abs(slope) * hw))
        flat = S[:, 1] - slope * (S[:, 0] - x)
        near = S[(np.abs(flat - y) < hh + pad)]
        lens = near if made else near[near[:, 3] > 0.72]
        if len(lens) < 20:
            raise SystemExit(f"{cid} {kind} at {x}, {y}: no lens there ({len(lens)} spots)")
        # (the lens is what most of it lies in: not the bar before it, not the wall behind)
        z = np.median(lens[:, 2])
        if made:
            cell = np.round(lens[:, :2] / 0.005).astype(int)
            top = {}
            for key, d in zip(map(tuple, cell), lens[:, 2] * way):
                top[key] = max(top.get(key, -9), d)
            z = np.median(list(top.values())) * way
        lens = lens[np.abs(lens[:, 2] - z) < (0.2 if made else 0.12)]
        if not made:
            fy = lens[:, 1] - slope * (lens[:, 0] - x)
            (x0, x1), (y0, y1) = np.percentile(lens[:, 0], (0.7, 99.3)), np.percentile(fy, (0.7, 99.3))
            if x == 0:
                x1 = max(x1, -x0)
                x0 = -x1
            # (never further than the box can be wrong: chrome beside a lens is as bright)
            x0, x1 = np.clip(x0, x - hw - 0.012, x - hw + 0.012), np.clip(x1, x + hw - 0.012, x + hw + 0.012)
            y0, y1 = np.clip(y0, y - hh - 0.012, y - hh + 0.012), np.clip(y1, y + hh - 0.012, y + hh + 0.012)
            fit = ((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2)
            off = max(abs(p - q) for p, q in zip(fit, (x, y, hw, hh)))
            print(f"  {cid} {kind}: box moved by up to {off * 100:.1f} cm")
            x, y, hw, hh = fit[0], fit[1] + slope * (fit[0] - x), fit[2], fit[3]
        n = lens[:, 4:].mean(0)
        n = more.get("way", n / np.linalg.norm(n))
        f = lambda v: round(float(v), 3)
        out.append({
            "kind": kind, "n": 1 if x == 0 else 2, "at": [f(x), f(y), f(np.median(lens[:, 2]))], "half": [f(hw), f(hh)],
            "z": [f(lens[:, 2].min() - 0.012), f(lens[:, 2].max() + 0.012)], "round": f(min(r, hw, hh)), "slope": slope,
            "way": [f(v) for v in n], "lens": more["lens"], **({"made": True} if made else {}),
        })
        print(f"LAMP {cid} {json.dumps(out[-1])}")
    return {"light": light, "lamps": out}


def run(cars):
    data = json.load(open(DATA)) if os.path.exists(DATA) else {}
    data["_about"] = (
        "The cars' lamps, written by tools/blender/car_lamps.py (docs/handoff/carlights.md). Car frame, metres: `at` the "
        "middle of the left one (n 2: the other is its mirror image; n 1: one, in the middle), `half` its half width and "
        "height, `slope` height gained a metre outward, `z` the depths its lens lies between, `way` the way it faces. "
        "`made`: the model has no lens painted there."
    )
    for c in cars:
        data[c] = measure(c)
    # (`skins`, what the special skins have different, is written by hand and kept)
    rows = lambda v, pad: "{\n" + ",\n".join(f"{pad}  {json.dumps(a)}: {json.dumps(b)}" for a, b in v.items()) + f"\n{pad}}}"
    with open(DATA, "w") as f:
        f.write("{\n" + ",\n".join(f"  {json.dumps(k)}: {rows(v, '  ') if k == 'skins' else json.dumps(v)}" for k, v in data.items()) + "\n}\n")


if __name__ == "__main__":
    run((sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) or list(WINDOWS))
