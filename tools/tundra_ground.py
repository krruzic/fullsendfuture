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
# (long soft drifts over all of it, tongues on them, ridges where it is scoured)
dunes = warped(noise(120, 46), bx * 2, bz * 2)
height = 0.17 * dunes + 0.085 * cut(tongues) + where * (0.046 * cut(ridges) + 0.006 * fine) + 0.15 * noise(80, 50)

# the snowcats' nightly work: lanes five metres wide combed in ridges along the way they went (x, z of the middle line)
LANES = [
    [(74, -58), (60, -66), (20, -70), (-30, -70), (-66, -62), (-78, -44), (-80, -10), (-79, 30), (-70, 56)],
    [(74, -30), (70, -4), (62, 2), (40, 1)], [(-42, 2), (-56, 6), (-78, 4)],
    [(62, 40), (58, 58), (30, 66), (-20, 68), (-58, 60)], [(4, -40), (2, -56), (8, -68)], [(60, -52), (52, -36), (47, -12), (48, 20), (56, 44)],
]
comb, lane = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
for pts_ in LANES:
    p = np.array(pts_, float)
    for _ in range(4):  # (corners cut: a smooth way)
        q = np.empty((2 * len(p), 2)); q[0::2] = np.vstack([p[:1], 0.75 * p[1:] + 0.25 * p[:-1]]); q[1::2] = np.vstack([0.75 * p[:-1] + 0.25 * p[1:], p[-1:]])
        p = q
    best, off = np.full((H, W), 1e9), np.zeros((H, W))
    for a_, b_ in zip(p[:-1], p[1:]):
        d = b_ - a_; l = float(d @ d)
        if l < 1e-6: continue
        x0_, x1_ = int((min(a_[0], b_[0]) - 5 - X0) / M), int((max(a_[0], b_[0]) + 5 - X0) / M)
        z0_, z1_ = int((min(a_[1], b_[1]) - 5 - Z0) / M), int((max(a_[1], b_[1]) + 5 - Z0) / M)
        s_ = np.s_[max(0, z0_):z1_, max(0, x0_):x1_]
        t = np.clip(((x[s_] - a_[0]) * d[0] + (z[s_] - a_[1]) * d[1]) / l, 0, 1)
        ex, ez = x[s_] - a_[0] - t * d[0], z[s_] - a_[1] - t * d[1]
        r_ = ex * ex + ez * ez
        o_ = (ex * d[1] - ez * d[0]) / np.sqrt(l)
        m_ = r_ < best[s_]
        best[s_] = np.where(m_, r_, best[s_]); off[s_] = np.where(m_, o_, off[s_])
    k_ = 1 - step(2.3, 2.7, np.sqrt(best))
    comb = np.where(k_ > lane, np.sin(off * 2 * np.pi / 0.56), comb); lane = np.maximum(lane, k_)
# (it drifts in again here and there)
lane *= 0.25 + 0.75 * step(-0.5, 0.6, noise(60, 24))
height = height * (1 - 0.72 * lane) + lane * (0.020 * comb - 0.05)
height += 0.07 * np.clip(blur(lane, 9) * (1 - lane) * 2.2, 0, 1)  # (what its blade throws to either side)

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

# people on foot between the doors and the fire, and the tracks of those who ski to them
feet = np.zeros((H, W), np.float32)
def steps(ps, seed):
    r_ = np.random.default_rng(seed); p = np.array(ps, float); side = 1
    for a_, b_ in zip(p[:-1], p[1:]):
        d = b_ - a_; l = np.hypot(*d); d = d / l; s_ = 0.0
        while s_ < l:
            c_ = a_ + d * s_ + np.array([d[1], -d[0]]) * (0.14 * side + 0.25 * np.sin(s_ * 0.35 + seed)); side = -side
            i_, j_ = (c_ - [X0, Z0]) / M
            i_, j_ = int(i_), int(j_)
            if 2 < i_ < W - 3 and 2 < j_ < H - 3: feet[j_ - 1:j_ + 2, i_ - 1:i_ + 2] = np.maximum(feet[j_ - 1:j_ + 2, i_ - 1:i_ + 2], [[0.3, 0.6, 0.3], [0.6, 1, 0.6], [0.3, 0.6, 0.3]])
            s_ += 0.62 + 0.14 * r_.random()
for k_, w_ in enumerate([[(-99, 24), (-84, 12), (-74, 3)], [(-99, 8), (-86, 5), (-74, 1)], [(-99, -24), (-84, -14), (-74, -4)], [(-58, 1), (-46, -3), (-37, -8)], [(-58, -2), (-44, 6), (-37, 12)],
                         [(-99, -8), (-88, -6), (-99, -22)], [(84, 6), (62, 8), (37, 11)], [(84, -4), (60, -10), (37, -13)], [(6, -93), (4, -66), (5, -46)], [(-22, -93), (-8, -70), (-4, -46)], [(37, 92), (52, 80), (70, 56)],
                         [(-99, 55), (-92, 40), (-99, 26)], [(99, -56), (90, -44), (84, -22)]]): steps(w_, k_); steps([(a0 + 0.9, b0 - 0.7) for a0, b0 in w_], k_ + 50)
skis = [[(72, 90), (66, 70), (74, 52), (66, 34)], [(-74, 88), (-64, 72), (-72, 56), (-64, 40), (-70, 20)], [(84, 30), (76, 6), (66, -10), (40, -14)]]
sk = np.zeros((H, W), np.float32)
for w_ in skis:
    p = np.array(w_, float)
    for _ in range(4):
        q = np.empty((2 * len(p), 2)); q[0::2] = np.vstack([p[:1], 0.75 * p[1:] + 0.25 * p[:-1]]); q[1::2] = np.vstack([0.75 * p[:-1] + 0.25 * p[1:], p[-1:]]); p = q
    for o_ in (-0.17, 0.17): sk = np.maximum(sk, draw([(p + [o_, o_ * 0.4] - [X0, Z0]) / M], 0.13))
soft = 1 - 0.9 * np.clip(packed * 1.6, 0, 1)
height -= (0.05 * feet + 0.03 * sk) * soft
rut = np.maximum(rut, 0.5 * np.maximum(feet, sk) * soft)

# (on what is built there is no snow to press: the map only says there where the wheels keep it clear)
deck = np.zeros((H, W), dtype=bool)
for x0, z0, x1, z1 in ((-36, -19, 36, 19), (86, -46, 100, 46)):
    deck |= (x > x0) & (x < x1) & (z > z0) & (z < z1)

# off the map's edges and under the walls it is flat
gx, gz = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * M), (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * M)
gx, gz = np.where(deck, 0, gx), np.where(deck, 0, gz)
hollow = np.clip((blur(height, 5) - height) * 9, -0.35, 0.5)
tone = np.where(deck, np.clip(packed * 1.1, 0, 1), np.clip(0.13 + 0.62 * packed + 0.42 * rut - 0.35 * lip + hollow + (0.13 * noise(120, 70) + 0.07 * dunes + 0.05 * warped(noise(26, 9), bx, bz)) * (1 - packed) + 0.16 * lane * (1 - packed), 0, 1))
K = 1.3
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
    subprocess.run([tool, "--t2", "--genmipmap", "--encode", "uastc", "--uastc_quality", "1", "--uastc_rdo_l", "2.6", "--zcmp", "20",
                    "--assign_oetf", "linear", "--target_type", "RGB", f, p], check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  {f}: {os.path.getsize(f) / 1e6:.2f} MB")
