"""The everyday cars that stand about in the arenas (src/view/parkedCars.ts): no Blender, nothing generated, no spend.
Six bodies lofted from a table of measures (BODIES, metres, nose toward +z), each near and far, and one atlas they share,
painted flat from the side, the front, the back and above, so that windows, lamps, seams and trim fit the metal.
  python3 tools/parkedcars.py          -> public/models/arena/parked.webp, parked_lo.webp, parked.bin
  python3 tools/parkedcars.py --look   and .agent/parked.png: every body from the front and the back
The bodies fill the collision hulls that have always stood there (models/hirise.ts SEDAN: 4.5 x 1.9 x 1.42 m, VAN: 4.4 x
1.9 x 1.74): `hull` says which. Change a body to fit its hull, never the other way round.

The atlas says what a spot is made of, not its colour (the shader has the paint): R how light it is, G body paint, B glass,
A lamp; G and B together: the second colour (a van's or a taxi's lettering); none of them: rubber, plastic, chrome, by R.
"""

import json
import math
import os
import sys
import tempfile

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2048
PX = 160  # pixels a metre, from the side, the front and the back
TOP = 608 / 4.8  # and from above (half a car: it is mirrored)
CELL = 304
SS = 3

# z: the ends; top: the bonnet's and the boot's middle line; belt: the shoulder line; cab: the glasshouse as (foot, roof) of
# its front and its back, its height, half widths at foot and roof; win: where the side glass is parted
BODIES = {
    "saloon": dict(
        hull="S", z=(2.25, -2.24), w=0.875, sill=0.23, axles=(1.38, -1.37), r=0.315,
        top=[(-2.24, 0.87), (-1.6, 0.915), (0.95, 0.925), (1.7, 0.845), (2.25, 0.715)],
        belt=[(-2.24, 0.82), (-1.5, 0.875), (0.9, 0.865), (1.7, 0.785), (2.25, 0.66)],
        cab=dict(f=(1.1, 0.34), b=(-1.72, -1.02), y=(0.83, 1.4), w=(0.8, 0.6)), win=(0.0, -0.86), doors=4, chrome=True,
    ),
    "hatch": dict(
        hull="S", z=(2.2, -2.16), w=0.875, sill=0.24, axles=(1.38, -1.37), r=0.32,
        top=[(-2.16, 0.95), (-1.8, 0.96), (1.05, 0.94), (1.7, 0.865), (2.2, 0.74)],
        belt=[(-2.16, 0.9), (-1.5, 0.91), (1.0, 0.86), (1.7, 0.8), (2.2, 0.68)],
        cab=dict(f=(1.2, 0.42), b=(-2.04, -1.1), y=(0.85, 1.41), w=(0.8, 0.61)), win=(0.06, -0.8), doors=4, chrome=False,
    ),
    "pickup": dict(
        hull="S", z=(2.25, -2.24), w=0.89, sill=0.3, axles=(1.38, -1.37), r=0.345,
        top=[(-2.24, 0.93), (-0.8, 0.93), (0.95, 0.96), (1.8, 0.92), (2.25, 0.82)],
        belt=[(-2.24, 0.915), (-0.8, 0.915), (0.95, 0.89), (1.8, 0.85), (2.25, 0.76)],
        cab=dict(f=(1.08, 0.5), b=(-0.8, -0.66), y=(0.86, 1.42), w=(0.82, 0.66)), win=(0.16,), doors=4, chrome=False,
    ),
    "estate": dict(
        hull="V", z=(2.18, -2.2), w=0.885, sill=0.24, axles=(1.37, -1.37), r=0.325,
        top=[(-2.2, 0.94), (-1.6, 0.96), (1.0, 0.97), (1.7, 0.9), (2.18, 0.77)],
        belt=[(-2.2, 0.9), (-1.5, 0.92), (1.0, 0.9), (1.7, 0.83), (2.18, 0.71)],
        cab=dict(f=(1.14, 0.42), b=(-2.14, -1.72), y=(0.87, 1.53), w=(0.81, 0.63)), win=(0.02, -0.92), doors=4, chrome=True,
    ),
    "suv": dict(
        hull="V", z=(2.17, -2.2), w=0.9, sill=0.32, axles=(1.37, -1.37), r=0.36,
        top=[(-2.2, 1.02), (-1.6, 1.04), (0.95, 1.05), (1.7, 1.01), (2.17, 0.9)],
        belt=[(-2.2, 0.98), (-1.5, 1.0), (0.95, 0.98), (1.7, 0.94), (2.17, 0.83)],
        cab=dict(f=(1.08, 0.5), b=(-2.12, -1.84), y=(0.95, 1.67), w=(0.83, 0.68)), win=(0.08, -0.86), doors=4, chrome=False,
    ),
    "van": dict(
        hull="V", z=(2.16, -2.2), w=0.9, sill=0.27, axles=(1.37, -1.37), r=0.325,
        top=[(-2.2, 1.03), (-1.6, 1.04), (1.1, 1.05), (1.7, 0.97), (2.16, 0.82)],
        belt=[(-2.2, 0.99), (-1.5, 1.0), (1.1, 0.96), (1.7, 0.89), (2.16, 0.75)],
        cab=dict(f=(1.36, 0.66), b=(-2.17, -2.1), y=(0.93, 1.73), w=(0.85, 0.76)), win=(0.14,), doors=2, chrome=False,
    ),
}
NAMES = list(BODIES)
# what only some of a kind have (a bit each in the instance's number)
SIGN, RAILS, TICKET, LETTERS, BOX = 1, 2, 3, 4, 5
# what is taken from a row of pictures by the instance's number
WHEEL, PLATE, BRAND = 1, 2, 3


def lerp(a, b, t):
    return a + (b - a) * t


def curve(pts, z):
    return float(np.interp(z, [p[0] for p in pts], [p[1] for p in pts]))


# ---------------------------------------------------------------------------------------------- where things are in the atlas


def at_side(i, z, y):
    return ((z + 2.4) * PX, i * CELL + (1.85 - y) * PX)


def at_front(i, x, y):
    return (768 + (x + 1.05) * PX, i * CELL + (1.85 - y) * PX)


def at_back(i, x, y):
    return (1104 + (x + 1.05) * PX, i * CELL + (1.85 - y) * PX)


def at_top(i, z, x):
    return (1440 + (z + 2.4) * TOP, i * 132 + 2 + abs(x) * (128 / 1.0))


WHEELS = (1440, 796, 304)  # four, two by two
BRANDS = (1440, 1404, 304, 152)  # four, two by two
EXTRA = (1440, 1708)  # the taxi's sign, its chequers, a ticket
PLATES = (4, 1830, 178, 66)  # eight in a row
SWATCH = (8, 1920, 48)
SW = dict(black=0, dark=1, mid=2, light=3, paint=4, glass=5, second=6)


def swatch(k):
    return (SWATCH[0] + SW[k] * SWATCH[2] + 20, SWATCH[1] + 20)


# ---------------------------------------------------------------------------------------------- the atlas


class Sheet:
    def __init__(self):
        n = S * SS
        # (paint where nothing is drawn: what lies between two pictures is seen in the small copies)
        self.c = [Image.new("L", (n, n), v) for v in (255, 255, 0, 0)]
        self.d = [ImageDraw.Draw(c) for c in self.c]

    KIND = dict(paint=(1, 0, 0), glass=(0, 1, 0), lamp=(0, 0, 1), other=(0, 0, 0), second=(1, 1, 0))

    def fill(self, pts, kind, r):
        q = [(x * SS, y * SS) for x, y in pts]
        for d, v in zip(self.d, (r,) + self.KIND[kind]):
            d.polygon(q, fill=int(round(v * 255)))

    def line(self, pts, w, r, kind=None):
        q = [(x * SS, y * SS) for x, y in pts]
        ch = list(zip(self.d, (r,) + self.KIND[kind])) if kind else [(self.d[0], r)]
        for d, v in ch:
            d.line(q, fill=int(round(v * 255)), width=max(1, round(w * SS)), joint="curve")

    def disc(self, c, r, kind, v):
        self.fill([(c[0] + r * math.cos(a), c[1] + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 48)], kind, v)

    def text(self, c, s, px, kind, r, font="BigShouldersDisplay.woff2", wide=1.0, most=None):
        f = face(font, int(px * SS))
        x0, y0, x1, y1 = f.getbbox(s)
        m = Image.new("L", (x1 - x0 + 4, y1 - y0 + 4), 0)
        ImageDraw.Draw(m).text((2 - x0, 2 - y0), s, font=f, fill=255)
        w = m.width * wide
        if most:
            w = min(w, most * SS)
        m = m.resize((max(1, int(w)), m.height), Image.LANCZOS)
        o = (int(c[0] * SS - m.width / 2), int(c[1] * SS - m.height / 2))
        for ch, v in zip(self.c, (r,) + self.KIND[kind]):
            ch.paste(int(round(v * 255)), o, m)

    def done(self):
        return Image.merge("RGBA", [c.resize((S, S), Image.BOX) for c in self.c])


