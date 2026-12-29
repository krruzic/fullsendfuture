#!/usr/bin/env python3
"""The floors' own pictures, drawn (no generation):
  stains   public/textures/stains.webp's last row: a manhole cover, a drain's grating, a valve box (iron: half grey = the
           floor as it is, src/view/floorDecals.ts draws them at twice their value) and an old oil stain
  ramp     assets/textures/atomic/yellow.webp as bare steel tread plate, rust round its bolts: the orange is painted on
           by src/view/rampWear.ts, so that it can wear through (from the picture's last painted state in git)

  python3 tools/floor_tex.py stains | ramp        then, for ramp: python3 tools/textures.py --pack atomic
"""
import io, os, subprocess, sys
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
N = 512
R = np.random.default_rng(49)
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)


def noise(n, scale, octaves=4):
    """Smooth noise, tiling, mean 0, about -1..1; `scale` px a feature."""
    fy, fx = np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n), indexing="ij")
    f = np.hypot(fx, fy) * scale
    out = np.zeros((n, n))
    for o in range(octaves):
        w = np.fft.fft2(R.standard_normal((n, n)))
        g = np.fft.ifft2(w * np.exp(-((f / 2**o) ** 2) * 6)).real
        out += g / g.std() * 0.55**o
    return out / 2.4


def step(e, x, w=0.006):
    return np.clip((x - e) / w + 0.5, 0, 1)


def grid():
    v = (np.arange(N * 2) + 0.5) / N - 1
    return np.meshgrid(v, v)


def down(a):
    return a.reshape(N, 2, N, 2, -1).mean(axis=(1, 3))


def iron(h, mask, base=0.2):
    """A casting from its height map: lit from the upper left, worn bright on what stands up, rust and dirt in what does not."""
    gy, gx = np.gradient(h)
    light = np.clip(1 + (gx + gy) * 26, 0.35, 1.9)
    n = noise(N * 2, 70)
    top = np.clip(h, 0, 1)
    v = (base * (0.45 + 0.75 * top)) * light * (1 + 0.16 * n)
    rust = np.clip(0.5 + noise(N * 2, 120), 0, 1) * (1 - 0.6 * top)
    rgb = v[..., None] * (1 + rust[..., None] * np.array([0.35, -0.05, -0.32]))
    # (the floor round it: dirt gathered at the frame)
    return rgb * mask[..., None] + 0.5 * (1 - mask[..., None])


def around(d, k=0.35, w=0.07):
    """Dirt round a frame: d = distance outside it."""
    return 1 - k * np.exp(-np.clip(d, 0, None) / w) * (0.7 + 0.5 * np.clip(noise(N * 2, 40), -1, 1))


def manhole():
    x, y = grid()
    r = np.hypot(x, y)
    a = np.arctan2(y, x)
    h = 0.75 * step(0.0, 0.84 - r) * (1 - step(0.745, r) * step(0.0, 0.775 - r)) + 0.0
    # squares standing up out of the lid, a plain rim, a bar with the maker's plate
    s = 0.105
    fx, fy = np.abs(((x / s) % 1) - 0.5), np.abs(((y / s) % 1) - 0.5)
    stud = step(0.0, 0.33 - np.maximum(fx, fy), 0.05) * (r < 0.64)
    plate = (np.abs(y) < 0.1) & (np.abs(x) < 0.36)
    stud = np.where(plate, 0.6 * step(0.0, 0.08 - np.abs(y)) * step(0.0, 0.34 - np.abs(x)), stud)
    h = np.where(r < 0.745, 0.35 + 0.5 * stud + 0.35 * step(0.66, r), h)
    for t in (0.6, 0.6 + np.pi):
        kx, ky = x - 0.55 * np.cos(t), y - 0.55 * np.sin(t)
        h = np.where((np.abs(kx) < 0.05) & (np.abs(ky) < 0.028), -0.4, h)
    m = step(0.0, 0.84 - r)
    gap = np.exp(-(((r - 0.76) / 0.012) ** 2))
    out = iron(h, m) * (1 - 0.85 * gap[..., None])
    return down(np.where((r > 0.84)[..., None], 0.5 * around(r - 0.84)[..., None], out))


def grate(w, h_, bars, base=0.17):
    """A frame w x h_ (half sizes) with slots across it."""
    x, y = grid()
    d = np.maximum(np.abs(x) - w, np.abs(y) - h_)
    m = step(0.0, -d)
    inner = np.maximum(np.abs(x) - (w - 0.09), np.abs(y) - (h_ - 0.09)) < 0
    u = (x / (w - 0.09) * bars / 2) % 1
    slot = inner & (np.abs(u - 0.5) < 0.27) & (np.abs(np.abs(y) - (h_ - 0.09) / 2) < (h_ - 0.09) / 2 - 0.045)
    hgt = np.where(slot, -0.5, 0.75)
    out = iron(hgt, m, base)
    # (black down the slots, a little light on their far sides)
    deep = np.where(slot, 0.05 + 0.1 * np.clip(u - 0.6, 0, 1), 1.0)
    line = np.exp(-(((np.maximum(np.abs(x) - (w - 0.09), np.abs(y) - (h_ - 0.09))) / 0.01) ** 2))
    out = out * deep[..., None] * (1 - 0.8 * line[..., None])
    return down(np.where((d > 0)[..., None], 0.5 * around(d, 0.45, 0.09)[..., None], out))


