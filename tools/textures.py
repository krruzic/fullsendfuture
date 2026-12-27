#!/usr/bin/env python3
"""Arena texture pipeline (docs/textures-plan.md): fal 2x2 sheets (runs/gen/<sheet>.png) -> seamless layers ->
derived maps -> KTX2 array textures for the arena shader.

  python3 tools/textures.py [group ...]      group = shared | <arena> (default: all of data/textures.json)
  python3 tools/textures.py --pack [group ...]  only repack the arrays from assets/textures (after tools/facades.py)
  python3 tools/textures.py --even <group>/<layer>  take the tile-wide shade out of a source layer, repack its group

Per layer: cut from its quadrant (gutters found by darkness), made seamless by image quilting (the overlapping edge
strips are joined along the minimum-error cut, so grids and bricks don't ghost), 1024 px. Albedo alpha = emissive
mask (rule from data/textures.json). Normal + roughness map (512 px): RG = normal xy from blurred luminance, B =
roughness. Sources (albedo + emissive alpha) go to assets/textures/<group>/*.webp, arrays to public/textures/<group>_{alb,nrm}.ktx2 (layer
order = the order of the group's layers in the json). Needs PIL + numpy and KTX-Software's toktx (KTX_HOME or
~/.local/opt/KTX-Software-*).
"""
import colorsys, glob, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "data/textures.json")))
SIZE, NSIZE = 1024, 512


def toktx():
    home = os.environ.get("KTX_HOME") or (glob.glob(os.path.expanduser("~/.local/opt/KTX-Software-*")) or [""])[0]
    return os.path.join(home, "bin/toktx"), os.path.join(home, "lib")


def cells(img):
    """Four quadrant boxes, split at the darkest band near the middle of each axis."""
    a = np.asarray(img.convert("L"), dtype=np.float32)
    h, w = a.shape

    def split(profile, n):
        lo, hi = int(n * 0.4), int(n * 0.6)
        seg = profile[lo:hi]
        dark = np.where(seg < seg.min() + 6)[0]
        return lo + int(dark.min()), lo + int(dark.max())

    x0, x1 = split(a.mean(axis=0), w)
    y0, y1 = split(a.mean(axis=1), h)
    m = int(min(w, h) * 0.012)
    return [(m, m, x0 - m, y0 - m), (x1 + m, m, w - m, y0 - m), (m, y1 + m, x0 - m, h - m), (x1 + m, y1 + m, w - m, h - m)]


def cut_path(err):
    """Vertical minimum-error path through err (rows x cols): the column per row."""
    h, w = err.shape
    cost = err.copy()
    for y in range(1, h):
        prev = cost[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]])
        right = np.concatenate([prev[1:], [np.inf]])
        cost[y] += np.minimum(np.minimum(left, prev), right)
    path = np.zeros(h, dtype=int)
    path[-1] = int(np.argmin(cost[-1]))
    for y in range(h - 2, -1, -1):
        c = path[y + 1]
        lo, hi = max(0, c - 1), min(w, c + 2)
        path[y] = lo + int(np.argmin(cost[y, lo:hi]))
    return path


def wrap_x(a):
    """Make columns wrap: overlap the right strip with the left strip, join on the best cut, drop the overlap."""
    h, w, _ = a.shape
    best = None
    for frac in (0.06, 0.08, 0.1, 0.12, 0.14, 0.16):
        b = int(w * frac)
        e = ((a[:, w - b :] - a[:, :b]) ** 2).sum(axis=2).mean()
        if best is None or e < best[0]:
            best = (e, b)
    b = best[1]
    o1, o2 = a[:, w - b :], a[:, :b]
    path = cut_path(((o1 - o2) ** 2).sum(axis=2))
    cols = np.arange(b)[None, :]
    t = np.clip((cols - path[:, None] + 2) / 4.0, 0, 1)[:, :, None]  # 4 px feather across the cut
    merged = o1 * (1 - t) + o2 * t
    return np.concatenate([merged, a[:, b : w - b]], axis=1)


def seamless(img):
    a = np.asarray(img.convert("RGB"), dtype=np.float32)
    a = wrap_x(a)
    a = wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2)
    return Image.fromarray(np.ascontiguousarray(np.clip(a, 0, 255).astype(np.uint8))).resize((SIZE, SIZE), Image.LANCZOS)


def seam_score(img):
    a = np.asarray(img.convert("L"), dtype=np.float32)
    inner = np.abs(np.diff(a, axis=1)).mean()
    edge = np.abs(a[:, 0] - a[:, -1]).mean()
    return edge / max(inner, 1e-3)


def emissive(img, rule):
    a = np.asarray(img.convert("RGB"), dtype=np.float32) / 255
    lum = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    if not rule:
        return np.zeros(lum.shape, np.float32)
    if "lum" in rule:
        t = rule["lum"]
        return np.clip((lum - t) / 0.15, 0, 1)
    if "all" in rule:
        return np.clip((lum - rule["all"]) * 1.4, 0, 1)
    if "hue" in rule:
        mx, mn = a.max(axis=2), a.min(axis=2)
        s = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        d = np.maximum(mx - mn, 1e-4)
        h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
        h0, h1 = rule["hue"]
        inh = (h >= h0) & (h <= h1)
        m = inh * np.clip((s - rule["sat"]) / 0.2, 0, 1) * np.clip((mx - rule["val"]) / 0.2, 0, 1)
        return m.astype(np.float32)
    return np.zeros(lum.shape, np.float32)


