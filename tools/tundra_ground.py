#!/usr/bin/env python3
"""The snow's map of Tundra (public/textures/tundra_ground.ktx2; data/textures.json groundMap; arenaView.ts HAS_GROUND):
256 x 192 m at 12.5 cm a texel, none of it twice. r: how packed the snow is (where cars drive: tools/tundra_tracks.ts, and
the hollows of the relief); g, b: the way it slopes along x and z, for the light of whatever hour: wind ridges (sastrugi)
that run along the wind, tails of drift behind what stands in it, the ruts of single cars.
  python3 tools/tundra_ground.py [--look=out.png]      needs numpy, PIL, toktx"""
import os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw
from textures import ROOT, toktx

W, H, M = 2048, 1536, 0.125
X0, Z0 = -128.0, -96.0
rng = np.random.default_rng(11)


def blur(a, sx, sy=None):
    sy = sx if sy is None else sy
    f = np.exp(-2 * (np.pi * np.fft.rfftfreq(a.shape[1]) * sx) ** 2)[None, :] * np.exp(-2 * (np.pi * np.fft.fftfreq(a.shape[0]) * sy) ** 2)[:, None]
    return np.fft.irfft2(np.fft.rfft2(a) * f, a.shape)


def noise(sx, sy=None):
    v = blur(rng.standard_normal((H, W)), sx, sy)
    return (v - v.mean()) / v.std()


step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
zz, xx = np.mgrid[0:H, 0:W]
x, z = X0 + (xx + 0.5) * M, Z0 + (zz + 0.5) * M


def warped(a, dx, dz):
    """`a` read (dx, dz) texels off."""
    u, v = xx + dx, zz + dz
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    u, v = u - i, v - j
    at = lambda q, p: a[q % H, p % W]
    return (at(j, i) * (1 - u) + at(j, i + 1) * u) * (1 - v) + (at(j + 1, i) * (1 - u) + at(j + 1, i + 1) * u) * v


# the wind's own shapes: short tongues and ridges along x that start and stop, steep on the side the wind comes from, bent
# by a slow warp; some fields scoured hard, some lying smooth
bz, bx = noise(75, 45) * 13 + noise(16) * 2.2, noise(40) * 14
tongues = warped(noise(30, 9), bx, bz)
ridges = warped(noise(9, 3.4), bx, bz)
fine = warped(noise(3.4, 1.4), bx, bz)
where = step(-0.3, 1.5, noise(110, 80)) * step(-0.6, 0.9, noise(22, 12))
cut = lambda v: np.maximum(v - 0.35, 0) ** 0.8
height = 0.050 * cut(tongues) + where * (0.030 * cut(ridges) + 0.004 * fine) + 0.12 * noise(80, 50)

# the cars
pts = np.fromfile(os.path.join(ROOT, "assets/textures/tundra_tracks.bin"), dtype="<i2").reshape(-1, 2)
ends = np.where(pts[:, 0] == 32767)[0]
paths, a = [], 0
for e in ends:
    paths.append((pts[a:e] / 64.0 - [X0, Z0]) / M)
    a = e + 1
S = 2  # (drawn at twice the size)


def draw(ps, width):
    im = Image.new("L", (W * S, H * S))
    d = ImageDraw.Draw(im)
    for p in ps: d.line([tuple(q * S) for q in p], fill=255, width=max(1, round(width / M * S)), joint="curve")
    return np.asarray(im.resize((W, H), Image.BOX), dtype=np.float32) / 255


# how often a place is driven over: every path by itself, added up
used = np.zeros((H, W), dtype=np.float32)
for i in range(0, len(paths), 24):
    used += draw(paths[i : i + 24], 0.5)
used = blur(used, 5)
packed = 1 - np.exp(-used * 0.85)
packed = np.clip(packed + 0.10 * noise(30) * packed, 0, 1)

# single cars' ruts, the last ones there: pressed in, a lip pushed up on either side, half blown in again in places
pairs = [paths[i : i + 2] for i in range(0, len(paths) - 1, 2) if len(paths[i]) > 25]
rng.shuffle(pairs)
rut = np.zeros((H, W), dtype=np.float32)
for part, deep in ((pairs[: len(pairs) // 9], 1.0), (pairs[len(pairs) // 9 : len(pairs) // 3], 0.45)):
    # (a rut runs out over its last metres, where the car took off or left the snow)
    r = sum(draw([p[k:-k] for q in part for p in q if len(p) > 2 * k + 2], 0.30) for k in (1, 3, 5, 7)) / 4
    rut = np.maximum(rut * (1 - 0.7 * r), r * deep)
# (blown in here and there; where everybody drives it is all one hard-packed surface)
rut *= (0.12 + 0.88 * step(-0.7, 0.7, noise(30, 18))) * (1 - 0.75 * step(1.6, 4.5, blur(used, 6)))
lip = np.clip(blur(rut, 2.4) * 1.7 - rut, 0, 1)
height = height * (1 - 0.8 * packed) - 0.036 * rut + 0.024 * lip + 0.004 * noise(1.6) * packed

# (on what is built there is no snow to press: the map only says there where the wheels keep it clear)
deck = np.zeros((H, W), dtype=bool)
for x0, z0, x1, z1 in ((-67, -18, -53, 18), (53, -18, 67, 18), (-11, -88, 11, -9), (-8, -1, 8, 63), (8, -88, 60, -74.5), (107, 46, 120, 88), (-12, -24, 12, -9)):
    deck |= (x > x0) & (x < x1) & (z > z0) & (z < z1)

# off the map's edges and under the walls it is flat
gx, gz = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * M), (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * M)
gx, gz = np.where(deck, 0, gx), np.where(deck, 0, gz)
hollow = np.clip((blur(height, 5) - height) * 9, -0.35, 0.5)
tone = np.where(deck, np.clip(packed * 1.1, 0, 1), np.clip(0.10 + 0.62 * packed + 0.42 * rut - 0.35 * lip + hollow + 0.10 * noise(120, 70) * (1 - packed), 0, 1))
K = 1.6
enc = lambda v: np.clip(0.5 - v * K, 0, 1)
out = np.dstack([tone, enc(gx), enc(gz)])
img = Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB")
print("slopes past the range:", float((np.abs(np.dstack([gx, gz])) * K > 0.5).mean().round(4)), " packed mean", float(packed.mean().round(3)))
for a in sys.argv:
    if a.startswith("--look="):
        sun = np.array([-0.6, 0.45, 0.4])
        n = np.dstack([-gx * 1.5, np.ones_like(gx), -gz * 1.5])
        lit = np.clip((n @ sun) / np.linalg.norm(n, axis=2), 0, 1) / 0.55
        Image.fromarray((np.clip(lit * (0.8 - 0.35 * tone), 0, 1) * 255).astype(np.uint8)).save(a[7:])
tool, lib = toktx()
with tempfile.TemporaryDirectory() as tmp:
    p = os.path.join(tmp, "g.png")
    img.save(p)
    f = os.path.join(ROOT, "public/textures/tundra_ground.ktx2")
    subprocess.run([tool, "--t2", "--genmipmap", "--encode", "uastc", "--uastc_quality", "1", "--uastc_rdo_l", "1.5", "--zcmp", "18",
                    "--assign_oetf", "linear", "--target_type", "RGB", f, p], check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  {f}: {os.path.getsize(f) / 1e6:.2f} MB")