def valve():
    x, y = grid()
    d = np.maximum(np.abs(x) - 0.78, np.abs(y) - 0.55)
    lid = np.maximum(np.abs(x) - 0.66, np.abs(y) - 0.43)
    m = step(0.0, -d)
    dia = step(0.0, 0.2 - np.abs((((x + y) / 0.16) % 1) - 0.5), 0.08) * step(0.0, 0.2 - np.abs((((x - y) / 0.16) % 1) - 0.5), 0.08)
    h = np.where(lid < 0, 0.4 + 0.45 * dia, 0.75)
    h = np.where((np.abs(np.abs(x) - 0.5) < 0.06) & (np.abs(y) < 0.03), -0.4, h)
    line = np.exp(-((lid / 0.012) ** 2))
    out = iron(h, m) * (1 - 0.85 * line[..., None])
    return down(np.where((d > 0)[..., None], 0.5 * around(d)[..., None], out))


def oil():
    """A sump's worth let go, long ago and again since: a black middle, a brown body, the line it dried back from."""
    x, y = grid()
    wx, wy = noise(N * 2, 260, 3) * 0.2, noise(N * 2, 260, 3) * 0.2
    r = np.hypot((x + wx) * 0.92, (y + wy) * 1.25) + 0.035 * noise(N * 2, 46)
    v = np.ones((N * 2, N * 2, 3))
    def lay(e, col, k, w=0.012):
        nonlocal v
        a = (step(0.0, e - r, w) * k)[..., None]
        v = v * (1 - a) + v * np.array(col) * a
    lay(0.8, (0.8, 0.76, 0.68), 1, 0.05)
    lay(0.66, (0.62, 0.55, 0.45), 1)
    edge = np.exp(-(((r - 0.655) / 0.014) ** 2)) * np.clip(0.6 + 0.6 * noise(N * 2, 90), 0, 1)
    v *= (1 - 0.6 * edge)[..., None]
    lay(0.5, (0.42, 0.37, 0.31), 1, 0.05)
    lay(0.3, (0.4, 0.38, 0.36), 1, 0.09)
    v *= (1 + 0.14 * noise(N * 2, 18))[..., None]
    # drops flung off it
    for _ in range(26):
        t, q, s = R.uniform(0, 6.28), R.uniform(0.7, 0.93), R.uniform(0.006, 0.026)
        d = np.hypot(x - q * np.cos(t), y - q * np.sin(t))
        v *= (1 - 0.72 * step(0.0, s - d))[..., None]
    fade = step(0.0, 0.97 - np.maximum(np.abs(x), np.abs(y)), 0.05)[..., None]
    return down(np.clip(1 - (1 - v) * fade, 0, 1))


def stains():
    path = os.path.join(ROOT, "public/textures/stains.webp")
    old = Image.open(path).convert("RGB").crop((0, 0, 4 * N, 4 * N))
    out = Image.new("RGB", (4 * N, 5 * N), "white")
    out.paste(old, (0, 0))
    for i, cell in enumerate([manhole(), grate(0.86, 0.62, 13), valve(), oil()]):
        out.paste(Image.fromarray((np.clip(srgb(cell), 0, 1) * 255 + 0.5).astype(np.uint8)), (i * N, 4 * N))
    out.save(path, quality=88, method=6)
    print("stains.webp", out.size, os.path.getsize(path))


def ramp():
    name = "assets/textures/atomic/yellow.webp"
    rev = subprocess.run(["git", "rev-list", "HEAD", "--", name], cwd=ROOT, capture_output=True, text=True).stdout.split()
    src = subprocess.run(["git", "show", f"{rev[-1]}:{name}"], cwd=ROOT, capture_output=True).stdout
    img = Image.open(io.BytesIO(src))
    alpha = img.convert("RGBA").getchannel("A")
    a = lin(np.asarray(img.convert("RGB"), dtype=np.float64) / 255)
    lum = a @ np.array([0.3, 0.6, 0.1])
    n = lum.shape[0]
    steel = (lum / lum.mean()) ** 0.85 * 0.16
    y, x = np.mgrid[0:n, 0:n] / n
    rust = np.zeros((n, n))
    for bx in (0.543, 0.616):
        for by in (0.271, 0.527, 0.604, 0.865):
            d = np.hypot(x - bx, (y - by) * np.where(y > by, 0.4, 1.0))
            rust = np.maximum(rust, np.exp(-((d / 0.05) ** 2)))
    seam = np.minimum(np.abs(x - 0.579), np.abs(y - 0.565))
    rust = np.maximum(rust, 0.8 * np.exp(-((seam / 0.012) ** 2)))
    rust = np.clip(rust * (0.8 + 0.9 * noise(n, n / 14)), 0, 1)[..., None]
    rgb = steel[..., None] * np.array([0.98, 1.0, 1.03])
    rgb = rgb * (1 - rust) + steel[..., None] * np.array([1.25, 0.5, 0.2]) * rust
    out = Image.fromarray((np.clip(srgb(rgb), 0, 1) * 255 + 0.5).astype(np.uint8))
    out.putalpha(alpha)
    out.save(os.path.join(ROOT, name), quality=88, method=6, exact=True)
    print(name, out.size)


for what in sys.argv[1:]:
    {"stains": stains, "ramp": ramp}[what]()
