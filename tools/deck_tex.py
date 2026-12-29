#!/usr/bin/env python3
"""Atomic's bridge grating and ramp tread plate, drawn: an even pattern of clean steel with nothing on it that would be known
again at the next repeat (wear is laid over them by src/view/deckWear.ts and rampWear.ts). Writes `grate` and `yellow`
(albedo, normal + roughness) to assets/textures/atomic; then `python3 tools/textures.py --pack atomic`."""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets/textures/atomic")
N = 1024
rng = np.random.default_rng(12)


def noise(sx, sy):
    """Wrapped gaussian noise, mean 0, deviation 1; blurred sx, sy pixels."""
    f = np.fft.fft2(rng.standard_normal((N, N)))
    q = np.fft.fftfreq(N)
    f *= np.exp(-2 * (np.pi * q[None, :] * sx) ** 2 - 2 * (np.pi * q[:, None] * sy) ** 2)
    a = np.fft.ifft2(f).real
    return (a - a.mean()) / a.std()


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def save(name, lum, tint, h, k, rough):
    rgb = np.clip(lum[..., None] * np.array(tint), 0, 1) * 255
    im = Image.fromarray(rgb.astype(np.uint8), "RGB")
    im.putalpha(0)
    im.save(f"{OUT}/{name}.webp", quality=92, method=6, exact=True)
    n = np.stack([-(np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k, np.ones_like(h)], 2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    o = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(rough, 0.05, 1)], 2)
    Image.fromarray((o * 255 + 0.5).astype(np.uint8), "RGB").save(f"{OUT}/{name}.nrm.webp", quality=95, method=6)


y, x = np.mgrid[0:N, 0:N] + 0.5
grain, fine = noise(14, 1.5), noise(1.2, 1.2)

# grating, 2 m: bearing bars every 7.7 cm, twisted rods across them every 20 cm
bar = np.abs((y / N * 26) % 1 - 0.5) * N / 26
rod = np.abs((x / N * 10) % 1 - 0.5) * N / 10
b, r = 1 - step(5, 7.5, bar), 1 - step(4, 6.5, rod)
weld = np.exp(-((bar / 9) ** 2) - (rod / 9) ** 2)
h = np.maximum(b * (1 - 0.35 * (bar / 7) ** 2), r * (0.8 - 0.3 * (rod / 6) ** 2)) + 0.12 * weld
on = np.maximum(b, r)
lum = 0.035 + on * (0.43 + 0.1 * (h - 0.7) + 0.022 * grain + 0.018 * fine)
save("grate", lum, (1.0, 1.0, 0.985), h, 1.6, 0.5 + 0.03 * grain + 0.35 * (1 - on))

# tread plate, 3 m: lozenges lying alternately one way and the other
C = 24
cx, cy = np.floor(x / N * C), np.floor(y / N * C)
u, v = (x / N * C) % 1 - 0.5, (y / N * C) % 1 - 0.5
s = np.where((cx + cy) % 2 < 1, 1.0, -1.0)
a, c = (u + s * v) * 0.7071, (u - s * v) * 0.7071
stud = 1 - step(0.75, 1.1, (a / 0.4) ** 2 + (np.abs(c) / 0.115) ** 1.6)
lum = 0.4 + 0.07 * stud + 0.02 * grain + 0.016 * fine + 0.012 * noise(30, 30)
save("yellow", lum, (1.0, 1.0, 1.0), stud, 1.3, 0.52 - 0.12 * stud + 0.03 * grain)
