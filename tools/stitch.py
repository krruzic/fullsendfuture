#!/usr/bin/env python3
"""Evens out the light map along the joints of one surface whose two sides lie in different charts (src/view/flush.ts): along each,
the texels either side are moved until both read the same (their mean), a dozen rounds, a softer share one texel further in.
  tools/stitch.py <seams.json> <public/light/arena> [--check]    (--check: only measure the steps, change nothing)"""
import json
import os
import sys
import numpy as np
from PIL import Image

D = json.load(open(sys.argv[1]))
base, check = sys.argv[2], "--check" in sys.argv
RANGE = json.load(open(base + ".json"))["range"]
S = np.array(D["seams"], dtype=np.float64).reshape(-1, 8)


def points(size):
    """Along every seam a point each half texel: (u, v) in texels on either side."""
    A, B = [], []
    for s in S * size:
        n = int(max(np.hypot(s[2] - s[0], s[3] - s[1]), np.hypot(s[6] - s[4], s[7] - s[5])) * 2) + 2
        t = np.linspace(0, 1, n)[:, None]
        A.append(s[0:2] + (s[2:4] - s[0:2]) * t)
        B.append(s[4:6] + (s[6:8] - s[4:6]) * t)
    return np.concatenate(A) - 0.5, np.concatenate(B) - 0.5


def foot(p, size):
    i = np.floor(p).astype(int)
    f = p - i
    idx, w = [], []
    for dx in (0, 1):
        for dy in (0, 1):
            x, y = np.clip(i[:, 0] + dx, 0, size - 1), np.clip(i[:, 1] + dy, 0, size - 1)
            idx.append(y * size + x)
            w.append(np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]))
    return np.stack(idx, 1), np.stack(w, 1)


for ext in ("a", "n", "s", "k", "d", "f"):
    path = f"{base}.{ext}.png"
    if not os.path.exists(path):
        continue
    im = np.asarray(Image.open(path).convert("RGBA")).astype(np.float64)
    size = im.shape[0]
    # (s, k and f are four plain numbers a texel: taken for RGBM, their fourth was written over with the largest)
    light = ext in "an"
    plain = ext in "skf"
    px = (im[..., :3] / 255 * im[..., 3:] / 255 * RANGE if light else im / 255).reshape(size * size, -1)
    ia, wa = foot(A := points(size)[0], size)
    ib, wb = foot(points(size)[1], size)
    read = lambda i, w: (px[i] * w[..., None]).sum(1)

    def step():
        a, b = read(ia, wa), read(ib, wb)
        if not light:
            return np.abs(a - b).max(1)
        return np.abs(a - b).max(1) / (np.maximum(a, b).max(1) + 0.02)

    s0 = step()
    msg = f"  {ext}: {len(s0)} points, step mean {s0.mean():.3f}, over 10%: {(s0 > 0.1).mean() * 100:.1f}%"
    if not check:
        old = px.copy()
        # (no texel leaves the range of what it was and what was read there: small charts overshot into blotches)
        lo, hi = px.copy(), px.copy()
        a, b = read(ia, wa), read(ib, wb)
        for i, w in ((ia, wa), (ib, wb)):
            for k in range(4):
                on = w[:, k] > 0.05
                for v in (a, b):
                    np.minimum.at(lo, i[on, k], v[on])
                    np.maximum.at(hi, i[on, k], v[on])
        for r in range(24):
            a, b = read(ia, wa), read(ib, wb)
            m = (a + b) / 2
            if light:
                # (a side that lies buried under something was baked black: the other one is right)
                la, lb = a.max(1, keepdims=True), b.max(1, keepdims=True)
                m = np.where(la < 0.1 * lb, b, np.where(lb < 0.1 * la, a, m))
            else:
                # (the same for what is shut in: brass is all reflection, and went black beside a buried end)
                la, lb = (a[:, :1], b[:, :1]) if ext == "s" else (a.max(1, keepdims=True), b.max(1, keepdims=True)) if plain else (a[:, 3:], b[:, 3:])
                m = np.where(la < 0.35 * lb, b, np.where(lb < 0.35 * la, a, m))
            acc, n = np.zeros_like(px), np.zeros(len(px))
            for i, w, d in ((ia, wa, m - a), (ib, wb, m - b)):
                # (what brings the reading to the mean with the least change to its four texels)
                g = w / (w * w).sum(1, keepdims=True)
                for k in range(4):
                    np.add.at(acc, i[:, k], (g[:, k] * w[:, k])[:, None] * d)
                    np.add.at(n, i[:, k], w[:, k])
            px += np.where(n[:, None] > 1e-6, acc / np.maximum(n, 1e-6)[:, None], 0)
            px = np.clip(px, lo, hi)
        s1 = step()
        msg += f"  ->  {s1.mean():.3f}, {(s1 > 0.1).mean() * 100:.1f}%"
        moved = np.abs(px - old).max(1) > 1e-6
        o = im.reshape(size * size, 4).copy()
        if light:
            q = np.maximum(px, 0)
            mm = np.ceil(np.clip(q.max(1) / RANGE, 1 / 255, 1) * 255) / 255
            o[moved, :3] = np.round(np.clip(q / (mm[:, None] * RANGE), 0, 1) * 255)[moved]
            o[moved, 3] = np.round(mm * 255)[moved]
        else:
            o[moved] = np.round(px * 255)[moved]
        Image.fromarray(o.reshape(size, size, 4).astype(np.uint8)).save(path, compress_level=9)
    print(msg)
