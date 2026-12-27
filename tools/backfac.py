#!/usr/bin/env python3
"""The backdrop's facades (data/backfac.json) -> assets/textures/fac/<layer>.webp -> public/textures/fac_alb.ktx2 (an
ETC1S array with alpha, layers in the file's order, then the two layers of strips). The sheets (runs/gen/oob) are flat
elevations whose glass is painted pure magenta: it is keyed out into alpha (1 = glass, drawn by the shader: sky by day,
rooms by night) and the wall colour is carried on under it. Every bay and storey is found by the grid of its windows and
brought to the same size, so the tile repeats on whole bays. Needs what tools/textures.py needs.

  python3 tools/backfac.py --cutouts     the horizon's ridges and Tundra's pines
  python3 tools/backfac.py [--pack] [layer ...]      a contact sheet goes to runs/oob/facades.jpg
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T

CFG = json.load(open(os.path.join(T.ROOT, "data/backfac.json")))
S = CFG["size"]
SRC = os.path.join(T.ROOT, "assets/textures/fac")
GEN = next(
    d
    for d in (os.path.join(T.ROOT, "runs/gen/oob"), os.path.expanduser("~/Projects/rushbattle/runs/gen/oob"))
    if os.path.isdir(d)
)


def sheet(n):
    return np.asarray(Image.open(os.path.join(GEN, n + ".png")).convert("RGB"), dtype=np.float32) / 255


def blur(a, r):
    if a.ndim == 3:
        return np.stack([blur(a[..., i], r) for i in range(a.shape[2])], axis=2)
    for ax in (0, 1):  # a running mean, twice: nearly a Gaussian
        for _ in range(2):
            k = 2 * r + 1
            c = np.cumsum(np.pad(a.astype(np.float64), [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode="edge"), axis=ax)
            a = (np.take(c, range(k, c.shape[ax]), axis=ax) - np.take(c, range(0, c.shape[ax] - k), axis=ax)) / k
    return a.astype(np.float32)


def key(a):
    """(wall colour carried on under the glass, glass 0..1)"""
    m = np.clip((np.minimum(a[..., 0], a[..., 2]) - a[..., 1] - 0.08) / 0.72, 0, 1)
    # (bars thinner than the key's soft edge: what is not magenta at all is wall)
    wall = 1 - m
    out = np.where(m[..., None] < 0.98, (a - m[..., None] * np.array([1, 0, 1], np.float32)) / np.maximum(wall, 0.05)[..., None], 0)
    out = np.clip(out, 0, 1)
    # what is left of the key's pink on the frames
    pink = np.clip(np.minimum(out[..., 0], out[..., 2]) - out[..., 1], 0, 1)
    out[..., 0] -= pink * 0.9
    out[..., 2] -= pink * 0.9
    w = (wall > 0.85).astype(np.float32)
    fill, have = out * w[..., None], w
    acc = out * w[..., None]
    got = w.copy()
    for r in (4, 12, 40, 120):
        k = blur(have, r)
        f = blur(fill, r) / np.maximum(k, 1e-4)[..., None]
        new = (got < 0.5) & (k > 1e-3)
        acc[new] = f[new]
        got[new] = 1
    return acc, m


def period(p, n0):
    """Period of a profile that repeats about n0 times, to a fraction of a pixel."""
    q = p - p.mean()
    L = len(q)
    lo, hi = int(L / (n0 + 0.6)), int(L / max(n0 - 0.6, 0.7))
    best = max(range(lo, min(hi, L - 40)), key=lambda s: float((q[:-s] * q[s:]).mean() / (q[:-s].std() * q[s:].std() + 1e-6)))
    return best


def lines(m, axis, count):
    """Positions of the grid's lines (middles of the piers / spandrels) along an axis."""
    p = m.mean(axis=axis)
    P = period(p, count)
    soft = np.convolve(np.pad(p, P, mode="edge"), np.ones(max(3, P // 12)) / max(3, P // 12), mode="same")[P:-P]
    ph = min(range(P), key=lambda o: float(soft[o::P].mean()))
    # the middle of the bare run round the phase
    fold = np.array([soft[o::P].mean() for o in range(P)])
    lowv = fold.min() + 0.06 * (fold.max() - fold.min())
    a = b = 0
    while fold[(ph - a - 1) % P] <= lowv and a < P // 2:
        a += 1
    while fold[(ph + b + 1) % P] <= lowv and b < P // 2:
        b += 1
    ph = (ph + (b - a) / 2) % P
    return P, ph


def cut(a, m, xs, ys, w, h):
    """The box between grid lines xs and ys, each cell brought to the same size."""
    rows = []
    for j in range(len(ys) - 1):
        cells = []
        for i in range(len(xs) - 1):
            box = (xs[i], ys[j], xs[i + 1], ys[j + 1])
            cw, ch = w // (len(xs) - 1), h // (len(ys) - 1)
            cw = cw if i < len(xs) - 2 else w - cw * (len(xs) - 2)
            ch = ch if j < len(ys) - 2 else h - ch * (len(ys) - 2)
            chans = [
                np.asarray(Image.fromarray(c, "F").resize((cw, ch), Image.LANCZOS, box=box))
                for c in (a[..., 0], a[..., 1], a[..., 2], m)
            ]
            cells.append(np.stack(chans, axis=2))
        rows.append(np.concatenate(cells, axis=1))
    return np.concatenate(rows, axis=0)


def wrap(t, axis, w=20):
    """The grain meets itself: what lies past one edge faded into the other."""
    t = np.moveaxis(t, axis, 0).copy()
    n = t.shape[0]
    d = t[0] - t[-1]
    k = (np.linspace(0.5, 0, w) ** 1.0)[:, None, None]
    small = np.abs(d) < 0.25
    t[:w] -= (d * small)[None] * k
    t[n - w :] += (d * small)[None] * k[::-1]
    return np.moveaxis(t, 0, axis)


def even(t):
    """Slow stains out, so that no bay is the dirty one over and over."""
    lum = t[..., :3].mean(axis=2)
    big = blur(np.pad(lum, S // 2, mode="wrap"), S // 3)[S // 2 : -S // 2, S // 2 : -S // 2]
    t[..., :3] *= np.clip(lum.mean() / np.maximum(big, 0.02), 0.8, 1.25)[..., None]
    return t


def save(nm, t):
    os.makedirs(SRC, exist_ok=True)
    im = Image.fromarray((np.clip(t, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    im.save(os.path.join(SRC, nm + ".webp"), quality=92, method=6, exact=True)


def layer(nm):
    L = CFG["layers"][nm]
    a = sheet(L["src"][0])
    n = a.shape[0] // 2
    q = L["src"][1]
    a = a[(q // 2) * n : (q // 2 + 1) * n, (q % 2) * n : (q % 2 + 1) * n]
    a, m = key(a[6:-6, 6:-6])
    # (a grid line can fall just outside the square)
    a, m = np.pad(a, [(16, 16), (16, 16), (0, 0)], mode="edge"), np.pad(m, 16, mode="edge")
    n = a.shape[0]
    across = L.get("on", [3 if nm == "terracotta" else 2 if nm in ("balcony", "cassette") else 4, 4])
    Px, x0 = lines(m, 0, across[0])
    Py, y0 = lines(m, 1, across[1])
    nb, ns = L["n"]
    # whole cells inside the square, the box whose edges agree best
    best = None
    for i in range(-1, 6):
        for j in range(-1, 6):
            xs, ys = x0 + i * Px, y0 + j * Py
            if xs < 0 or ys < 0 or xs + nb * Px > n - 2 or ys + ns * Py > n - 2:
                continue
            X, Y, W, H = int(xs), int(ys), int(nb * Px), int(ns * Py)
            ph = min(Py, n - Y - H)
            e = float(np.abs(a[Y : Y + 30, X : X + W] - a[Y + H - 1 : Y + H + 29, X : X + W][:30]).mean()) if ph > 30 else 0.02
            # (every storey like the next: a cornice in the box shows here)
            cell = [a[Y + k * Py : Y + (k + 1) * Py, X : X + W].mean(axis=(1, 2)) for k in range(ns)]
            v = float(np.mean([np.abs(c - cell[0]).mean() for c in cell])) if ns > 1 else 0
            if best is None or e + 3 * v < best[0]:
                best = (e + 3 * v, xs, ys)
    if best is None:
        raise SystemExit(f"{nm}: {nb} x {ns} cells of {Px} x {Py} do not fit (from {x0:.0f}, {y0:.0f})")
    _, xs, ys = best
    t = cut(a, m, [xs + k * Px for k in range(nb + 1)], [ys + k * Py for k in range(ns + 1)], S, S)
    t = even(wrap(wrap(t, 0), 1))
    save(nm, t)
    print(f"  fac/{nm}: bay {Px} px, storey {Py} px, from {xs:.0f}, {ys:.0f}, glass {t[..., 3].mean():.2f}")


def strips(nm):
    L = CFG["strips"][nm]
    sh = sheet(L["src"])
    N = sh.shape[0]
    out = []
    for b, o in L["bands"].items():
        x0, y0, x1, y1 = [int(round(v * N)) for v in o["box"]]
        a, m = key(sh[y0:y1, x0:x1])
        w = S // (4 // o["bays"])
        t = cut(a, m, [0, a.shape[1]], [0, a.shape[0]], w, S // 4)
        t = np.concatenate([wrap(t, 1, 40)] * (4 // o["bays"]), axis=1)
        out.append(t)
        print(f"  fac/{nm}.{b}: glass {t[..., 3].mean():.2f}")
    save(nm, np.concatenate(out, axis=0))


def names():
    return [*CFG["layers"], *CFG["strips"]]


def pack():
    tool, lib = T.toktx()
    out = os.path.join(T.ROOT, "public/textures/fac_alb.ktx2")
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for nm in names():
            f = os.path.join(tmp, nm + ".png")
            Image.open(os.path.join(SRC, nm + ".webp")).convert("RGBA").save(f)
            files.append(f)
        subprocess.run(
            [tool, "--t2", "--genmipmap", "--layers", str(len(files)), "--encode", "etc1s", "--clevel", "2", "--qlevel", "190",
             "--assign_oetf", "srgb", out, *files], check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  public/textures/fac_alb.ktx2: {os.path.getsize(out) / 1e6:.2f} MB")
    tiles = []
    for nm in names():
        a = np.asarray(Image.open(os.path.join(SRC, nm + ".webp")).convert("RGBA"), np.float32) / 255
        k = a[..., 3:]
        im = Image.fromarray(((a[..., :3] * (1 - k) + np.array([0.25, 0.42, 0.6]) * k) * 255).astype(np.uint8)).resize((300, 300))
        # (four of them: the seams)
        q = Image.new("RGB", (600, 600))
        for i in range(4):
            q.paste(im, ((i % 2) * 300, (i // 2) * 300))
        tiles.append(q)
    sh = Image.new("RGB", (4 * 610, 610 * ((len(tiles) + 3) // 4)))
    for i, t in enumerate(tiles):
        sh.paste(t, ((i % 4) * 610, (i // 4) * 610))
    d = os.path.expanduser("~/Projects/rushbattle/runs/oob")
    os.makedirs(d, exist_ok=True)
    sh.save(os.path.join(d, "facades.jpg"), quality=88)


def cutouts():
    """The mountains on the horizon (4096 x 1024, alpha = land; mirrored where they repeat) and Tundra's pines (four
    in a row, each stretched to its own 512 x 1024), src/view/env/ranges.ts."""
    tool, lib = T.toktx()
    out = {}
    for nm, top in (("ridge_snow", 0.325), ("ridge_dry", 0.335)):
        a = sheet(nm)
        a, m = key(a[int(a.shape[0] * top) : -4])
        h, w = m.shape
        out[nm] = cut(a, m, [0, w], [0, h], 4096, 1024)
    a = sheet("pines")
    h, w = a.shape[:2]
    cells = []
    for x0, x1 in ((0.012, 0.222), (0.217, 0.529), (0.518, 0.747), (0.744, 0.988)):
        c, m = key(a[int(h * 0.045) : int(h * 0.937), int(w * x0) : int(w * x1)])
        # (a neighbour's twig in the corner of the cell)
        cells.append(cut(c, m, [0, c.shape[1]], [0, c.shape[0]], 512, 1024))
    out["pines"] = np.concatenate(cells, axis=1)
    with tempfile.TemporaryDirectory() as tmp:
        for nm, t in out.items():
            t[..., 3] = 1 - t[..., 3]
            save(nm, t)
            f = os.path.join(tmp, nm + ".png")
            Image.open(os.path.join(SRC, nm + ".webp")).convert("RGBA").save(f)
            k = os.path.join(T.ROOT, f"public/textures/{nm}.ktx2")
            subprocess.run([tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "2", "--qlevel", "190", "--assign_oetf", "srgb", k, f],
                           check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
            print(f"  {nm}.ktx2: {os.path.getsize(k) / 1e6:.2f} MB")


def cards():
    """What stands about as a flat picture turned to the view (data/cards.json, src/view/env/ranges.ts): four trees, eight
    people, and the sides of four trucks (env/traffic.ts), in one 2048 x 2048 sheet."""
    tool, lib = T.toktx()
    g = os.path.join(os.path.dirname(GEN), "oob2")
    load = lambda n: np.asarray(Image.open(os.path.join(g, n + ".png")).convert("RGB"), dtype=np.float32) / 255
    out = np.zeros((2048, 2048, 4), np.float32)
    info = {"_about": "Written by tools/backfac.py --cards: each cell of public/textures/cards.ktx2 [u0, v0, u1, v1] and its width over height; trucks: the strips' v."}
    a = load("trees")
    h, w = a.shape[:2]
    info["trees"] = []
    for i, (x0, x1, y0, y1) in enumerate(((0.015, 0.186, 0.138, 0.847), (0.148, 0.427, 0.262, 0.847), (0.421, 0.7455, 0.203, 0.847), (0.7455, 0.982, 0.212, 0.847))):
        X, Y = int(x0 * w), int(y0 * h)
        c, m = key(a[Y : int(y1 * h), X : int(x1 * w)])
        # (the two palms' fronds reach into each other's columns)
        yy, xx = np.mgrid[0 : m.shape[0], 0 : m.shape[1]]
        fx, fy = (xx + X) / w, (yy + Y) / h
        if i == 0:
            m = np.where((fx > 0.148) & (fy > 0.36), 1, m)
        if i == 1:
            m = np.where((fx < 0.186) & (fy < 0.36), 1, m)
        if i > 1:
            # (fine leaves are half key colour all through, and what is left of it turned them rusty)
            crown = np.clip((0.70 - fy) / 0.04, 0, 1)
            lim = np.minimum(c[..., 0], c[..., 1] * 0.92)
            c[..., 0] += (lim - c[..., 0]) * crown
            c[..., 2] += (np.minimum(c[..., 2], c[..., 1] * 0.55) - c[..., 2]) * crown
        t = cut(c, m.astype(np.float32), [0, m.shape[1]], [0, m.shape[0]], 496, 1016)
        out[4:1020, i * 512 + 8 : i * 512 + 504] = np.dstack([t[..., :3], 1 - t[..., 3]])
        info["trees"].append([(i * 512 + 8) / 2048, 4 / 2048, (i * 512 + 504) / 2048, 1020 / 2048, round(m.shape[1] / m.shape[0], 3)])
    a = load("people")
    h, w = a.shape[:2]
    info["people"] = []
    for i, (x0, x1) in enumerate(((0.022, 0.158), (0.159, 0.253), (0.254, 0.373), (0.374, 0.498), (0.499, 0.627), (0.629, 0.725), (0.728, 0.846), (0.848, 0.978))):
        c, m = key(a[int(0.147 * h) : int(0.893 * h), int(x0 * w) : int(x1 * w)])
        t = cut(c, m, [0, m.shape[1]], [0, m.shape[0]], 240, 504)
        out[1028:1532, i * 256 + 8 : i * 256 + 248] = np.dstack([t[..., :3], 1 - t[..., 3]])
        info["people"].append([(i * 256 + 8) / 2048, 1028 / 2048, (i * 256 + 248) / 2048, 1532 / 2048, round(m.shape[1] / m.shape[0], 3)])
    a = load("trucks")
    h, w = a.shape[:2]
    info["trucks"] = []
    for i, (y0, y1) in enumerate(((0.004, 0.249), (0.254, 0.4985), (0.5035, 0.748), (0.754, 0.996))):
        c = a[int(y0 * h) : int(y1 * h), int(0.012 * w) : int(0.988 * w)]
        t = cut(c, np.zeros(c.shape[:2], np.float32), [0, c.shape[1]], [0, c.shape[0]], 2048, 128)
        out[1536 + i * 128 : 1664 + i * 128] = np.dstack([t[..., :3], np.ones((128, 2048), np.float32)])
        info["trucks"].append([(1536 + i * 128 + 3) / 2048, (1536 + (i + 1) * 128 - 3) / 2048])
    json.dump(info, open(os.path.join(T.ROOT, "data/cards.json"), "w"), indent=2)
    save("cards", out)
    with tempfile.TemporaryDirectory() as tmp:
        f = os.path.join(tmp, "cards.png")
        Image.open(os.path.join(SRC, "cards.webp")).convert("RGBA").save(f)
        k = os.path.join(T.ROOT, "public/textures/cards.ktx2")
        subprocess.run([tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "2", "--qlevel", "200", "--assign_oetf", "srgb", k, f],
                       check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
        print(f"  cards.ktx2: {os.path.getsize(k) / 1e6:.2f} MB")


if __name__ == "__main__":
    if "--cards" in sys.argv:
        cards()
        sys.exit()
    if "--cutouts" in sys.argv:
        cutouts()
        sys.exit()
    want = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--pack" not in sys.argv:
        for nm in want or names():
            strips(nm) if nm in CFG["strips"] else layer(nm)
    pack()
