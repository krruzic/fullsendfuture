#!/usr/bin/env python3
# Draws a plan to scale from tools/arenaplan.ts's heights and a file of notes: heights by colour with the slopes shaded, floors you
# can drive under hatched, lanes, jumps, sight lines, items, spawns. North up, east right.
#   python3 tools/arenaplan.py <plan.json> <notes.json> <out.png>
# notes.json: { title, pitch, lanes: [[[e, n], ...]], jumps: [[e0, n0, e1, n1]], sights: [[e0, n0, e1, n1, open]], labels: [[e, n, text]],
#   side: [lines] }
import json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

plan, notes, out = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
S = 8
BOLD, TEXT = "assets/fonts/BarlowSemiCondensed-Bold.ttf", "assets/fonts/BarlowSemiCondensed-Bold.ttf"
font = lambda s, f=TEXT: ImageFont.truetype(f, s)
R, C, st = plan["rows"], plan["cols"], plan["step"]
top, low = (np.array(plan[k], float).reshape(R, C) for k in ("top", "low"))
HX, HZ = plan["hx"], plan["hz"]

STOPS = [(-3, "#2f4f9e"), (0, "#8fb2d9"), (2, "#9fd6cf"), (4, "#b9dd8c"), (6, "#f0d86a"), (8, "#f0a44a"), (10.6, "#dc5f3c"), (13, "#a63a5c"), (16, "#5c2f5c")]
def colour(h):
    ys = [s[0] for s in STOPS]
    cs = np.array([[int(c[i : i + 2], 16) for i in (1, 3, 5)] for _, c in STOPS], float)
    return np.stack([np.interp(h, ys, cs[:, k]) for k in range(3)], -1)

gy, gx = np.gradient(top, st)
light = np.clip(0.94 + 0.55 * (gx * 0.7 - gy * 0.7) / np.sqrt(1 + gx**2 + gy**2), 0.35, 1.3)
img = colour(top) * light[..., None]
line = np.zeros_like(top, bool)
f = np.floor(top)
line[:-1] |= f[:-1] != f[1:]
line[:, :-1] |= f[:, :-1] != f[:, 1:]
img[line] *= 0.86
if plan["r"]:
    jj, ii = np.mgrid[0:R, 0:C]
    img[np.hypot((ii + 0.5) * st - HX, (jj + 0.5) * st - HZ) > plan["r"]] = (16, 20, 28)
im = Image.fromarray(np.clip(img[::-1], 0, 255).astype("uint8")).resize((int(HX * 2 * S), int(HZ * 2 * S)), Image.BICUBIC)
under = Image.fromarray(((top - low > 2.4)[::-1] * 255).astype("uint8")).resize(im.size)
hatch = Image.new("L", im.size, 0)
hd = ImageDraw.Draw(hatch)
for k in range(-im.size[1], im.size[0], 14):
    hd.line([(k, 0), (k + im.size[1], im.size[1])], fill=130, width=3)
im.paste((20, 24, 34), mask=Image.fromarray((np.array(hatch) * (np.array(under) > 128)).astype("uint8")))

PAD, HEAD, SIDE = 40, 120, 470
W, H = im.size[0] + PAD * 2 + SIDE, max(im.size[1] + PAD + HEAD + 50, 1180)
sheet = Image.new("RGB", (W, H), "#0d1119")
sheet.paste(im, (PAD, HEAD))
over = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
d = ImageDraw.Draw(over)
X = lambda e, n: (PAD + (e + HX) * S, HEAD + (HZ - n) * S)

def arrow(p, q, col, w, size=16):
    a = np.arctan2(q[1] - p[1], q[0] - p[0])
    d.polygon([q] + [(q[0] - size * np.cos(a + s), q[1] - size * np.sin(a + s)) for s in (0.45, -0.45)], fill=col)
def smooth(pts, n=14):
    P = np.array([X(*p) for p in pts], float)
    if len(P) < 3:
        return [tuple(p) for p in P]
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    o = []
    for i in range(1, len(Q) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, e = Q[i - 1 : i + 3]
            o.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - e) * t * t + (3 * b - a - 3 * c + e) * t**3)))
    return o + [tuple(P[-1])]