def face(name, px):
    ttf = os.path.join(tempfile.gettempdir(), f"parked_{name.split('.')[0]}.ttf")
    if not os.path.exists(ttf):
        from fontTools.ttLib import TTFont

        f = TTFont(os.path.join(ROOT, "assets/fonts", name))
        f.flavor = None
        f.save(ttf)
    f = ImageFont.truetype(ttf, px)
    try:
        f.set_variation_by_axes([800] if "Shoulders" in name else [800, 100])
    except Exception:
        pass
    return f


def rounded(x0, y0, x1, y1, r, n=5):
    out = []
    for cx, cy, a0 in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return out


def soften(pts, r, n=4):
    """A polygon with its corners rounded."""
    out = []
    m = len(pts)
    for i in range(m):
        p, a, b = np.array(pts[i]), np.array(pts[i - 1]), np.array(pts[(i + 1) % m])
        da, db = a - p, b - p
        la, lb = np.linalg.norm(da), np.linalg.norm(db)
        k = min(r, la * 0.45, lb * 0.45)
        s, e = p + da / la * k, p + db / lb * k
        for j in range(n + 1):
            t = j / n
            out.append(tuple((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e))
    return out


GAP = 0.3  # a seam's shade
BLACK, DARK, MID, CHROME = 0.13, 0.2, 0.5, 0.86  # (R: its square is the albedo)


def cab_at(B, y):
    """The glasshouse's front, back and half width at height y."""
    c = B["cab"]
    v = min(1.0, max(0.0, (y - c["y"][0]) / (c["y"][1] - c["y"][0])))
    bulge = 0.03 * math.sin(math.pi * v)
    return lerp(*c["f"], v) + bulge, lerp(*c["b"], v) - bulge, lerp(*c["w"], v**1.25)


def paint_side(A, i, name, B):
    P = lambda z, y: at_side(i, z, y)
    pol = lambda pts, kind, r: A.fill([P(*p) for p in pts], kind, r)
    ln = lambda pts, w=0.011, r=GAP, kind=None: A.line([P(*p) for p in pts], w * PX, r, kind)
    zf, zr = B["z"]
    sill, R = B["sill"], B["r"] + 0.055
    fa, ra = B["axles"]
    belt = lambda z: curve(B["belt"], z)
    y1 = B["cab"]["y"][1]
    # the sills in black, and round the arches where it is a rough one
    pol([(zr, 0), (zf, 0), (zf, sill + 0.05), (zr, sill + 0.05)], "other", DARK)
    if name in ("suv", "pickup"):
        for a in (fa, ra):
            ring = [(a + (R + 0.06) * math.cos(t), B["r"] + (R + 0.06) * math.sin(t)) for t in np.linspace(-0.6, math.pi + 0.6, 40)]
            pol(ring, "other", DARK)
        pol([(zr, 0), (zf, 0), (zf, sill + 0.1), (zr, sill + 0.1)], "other", DARK)
    for a in (fa, ra):
        ln([(a + (R + 0.006) * math.cos(t), B["r"] + (R + 0.006) * math.sin(t)) for t in np.linspace(-0.3, math.pi + 0.3, 40)], 0.014, 0.45)
    # the side glass: a black surround, the panes in it
    lo = lambda z: max(belt(z), B["cab"]["y"][0]) + 0.045
    hi = y1 - 0.075
    f0, f1 = cab_at(B, lo(0.5))[0] - 0.2, cab_at(B, hi)[0] - 0.13
    b0, b1 = cab_at(B, lo(-1.5))[1] + 0.2, cab_at(B, hi)[1] + 0.15
    if name == "van":
        b0 = b1 = B["win"][0]
    if name == "pickup":
        b0, b1 = b0 - 0.08, b1 - 0.04
    zs = list(B["win"]) if name != "van" else []
    edge = [f0] + zs + [b0]
    foot = [(z, lo(z)) for z in np.linspace(f0, b0, 9)]
    out = foot + [(b1, hi), (f1, hi)]
    grow = [(z, y - 0.022) for z, y in foot] + [(b1 - 0.03, hi + 0.022), (f1 + 0.01, hi + 0.022)]
    grow[0], grow[8] = (f0 + 0.045, lo(f0) - 0.022), (b0 - 0.045, lo(b0) - 0.022)
    pol(soften(grow, 0.04), "other", BLACK)
    if B["chrome"]:
        ln([(f0 + 0.04, lo(f0) - 0.026)] + [(z, y - 0.026) for z, y in foot[1:-1]] + [(b0 - 0.04, lo(b0) - 0.026)], 0.016, CHROME, "other")
    top_f = lambda y: lerp(f0, f1, (y - lo(f0)) / (hi - lo(f0)))
    top_b = lambda y: lerp(b0, b1, (y - lo(b0)) / (hi - lo(b0)))
    for k in range(len(edge) - 1):
        a, b = edge[k], edge[k + 1]
        pane = [(a - (0.0 if k == 0 else 0.035), lo(a)), (b + (0.0 if k == len(edge) - 2 else 0.035), lo(b))]
        pane += [((top_b(hi) if k == len(edge) - 2 else b + 0.035), hi), ((top_f(hi) if k == 0 else a - 0.035), hi)]
        pane = soften(pane, 0.03)
        pol(pane, "glass", 0.62)
        # what is dimly to be seen through it: the door's sill, a seat's back and its headrest
        m = lerp(a, b, 0.62)
        if b < a - 0.45 and (k < len(edge) - 2 or top_b(hi) < m - 0.2):
            pol(soften([(m - 0.13, lo(m)), (m + 0.1, lo(m)), (m + 0.03, lo(m) + 0.2), (m - 0.15, lo(m) + 0.2)], 0.04), "glass", 0.3)
            pol(rounded(m - 0.17, lo(m) + 0.22, m - 0.04, min(hi - 0.03, lo(m) + 0.35), 0.03), "glass", 0.3)
        ln([(a - 0.03, hi - 0.012), (b + 0.03, hi - 0.012)], 0.02, 0.35)
    # the doors
    zB = zs[0] if zs else B["win"][0]
    y0 = sill + 0.09
    cowl = min(fa - R - 0.05, f0 + 0.0)
    ln([(cowl, y0), (cowl + 0.015, 0.6), (cowl + 0.01, belt(cowl) - 0.01)])
    ln([(cowl, y0), (zB, y0)])
    ln([(zB, y0), (zB, hi + 0.02)])
    if B["doors"] == 4:
        foot_r = [(ra + (R + 0.05) * math.cos(t), B["r"] + (R + 0.05) * math.sin(t)) for t in np.linspace(0.05, 1.15, 8)]
        ln([(zB, y0), (foot_r[0][0], y0)] + foot_r + [(foot_r[-1][0] - 0.02, belt(foot_r[-1][0]) - 0.01)])
    elif name == "van":
        # the sliding door and its rail
        ln([(zB, y0), (ra + R + 0.06, y0), (ra + R + 0.06, hi + 0.03), (zB, hi + 0.03)])
        ln([(ra + R + 0.05, belt(-1) - 0.03), (zr + 0.35, belt(-1) - 0.03)], 0.03, DARK, "other")
    for z in (zB + 0.13, (-0.72 if B["doors"] == 4 and name != "pickup" else zB - 0.62 if name == "pickup" else zB - 0.13)):
        yy = belt(z) - 0.115
        pol(rounded(z - 0.085, yy - 0.024, z + 0.085, yy + 0.02, 0.018), "other", BLACK)
        pol(rounded(z - 0.08, yy - 0.004, z + 0.08, yy + 0.022, 0.012), "other" if B["chrome"] else "paint", 0.75 if B["chrome"] else 0.9)
    # a rubbing strip, the filler flap
    if name in ("saloon", "van", "pickup"):
        pol([(cowl - 0.03, 0.5), (foot_r[2][0] + 0.03 if B["doors"] == 4 else ra + R + 0.1, 0.5), (foot_r[2][0] + 0.03 if B["doors"] == 4 else ra + R + 0.1, 0.545), (cowl - 0.03, 0.545)], "other", DARK)
    fz = zr + 0.52
    if name != "pickup":
        ln(rounded(fz - 0.075, belt(fz) - 0.2, fz + 0.075, belt(fz) - 0.06, 0.03) + [(fz + 0.075, belt(fz) - 0.1)], 0.009, 0.45)
    else:
        ln([(-0.74, sill + 0.12), (-0.74, belt(-0.74))], 0.02, 0.2)
    # the bumpers' ends, the lamps going round the corners
    yb = B["lamp_y"]
    ln([(zf, yb[0] - 0.05), (fa + R + 0.02, yb[0] - 0.07)])
    ln([(zr, yb[2] - 0.07), (ra - R - 0.02, yb[2] - 0.07)])
    if name in ("pickup", "van"):
        pol([(zr - 0.02, sill), (ra - R - 0.02, sill), (ra - R - 0.02, yb[2] - 0.08), (zr - 0.02, yb[2] - 0.08)], "other", DARK)
        pol([(zf + 0.02, sill), (fa + R + 0.02, sill), (fa + R + 0.02, yb[0] - 0.07), (zf + 0.02, yb[0] - 0.07)], "other", DARK)
    lamp(A, [P(*p) for p in [(zf + 0.05, yb[0]), (zf - 0.2, yb[0] + 0.03), (zf - 0.3, yb[1] - 0.005), (zf + 0.05, yb[1])]], 0.8)
    lamp(A, [P(*p) for p in [(zr - 0.05, yb[2]), (zr + 0.14, yb[2] + 0.01), (zr + (0.18 if name not in ("van", "suv") else 0.12), yb[3]), (zr - 0.05, yb[3])]], 0.9)
    # a marker on the wing
    pol(rounded(fa - R - 0.02 + 0.0, 0.66, fa - R + 0.05, 0.685, 0.01), "lamp", 0.8) if name == "van" else None


def lamp(A, pts, r):
    c = np.mean(pts, axis=0)
    A.fill([tuple(c + (np.array(p) - c) * 1.0 + np.sign(np.array(p) - c) * 1.6) for p in pts], "other", BLACK)
    A.fill(pts, "lamp", r)


def paint_ends(A, i, name, B):
    F = lambda x, y: at_front(i, x, y)
    K = lambda x, y: at_back(i, x, y)
    zf, zr = B["z"]
    W, sill = B["w"], B["sill"]
    a0, a1, b0, b1 = B["lamp_y"]
    c = B["cab"]
    both = lambda f: [f(1), f(-1)]

    def poly(M, pts, kind, r):
        A.fill([M(*p) for p in pts], kind, r)

    def line(M, pts, w=0.011, r=GAP, kind=None):
        A.line([M(*p) for p in pts], w * PX, r, kind)

    rough = name in ("pickup", "van", "suv")
    # -- the nose --
    poly(F, [(-1, 0), (1, 0), (1, sill + (0.06 if not rough else 0.1)), (-1, sill + (0.06 if not rough else 0.1))], "other", DARK)
    if name in ("pickup", "van"):
        poly(F, [(-1, 0), (1, 0), (1, a0 - 0.05), (-1, a0 - 0.05)], "other", DARK)
    line(F, [(-1, a0 - 0.055), (1, a0 - 0.055)])
    # the lower mouth, its bars, the lamps beside it
    m0, m1 = sill + 0.05, a0 - 0.2
    poly(F, soften([(-0.5, m0), (0.5, m0), (0.44, m1), (-0.44, m1)], 0.03), "other", BLACK)
    for k in range(1, 4):
        y = lerp(m0, m1, k / 4)
        line(F, [(-0.46, y), (0.46, y)], 0.008, 0.26)
    for s in (1, -1):
        poly(F, rounded(min(s * 0.56, s * 0.72), m0 + 0.02, max(s * 0.56, s * 0.72), m1 - 0.01, 0.025), "other", BLACK)
        A.disc(F(s * 0.64, (m0 + m1) / 2 + 0.005), 0.034 * PX, "lamp", 0.75)
    # the bonnet's edge
    line(F, [(-W + 0.12, a1 + 0.022), (W - 0.12, a1 + 0.022)], 0.012, 0.4)
    # the grille
    gw = B["w"] - 0.42 + (0.05 if rough else 0)
    g0, g1 = a0 + 0.005, a1 - 0.015
    if name == "hatch":
        g0 = a1 - 0.06
    if rough:
        g0 -= 0.04
    poly(F, soften([(-gw, g0), (gw, g0), (gw + 0.02, g1), (-gw - 0.02, g1)], 0.03), "other", CHROME if B["chrome"] else DARK)
    poly(F, soften([(-gw + 0.018, g0 + 0.016), (gw - 0.018, g0 + 0.016), (gw + 0.002, g1 - 0.016), (-gw - 0.002, g1 - 0.016)], 0.02), "other", BLACK)
    n = max(2, int((g1 - g0) / 0.035))
    for k in range(1, n):
        y = lerp(g0 + 0.016, g1 - 0.016, k / n)
        line(F, [(-gw + 0.02, y), (gw - 0.02, y)], 0.01, 0.42 if B["chrome"] else 0.27)
    # (a made-up maker's mark: a plain ring)
    A.disc(F(0, (g0 + g1) / 2), 0.042 * PX, "other", CHROME)
    A.disc(F(0, (g0 + g1) / 2), 0.027 * PX, "other", DARK)
    for s in (1, -1):
        x0, x1 = gw + 0.05, W + 0.02
        lamp(A, [F(s * x, y) for x, y in soften([(x0, a0 + 0.01), (x1, a0), (x1, a1), (x0 + 0.02, a1 - 0.012)], 0.02)], 0.62)
        for q, r in ((0.27, 0.047), (0.66, 0.04)):
            p = F(s * lerp(x0, W * 0.86, q), (a0 + a1) / 2)
            r = min(r, (a1 - a0) * 0.42)
            A.disc(p, r * PX, "other", 0.3)
            A.disc(p, r * 0.85 * PX, "lamp", 1.0)
            A.disc(p, r * 0.35 * PX, "lamp", 0.7)
    # the windscreen
    screen(A, F, B, c["f"], name, True)
    # -- the tail --
    poly(K, [(-1, 0), (1, 0), (1, sill + 0.08), (-1, sill + 0.08)], "other", DARK)
    if name in ("pickup", "van"):
        poly(K, [(-1, 0), (1, 0), (1, b0 - 0.08), (-1, b0 - 0.08)], "other", DARK if name == "van" else 0.62)
    line(K, [(-1, b0 - 0.07), (1, b0 - 0.07)], 0.014)
    ye = sill + 0.035
    A.disc(K(0.5, ye), 0.034 * PX, "other", 0.6)
    A.disc(K(0.5, ye), 0.024 * PX, "other", 0.05)
    tall = name in ("van", "suv", "estate")
    x0 = {"saloon": 0.48, "hatch": 0.52, "pickup": 0.7, "estate": 0.62, "suv": 0.64, "van": 0.72}[name]
    for s in (1, -1):
        pts = [(x0, b0 + 0.015), (W + 0.02, b0), (W + 0.02, b1), (x0 + (0.03 if tall else 0.0), b1 - 0.01)]
        lamp(A, [K(s * x, y) for x, y in soften(pts, 0.02)], 0.85)
        # the reversing lamp, clear, and the seam between the others
        if tall or name == "pickup":
            y = lerp(b0, b1, 0.36)
            poly(K, [(s * (x0 + 0.02), y - 0.03), (s * (W + 0.02), y - 0.03), (s * (W + 0.02), y + 0.03), (s * (x0 + 0.02), y + 0.03)], "other", 0.84)
        else:
            poly(K, [(s * (x0 + 0.02), b0 + 0.03), (s * (x0 + 0.12), b0 + 0.03), (s * (x0 + 0.12), b1 - 0.03), (s * (x0 + 0.02), b1 - 0.03)], "other", 0.84)
        y = lerp(b0, b1, 0.66)
        line(K, [(s * (x0 + 0.02), y), (s * (W + 0.02), y)], 0.008, 0.45)
        # reflectors in the bumper
        poly(K, rounded(min(s * 0.6, s * 0.74), sill + 0.13, max(s * 0.6, s * 0.74), sill + 0.16, 0.01), "lamp", 0.8)
    # the lid
    if name == "van":
        line(K, [(0, b0 - 0.06), (0, 1.66)], 0.016, 0.2)
        line(K, [(-0.7, b0 - 0.06), (-0.7, 1.0), (-0.64, 1.66), (0.64, 1.66), (0.7, 1.0), (0.7, b0 - 0.06)])
        for s in (1, -1):
            for y in (b0 + 0.02, 1.1, 1.58):
                poly(K, rounded(s * 0.7 - 0.03, y - 0.025, s * 0.7 + 0.03, y + 0.025, 0.01), "other", DARK)
    else:
        x = x0 - 0.02
        line(K, [(-x - 0.02, 1.2), (-x, b1), (-x + 0.02, b0 - 0.06), (x - 0.02, b0 - 0.06), (x, b1), (x + 0.02, 1.2)])
    # over the plate: a strip with the handle in it
    yp = B["plate"][1] + 0.095
    poly(K, rounded(-0.27, yp, 0.27, yp + 0.03, 0.01), "other", CHROME if B["chrome"] else DARK)
    A.disc(K(0, min(yp + 0.075, curve(B["belt"], zr) - 0.03)), 0.03 * PX, "other", CHROME)
    if name != "van":
        screen(A, K, B, c["b"], name, False)
    else:
        for s in (1, -1):
            pts = [(s * 0.06, 1.16), (s * 0.58, 1.16), (s * 0.54, 1.56), (s * 0.06, 1.56)]
            poly(K, soften([(x + s * (0.02 if abs(x) > 0.1 else -0.02), y + (0.02 if y > 1.3 else -0.02)) for x, y in pts], 0.05), "other", BLACK)
            poly(K, soften(pts, 0.04), "glass", 0.5)
    # a high brake lamp
    if name not in ("van", "pickup"):
        poly(K, rounded(-0.13, c["y"][1] - 0.075, 0.13, c["y"][1] - 0.055, 0.005), "lamp", 0.7)


def screen(A, M, B, ends, name, front):
    """A windscreen or a back window: black edge, glass, a visor strip, what stands behind it."""
    y0, y1 = B["cab"]["y"]
    zc = curve(B["top"], ends[0] + (0.05 if front else -0.05))
    lo = max(y0, zc) + (0.015 if front else 0.05)
    hi = y1 - (0.045 if front else 0.07)
    if name == "suv" and not front or name == "estate" and not front:
        lo += 0.05
    w = lambda y: cab_at(B, y)[2]
    e = 0.055 if front else 0.09
    a, b = w(lo) - e, w(hi) - e
    A.fill([M(*p) for p in soften([(-a - 0.02, lo - 0.05), (a + 0.02, lo - 0.05), (b + 0.022, hi + 0.02), (-b - 0.022, hi + 0.02)], 0.05)], "other", BLACK)
    A.fill([M(*p) for p in soften([(-a, lo), (a, lo), (b, hi), (-b, hi)], 0.05)], "glass", 0.6)
    A.fill([M(*p) for p in [(-b - 0.0, hi - 0.012), (b, hi - 0.012), (b + 0.02, hi - 0.07), (-b - 0.02, hi - 0.07)]], "glass", 0.3)
    # the headrests, the mirror, the dash
    for s in (1, -1):
        A.fill([M(*p) for p in rounded(s * 0.36 - 0.1, lerp(lo, hi, 0.42), s * 0.36 + 0.1, lerp(lo, hi, 0.72), 0.04)], "glass", 0.3)
        A.fill([M(*p) for p in rounded(s * 0.36 - 0.2, lo, s * 0.36 + 0.2, lerp(lo, hi, 0.4), 0.05)], "glass", 0.34)
    if front:
        A.fill([M(*p) for p in rounded(-0.09, hi - 0.1, 0.09, hi - 0.055, 0.015)], "glass", 0.1)
        A.fill([M(*p) for p in [(-a, lo), (a, lo), (a - 0.01, lo + 0.035), (-a + 0.01, lo + 0.035)]], "other", BLACK)
        # the wipers at rest
        for x0, x1 in ((-0.62, -0.08), (-0.02, 0.52)):
            A.line([M(x0, lo + 0.03), M(x1, lo + 0.055)], 0.016 * PX, 0.07, "other")
    else:
        for k in range(1, 7):
            y = lerp(lo + 0.03, hi - 0.03, k / 7)
            A.line([M(-w(y) + 0.13, y), M(w(y) - 0.13, y)], 0.004 * PX, 0.45)


def paint_top(A, i, name, B):
    T = lambda z, x: at_top(i, z, x)
    ln = lambda pts, w=1.4, r=GAP, kind=None: A.line([T(*p) for p in pts], w, r, kind)
    pol = lambda pts, kind, r: A.fill([T(*p) for p in pts], kind, r)
    zf, zr = B["z"]
    cf, rf = B["cab"]["f"]
    cb, rb = B["cab"]["b"]
    # the bonnet: its seam, two pressed lines, the black tray under the windscreen
    ln([(cf + 0.02, 0.74), (zf - 0.34, 0.69)])
    ln([(cf + 0.1, 0.46), (zf - 0.16, 0.36)], 1.2, 0.8)
    pol([(cf + 0.05, 0), (cf + 0.02, 0.5), (cf - 0.08, 0.76), (cf - 0.35, 0.76), (cf - 0.35, 0)], "other", BLACK)
    # the roof: seams over the doors, a sunroof on some
    ln([(rf - 0.02, 0.5), (rb + 0.02, 0.5)], 1.2, 0.55)
    if name in ("hatch", "suv"):
        pol([(rf - 0.22, 0), (rf - 0.22, 0.38), (rf - 0.3, 0.42), (rf - 0.95, 0.42), (rf - 1.0, 0.38), (rf - 1.0, 0)], "other", BLACK)
        pol([(rf - 0.25, 0), (rf - 0.25, 0.37), (rf - 0.31, 0.4), (rf - 0.93, 0.4), (rf - 0.97, 0.37), (rf - 0.97, 0)], "glass", 0.45)
    if name == "van":
        for z in np.arange(rb + 0.25, rf - 0.2, 0.3):
            ln([(z, 0.0), (z, 0.55)], 3, 0.82)
    # the boot, or the bed under its cover
    if name == "saloon":
        ln([(cb - 0.05, 0.7), (zr + 0.06, 0.7)])
        ln([(cb - 0.06, 0), (cb - 0.05, 0.7)], 2, 0.2)
    if name == "pickup":
        a, b = cb - 0.1, zr + 0.1
        pol([(a, 0), (a, 0.76), (b, 0.76), (b, 0)], "other", BLACK)
        pol([(a - 0.03, 0), (a - 0.03, 0.72), (b + 0.03, 0.72), (b + 0.03, 0)], "other", 0.24)
        for z in (lerp(a, b, 0.33), lerp(a, b, 0.66)):
            ln([(z, 0), (z, 0.72)], 2, 0.16)


def paint_rest(A):
    # wheels: a hubcap, five spokes, ten thin ones, a dark steel one (the disc's edge is the tyre's)
    x0, y0, n = WHEELS
    for k in range(4):
        cx, cy = x0 + (k % 2 + 0.5) * n, y0 + (k // 2 + 0.5) * n
        A.fill([(cx - n / 2, cy - n / 2), (cx + n / 2, cy - n / 2), (cx + n / 2, cy + n / 2), (cx - n / 2, cy + n / 2)], "other", 0.17)
        U = n / 2 - 6
        for r, v in ((0.9, 0.21), (0.875, 0.16), (0.75, 0.2), (0.735, 0.16)):
            A.disc((cx, cy), U * r, "other", v)
        rim = 0.66 * U
        A.disc((cx, cy), rim * 1.03, "other", 0.08)
        lit = (0.74, 0.8, 0.76, 0.36)[k]
        A.disc((cx, cy), rim, "other", lit)
        A.disc((cx, cy), rim * 0.93, "other", lit * 0.8 if k in (0, 3) else 0.1)
        ray = lambda r, a: (cx + r * rim * math.cos(a), cy + r * rim * math.sin(a))
        if k in (0, 3):
            A.disc((cx, cy), rim * 0.88, "other", lit)
            m = 9 if k == 0 else 12
            for j in range(m):
                a = 2 * math.pi * j / m
                if k == 0:
                    A.fill([ray(0.55, a - 0.1), ray(0.82, a - 0.17), ray(0.82, a + 0.17), ray(0.55, a + 0.1)], "other", 0.14)
                else:
                    A.disc(ray(0.7, a), rim * 0.085, "other", 0.07)
            A.disc((cx, cy), rim * 0.4, "other", lit * 0.86)
        else:
            m = 5 if k == 1 else 10
            for j in range(m):
                a = 2 * math.pi * j / m - math.pi / 2
                w0, w1 = (0.3, 0.17) if k == 1 else (0.2, 0.06)
                A.fill([ray(0.2, a - w0 * 2), ray(0.96, a - w1), ray(0.96, a + w1), ray(0.2, a + w0 * 2)], "other", lit)
                if k == 1:
                    A.line([ray(0.3, a), ray(0.9, a)], 2, lit * 0.8, "other")
            A.disc((cx, cy), rim * 0.3, "other", lit)
        for j in range(5):
            A.disc(ray(0.2, 2 * math.pi * j / 5), rim * 0.035, "other", 0.1)
        A.disc((cx, cy), rim * 0.12, "other", 0.25)
    # delivery vans: four of the made-up firms (brands.md)
    x0, y0, w, h = BRANDS
    for k, (big, small) in enumerate(
        [("TORQUE BARN", "PARTS FOR EVERY RIDE"), ("GOLDEN BOWL", "NOODLES TO YOUR DOOR"), ("SUDS CITY", "LAUNDRY COLLECTED"), ("BOLT & BRACKET", "HARDWARE")]
    ):
        x, y = x0 + (k % 2) * w, y0 + (k // 2) * h
        A.fill([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], "paint", 1.0)
        A.fill(rounded(x + 6, y + 26, x + w - 6, y + h - 40, 12), "second", 1.0)
        A.text((x + w / 2, y + 69), big, 74, "other", 0.95, most=w - 34)
        A.text((x + w / 2, y + h - 22), small, 24, "second", 0.8, "Archivo.woff2", most=w - 40)
    # the taxi's sign and its chequers, a parking ticket
    x, y = EXTRA
    A.fill([(x, y), (x + 200, y), (x + 200, y + 72), (x, y + 72)], "other", 0.95)
    A.text((x + 100, y + 36), "TAXI", 74, "other", 0.12, wide=1.2, most=170)
    x += 208
    A.fill([(x, y), (x + 288, y), (x + 288, y + 72), (x, y + 72)], "paint", 1.0)
    for a in range(24):
        for b in range(2):
            if (a + b) % 2:
                A.fill([(x + a * 12, y + 24 + b * 12), (x + a * 12 + 12, y + 24 + b * 12), (x + a * 12 + 12, y + 36 + b * 12), (x + a * 12, y + 36 + b * 12)], "other", BLACK)
    x += 292
    x -= 500
    y += 80
    A.fill([(x, y), (x + 60, y), (x + 60, y + 90), (x, y + 90)], "second", 1.0)
    A.fill([(x + 5, y + 22), (x + 55, y + 22), (x + 55, y + 85), (x + 5, y + 85)], "other", 0.95)
    A.text((x + 30, y + 12), "FINE", 17, "other", 0.1)
    for k in range(5):
        A.line([(x + 10, y + 32 + k * 10), (x + 50 - 12 * (k % 2), y + 32 + k * 10)], 2.5, 0.4, "other")
    # number plates
    x0, y0, w, h = PLATES
    for k, s in enumerate(["FSF 049", "KRB 713", "2049 GO", "HGL 386", "MTX 520", "BVD 174", "LUV 808", "ZEN 631"]):
        x = x0 + k * w
        A.fill([(x, y0), (x + w, y0), (x + w, y0 + h), (x, y0 + h)], "other", 0.3)
        A.fill(rounded(x + 4, y0 + 3, x + w - 4, y0 + h - 3, 6), "other", 0.93)
        A.text((x + w / 2, y0 + h / 2 + 1), s, 58, "other", 0.16, wide=1.15, most=w - 24)
    x0, y0, n = SWATCH
    for k, (kind, r) in enumerate([("other", BLACK), ("other", DARK), ("other", MID), ("other", CHROME), ("paint", 1), ("glass", 0.6), ("second", 1)]):
        x = x0 + k * n
        A.fill([(x - 4, y0 - 4), (x + n - 4, y0 - 4), (x + n - 4, y0 + n), (x - 4, y0 + n)], kind, r)


# ---------------------------------------------------------------------------------------------- the metal

TUCK = [(0, 0.055), (0.06, 0.028), (0.2, 0.008), (0.4, 0.0), (0.56, 0.002), (0.62, 0.012), (0.85, 0.02), (0.94, 0.036), (1, 0.08)]


class Mesh:
    def __init__(self):
        self.t = []  # (three corners, three uvs, option, row, smoothing group)

    def tri(self, a, b, c, ua, ub, uc, opt=0, row=0, g=0):
        n = np.cross(np.subtract(b, a), np.subtract(c, a))
        if np.dot(n, n) > 1e-14:
            self.t.append(((a, b, c), (ua, ub, uc), opt, row, g, n))

    def quad(self, p, u, opt=0, row=0, g=0, out=None):
        """Corners in order; `out`: a way its face looks (else as wound)."""
        if out is not None:
            n = np.cross(np.subtract(p[2], p[0]), np.subtract(p[3], p[1]))
            if np.dot(n, out) < 0:
                p, u = p[::-1], u[::-1]
        self.tri(p[0], p[1], p[2], u[0], u[1], u[2], opt, row, g)
        self.tri(p[0], p[2], p[3], u[0], u[2], u[3], opt, row, g)

    def box(self, c, s, sw, opt=0, taper=1.0, g=None):
        """A box about c, its top `taper` as large."""
        (x, y, z), (w, h, d) = c, (s[0] / 2, s[1] / 2, s[2] / 2)
        P = lambda i, j, k: (x + i * w * (taper if j > 0 else 1), y + j * h, z + k * d * (taper if j > 0 else 1))
        uv = [swatch(sw)] * 4
        for a in (1, -1):
            self.quad([P(a, -1, -1), P(a, -1, 1), P(a, 1, 1), P(a, 1, -1)], uv, opt, 0, id(c) % 9999 + 10, (a, 0, 0))
            self.quad([P(-1, -1, a), P(1, -1, a), P(1, 1, a), P(-1, 1, a)], uv, opt, 0, id(c) % 9999 + 11, (0, 0, a))
        self.quad([P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], uv, opt, 0, id(c) % 9999 + 12, (0, 1, 0))
        self.quad([P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], uv, opt, 0, id(c) % 9999 + 13, (0, -1, 0))

    def arrays(self, crease=42):
        near = {}
        key = lambda p, g: (round(p[0] * 2000), round(p[1] * 2000), round(p[2] * 2000), g)
        for t in self.t:
            for p in t[0]:
                near.setdefault(key(p, t[4]), []).append(t[5])
        cos = math.cos(math.radians(crease))
        verts, index, seen = [], [], {}
        for ps, us, opt, row, g, n in self.t:
            nn = n / np.linalg.norm(n)
            for p, u in zip(ps, us):
                s = np.zeros(3)
                for m in near[key(p, g)]:
                    if np.dot(m, nn) > cos * np.linalg.norm(m):
                        s += m
                s /= np.linalg.norm(s) or 1
                v = (*[int(round(c * 1000)) for c in p], *[int(round(c * 127)) for c in s], int(round(u[0] / S * 65535)), int(round(u[1] / S * 65535)), opt, row)
                if v not in seen:
                    seen[v] = len(verts)
                    verts.append(v)
                index.append(seen[v])
        return np.array(verts), np.array(index)


def build(name, near):
    B = BODIES[name]
    i = NAMES.index(name)
    M = Mesh()
    zf, zr = B["z"]
    sill, R = B["sill"], B["r"] + 0.055
    turn = lambda d, r: 1 - math.sqrt(max(0.0, 1 - (1 - d / r) ** 2)) if d < r else 0.0
    end = lambda z: (zf - z) if z > 0 else (z - zr)
    blunt = name in ("van", "suv", "estate", "pickup")

    def half(z):
        d = end(z)
        k = (0.13 if z > 0 else 0.07 if blunt else 0.1) * max(0.0, 1 - d / 0.6) ** 2.1
        return B["w"] * (1 - k) - 0.05 * turn(d, 0.07)

    def heights(z):
        d = end(z)
        t = 0.045 * turn(d, 0.07)
        return curve(B["belt"], z) - t, curve(B["top"], z) - t, sill + 0.05 * turn(d, 0.07)

    LEAN_F = [(0.2, 0.07), (0.32, 0.01), (0.42, 0.0), (0.52, 0.012), (0.56, 0.035), (0.75, 0.09), (1.0, 0.16)]
    LEAN_B = [(0.2, 0.07), (0.32, 0.01), (0.42, 0.0), (0.52, 0.01), (0.56, 0.035), (0.9, 0.05), (1.1, 0.06)]

    def put(x, y, z, u):
        """A place on the body, its end leaning back and bowed."""
        d = end(z)
        e = max(0.0, 1 - d / 0.5) ** 2
        back = (curve(LEAN_F, y) + 0.1 * u * u) if z > 0 else (curve(LEAN_B, y) + 0.05 * u * u)
        return (x, y, z - math.copysign(back * e, z))

    # stations along it: the ends rounded, the arches' own, the rest
    zs = set()
    for d in (0, 0.012, 0.035, 0.07, 0.17, 0.32, 0.5) if near else (0, 0.03, 0.17, 0.45):
        zs |= {round(zf - d, 4), round(zr + d, 4)}
    n = 10 if near else 5
    for a in B["axles"]:
        for k in range(n + 1):
            zs.add(round(a - (R - 0.0005) * math.cos(math.pi * k / n), 4))
        zs |= {round(a - R - 0.001, 4), round(a + R + 0.001, 4)}
    a = B["axles"][1] + R
    for k in range(1, 5 if near else 2):
        zs.add(round(lerp(a, B["axles"][0] - R, k / (5 if near else 2)), 4))
    zs = sorted(zs)
    lev = (0, 0.06, 0.2, 0.4, 0.56, 0.62, 0.85, 0.94, 1) if near else (0, 0.2, 0.56, 0.85, 1)
    ups = (1, 0.9, 0.6, 0.3, 0) if near else (1, 0.6, 0)

    def section(z):
        ys, yc, y0 = heights(z)
        W = half(z)
        yb = y0
        for a in B["axles"]:
            if abs(z - a) < R:
                yb = max(y0, B["r"] + math.sqrt(R * R - (z - a) ** 2))
        side = []
        for s in lev:
            y = lerp(yb, ys, s)
            t = (y - y0) / (ys - y0)
            side.append((W * (1 - curve(TUCK, t)), y))
        X = side[-1][0]
        top = [(X * u, ys + (yc - ys) * (1 - u * u), u) for u in ups]
        return side, top

    rows = [section(z) for z in zs]
    for s in (1, -1):
        for k in range(len(zs) - 1):
            z0, z1 = zs[k], zs[k + 1]
            (a, ta), (b, tb) = rows[k], rows[k + 1]
            for j in range(len(lev) - 1):
                p = [put(s * a[j][0], a[j][1], z0, 1), put(s * b[j][0], b[j][1], z1, 1), put(s * b[j + 1][0], b[j + 1][1], z1, 1), put(s * a[j + 1][0], a[j + 1][1], z0, 1)]
                if z0 >= zf - 0.036:
                    u = [at_front(i, q[0], q[1]) for q in p]
                elif z1 <= zr + 0.036:
                    u = [at_back(i, q[0], q[1]) for q in p]
                else:
                    u = [at_side(i, q[2], q[1]) for q in p]
                M.quad(p, u, out=(s, 0, 0.2 * (1 if z0 > 1.8 else -1 if z1 < -1.8 else 0)))
            for j in range(len(ups) - 1):
                p = [put(s * a_[0], a_[1], z, a_[2]) for a_, z in ((ta[j], z0), (tb[j], z1), (tb[j + 1], z1), (ta[j + 1], z0))]
                M.quad(p, [at_top(i, q[2], q[0]) for q in p], out=(0, 1, 0))
        # underneath, up over the wheels
    for k in range(len(zs) - 1):
        a, b = rows[k][0][0], rows[k + 1][0][0]
        p = [put(a[0], a[1], zs[k], 1), put(b[0], b[1], zs[k + 1], 1), put(-b[0], b[1], zs[k + 1], 1), put(-a[0], a[1], zs[k], 1)]
        M.quad(p, [swatch("black")] * 4, g=1, out=(0, -1, 0.001))
    # the two ends
    for z, M2, o in ((zf, at_front, 1), (zr, at_back, -1)):
        side, top = section(z)
        us = sorted({s * u for u in ups for s in (1, -1)})
        grid = []
        for j in range(len(lev)):
            row = []
            for u in us:
                yt = np.interp(abs(u), [t[2] for t in top][::-1], [t[1] for t in top][::-1])
                y = lerp(side[0][1], yt, lev[j]) if abs(u) < 1 else side[j][1]
                row.append(put(side[j][0] * u, y, z, u))
            grid.append(row)
        for j in range(len(lev) - 1):
            for k in range(len(us) - 1):
                p = [grid[j][k], grid[j][k + 1], grid[j + 1][k + 1], grid[j + 1][k]]
                M.quad(p, [M2(i, q[0], q[1]) for q in p], out=(0, 0, o))

    # the glasshouse: rings round it from the belt to the roof
    c = B["cab"]
    levels = [(0, 0, 0), (0.2, 0, 0), (0.5, 0, 0), (0.8, 0, 0), (0.93, 0, 0), (1, 0.025, 0.0), (1, 0.075, 0.018)] if near else [(0, 0, 0), (0.5, 0, 0), (0.93, 0, 0), (1, 0.06, 0.012)]
    nf, nc, nl = (3, 4, 5) if near else (1, 2, 2)
    foot = min(curve(B["belt"], z) for z in np.linspace(max(c["b"][0], zr), c["f"][0], 9)) - 0.03
    foot = min(foot, c["y"][0])

    def ring(v, inset, up):
        y = lerp(c["y"][0], c["y"][1] - 0.02, v) + up if v > 0 else foot
        f, b, w = cab_at(B, max(y, c["y"][0]) if v < 1 else c["y"][1])
        f, b, w = f - inset, b + inset, w - inset
        rf, rb = 0.17, 0.09 if blunt else 0.13
        bow = lambda x, k: k * (x / w) ** 2
        out = []
        for k in range(nf + 1):
            x = (w - rf) * k / nf
            out.append((x, y, f - bow(x, 0.09), "f"))
        z1 = f - bow(w - rf, 0.09)
        for k in range(1, nc + 1):
            a = math.pi / 2 * k / nc
            out.append((w - rf + rf * math.sin(a), y, z1 - rf * (1 - math.cos(a)), "s" if k > nc * 0.5 else "f"))
        z2 = b + bow(w - rb, 0.05)
        for k in range(1, nl + 1):
            out.append((w + 0.012 * math.sin(math.pi * k / nl), y, lerp(z1 - rf, z2 + rb, k / nl), "s"))
        for k in range(1, nc + 1):
            a = math.pi / 2 * k / nc
            out.append((w - rb + rb * math.cos(a), y, z2 + rb - rb * math.sin(a), "s" if k <= nc * 0.5 else "b"))
        for k in range(nf - 1, -1, -1):
            x = (w - rb) * k / nf
            out.append((x, y, b + bow(x, 0.05), "b"))
        return out

    rings = [ring(*l) for l in levels]
    mid = lerp(c["f"][1], c["b"][1], 0.5)
    crown = 0.03
    for s in (1, -1):
        for j in range(len(rings) - 1):
            A, C = rings[j], rings[j + 1]
            for k in range(len(A) - 1):
                p = [(s * q[0], q[1], q[2]) for q in (A[k], A[k + 1], C[k + 1], C[k])]
                w = A[k + 1][3] if A[k][3] == "f" else A[k][3]
                if A[k][3] == "s" and A[k + 1][3] == "b":
                    w = "b"
                over = levels[j][1] > 0 or levels[j + 1][1] > 0.03
                if over:
                    u = [at_top(i, q[2], q[0]) for q in p]
                elif w == "f":
                    u = [at_front(i, q[0], q[1]) for q in p]
                elif w == "b":
                    u = [at_back(i, q[0], q[1]) for q in p]
                else:
                    u = [at_side(i, q[2], q[1]) for q in p]
                m = (A[k][2] + A[k + 1][2]) / 2
                M.quad(p, u, out=(s * 0.6 if w == "s" else s * 0.05, 0.3, 1 if w == "f" else -1 if w == "b" else 0))
        last = [(s * q[0], q[1], q[2]) for q in rings[-1]]
        shrink = (0.7, 0.35, 0.0) if near else (0.0,)
        for q in shrink:
            now = [(x * q, y0_ + crown * (1 - q * q), lerp(mid, z, q)) for (x, y0_, z) in [(s * r[0], rings[-1][0][1], r[2]) for r in rings[-1]]]
            for k in range(len(last) - 1):
                p = [last[k], last[k + 1], now[k + 1], now[k]]
                M.quad(p, [at_top(i, r[2], r[0]) for r in p], out=(0, 1, 0))
            last = now
    roof = rings[-1][0][1] + crown

    # wheels
    r, seg = B["r"], 20 if near else 9
    prof = [(-0.19, 1.0), (-0.02, 1.0), (0.0, 0.93), (0.004, 0.78), (0.0, 0.68), (-0.025, 0.63), (-0.012, 0.25), (-0.006, 0.0)] if near else [(-0.19, 1.0), (0.0, 0.96), (-0.01, 0.0)]
    x0, y0, nn = WHEELS
    disc = nn / 2 - 6
    for s in (1, -1):
        for a in B["axles"]:
            xo = s * (B["w"] - 0.022)
            for j in range(len(prof) - 1):
                for k in range(seg):
                    q = []
                    u = []
                    for (dx, f), kk in ((prof[j], k), (prof[j], k + 1), (prof[j + 1], k + 1), (prof[j + 1], k)):
                        t = 2 * math.pi * kk / seg
                        q.append((xo + s * dx, r + r * f * math.sin(t), a + r * f * math.cos(t)))
                        u.append((x0 + nn / 2 + disc * f * math.cos(t), y0 + nn / 2 + disc * f * math.sin(t)))
                    m = np.mean(q, axis=0)
                    tread = j == 0
                    M.quad(q, u, 0, WHEEL, 2, (0, m[1] - r, m[2] - a) if tread else (s, 0, 0))
            # its inner side, and the wall of the arch behind it (or there is daylight past the wheel)
            xi = xo - s * 0.19
            for k in range(seg):
                t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
                q = [(xi, r, a), (xi, r + r * math.sin(t0), a + r * math.cos(t0)), (xi, r + r * math.sin(t1), a + r * math.cos(t1))]
                if s > 0:
                    q = [q[0], q[2], q[1]]
                n_ = np.cross(np.subtract(q[1], q[0]), np.subtract(q[2], q[0]))
                if n_[0] * s > 0:
                    q = [q[0], q[2], q[1]]
                M.tri(*q, *[swatch("black")] * 3, g=20)
            xw = xi - s * 0.02
            M.quad([(xw, 0.16, a - R), (xw, 0.16, a + R), (xw, r + R, a + R), (xw, r + R, a - R)], [swatch("black")] * 4, g=21, out=(s, 0, 0))
    # mirrors on the doors
    zm = c["f"][0] - 0.33
    ym = curve(B["belt"], zm) + 0.085
    big = 0.03 if name in ("van", "suv", "pickup") else 0
    for s in (1, -1):
        c0 = (s * 0.9, ym + big / 2, zm)
        M.box(c0, (0.13, 0.11 + big, 0.1), "paint" if name not in ("van", "pickup") else "dark", taper=0.8)
        if near:
            M.box((s * 0.9, ym + big / 2, zm - 0.052), (0.1, 0.08 + big, 0.008), "light", g=3)
            M.box((s * 0.82, ym - 0.035, zm + 0.01), (0.12, 0.03, 0.06), "dark")
    # number plates
    x0, y0, w, h = PLATES
    pu = [(x0 + 3, y0 + h - 2), (x0 + w - 3, y0 + h - 2), (x0 + w - 3, y0 + 2), (x0 + 3, y0 + 2)]
    for z, y, o in ((zf, B["plate"][0], 1), (zr, B["plate"][1], -1)):
        back = lambda q: abs(put(0, q, z, 0)[2]) + 0.014
        hw = 0.19
        p = [(-o * hw, y - 0.065, o * max(back(y - 0.065), back(y + 0.065))), (o * hw, y - 0.065, o * max(back(y - 0.065), back(y + 0.065))), (o * hw, y + 0.065, o * back(y + 0.065)), (-o * hw, y + 0.065, o * back(y + 0.065))]
        M.quad(p, pu, 0, PLATE, 4)
    # what some of them have
    x, y = EXTRA
    if name == "saloon":
        zc = mid + 0.05
        for o in (1, -1):
            p = [(-o * 0.2, roof - 0.01, zc + o * 0.075), (o * 0.2, roof - 0.01, zc + o * 0.075), (o * 0.18, roof + 0.11, zc + o * 0.045), (-o * 0.18, roof + 0.11, zc + o * 0.045)]
            M.quad(p, [(x + 4, y + 70), (x + 196, y + 70), (x + 196, y + 2), (x + 4, y + 2)], SIGN, 0, 5)
            e = [(o * 0.2, roof - 0.01, zc + 0.075), (o * 0.2, roof - 0.01, zc - 0.075), (o * 0.18, roof + 0.11, zc - 0.045), (o * 0.18, roof + 0.11, zc + 0.045)]
            M.quad(e, [swatch("light")] * 4, SIGN, 0, 6, (o, 0, 0))
        M.quad([(-0.18, roof + 0.11, zc - 0.045), (0.18, roof + 0.11, zc - 0.045), (0.18, roof + 0.11, zc + 0.045), (-0.18, roof + 0.11, zc + 0.045)], [swatch("light")] * 4, SIGN, 0, 6, (0, 1, 0))

    def skin(z, y):
        """The side's x at a place on it."""
        if y > c["y"][0] + 0.04:
            return cab_at(B, y)[2] + 0.02
        ys, _, y0_ = heights(z)
        return half(z) * (1 - curve(TUCK, min(1, max(0, (y - y0_) / (ys - y0_)))))

    if name == "saloon":
        fr = B["axles"][0] - R - 0.05, B["axles"][1] + R + 0.05
        for s in (1, -1):
            for y0_, y1_ in ((0.6, 0.72),):
                p = [(s * (skin(z, yy) + 0.006), yy, z) for z, yy in ((fr[0], y0_), (fr[1], y0_), (fr[1], y1_), (fr[0], y1_))]
                M.quad(p, [(x + 210, y + 58), (x + 492, y + 58), (x + 492, y + 14), (x + 210, y + 14)], SIGN, 0, 7, (s, 0, 0))
    if name == "van":
        bx, by, bw, bh = BRANDS
        for s in (1, -1):
            a, b = (-1.98, 0.02) if s > 0 else (0.02, -1.98)
            n = 4 if near else 1
            y0_, y1_ = 0.985, 1.62
            for k in range(n):
                v0, v1 = k / n, (k + 1) / n
                ya, yb_ = lerp(y0_, y1_, v0), lerp(y0_, y1_, v1)
                p = [(s * (skin(zz, yy) + 0.014), yy, zz) for zz, yy in ((b, ya), (a, ya), (a, yb_), (b, yb_))]
                u = [(bx + 2, by + bh - v0 * bh), (bx + bw - 2, by + bh - v0 * bh), (bx + bw - 2, by + bh - v1 * bh), (bx + 2, by + bh - v1 * bh)]
                M.quad(p, u, LETTERS, BRAND, 8, (s, 0, 0))
    if name in ("estate", "suv", "van"):
        wr = c["w"][1] - 0.08
        f, b = c["f"][1] - 0.25, c["b"][1] + 0.2
        base = roof - 0.035
        for s in (1, -1):
            M.box((s * wr, base + 0.045, (f + b) / 2), (0.03, 0.028, f - b), "mid" if name == "estate" else "dark", RAILS)
            for z in (f - 0.03, (f + b) / 2, b + 0.03):
                M.box((s * wr, base + 0.015, z), (0.03, 0.05, 0.09), "dark", RAILS)
        for z in (lerp(f, b, 0.2), lerp(f, b, 0.75)):
            M.box((0, base + 0.065, z), (2 * wr, 0.02, 0.05), "mid", RAILS)
        if name == "estate":
            # a luggage box
            M.box((0.12, base + 0.14, lerp(f, b, 0.47)), (0.72, 0.15, 1.6), "dark", BOX, 0.86)
    # a parking ticket under the wiper
    yt = lerp(max(c["y"][0], curve(B["top"], c["f"][0])), c["y"][1], 0.2)
    q = []
    for dx, dy in ((0, 0), (0.1, 0), (0.1, 0.1), (0, 0.1)):
        xx, yy = -0.42 + dx, yt + dy
        q.append((xx, yy + 0.008, cab_at(B, yy)[0] - 0.09 * (xx / cab_at(B, yy)[2]) ** 2 + 0.02))
    M.quad(q, [(x + 1, y + 169), (x + 59, y + 169), (x + 59, y + 81), (x + 1, y + 81)], TICKET, 0, 9, (0, 0.3, 1))
    return M


LAMPS = {
    # headlamps from, to; tail lamps from, to; the plates' middles
    "saloon": ((0.545, 0.665, 0.635, 0.79), (0.42, 0.7)),
    "hatch": ((0.555, 0.69, 0.66, 0.88), (0.42, 0.72)),
    "pickup": ((0.62, 0.77, 0.62, 0.87), (0.47, 0.44)),
    "estate": ((0.57, 0.71, 0.63, 0.885), (0.43, 0.7)),
    "suv": ((0.66, 0.82, 0.69, 0.97), (0.5, 0.74)),
    "van": ((0.6, 0.755, 0.6, 0.97), (0.45, 0.66)),
}
for k, (l, p) in LAMPS.items():
    BODIES[k]["lamp_y"], BODIES[k]["plate"] = l, p


def atlas():
    A = Sheet()
    # (each picture's own ground: paint, or the glass and rubber next door bleed into it)
    for i, (name, B) in enumerate(BODIES.items()):
        paint_side(A, i, name, B)
        paint_ends(A, i, name, B)
        paint_top(A, i, name, B)
    paint_rest(A)
    return A.done()


def pack(meshes):
    """Header (JSON, padded to 4), then per mesh: position int16 x 4 (mm; the fourth: option + 16 row), normal int8 x 4,
    uv uint16 x 2, index uint16 (padded to 4)."""
    head, blob = {}, b""
    for name, lods in meshes.items():
        head[name] = {"hull": BODIES[name]["hull"]}
        for lod, (v, ix) in lods.items():
            assert len(v) < 65536
            head[name][lod] = [len(blob), len(v), len(ix)]
            p = np.zeros((len(v), 4), np.int16)
            p[:, :3] = v[:, :3]
            p[:, 3] = v[:, 8] + 16 * v[:, 9]
            nr = np.zeros((len(v), 4), np.int8)
            nr[:, :3] = v[:, 3:6]
            blob += p.tobytes() + nr.tobytes() + v[:, 6:8].astype(np.uint16).tobytes() + ix.astype(np.uint16).tobytes()
            blob += b"\0" * (-len(blob) % 4)
    h = json.dumps(head, separators=(",", ":")).encode()
    h += b" " * (-len(h) % 4)
    return len(h).to_bytes(4, "little") + h + blob


# ---------------------------------------------------------------------------------------------- a look without a browser

PAINTS = [(0.6, 0.6, 0.58), (0.35, 0.03, 0.025), (0.03, 0.07, 0.2), (0.3, 0.31, 0.33), (0.1, 0.12, 0.12), (0.7, 0.7, 0.68)]


def draw(v, ix, tex, eye, at, W, H, paint, opts, row, fov=26):
    f = np.subtract(at, eye).astype(float)
    f /= np.linalg.norm(f)
    r = np.cross(f, (0, 1, 0))
    r /= np.linalg.norm(r)
    up = np.cross(r, f)
    P = v[:, :3] / 1000.0
    Nn = v[:, 3:6] / 127.0
    q = P - np.array(eye)
    cam = np.stack([q @ r, q @ up, q @ f], 1)
    k = H / 2 / math.tan(math.radians(fov / 2))
    sx, sy = W / 2 + cam[:, 0] / cam[:, 2] * k, H / 2 - cam[:, 1] / cam[:, 2] * k
    zb = np.full((H, W), 1e9)
    img = np.ones((H, W, 3)) * np.array([0.32, 0.33, 0.35])
    uv = v[:, 6:8] / 65535.0 * S
    sun = np.array([0.5, 0.75, 0.45])
    sun /= np.linalg.norm(sun)
    step = {WHEEL: (row % 2 * 304, row // 2 * 304), PLATE: (row * PLATES[2], 0), BRAND: (row % 2 * 304, row // 2 * 152)}
    for t in ix.reshape(-1, 3):
        o = v[t[0], 8]
        if o and o not in opts:
            continue
        X, Y, Z = sx[t], sy[t], cam[t, 2]
        ar = (X[1] - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (Y[1] - Y[0])
        if ar >= 0:
            continue
        x0, x1, y0, y1 = max(0, int(X.min())), min(W - 1, int(X.max()) + 1), max(0, int(Y.min())), min(H - 1, int(Y.max()) + 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        b1 = ((gx - X[0]) * (Y[2] - Y[0]) - (X[2] - X[0]) * (gy - Y[0])) / ar
        b2 = ((X[1] - X[0]) * (gy - Y[0]) - (gx - X[0]) * (Y[1] - Y[0])) / ar
        b0 = 1 - b1 - b2
        z = 1 / (b0 / Z[0] + b1 / Z[1] + b2 / Z[2])
        m = (b0 >= 0) & (b1 >= 0) & (b2 >= 0) & (z < zb[y0 : y1 + 1, x0 : x1 + 1])
        if not m.any():
            continue
        w = np.stack([b0 / Z[0], b1 / Z[1], b2 / Z[2]], -1)[m] * z[m][:, None]
        nn = w @ Nn[t]
        nn /= np.linalg.norm(nn, axis=1)[:, None]
        pp = w @ P[t]
        c = w @ uv[t] + np.array(step.get(v[t[0], 9], (0, 0)))
        T = tex[np.clip(c[:, 1].astype(int), 0, S - 1), np.clip(c[:, 0].astype(int), 0, S - 1)] / 255.0
        R_, G, Bb, A = T.T
        sec = np.minimum(G, Bb)
        pa, gl = G - sec, Bb - sec
        ot = np.clip(1 - pa - gl - sec - A, 0, 1)
        red = np.where(pp[:, 2:3] > 0, np.array([[0.6, 0.62, 0.65]]), np.array([[0.4, 0.02, 0.015]]))
        alb = (pa * R_)[:, None] * np.array(paint) + (sec * R_)[:, None] * np.array([0.5, 0.05, 0.03]) + (gl * R_)[:, None] * 0.04 + (A * R_)[:, None] * red + (ot * R_ * R_)[:, None] * 0.85
        e = np.array(eye) - pp
        e /= np.linalg.norm(e, axis=1)[:, None]
        rf = 2 * (nn * e).sum(1)[:, None] * nn - e
        sky = np.where(rf[:, 1:2] > 0.0, 0.55 + 0.5 * np.clip(rf[:, 1:2], 0, 1), 0.12)
        fr = 0.04 + 0.96 * (1 - np.clip((nn * e).sum(1), 0, 1)) ** 5
        fr = fr * np.clip(pa + gl * 1.6 + A + sec, 0, 1) + gl * 0.05
        lit = 0.45 + 0.35 * nn[:, 1] + 1.3 * np.clip(nn @ sun, 0, 1)
        col = alb * lit[:, None] + sky * fr[:, None]
        zb[y0 : y1 + 1, x0 : x1 + 1][m] = z[m]
        img[y0 : y1 + 1, x0 : x1 + 1][m] = col
    return Image.fromarray((np.clip(img, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8))


def look(meshes, tex, path):
    W, H = 640, 400
    out = Image.new("RGB", (W * 3, H * len(meshes)))
    tex = np.asarray(tex)
    for i, (name, lods) in enumerate(meshes.items()):
        v, ix = lods["near"]
        o = {"saloon": (), "estate": (RAILS,), "suv": (RAILS,), "van": (LETTERS,)}.get(name, (TICKET,))
        for k, eye in enumerate([(4.6, 1.7, 6.4), (-5.2, 2.6, -5.8), (8.2, 1.0, 0.0)]):
            out.paste(draw(v, ix, tex, eye, (0, 0.66, 0), W, H, PAINTS[i], o, i % 4), (k * W, i * H))
    out.save(path)


if __name__ == "__main__":
    tex = atlas()
    meshes = {n: {"near": build(n, True).arrays(), "far": build(n, False).arrays()} for n in NAMES}
    for n, l in meshes.items():
        lo, hi = l["near"][0][:, :3].min(0), l["near"][0][:, :3].max(0)
        print(n, "near", len(l["near"][1]) // 3, "far", len(l["far"][1]) // 3, "box", lo.tolist(), hi.tolist())
    d = os.path.join(ROOT, "public/models/arena")
    tex.save(os.path.join(d, "parked.webp"), lossless=True, exact=True, method=6)
    tex.resize((S // 2, S // 2), Image.BOX).save(os.path.join(d, "parked_lo.webp"), lossless=True, exact=True, method=6)
    data = pack(meshes)
    open(os.path.join(d, "parked.bin"), "wb").write(data)
    print("atlas", os.path.getsize(os.path.join(d, "parked.webp")) // 1024, "KB, meshes", len(data) // 1024, "KB")
    if "--look" in sys.argv:
        look(meshes, tex, os.path.join(ROOT, ".agent/parked.png"))
