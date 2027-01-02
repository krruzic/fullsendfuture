#!/usr/bin/env python3
"""The Lodge's own materials out of runs/gen/lodge_{mat,rooms,fit}.png (prompts in tools/prompts/lodge/) into assets/textures/tundra/:
  shingle, fieldstone, logs   tiles of the sheet; beam, post, parquet are made from numbers here
  rooms   2 x 2 pictures, a bay of the hall each: bar, reception, ski hire, library (what is bright in them glows)
  lfit    3 x 3 pictures: window lit, dark, shuttered; room door, front doors, skis; painting, railing, rug
  plaster, larch, snowcut, firewood   the village's walls (runs/gen/resort_mat.png)
  vfit    3 x 3 pictures (resort_fit.png): barn doors, ski shop, bakery; ticket hatch, ski rack, toboggans; piste map, rescue sledge, crates
  python3 tools/lodge_tex.py && python3 tools/textures.py --pack tundra"""
import os
import numpy as np
from PIL import Image
from kit_tex import blur
from textures import ROOT, SIZE, seamless
from tundra_tex import OUT, flat, save

gen = lambda n: Image.open(os.path.join(ROOT, f"runs/gen/lodge_{n}.png")).convert("RGB")


gen2 = lambda n: Image.open(os.path.join(ROOT, f"runs/gen/resort_{n}.png")).convert("RGB")


def blur1(row, s):
    """A column of row means, smoothed round the tile."""
    n = row.shape[0]
    f = np.exp(-2 * (np.pi * np.fft.rfftfreq(n) * s) ** 2)[:, None, None]
    return np.fft.irfft(np.fft.rfft(row, axis=0) * f, n, axis=0)


def cells_of(im, n):
    """The same of pale swatches (plaster, snow): by where they are, the gutters cut away."""
    w = im.width // n
    m = w // 24
    for k in range(n * n):
        x0, y0 = (k % n) * w, (k // n) * w
        yield im.crop((x0 + m, y0 + m, x0 + w - m, y0 + w - m))


def cells(im, n):
    """The n x n pictures of a sheet on white: each cut to what is not white."""
    w = im.width // n
    for k in range(n * n):
        x0, y0 = (k % n) * w + w // 30, (k // n) * w + w // 30
        a = im.crop((x0, y0, x0 + w - w // 15, y0 + w - w // 15))
        g = np.asarray(a, dtype=np.float32)
        ink = (g.min(axis=2) < 205) & (g.max(axis=2) > 26)
        cx, cy = np.where(ink.mean(axis=0) > 0.3)[0], np.where(ink.mean(axis=1) > 0.3)[0]
        yield a.crop((cx[0] + 5, cy[0] + 5, cx[-1] - 4, cy[-1] - 4))


def sheet(name, pics, n, glow, relief=0.8):
    """Pictures side by side, stretched over their cells; `glow[k]`: how much of what is bright in it shines."""
    out, lit = Image.new("RGB", (SIZE, SIZE)), np.zeros((SIZE, SIZE), np.float32)
    e = [round(i * SIZE / n) for i in range(n + 1)]
    for k, p in enumerate(pics):
        c, r = k % n, k // n
        q = p.resize((e[c + 1] - e[c], e[r + 1] - e[r]), Image.LANCZOS)
        out.paste(q, (e[c], e[r]))
        if glow[k]:
            g = np.asarray(q, dtype=np.float32) / 255
            warm = np.clip(g[..., 0] * 1.5 - g[..., 2] * 0.5, 0, 1)
            lit[e[r] : e[r + 1], e[c] : e[c + 1]] = np.clip((warm - 0.34) / 0.5, 0, 1) ** 1.3 * glow[k]
    save(out, name, relief, flip=True)
    f = os.path.join(OUT, name + ".webp")
    a = Image.open(f).convert("RGB")
    a.putalpha(Image.fromarray((blur(lit, 1.0).clip(0, 1) * 255).astype(np.uint8)))
    a.save(f, quality=90, method=6, exact=True)


def grain(w, h, seed, long=90, fine=1.1):
    """Wood grain along x: 0 dark .. 1 light; it wraps."""
    r = np.random.default_rng(seed)

    def n(sx, sy):
        v = r.standard_normal((h, w)).astype(np.float32)
        f = np.exp(-2 * (np.pi * np.fft.rfftfreq(w) * sx) ** 2)[None] * np.exp(-2 * (np.pi * np.fft.fftfreq(h) * sy) ** 2)[:, None]
        v = np.fft.irfft2(np.fft.rfft2(v) * f, v.shape)
        return (v - v.mean()) / v.std()

    a = 0.5 * n(long, fine) + 0.35 * n(long * 2, fine * 3) + 0.4 * n(long * 1.5, 12)
    crack = np.clip(n(long * 1.4, 0.9) - 2.1, 0, 1.2)
    return a, crack, n(160, 90)


def timber(name, turned):
    """One piece of old sawn pine: the grain along u (a beam) or along v (a post)."""
    a, crack, slow = grain(SIZE, SIZE, 31)
    k = np.clip(1 + 0.17 * a + 0.03 * slow, 0.4, 1.6)[..., None]
    c = np.array([0.36, 0.275, 0.20]) * k + np.array([0.008, 0.0, -0.006]) * slow[..., None]
    c = c * (1 - 0.75 * np.clip(crack, 0, 1))[..., None]
    im = Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8))
    save(im.transpose(Image.ROTATE_90) if turned else im, name, 1.1)


def herringbone():
    """Oak blocks four times as long as wide, each of its own tone, laid so that the tile closes on itself (16 x 16 widths)."""
    n, c = 16, SIZE // 16
    gs = [grain(SIZE, SIZE, 40 + i, 60, 1.0) for i in range(3)]
    r = np.random.default_rng(7)
    tone = {}
    yy, xx = np.mgrid[0:SIZE, 0:SIZE]
    i, j, fx, fy = xx // c, yy // c, xx % c, yy % c
    d = (i - j) % 8
    flat_ = d < 4
    bi, bj = np.where(flat_, i - d, i) % n, np.where(flat_, j, j - (7 - d)) % n
    along = np.where(flat_, d * c + fx, (7 - d) * c + fy)
    across = np.where(flat_, fy, fx)
    key = bi * n + bj
    t = r.normal(0, 1, n * n)
    warm = r.normal(0, 1, n * n)
    ox, oy = r.integers(0, SIZE, n * n), r.integers(0, SIZE, n * n)
    pick = r.integers(0, 3, n * n)[key]
    u, v = (along + ox[key]) % SIZE, (across + oy[key]) % SIZE
    a = np.choose(pick, [g[0][v, u] for g in gs])
    crack = np.choose(pick, [g[1][v, u] for g in gs])
    k = np.clip(1 + 0.12 * a + 0.075 * t[key], 0.5, 1.5)[..., None]
    col = np.array([0.47, 0.355, 0.255]) * k * (1 + np.array([0.03, 0, -0.04]) * warm[key][..., None])
    edge = np.minimum(np.minimum(along, 4 * c - 1 - along), np.minimum(across, c - 1 - across))
    col = col * (1 - 0.5 * np.exp(-((edge / 1.3) ** 2)) - 0.10 * np.exp(-edge / 7.0) - 0.5 * np.clip(crack, 0, 1))[..., None]
    save(Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)), "parquet", 0.55, 0.5)


