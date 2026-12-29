#!/usr/bin/env python3
"""Road Kill's concrete and what people put on it (docs/handoff/roadkill2.md).

- assets/textures/roadkill/k_{girder,wallc,pier,precast,soffit}: from runs/gen/roadkill_conc.png, made EVEN: a tile has no mark
  one could recognise at its next repeat. Every stain, run, patch and crack is drawn over it once, where it belongs
  (src/view/arenaView.ts HAS_AGE, src/view/roadkillWalls.ts). Then: tools/textures.py --pack roadkill
- public/textures/roadkill_wall.webp + data/roadkillwall.json: graffiti, posters, spalls, cracks (runs/gen/roadkill_graf.png,
  roadkill_dmg.png), stencils and signs drawn here.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T

R = T.ROOT
GEN = f"{R}/runs/gen"
SRC = f"{R}/assets/textures/roadkill"
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)


def low(v, s):
    """A blur that wraps round the tile."""
    f = np.exp(-2 * (np.pi * np.fft.fftfreq(len(v)) * s) ** 2)
    return np.fft.ifft2(np.fft.fft2(v) * f[:, None] * f[None, :]).real


def level(img, s=60, keep=0.25, lim=2.2):
    """The slow light and shade out (all but `keep`), and what stands out of the grain held to `lim` deviations."""
    a = lin(np.asarray(img.convert("RGB"), dtype=np.float64) / 255)
    l = a.mean(axis=2)
    k = (l.mean() / low(l, s)) ** (1 - keep)
    d = l * k - l.mean()
    sd = d.std()
    d2 = np.where(np.abs(d) > lim * sd, np.sign(d) * (lim * sd + (np.abs(d) - lim * sd) * 0.3), d)
    a *= ((l.mean() + d2) / np.maximum(l, 1e-4))[..., None]
    # (one hue: a warm or rusty spot is a mark too)
    m = a.reshape(-1, 3).mean(axis=0)
    g = a.mean(axis=2, keepdims=True) * m / m.mean()
    return np.clip(g + (a - g) * 0.35, 0, 1)


def concrete():
    sheet = Image.open(f"{GEN}/roadkill_conc.png").convert("RGB")
    names = ["k_girder", "k_wallc", "k_pier", "k_precast"]
    tiles = {n: T.seamless(sheet.crop(b)) for n, b in zip(names, T.cells(sheet))}
    soffit = f"{GEN}/roadkill_soffit_was.png"
    if not os.path.exists(soffit):
        Image.open(f"{SRC}/k_soffit.webp").convert("RGB").save(soffit)
    tiles["k_soffit"] = Image.open(soffit)
    how = {"k_girder": (70, 0.3, 3), "k_wallc": (90, 0.4, 3), "k_pier": (45, 0.15, 2), "k_precast": (50, 0.15, 2.5), "k_soffit": (40, 0.1, 1.5)}
    bump = {"k_girder": 1.5, "k_wallc": 1.6, "k_pier": 0.9, "k_precast": 0.9, "k_soffit": 1.0}
    for n, im in tiles.items():
        a = level(im, *how[n])
        rgb = Image.fromarray((srgb(a) * 255 + 0.5).astype(np.uint8), "RGB")
        out = rgb.convert("RGBA")
        out.putalpha(0)
        out.save(f"{SRC}/{n}.webp", quality=90, method=6, exact=True)
        T.normal_rough(rgb, {"bump": bump[n], "rough": 0.6}).save(f"{SRC}/{n}.nrm.webp", quality=94, method=6)
        print(n, "mean", [round(float(x), 4) for x in a.reshape(-1, 3).mean(axis=0)])
    for f in ("k_kerb.webp", "k_kerb.nrm.webp"):
        if os.path.exists(f"{SRC}/{f}"):
            os.remove(f"{SRC}/{f}")


N = 2048
GRAF = ["sendit", "gap", "nobrakes", "rush", "goat", "honk", "fly49", "turbo", "car", "rat", "oops", "late", "tyre", "crown", "zoom", "fullsend"]
DMG = ["nova", "zapra", "demolition", "lostcar", "hypergrip", "pitstop", "shreds", "thunderpipe", "spallwide", "spalltall", "spallround", "spallstrip", "cracks", "crackrun", "chips", "mortar"]
LABELS = [
    "RK-V1", "RK-V2", "RK-V3", "RK-V4", "RK-F1 W", "RK-F1 E", "RK-F2 W", "RK-F2 E",
    "RK-F3", "RK-F4", "SPAN 1", "SPAN 2", "SPAN 3", "SPAN 4", "SPAN 5", "RAMP A",
    "RAMP B", "RAMP C", "RAMP D", "INSP 10/47 OK", "INSP 3/48 ???", "KEEP CLEAR", "NO STOPPING", "MAX 40 t",
    "DRAIN 6", "DRAIN 11", "BAY 07", "BAY 12", "BM 14.02", "BOLT 9 LOOSE", "REPAINT 2039", "DO NOT JUMP",
]  # fmt: skip
SIGNS = ["h68", "h128", "warn", "survey", "route", "bump"]


def art():
    atlas = np.zeros((N, N, 4), dtype=np.float32)
    rects = {}

    def put(im, name, x, y, w, h):
        """Trimmed to what is painted, as large as fits its cell."""
        a = np.asarray(im)[..., 3] > 10
        ys, xs = np.where(a.any(axis=1))[0], np.where(a.any(axis=0))[0]
        im = im.crop((int(xs[0]), int(ys[0]), int(xs[-1]) + 1, int(ys[-1]) + 1))
        pad = 5
        k = min((w - 2 * pad) / im.width, (h - 2 * pad) / im.height)
        tw, th = max(1, round(im.width * k)), max(1, round(im.height * k))
        p = np.asarray(im.convert("RGBA"), dtype=np.float32) / 255
        p = np.dstack([p[..., :3] * p[..., 3:], p[..., 3]])
        q = np.dstack([np.asarray(Image.fromarray(p[..., c]).resize((tw, th), Image.LANCZOS)) for c in range(4)])
        atlas[y + pad : y + pad + th, x + pad : x + pad + tw] = np.clip(q, 0, 1)
        rects[name] = [round(v / N, 6) for v in (x + pad, 1 * (y + pad), x + pad + tw, y + pad + th)] + [round(im.width / im.height, 4)]

    def grid(sheet, names, cols, rows, at):
        im = Image.open(f"{GEN}/{sheet}.png").convert("RGBA")
        for i, n in enumerate(names):
            c, r = i % cols, i // cols
            box = (im.width * c // cols, im.height * r // rows, im.width * (c + 1) // cols, im.height * (r + 1) // rows)
            put(im.crop(box), n, *at(i))

    grid("roadkill_graf", GRAF, 4, 4, lambda i: (i % 4 * 512, i // 4 * 256, 512, 256))
    grid("roadkill_dmg", DMG, 4, 4, lambda i: (i * 256, 1024, 256, 352) if i < 8 else ((i - 8) * 256, 1376, 256, 256))
    font = lambda s: ImageFont.truetype(f"{R}/assets/fonts/BarlowSemiCondensed-Bold.ttf", s)
    for i, t in enumerate(LABELS):
        im = Image.new("RGBA", (1600, 260), (255, 255, 255, 0))
        d = ImageDraw.Draw(im)
        d.text((40, 20), t, font=font(200), fill=(255, 255, 255, 255))
        # (a stencil's bridges)
        a = np.asarray(im).copy()
        xs = np.where(a[..., 3].any(axis=0))[0]
        for x in range(int(xs[0]) + 38, int(xs[-1]), 92):
            a[:, x : x + 9, 3] = 0
        put(Image.fromarray(a), t, i % 8 * 256, 1632 + i // 8 * 72, 256, 72)
    for i, n in enumerate(SIGNS):
        S = 512
        im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        mid = lambda t, s, y, f: d.text((S / 2, y), t, font=font(s), fill=f, anchor="mm")
        if n in ("h68", "h128"):
            d.ellipse((6, 6, S - 6, S - 6), fill=(196, 30, 26, 255))
            d.ellipse((62, 62, S - 62, S - 62), fill=(236, 232, 220, 255))
            mid("6.8 m" if n == "h68" else "12.8 m", 168 if n == "h68" else 144, 256, (22, 22, 24, 255))
            for y, s in ((110, 1), (402, -1)):
                d.polygon([(226, y), (286, y), (256, y + 40 * s)], fill=(22, 22, 24, 255))
        elif n == "warn":
            d.polygon([(256, 14), (504, 480), (8, 480)], fill=(24, 24, 26, 255))
            d.polygon([(256, 70), (456, 450), (56, 450)], fill=(240, 178, 20, 255))
            mid("!", 300, 330, (24, 24, 26, 255))
        elif n == "survey":
            for a0 in (0, 180):
                d.pieslice((90, 90, 422, 422), a0, a0 + 90, fill=(240, 240, 236, 255))
                d.pieslice((90, 90, 422, 422), a0 + 90, a0 + 180, fill=(20, 20, 22, 255))
            d.line((256, 10, 256, 502), fill=(214, 60, 30, 255), width=10)
            d.line((10, 256, 502, 256), fill=(214, 60, 30, 255), width=10)
        elif n == "route":
            d.rounded_rectangle((6, 60, S - 6, S - 60), 60, fill=(236, 232, 220, 255))
            d.rounded_rectangle((26, 80, S - 26, S - 80), 46, fill=(24, 74, 140, 255))
            mid("49", 330, 256, (236, 232, 220, 255))
        else:
            d.rectangle((6, 96, S - 6, S - 96), fill=(240, 178, 20, 255))
            mid("LOW", 150, 190, (24, 24, 26, 255))
            mid("BRIDGE. DUCK.", 74, 330, (24, 24, 26, 255))
        put(im, n, i * 128, 1920, 128, 128)
    # (colour carried on past the edges: no dark fringe in the smaller mip levels)
    a = atlas[..., 3:]
    col, w = atlas[..., :3].copy(), a[..., 0].copy()
    for s in (2, 6, 16):
        blur = lambda v: np.asarray(Image.fromarray((v * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(s)), dtype=np.float32) / 255
        bw = blur(atlas[..., 3])
        b = np.dstack([blur(atlas[..., c]) for c in range(3)])
        hole = w < 0.02
        fill = hole & (bw > 0.002)
        col[fill] = b[fill] / bw[fill][:, None]
        w[fill] = 1
    solid = a[..., 0] >= 0.02
    col[solid] = (atlas[..., :3] / np.maximum(a, 1e-3))[solid]
    out = np.dstack([np.clip(col, 0, 1), a[..., 0]])
    p = f"{R}/public/textures/roadkill_wall.webp"
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA").save(p, quality=84, method=6, exact=True)
    json.dump(rects, open(f"{R}/data/roadkillwall.json", "w"), indent=2)
    print("roadkill_wall.webp", os.path.getsize(p))


if __name__ == "__main__":
    if "--art" not in sys.argv:
        concrete()
    if "--concrete" not in sys.argv:
        art()
