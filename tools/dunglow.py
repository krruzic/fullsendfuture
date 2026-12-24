#!/usr/bin/env python3
"""Dungeon mood pass (docs/handoff/mood-dungeon.md): recolour what glows green in the hall so green is left to the
chasm. The rune stone layer (assets/textures/dungeon/glow.webp: wall feet, kerb blocks) goes ice blue, the guardians'
crystals violet, the chandeliers' crystals candle gold (public/models/arena/dungeon.webp, a 1024 quadrant per prop).
Only green texels are touched, so running it twice changes nothing. Run it again after `pnpm textures dungeon` or
tools/blender/dungeon_build.py, then `python3 tools/textures.py --pack dungeon`.
"""
import colorsys, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def hsv(a):
    mx, mn = a.max(axis=2), a.min(axis=2)
    d = np.maximum(mx - mn, 1e-5)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    s = np.where(mx > 1e-5, (mx - mn) / np.maximum(mx, 1e-5), 0)
    return h, s, mx


def rgb(h, s, v):
    k = lambda n: (n + h / 60) % 6
    f = lambda n: v - v * s * np.clip(np.minimum(k(n), 4 - k(n)), 0, 1)
    return np.stack([f(5), f(3), f(1)], axis=2)


def recolor(a, alpha, hue, sat, base=0.0, min_s=0.2, min_v=0.0, glow=False):
    """Green texels (hue 80-185) of a (float rgb) to `hue`, saturation base + s * sat; glow: every green texel of
    the glow mask (alpha < 1) as well, however pale."""
    h, s, v = hsv(a)
    m = (h > 80) & (h < 185) & (((s > min_s) & (v > min_v)) | (glow & (alpha < 0.95) & (s > 0.03)))
    out = rgb(np.full_like(h, hue), np.clip(base + s * sat, 0, 1), v)
    return np.where(m[..., None], out, a), int(m.sum())


def run(path, jobs, **save):
    im = Image.open(path).convert("RGBA")
    px = np.asarray(im, dtype=np.float32) / 255
    for (x0, y0, x1, y1), kw in jobs:
        x1, y1 = x1 or px.shape[1], y1 or px.shape[0]
        px[y0:y1, x0:x1, :3], n = recolor(px[y0:y1, x0:x1, :3], px[y0:y1, x0:x1, 3], **kw)
        print(f"{os.path.relpath(path, ROOT)} {x0},{y0}: {n} texels")
    Image.fromarray((px * 255 + 0.5).astype(np.uint8), "RGBA").save(path, **save)


run(os.path.join(ROOT, "assets/textures/dungeon/glow.webp"), [((0, 0, 0, 0), dict(hue=204, sat=0.62))],
    quality=88, method=6, exact=True)
run(os.path.join(ROOT, "public/models/arena/dungeon.webp"), [
    ((0, 0, 1024, 1024), dict(hue=268, sat=1.1, base=0.22, min_s=0.14, min_v=0.6, glow=True)),
    ((1024, 0, 2048, 1024), dict(hue=36, sat=0.7, base=0.12, min_s=0.14, min_v=0.45, glow=True)),
], quality=88, method=6, exact=True, alpha_quality=100)