def normal_rough(img, spec):
    small = img.convert("L").resize((NSIZE, NSIZE), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.2))
    h = np.asarray(small, dtype=np.float32) / 255
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    k = spec.get("bump", 1) * 6
    n = np.stack([-gx * k, gy * k, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    rough = np.clip(spec.get("rough", 0.6) + (0.5 - h) * 0.3, 0.02, 1)
    out = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, rough], axis=2)
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB")


def even(path):
    """Takes the shade out of a source layer that runs across the whole tile (a gradient, darker borders): seamless to
    the pixel, it still drew a step at every repeat. The grain, the stains' edges and the mean stay."""
    img = Image.open(path).convert("RGBA")
    a = np.asarray(img, dtype=np.float32).copy()
    lum = a[..., :3].mean(axis=2)

    def low(v, sigma):  # a wrapped gaussian
        for ax in range(v.ndim):
            n = v.shape[ax]
            f = np.exp(-2 * (np.pi * np.fft.fftfreq(n) * sigma) ** 2)
            v = np.fft.ifft(np.fft.fft(v, axis=ax) * f.reshape([-1 if k == ax else 1 for k in range(v.ndim)]), axis=ax).real
        return v

    flat = lum.copy()
    flat *= lum.mean() / low(flat.mean(axis=1), 5)[:, None]
    flat *= lum.mean() / low(flat.mean(axis=0), 5)[None, :]
    flat *= lum.mean() / low(flat, 70)
    a[..., :3] = np.clip(a[..., :3] * (flat / np.maximum(lum, 1e-3))[..., None], 0, 255)
    Image.fromarray(np.round(a).astype(np.uint8)).save(path, quality=92, method=6, exact=True)


def group_cfg(name):
    return CFG["shared"] if name == "shared" else CFG["arenas"][name]


def build(name):
    g = group_cfg(name)
    src = os.path.join(ROOT, "assets/textures", name)
    os.makedirs(src, exist_ok=True)
    order = []
    for sheet, names in g["sheets"].items():
        path = os.path.join(ROOT, "runs/gen", sheet + ".png")
        img = Image.open(path).convert("RGB")
        for nm, box in zip(names, cells(img)):
            if nm.startswith("-"):  # quadrant no longer used (its layer is composed elsewhere, tools/facades.py)
                continue
            tile = img.crop(box)
            spec = g["layers"][nm]
            before = seam_score(tile)
            # modules (facade cells framed on every edge) are used whole, not wrapped
            tile = tile.resize((SIZE, SIZE), Image.LANCZOS) if spec.get("module") else seamless(tile)
            alb = tile.copy()
            alb.putalpha(Image.fromarray((emissive(tile, spec.get("emit")) * 255).astype(np.uint8)))
            alb.save(os.path.join(src, nm + ".webp"), quality=88, method=6, exact=True)
            print(f"  {name}/{nm}: seam {before:.2f} -> {seam_score(tile):.2f}")
            order.append(nm)
    pack(name, [k for k, v in g["layers"].items() if not v.get("atlas")])


def pack(name, layers):
    tool, lib = toktx()
    env = dict(os.environ, LD_LIBRARY_PATH=lib)
    src = os.path.join(ROOT, "assets/textures", name)
    out = os.path.join(ROOT, "public/textures")
    os.makedirs(out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        albs, nrms = [], []
        for nm in layers:
            a = os.path.join(tmp, nm + ".png")
            Image.open(os.path.join(src, nm + ".webp")).convert("RGBA").save(a)
            n = os.path.join(tmp, nm + "_n.png")
            spec = group_cfg(name)["layers"][nm]
            pre = os.path.join(src, nm + ".nrm.webp")  # composed layers bring their own normal / roughness
            if os.path.exists(pre):
                Image.open(pre).convert("RGB").resize((NSIZE, NSIZE), Image.LANCZOS).save(n)
            else:
                normal_rough(Image.open(os.path.join(src, nm + ".webp")).convert("RGB"), spec).save(n)
            albs.append(a)
            nrms.append(n)
        common = ["--t2", "--genmipmap", "--layers", str(len(layers))]
        subprocess.run(
            [tool, *common, "--encode", "etc1s", "--clevel", "2", "--qlevel", "200", "--assign_oetf", "srgb",
             os.path.join(out, name + "_alb.ktx2"), *albs], check=True, env=env)
        subprocess.run(
            [tool, *common, "--encode", "uastc", "--uastc_quality", "1", "--uastc_rdo_l", "1.0", "--zcmp", "18", "--assign_oetf", "linear",
             "--target_type", "RGB", os.path.join(out, name + "_nrm.ktx2"), *nrms], check=True, env=env)
    for f in (name + "_alb.ktx2", name + "_nrm.ktx2"):
        print(f"  public/textures/{f}: {os.path.getsize(os.path.join(out, f)) / 1e6:.2f} MB")


if __name__ == "__main__":
    if "--even" in sys.argv:
        gname, layer = sys.argv[-1].split("/")
        even(os.path.join(ROOT, "assets/textures", gname, layer + ".webp"))
        sys.argv = [sys.argv[0], "--pack", gname]
    only_pack = "--pack" in sys.argv
    groups = [a for a in sys.argv[1:] if not a.startswith("--")] or ["shared", *CFG["arenas"].keys()]
    for gname in groups:
        print(gname)
        if only_pack:
            pack(gname, [k for k, v in group_cfg(gname)["layers"].items() if not v.get("atlas")])
        else:
            build(gname)
