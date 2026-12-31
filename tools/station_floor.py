#!/usr/bin/env python3
"""The Station's marble floor, drawn once as distances: public/textures/station_floor.webp (lossless), two pages side by side, each
2048 x 2048 over the whole hall (140 x 150 m). A channel says how far (+-0.6 m, 128 = the edge, brighter = inside) a point is from a
kind of stone, so every edge is sharp at the bumper however far apart the pixels are (src/view/arenaView.ts HAS_INLAY).
  page 1: R green marble, G brass strips, B honey marble     page 2: R red marble, G black marble, B how trodden it is
Written in the plan's directions (e east, n north) like src/sim/arenas/station.ts; the game's x is -e.
  python3 tools/station_floor.py [preview.png]"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import station_tex as ST

N, HE, HN, REACH = 2048, 70.0, 75.0, 0.6
x = (np.arange(N) + 0.5) / N * 2 * HE - HE
z = (np.arange(N) + 0.5) / N * 2 * HN - HN
E, Z = np.meshgrid(-x, z)
OUT = -9.0
hyp = np.hypot


def disc(c, r):
    return r - hyp(E - c[0], Z - c[1])


def ring(c, r0, r1):
    d = hyp(E - c[0], Z - c[1])
    return np.minimum(r1 - d, d - r0)


def box(c, he, hn, deg=0.0):
    a = np.radians(deg)
    de, dn = E - c[0], Z - c[1]
    u, v = np.abs(de * np.cos(a) - dn * np.sin(a)) - he, np.abs(de * np.sin(a) + dn * np.cos(a)) - hn
    return -(hyp(np.maximum(u, 0), np.maximum(v, 0)) + np.minimum(np.maximum(u, v), 0))


def rounded(he, hn, r):
    u, v = np.abs(E) - he + r, np.abs(Z) - hn + r
    return r - hyp(np.maximum(u, 0), np.maximum(v, 0)) - np.minimum(np.maximum(u, v), 0)


def poly(p):
    p = np.asarray(p, float)
    d = np.full(E.shape, 1e9)
    s = np.ones(E.shape)
    for i in range(len(p)):
        a, b = p[i], p[i - 1]
        ex, ey = b - a
        wx, wy = E - a[0], Z - a[1]
        t = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1)
        d = np.minimum(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
        c1, c2, c3 = Z >= a[1], Z < b[1], ex * wy > ey * wx
        s = np.where((c1 & c2 & c3) | (~c1 & ~c2 & ~c3), -s, s)
    return -s * np.sqrt(d)


def band(d, a, b):
    """What lies between a and b of a distance."""
    return np.minimum(d - a, b - d)


L = {k: np.full(E.shape, OUT) for k in ("verde", "brass", "honey", "rosso", "nero")}


def put(k, d):
    L[k] = np.maximum(L[k], d)


def clear(d, *ks):
    """Nothing of what was laid before inside d."""
    for k in ks or L:
        L[k] = np.minimum(L[k], -d)


def line(d, w=0.045):
    put("brass", w - np.abs(d))


def rot(c, r, deg):
    a = np.radians(deg)
    return [c[0] + r * np.sin(a), c[1] + r * np.cos(a)]


# ── the field: a lattice of honey lines on every fourth slab, a black diamond in brass at each crossing ──
P = 9.6
gx, gz = np.abs((E + P / 2) % P - P / 2), np.abs((Z + P / 2) % P - P / 2)
put("honey", 0.3 - np.minimum(gx, gz))
line(np.minimum(gx, gz) - 0.3, 0.02)
dia = (0.95 - gx - gz) / np.sqrt(2)
clear(dia + 0.05)
put("nero", dia)
line(dia)
# a red one, smaller, in the middle of every field, and thin green lozenge lines round it
mx, mz = np.abs(E % P - P / 2), np.abs(Z % P - P / 2)
put("rosso", (0.5 - mx - mz) / np.sqrt(2))
line((0.5 - mx - mz) / np.sqrt(2), 0.03)
loz = (3.6 - mx - mz) / np.sqrt(2)
put("verde", band(loz, -0.11, 0.11))

# ── the loop: a honey road between green and brass, chevrons in it that show the way ──
r = rounded(50, 56, 45)
road = 4.9 - np.abs(r)
clear(road + 0.9)
put("honey", road)
for s in (-1, 1):
    d = r * s
    put("verde", band(d, 4.9, 5.7))
    line(d - 4.9)
    line(d - 5.7)
    line(d - 4.35, 0.03)
mid = [(50, 0), (-50, 0)]
for e0, sg in ((50, -1), (-50, 1)):
    for k in range(-3, 4):
        n = k * 3.1
        a = [[e0 - 2.2, n - sg * 0.7], [e0, n + sg * 0.7], [e0 + 2.2, n - sg * 0.7], [e0 + 2.2, n - sg * 1.4], [e0, n], [e0 - 2.2, n - sg * 1.4]]
        d = poly(a)
        clear(d, "honey")
        put("rosso", d)
        line(d, 0.03)
for i in range(44):
    # black roundels down the middle of the road, off the straights with the chevrons
    t = i / 44 * 2 * np.pi
    c = (5 + 45 * abs(np.sin(t))) * np.sign(np.sin(t) or 1), (11 + 45 * abs(np.cos(t))) * np.sign(np.cos(t) or 1)
    if abs(c[1]) < 14:
        continue
    q = box(c, 0.42, 0.42, 45 + np.degrees(t))
    clear(q, "honey")
    put("nero", q)
    line(q, 0.03)

# ── along the walls: green and brass, a row of red diamonds ──
w = np.minimum(HE - np.abs(E), HN - np.abs(Z))
clear(2.5 - w)
put("verde", band(w, 0.7, 1.9))
for v in (0.7, 1.9, 2.4):
    line(w - v)
along = np.where(HE - np.abs(E) < HN - np.abs(Z), Z, E)
a = np.abs((along + 0.9) % 1.8 - 0.9)
d = (0.42 - a - np.abs(w - 1.3)) / np.sqrt(2)
clear(d, "verde")
put("rosso", d)
line(d, 0.022)

# ── the rotunda: a sixteen-pointed star, its rings ──
c0 = (0, 0)
clear(disc(c0, 30.2))
for R0, R1, k in ((28.2, 29.4, "verde"), (26.2, 26.8, "honey"), (14.0, 15.4, "verde")):
    put(k, ring(c0, R0, R1))
    line(ring(c0, R0, R1))
line(disc(c0, 30.2))
th = np.arctan2(E, Z)
R = hyp(E, Z)
k = 48
a = np.abs((th / (2 * np.pi) * k) % 1 - 0.5) / k * 2 * np.pi * R
d = (0.42 - a - np.abs(R - 28.8)) / np.sqrt(2)
clear(d, "verde")
put("nero", d)
for i in range(16):
    big = 2 if i % 4 == 0 else 1 if i % 2 == 0 else 0
    tip, half = (26.0, 3.4) if big == 2 else (22.6, 2.4) if big == 1 else (18.6, 1.3)
    deg = i * 22.5
    f, g = rot(c0, 1, deg), rot(c0, 1, deg + 90)
    base, top = 15.4, tip
    for s, kk in ((-1, "nero" if big == 2 else "verde"), (1, "rosso" if big else "honey")):
        q = poly([[f[0] * base, f[1] * base], [f[0] * top, f[1] * top], [f[0] * base + g[0] * half * s, f[1] * base + g[1] * half * s]])
        put(kk, q)
        line(q, 0.035)

# ── medallions: at the piers, and with the terminal's letters where one comes in ──
def medal(c, r, n=16, letters=None):
    clear(disc(c, r))
    put("nero", ring(c, r - 0.75, r))
    line(disc(c, r))
    line(disc(c, r - 0.75))
    put("honey", ring(c, r - 1.15, r - 0.75))
    line(disc(c, r - 1.15), 0.03)
    if letters is None:
        for i in range(n):
            a0, a1, am = (360 / n * (i + q) for q in (0, 1, 0.5))
            q = poly([rot(c, r * 0.44, a0), rot(c, r - 1.2, am), rot(c, r * 0.44, a1)])
            put("rosso" if i % 2 else "verde", q)
            line(q, 0.025)
    else:
        put("verde", disc(c, r - 1.15))
        m = Image.new("L", (N * 2, N * 2), 0)
        px = N * 2 / (2 * HE)
        t = ST.text(letters, 400, wght=800, track=10)
        k = (r - 1.7) * 1.5 * px / t.width
        # (read by who comes from the north doors: the picture's rows run north, its columns west)
        t = t.resize((int(t.width * k), int(t.height * k * HE / HN)), Image.LANCZOS)
        m.paste(t.transpose(Image.FLIP_LEFT_RIGHT).transpose(Image.FLIP_LEFT_RIGHT), (int((HE - c[0]) * px - t.width / 2), int((c[1] + HN) / (2 * HN) * N * 2 - t.height / 2)))
        a = np.asarray(m) > 127
        pad = int((r + 1) / (2 * HE) * N)
        ci, cj = int((c[1] + HN) / (2 * HN) * N), int((HE - c[0]) / (2 * HE) * N)
        ys, xs = slice(ci - pad, ci + pad), slice(cj - pad, cj + pad)
        A = a[2 * ys.start : 2 * ys.stop, 2 * xs.start : 2 * xs.stop]
        ed = (A != np.roll(A, 1, 0)) | (A != np.roll(A, 1, 1))
        py, pxs = np.where(ed)
        yy, xx = np.mgrid[0 : 2 * pad, 0 : 2 * pad]
        best = np.full(yy.shape, 1e9)
        for j in range(0, len(py), 400):
            dy, dx = (yy[..., None] * 2 + 1 - py[j : j + 400]) * HN / N, (xx[..., None] * 2 + 1 - pxs[j : j + 400]) * HE / N
            best = np.minimum(best, (dy * dy + dx * dx).min(axis=-1))
        ins = A[1::2, 1::2]
        d = np.sqrt(best) * np.where(ins, 1, -1)
        L["brass"][ys, xs] = np.maximum(L["brass"][ys, xs], d)


for e in (-46, 46):
    for n in (-52, 52):
        medal((e, n), 5.6)
medal((0, -46), 7.4, letters="MT")
medal((36, -8), 5.0, 12)

# ── round every way down: a border, and a runner that leads to its head ──
STAIRS = [((-25, -11, 4, 34), 1), ((11, 25, -34, -4), -1), ((-70, -60, 0, 30), 1), ((60, 70, -30, 0), -1)]
WELLS = [(14, 26, 37, 47), (-26, -14, -47, -37)]


def rect(h, m=0.0):
    return box(((h[0] + h[1]) / 2, (h[2] + h[3]) / 2), (h[1] - h[0]) / 2 + m, (h[3] - h[2]) / 2 + m)


for h, up in STAIRS:
    # (you come on to it from its high end)
    hi = h[3] if up > 0 else h[2]
    he = (h[1] - h[0]) / 2
    ce = (h[0] + h[1]) / 2
    ln = 9.0
    q = box((ce, hi + up * ln / 2), he, ln / 2)
    clear(q)
    put("honey", q)
    line(q)
    for i in range(3):
        n = hi + up * (7.6 - i * 2.4)
        a = [[ce - he * 0.6, n + up * 0.7], [ce, n - up * 0.7], [ce + he * 0.6, n + up * 0.7], [ce + he * 0.6, n + up * 1.5], [ce, n + up * 0.1], [ce - he * 0.6, n + up * 1.5]]
        d = poly(a)
        clear(d, "honey")
        put("nero", d)
        line(d, 0.03)
for h in [s[0] for s in STAIRS] + WELLS:
    d = -rect(h)
    clear(2.2 - d)
    put("verde", band(d, 0.16, 1.1))
    line(d - 0.1, 0.1)
    line(d - 1.1)
    put("honey", band(d, 1.1, 2.0))
    line(d - 2.0)
    cx, cz = (h[0] + h[1]) / 2, (h[2] + h[3]) / 2
    u = np.where(np.abs(E - cx) - (h[1] - h[0]) / 2 > np.abs(Z - cz) - (h[3] - h[2]) / 2, Z, E)
    a = np.abs((u + 0.6) % 1.2 - 0.6)
    q = (0.3 - a - np.abs(d - 1.55)) / np.sqrt(2)
    clear(q, "honey")
    put("nero", q)

# ── where feet and tyres go ──
trod = np.exp(-(r / 3.0) ** 2) * 0.9
for (a, b), k in (((0, 73), (0, 15)), 1.8), (((-26, 73), (-14, 14)), 1.6), (((26, 73), (14, 14)), 1.6), (((0, -60), (0, -15)), 2.2), (((55, 30), (16, 4)), 1.8), (((-57, -26), (-15, -5)), 1.8), (((-18, 36), (-20, 60)), 2.6), (((18, -36), (20, -60)), 2.6):
    ax, az = a
    ex, ez = b[0] - ax, b[1] - az
    t = np.clip(((E - ax) * ex + (Z - az) * ez) / (ex * ex + ez * ez), 0, 1)
    trod = np.maximum(trod, 0.8 * np.exp(-((hyp(E - ax - ex * t, Z - az - ez * t) / k) ** 2)))
trod = np.maximum(trod, 0.7 * np.exp(-(((R - 18) / 3.5) ** 2)))

enc = lambda d: np.clip(np.round(128 + d / REACH * 127), 0, 255).astype(np.uint8)
one = np.dstack([enc(L["verde"]), enc(L["brass"]), enc(L["honey"])])
two = np.dstack([enc(L["rosso"]), enc(L["nero"]), np.round(np.clip(trod, 0, 1) * 255).astype(np.uint8)])
out = f"{ST.T.ROOT}/public/textures/station_floor.webp"
Image.fromarray(np.hstack([one, two])).save(out, lossless=True, quality=100, method=6)
import os

print("  station_floor.webp", os.path.getsize(out) // 1024, "KB")
if len(sys.argv) > 1:
    c = np.full(E.shape + (3,), (225, 214, 195), np.uint8)
    for k, rgb in (("honey", (200, 160, 100)), ("verde", (30, 80, 55)), ("rosso", (120, 34, 28)), ("nero", (26, 24, 26)), ("brass", (240, 190, 70))):
        c[L[k] > 0] = rgb
    # (as the plan is drawn: north up, east to the right)
    Image.fromarray(c[::-1, ::-1]).resize((1400, 1500)).save(sys.argv[1])
