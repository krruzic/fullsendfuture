#!/usr/bin/env python3
"""The sheds' roofs on Tundra's long walls, painted whole (public/textures/tundra_roof.webp; data/tundraroof.json;
src/view/env/tundraBanks.ts): 248 m of roof at 6 cm, nothing in it twice. The south roof alone (the north hall is gone): the picture is
along: x from the west; down the picture: ridge to eave. rgb: the colour of the sheets, of what rust ran down them, of the snow (seams, chips, crust: tools/tundra_hall.py); alpha: how deep the snow lies
(1 = 1.6 m). Snow lies deep toward the ridge and in the steps between two sheds, has slid off in slabs that broke along a
line and left bare metal down to the eave, is melted round what is warm, and scoured in streaks along the ridge.
  python3 tools/tundra_roof.py [--look=out.png]"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from textures import toktx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = json.load(open(os.path.join(ROOT, "data/tundraroof.json")))
W, H, SL, DEEP = 4096, 320, 21.5, 1.6
MX, MT = (D["x1"] - D["x0"]) / W, SL / H
rng = np.random.default_rng(23)
def blur(a, s):
    """`a` smoothed over s metres."""
    p = np.pad(a, ((H // 2, H // 2), (256, 256)), mode="edge")
    f = np.exp(-2 * (np.pi * np.fft.rfftfreq(p.shape[1]) * s / MX) ** 2)[None, :] * np.exp(-2 * (np.pi * np.fft.fftfreq(p.shape[0]) * s / MT) ** 2)[:, None]
    return np.fft.irfft2(np.fft.rfft2(p) * f, p.shape)[H // 2 : H // 2 + H, 256 : 256 + W]


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def noise(mx, mt):
    """Unit noise, its features mx metres along the roof and mt up it."""
    h, w = H * 2, W + 1024
    f = np.exp(-2 * (np.pi * np.fft.rfftfreq(w) * mx / MX / 2.4) ** 2)[None, :] * np.exp(-2 * (np.pi * np.fft.fftfreq(h) * mt / MT / 2.4) ** 2)[:, None]
    v = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((h, w))) * f, (h, w))[:H, :W]
    return (v - v.mean()) / v.std()


xx, yy = np.meshgrid(D["x0"] + (np.arange(W) + 0.5) * MX, np.arange(H))
t = 1 - (yy + 0.5) / H  # 0 eave .. 1 ridge
m = t * SL
PAINT = {"zinc": (0.165, 0.18, 0.195), "oxide": (0.17, 0.062, 0.04), "slate": (0.075, 0.088, 0.105), "green": (0.062, 0.095, 0.082)}
out, slopes = [], []
for side in (1, -1):
    sheds = [s for s in D["sheds"] if s["side"] == side]
    # the metal: sheets 1.1 m wide in three lengths, each a little its own; some replaced by whatever there was
    col = np.floor((xx - D["x0"]) / 1.1).astype(int)
    row = np.digitize(t + 0.02 * ((col % 2) - 0.5), [0.36, 0.7])
    tone = rng.normal(1, 0.09, (400, 3))[col, row]
    metal = np.zeros((H, W, 3))
    for s in sheds: metal[(xx >= s["x0"]) & (xx < s["x1"])] = PAINT[s["sheet"]]
    for _ in range(9):
        c, r, n = rng.integers(0, 225), rng.integers(0, 3), rng.integers(1, 6)
        metal[(col >= c) & (col < c + n) & (row == r)] = PAINT[["zinc", "oxide", "green", "slate", "zinc"][rng.integers(0, 5)]]
    metal *= tone[..., None]
    faded = step(-0.4, 1.4, noise(9, 5))[..., None]
    metal = metal * (1 - 0.35 * faded) + metal.mean(axis=2, keepdims=True) * 1.25 * 0.35 * faded
    rust = step(0.7, 2.0, noise(1.0, 7) + 0.7 * noise(7, 5))[..., None]
    metal = metal * (1 - 0.55 * rust) + np.array([0.13, 0.055, 0.025]) * 0.55 * rust
    # the snow
    # (long swells, the hollows between them, and low down the wrinkles of a sheet that creeps toward the eave)
    deep = 0.66 + 0.20 * noise(13, 6) + 0.09 * noise(4.2, 2.6) + 0.035 * noise(1.5, 1.1) + 0.30 * step(0.4, 1, t)
    creep = np.sin(m * 2 * np.pi / 1.45 + 1.7 * noise(7, 3)) * step(0.62, 0.15, t) * step(-0.6, 0.9, noise(11, 5))
    deep += 0.055 * creep + 0.05 * np.abs(noise(2.6, 0.9)) * step(0.7, 1, t)
    ragged = 0.7 * noise(3, 2.5) + 0.35 * noise(0.9, 0.8)
    x = D["x0"] + 4
    while x < D["x1"]:
        half = 3.2 + 8 * rng.random() ** 1.5
        top = 0.3 + 0.62 * rng.random()
        c = x + half
        lean = (rng.random() - 0.5) * 0.5
        dx = np.abs(xx - c - lean * m) - half * (0.78 + 0.3 * (1 - t / max(top, 0.1)))
        # (the slab broke along a line, higher in its middle, in two or three steps)
        line = top - 0.16 * np.clip(np.abs(xx - c) / half, 0, 1.4) ** 2 + 0.035 * np.round(1.6 * noise(5, 60)) + 0.012 * ragged
        inside = step(0.35, -0.35, dx + 0.75 * ragged) * step(0.012, -0.012, t - line)
        left = np.clip(0.05 + 0.13 * noise(1.6, 3.0) - 0.05, 0, 0.3) * step(0.0, 0.5, t) + 0.3 * step(0.055, 0.0, t) * step(-0.2, 0.9, noise(6, 60))
        # (what broke off and caught again lower down: a tumble of blocks)
        lumps = np.clip(noise(0.9, 0.7) - 0.4, 0, 1.4) * 0.42 * step(0.34, 0.12, t) * step(-0.7, 0.8, noise(4, 9))
        deep = deep * (1 - inside) + np.maximum(left, lumps) * inside
        x = c + half + 5 + 27 * rng.random() ** 1.2
    # drifted into the steps between two sheds, scoured along the ridge
    for a, b in zip(sheds, sheds[1:]):
        e, low = a["x1"], a if a["ridge"] < b["ridge"] else b
        d = (e - xx) if low is a else (xx - e)
        deep = np.where(d >= 0, np.maximum(deep, 1.05 * np.exp(-d / 2.6) * (0.75 + 0.1 * ragged)), deep)
    deep -= step(0.86, 1.0, t) * np.clip(0.55 + 0.5 * noise(1.1, 14) + 0.3 * noise(12, 30), 0, 1.1)
    # melted round what is warm, and a glazed gutter down from it
    soot, glaze = np.zeros((H, W)), np.zeros((H, W))
    for s, vx, vt, r in D["vents"]:
        if s != side: continue
        dy = m - vt * SL
        deep *= step(0.55, 1.25, np.hypot(xx - vx, dy) / (0.62 * r) + 0.10 * ragged)
        down = np.exp(-(((xx - vx - 0.25 * np.sin(dy * 0.8)) / (0.42 * r)) ** 2)) * step(0.3, -0.6, dy) * np.exp(np.clip(dy, -99, 0) / (2.2 * r + 1.5))
        deep *= 1 - 0.72 * down
        glaze = np.maximum(glaze, down)
        soot += np.exp(-((xx - vx - 0.9) ** 2 / (2 * (0.9 * r) ** 2) + (dy - 0.8) ** 2 / (2 * r**2))) * 0.34
    for s, sx, st, n, lit in D["skylights"]:
        if s != side: continue
        for k in range(n):
            q = np.maximum(np.abs(xx - sx - k * 2.6) - 0.8, np.abs(m - st * SL) - 1.3) + 0.12 * ragged
            deep *= step(0.0, 0.5, q)
    deep = np.clip(deep, 0, DEEP * 0.985)
    lies = step(0.07, 0.2, deep)[..., None]
    snow = np.array([0.5, 0.555, 0.62]) * (0.97 + 0.03 * noise(22, 8) + 0.012 * noise(0.8, 0.5))[..., None]
    snow = snow * (1 - 0.4 * np.clip(soot, 0, 1)[..., None])
    snow = snow * (1 - 0.45 * glaze[..., None]) + np.array([0.2, 0.28, 0.34]) * 0.45 * glaze[..., None]
    # (its own shade: hollows, the foot of a broken edge)
    shut = np.clip((blur(deep, 0.35) - deep) * 0.9, 0, 0.5) + np.clip((blur(deep, 1.3) - deep) * 0.75, 0, 0.45)
    wet = step(0.0, 0.06, deep)[..., None] * (1 - lies)
    rgb = metal * (1 - 0.3 * wet) * (1 - lies) + snow * lies
    rgb = rgb * (1 - shut[..., None] * np.array([1.0, 0.92, 0.8]))
    out.append(np.dstack([rgb, deep / DEEP]))
    # its slopes along the roof and up it, broad and fine together: the shader's light on it for one read
    fine, broad = blur(deep, 0.05), blur(deep, 0.32)
    gx = lambda a: (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / (2 * MX)
    gt = lambda a: (np.roll(a, 1, 0) - np.roll(a, -1, 0)) / (2 * MT)
    sx, st = 0.7 * gx(fine) + 0.9 * gx(broad), 0.7 * gt(fine) + 0.9 * gt(broad)
    st[:2] = st[-2:] = 0
    slopes.append(np.clip(np.dstack([sx, st, np.zeros_like(sx)]) / 3.4 + 0.5, 0, 1))
# (the north hall made way for the mountain on 2027-01-02: only the south roof is kept)
a = out[1]
print("metal bare:", float((a[..., 3] < 0.09).mean().round(2)))
c = np.clip(a[..., :3], 0, 1)
srgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
img = Image.fromarray((np.dstack([srgb, a[..., 3]]) * 255 + 0.5).astype(np.uint8), "RGBA")
f = os.path.join(ROOT, "public/textures/tundra_roof.webp")
img.save(f, quality=88, method=6, exact=True)
print(f"  {f}: {os.path.getsize(f) / 1e6:.2f} MB")
# (a KTX2 file is not turned over on loading, as the picture is)
tool, lib = toktx()
with tempfile.TemporaryDirectory() as tmp:
    Image.fromarray((slopes[1][::-1] * 255 + 0.5).astype(np.uint8)).save(tmp + "/n.png")
    g = f.replace("tundra_roof.webp", "tundra_roof_n.ktx2")
    subprocess.run([tool, "--t2", "--genmipmap", "--encode", "uastc", "--uastc_quality", "1", "--uastc_rdo_l", "1.5", "--zcmp", "18", "--assign_oetf", "linear", "--target_type", "RGB", g, tmp + "/n.png"], check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  {g}: {os.path.getsize(g) / 1e6:.2f} MB")
for q in sys.argv:
    if q.startswith("--look="): img.convert("RGB").save(q[7:])