for lane in notes.get("lanes", []):
    pts = smooth(lane)
    d.line(pts, fill=(18, 60, 190, 215), width=7, joint="curve")
    run = 0
    for a, b in zip(pts, pts[1:]):
        run += np.hypot(b[0] - a[0], b[1] - a[1])
        if run > 210:
            arrow(a, b, (18, 60, 190, 255), 7, 30)
            run = 0
    arrow(pts[-2], pts[-1], (18, 60, 190, 255), 7, 32)
for e0, n0, e1, n1 in notes.get("jumps", []):
    p, q = np.array(X(e0, n0)), np.array(X(e1, n1))
    L = np.hypot(*(q - p))
    for t in np.arange(0, L - 24, 26):
        a, b = p + (q - p) * t / L, p + (q - p) * min(1, (t + 15) / L)
        d.line([tuple(a), tuple(b)], fill=(214, 20, 110, 255), width=8)
    arrow(tuple(p), tuple(q), (214, 20, 110, 255), 8, 34)
    d.ellipse([q[0] - 24, q[1] - 24, q[0] + 24, q[1] + 24], outline=(214, 20, 110, 255), width=4)
for e0, n0, e1, n1, ok in notes.get("sights", []):
    p, q = np.array(X(e0, n0)), np.array(X(e1, n1))
    L = np.hypot(*(q - p))
    for t in np.arange(0, L, 15):
        c = p + (q - p) * t / L
        d.ellipse([c[0] - 3, c[1] - 3, c[0] + 3, c[1] + 3], fill=(255, 255, 255, 235))
    if not ok:
        d.line([(q[0] - 12, q[1] - 12), (q[0] + 12, q[1] + 12)], fill=(255, 255, 255, 255), width=6)
        d.line([(q[0] - 12, q[1] + 12), (q[0] + 12, q[1] - 12)], fill=(255, 255, 255, 255), width=6)
for e, n, y, yaw, kind, dd, w in plan["boosts"]:
    a = np.radians(yaw)
    c, s = np.cos(a), np.sin(a)
    at = lambda u, v: X(e + u * c + v * s, n - u * s + v * c)
    d.polygon([at(-2.2, -6), at(2.2, -6), at(2.2, 2), at(0, 5), at(-2.2, 2)], fill=(20, 24, 30, 255), outline=(90, 255, 120, 255), width=4)
for e, n, y, h in plan["spawns"]:
    a = np.radians(h)
    c, s = np.cos(a), np.sin(a)
    at = lambda u, v: X(e + u * c + v * s, n - u * s + v * c)
    d.polygon([at(-2, -2.4), at(0, -1.4), at(2, -2.4), at(0, 3)], fill=(255, 255, 255, 255), outline=(20, 24, 34, 255), width=3)
CODE = dict(missile="M", rocket="R", plasma="P", sonic="S", gatling="G", grenade="GR", mine="MI", ram="B")
COL = dict(missile="#38d8f0", rocket="#4a5cff", plasma="#ff4a4a", sonic="#e8e8f0", gatling="#f0b838", grenade="#4ade5a", mine="#ff7a2a", ram="#ff4ac0")
for e, n, y, k in plan["weapons"]:
    x, yy = X(e, n)
    d.ellipse([x - 21, yy - 21, x + 21, yy + 21], fill=(14, 18, 26, 255), outline=COL[k], width=5)
    d.text((x, yy), CODE[k], font=font(24), fill=COL[k], anchor="mm")
for e, n, y in plan["powers"]:
    x, yy = X(e, n)
    d.polygon([(x, yy - 26), (x + 26, yy), (x, yy + 26), (x - 26, yy)], fill=(14, 18, 26, 255), outline=(120, 255, 150, 255), width=5)
    d.text((x, yy), "+", font=font(34), fill=(120, 255, 150, 255), anchor="mm")
for e, n, t in notes.get("labels", []):
    x, y = X(e, n)
    b = d.multiline_textbbox((x, y), t, font=font(25), anchor="mm", align="center", spacing=1)
    d.rounded_rectangle([b[0] - 9, b[1] - 6, b[2] + 9, b[3] + 7], 6, fill=(13, 17, 25, 215))
    d.multiline_text((x, y), t, font=font(25), fill="#ffffff", anchor="mm", align="center", spacing=1)