if __name__ == "__main__":
    timber("beam", False)
    timber("post", True)
    herringbone()
    for name, p, relief in zip(("shingle", "", "fieldstone", "logs"), cells(gen("mat"), 2), (1.5, 0.7, 1.7, 1.2)):
        if name:
            save(flat(seamless(p), 1.4), name, relief)
    for name, p, relief in zip(("plaster", "larch", "snowcut", "firewood"), cells_of(gen2("mat"), 2), (0.6, 1.3, 1.0, 1.9)):
        q = seamless(p)
        if name == "larch":
            # (weathered from the top down: laid on twice that was a stripe along the wall every three metres)
            g = np.asarray(q, dtype=np.float32)
            row = g.mean(axis=1, keepdims=True)
            g = g * (g.mean(axis=(0, 1)) / np.maximum(blur1(row, 26), 1))
            q = Image.fromarray(np.clip(g, 0, 255).astype(np.uint8))
        save(flat(q, 1.3), name, relief)
    sheet("vfit", cells(gen2("fit"), 3), 3, [0, 1, 1, 0.8, 0, 0, 0, 0, 0])
    # the boost's arrows, painted on planks (shared/boost has them on tread plate): its green stays and glows, the plate is wood
    im = Image.open(os.path.join(ROOT, "assets/textures/shared/boost.webp"))
    g = np.asarray(im.convert("RGBA").resize((SIZE, SIZE), Image.LANCZOS), dtype=np.float32) / 255
    on = np.clip((g[..., 1] - 0.5 * g[..., 0] - 0.5 * g[..., 2] - 0.12) * 5, 0, 1)
    w = np.asarray(Image.open(os.path.join(OUT, "timber.webp")).convert("RGB").resize((SIZE, SIZE)), dtype=np.float32) / 255
    worn = np.clip(on - 0.35 * (w.mean(axis=2) < 0.2), 0, 1)
    c = w * (1 - worn[..., None]) * 0.85 + np.array([0.05, 0.85, 0.28]) * worn[..., None] * (0.75 + 0.5 * w.mean(axis=2)[..., None])
    save(Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8)), "arrows", 1.0)
    f = os.path.join(OUT, "arrows.webp")
    a = Image.open(f).convert("RGB")
    a.putalpha(Image.fromarray((worn * 255).astype(np.uint8)))
    a.save(f, quality=90, method=6, exact=True)
    sheet("rooms", cells(gen("rooms"), 2), 2, [1, 0.9, 1, 1])
    sheet("lfit", cells(gen("fit"), 3), 3, [1, 0, 0, 0, 0.9, 0, 0, 0, 0])
