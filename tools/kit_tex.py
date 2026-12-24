#!/usr/bin/env python3
"""The in-play structure materials (docs/handoff/textures3.md "Round two"): cuts the 3 x 3 sheets of
tools/prompts/tex4 (runs/gen/<sheet>_k.png, with a height map painted over each: _kh.png) into
assets/textures/<arena>/k_<name>.webp (albedo; alpha = where paint is gone, for layers whose pbr metalness is negative)
and .nrm.webp (normal from the height map, roughness from the albedo). data/kittex.json says what each is (metres,
pbr, how it wraps, which layer's level it takes); its layers and skins are written into data/textures.json.

  python3 tools/kit_tex.py [arena ...] [--cfg]      --cfg: only write textures.json
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T

R = T.ROOT
KIT = json.load(open(f"{R}/data/kittex.json"))
SHEETS = json.load(open(f"{R}/tools/prompts/tex4/sheets.json"))
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)


def gutters(g, ax):
    p = g.mean(axis=ax)
    n = len(p)
    cuts = []
    for t in (1 / 3, 2 / 3):
        lo, hi = int(n * (t - 0.05)), int(n * (t + 0.05))
        k = lo + int(np.argmin(p[lo:hi]))
        a = b = k
        lim = p[k] + 14
        while a > lo and p[a - 1] < lim: a -= 1
        while b < hi and p[b + 1] < lim: b += 1
        cuts.append((a, b))
    first = next(i for i in range(n) if p[i] > 30)
    last = next(i for i in range(n - 1, 0, -1) if p[i] > 30)
    return [(first, cuts[0][0]), (cuts[0][1], cuts[1][0]), (cuts[1][1], last)]


def cell(sheet, k):
    im = Image.open(f"{R}/runs/gen/{sheet}_k.png").convert("RGB")
    h = Image.open(f"{R}/runs/gen/{sheet}_kh.png").convert("L").resize(im.size, Image.LANCZOS)
    g = np.asarray(im.convert("L"), dtype=np.float32)
    xs, ys = gutters(g, 0), gutters(g, 1)
    (x0, x1), (y0, y1) = xs[k % 3], ys[k // 3]
    m = 14
    box = (x0 + m, y0 + m, x1 - m, y1 - m)
    a = np.asarray(im.crop(box), dtype=np.float32)
    return np.dstack([a, np.asarray(h.crop(box), dtype=np.float32)])


def blur(a, s):
    n, m = a.shape
    f, g = np.fft.fftfreq(n) * n, np.fft.fftfreq(m) * m
    w = np.exp(-(f[:, None] ** 2 + g[None, :] ** 2) / (2 * s * s))
    return np.fft.ifft2(np.fft.fft2(a) * w).real


lum_of = lambda c: c @ np.array([0.2126, 0.7152, 0.0722])


def size(a, n):
    return np.dstack([np.asarray(Image.fromarray(a[..., c]).resize((n, n), Image.LANCZOS)) for c in range(a.shape[2])])


def source(name):
    """arena / layer -> (sheet, cell): the corrected sheet wins."""
    for sh in ("more", "fix", "walls"):
        for i, (n, _) in enumerate(SHEETS[sh + "_k"]["cells"]):
            if n == name: return sh, i
    ar, nm = name.split(".")
    return ar + "", [c[0] for c in SHEETS[ar + "_k"]["cells"]].index(nm)


def cut(ar, nm, o):
    a = cell(*source(f"{ar}.{nm}"))
    if o.get("fit") != "whole":
        a = T.wrap_x(a) if o.get("fit") != "y" else a
        a = T.wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2) if o.get("fit") != "x" else a
    a = size(np.ascontiguousarray(a), T.SIZE)
    c = np.clip(lin(np.clip(a[..., :3], 0, 255) / 255), 1e-4, 1)
    # slow light over the cell out (not its pattern): each channel's lowest frequencies, most of the way
    lum = c @ np.array([0.2126, 0.7152, 0.0722])
    slow = np.clip(blur(lum, 1.2) / lum.mean(), 0.4, 2.5)
    c = c / (slow[..., None] ** 0.85)
    if "sat" in o: c = lum_of(c)[..., None] * (1 - o["sat"]) + c * o["sat"]
    rgb = np.clip(srgb(c), 0, 1)
    alpha = np.zeros(lum.shape)
    if o["pbr"][1] < 0:
        # paint gone: far from the layer's paint colour in hue / saturation
        mid = np.median(rgb.reshape(-1, 3), axis=0)
        ch = lambda v: v - v.mean(axis=-1, keepdims=True)
        d = np.linalg.norm(ch(rgb) - ch(mid), axis=2)
        t = max(0.05, 0.45 * np.linalg.norm(ch(mid)))
        alpha = np.clip((d - t) / 0.08, 0, 1)
        # (rust is not bare metal: only what is grey)
        alpha *= np.clip(1.4 - 6 * (rgb.max(axis=2) - rgb.min(axis=2)), 0, 1)
    out = f"{R}/assets/textures/{ar}/k_{nm}"
    Image.fromarray((np.dstack([rgb, alpha]) * 255 + 0.5).astype(np.uint8), "RGBA").save(out + ".webp", quality=90, method=6, exact=True)
    # normal: the painted relief, a little of the albedo's own grain on top
    h = np.asarray(Image.fromarray(a[..., 3]).resize((T.NSIZE, T.NSIZE), Image.LANCZOS)) / 255
    h = h - blur(h, 1.5)
    f = np.asarray(Image.fromarray(lum.astype(np.float32)).resize((T.NSIZE, T.NSIZE), Image.LANCZOS))
    h = blur(h, 170) + 0.12 * (f - blur(f, 40)) / max(f.std() * 6, 0.02) * h.std()
    k = o.get("bump", 1) * 7
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([-gx * k, gy * k, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    r = np.clip(0.6 - np.clip((f / f.mean() - 1) * 0.12, -0.15, 0.15) - np.clip(h, -0.2, 0.2) * 0.3, 0.02, 1)
    Image.fromarray((np.dstack([n[..., :2] * 0.5 + 0.5, r]) * 255 + 0.5).astype(np.uint8), "RGB").save(out + ".nrm.webp", quality=94, method=6)
    print(f"  {ar}/k_{nm}")


def level(path):
    a = lin(np.asarray(Image.open(path).convert("RGB").resize((64, 64), Image.BOX), dtype=np.float32) / 255)
    return a.reshape(-1, 3).mean(axis=0)


hexof = lambda c: "#" + "".join(f"{int(round(float(x) * 255)):02x}" for x in np.clip(srgb(np.asarray(c)), 0, 1))
rgbof = lambda h: lin(np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]))


def config():
    p = f"{R}/data/textures.json"
    D = json.load(open(p))
    sh = D["shared"]["layers"]
    for ar, K in KIT.items():
        if ar == "note": continue
        g = D["shared"] if ar == "shared" else D["arenas"][ar]
        L = g["layers"]
        was = {k: L.pop(k) for k in list(L) if k.startswith("k_")}
        for nm, o in K["layers"].items():
            l = {"m": o["m"], "rough": 0.6, "vary": o.get("vary", 0.35), "pbr": o["pbr"]}
            for k in ("bomb", "tint", "blend"):
                if k in o: l[k] = o[k]
            if "like" in o and (o["like"][7:] not in sh if o["like"].startswith("shared/") else o["like"] not in L):
                # (what it took over from is gone from the arrays: the level it was given then)
                l.update({k: was["k_" + nm][k] for k in ("tint", "gain")})
            elif "like" in o:
                # the colour and level of the layer it takes over from (its texture x tint x gain), most of the way from its own
                q = o["like"]
                s = q.startswith("shared/")
                ql = {**sh[q[7:]], **g.get("shared", {}).get(q[7:], {})} if s else L[q]
                f = f"{R}/assets/textures/{q if s else ar + '/' + q}.webp"
                want = level(f) * rgbof(ql.get("tint", "#ffffff")) * ql.get("gain", 1)
                k = np.clip((want / level(f"{R}/assets/textures/{ar}/k_{nm}.webp")) ** o.get("w", 0.85), 0.08, 4)
                l["tint"], l["gain"] = hexof(k / k.max()), round(float(k.max()) * o.get("lift", 1), 3)
            if "gain" in o: l["gain"] = o["gain"]
            L["k_" + nm] = l
        # (an atlas has no slot in the array: it goes last, or every layer after it is one off)
        for k in [k for k, v in L.items() if v.get("atlas")]: L[k] = L.pop(k)
        if ar == "shared": continue
        def fix(v):
            n = v if v in L or v.startswith("shared/") else "k_" + v
            assert n in L or n[7:] in sh, f"{ar}: no layer {v}"
            return n
        g["skins"] = {n: fix(s) if isinstance(s, str) else {k: fix(v) if isinstance(v, str) else v for k, v in s.items()} for n, s in K["skins"].items()}
        for m, v in K.get("mats", {}).items(): g["mats"].setdefault(m, {}).update({k: fix(x) for k, x in v.items()})
        for n, v in K.get("blend", {}).items(): L[n]["blend"] = [[fix(b), w] for b, w in v]
        for k, v in K.get("set", {}).items(): g[k] = v
    json.dump(D, open(p, "w"), indent=2, ensure_ascii=False)


if __name__ == "__main__":
    want = [a for a in sys.argv[1:] if not a.startswith("--")] or [k for k in KIT if k != "note"]
    if "--cfg" not in sys.argv:
        for ar in want:
            for nm, o in KIT[ar]["layers"].items(): cut(ar, nm, o)
    config()
    for ar in want if "--cfg" not in sys.argv else []:
        g = T.group_cfg(ar) if False else (json.load(open(f"{R}/data/textures.json"))["shared" if ar == "shared" else "arenas"])
        T.CFG = json.load(open(f"{R}/data/textures.json"))
        T.pack(ar, [k for k, v in T.group_cfg(ar)["layers"].items() if not v.get("atlas")])