d.text((PAD, 20), notes["title"], font=font(58), fill="#ffffff")
d.text((PAD, 82), notes["pitch"], font=font(28), fill="#a9bdd6")
x0, y0 = X(-HX, -HZ)
d.line([(x0, y0 + 24), (x0 + 50 * S, y0 + 24)], fill="#ffffff", width=5)
d.text((x0 + 50 * S + 12, y0 + 24), f"50 m     inside the walls: {HX*2:.0f} x {HZ*2:.0f} m" + (" (round)" if plan["r"] else ""), font=font(24), fill="#ffffff", anchor="lm")
sx, y = PAD * 2 + im.size[0], HEAD
def head(t):
    global y
    d.text((sx, y), t, font=font(28), fill="#ffb35c"); y += 38
head("HEIGHT, m")
for i in range(330):
    h = -3 + 19 * i / 330
    d.line([(sx + i, y), (sx + i, y + 24)], fill=tuple(int(v) for v in colour(np.array(h))))
for h in (-3, 0, 4, 8, 12, 16):
    d.text((sx + (h + 3) / 19 * 330, y + 38), str(h), font=font(20), fill="#d6e2f0", anchor="mm")
y += 68
head("KEY")
def key(draw, t):
    global y
    draw(sx + 24, y + 15); d.text((sx + 62, y + 15), t, font=font(23), fill="#e6eef8", anchor="lm"); y += 37
key(lambda x, v: (d.line([(x - 22, v), (x + 8, v)], fill=(70, 110, 255, 255), width=7), arrow((x, v), (x + 24, v), (70, 110, 255, 255), 7, 22)), "a lane, and the way it flows")
key(lambda x, v: (d.line([(x - 22, v), (x - 8, v)], fill=(230, 40, 130, 255), width=7), arrow((x, v), (x + 24, v), (230, 40, 130, 255), 7, 22)), "a jump, and where it lands")
key(lambda x, v: d.polygon([(x - 8, v + 14), (x + 8, v + 14), (x + 8, v - 4), (x, v - 15), (x - 8, v - 4)], fill=(20, 24, 30), outline=(90, 255, 120), width=3), "boost ramp")
key(lambda x, v: [d.ellipse([x - 20 + k * 13, v - 3, x - 14 + k * 13, v + 3], fill="#fff") for k in range(4)], "sight line (x: broken there)")
key(lambda x, v: [d.line([(x - 20 + k * 12, v - 12), (x + k * 12, v + 12)], fill="#8894a8", width=3) for k in range(3)], "you can drive under it")
key(lambda x, v: d.polygon([(x - 11, v + 12), (x, v + 6), (x + 11, v + 12), (x, v - 14)], fill="#fff"), "spawn, facing")
key(lambda x, v: d.polygon([(x, v - 15), (x + 15, v), (x, v + 15), (x - 15, v)], fill=(14, 18, 26), outline=(120, 255, 150), width=4), "power-up spot")
y += 6
for k, c in CODE.items():
    col = (list(CODE).index(k)) % 2
    xx = sx + 24 + col * 200
    d.ellipse([xx - 17, y - 1, xx + 17, y + 33], fill=(14, 18, 26), outline=COL[k], width=4)
    d.text((xx, y + 16), c, font=font(19), fill=COL[k], anchor="mm"); d.text((xx + 26, y + 16), k, font=font(23), fill="#e6eef8", anchor="lm")
    y += 42 if col else 0
y += 14
head("HOW IT PLAYS")
def wrap(t, f, w):
    o, l = [], ""
    for q in t.split():
        if d.textlength(f"{l} {q}", font=f) > w:
            o.append(l); l = q
        else:
            l = f"{l} {q}".strip()
    return o + [l]
for t in notes.get("side", []):
    for i, l in enumerate(wrap(t, font(23), SIDE - 60)):
        if i == 0:
            d.ellipse([sx, y + 10, sx + 8, y + 18], fill="#ffb35c")
        d.text((sx + 18, y), l, font=font(23), fill="#e6eef8"); y += 28
    y += 8
sheet.paste(over, mask=over)
sheet.save(out)
print(out, sheet.size, "text ends", int(y))
