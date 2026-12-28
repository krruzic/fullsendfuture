"""The words and marks on the fourth special skins (docs/cars.md "Special liveries"; run by tools/specials.py): Coco's titles,
the bolt-on bandit's sponsors, everything the owner of the rusty Pip has to say, and the rest. The two flanks are lettered one
by one where they differ. Pip's stickers are cut from two painted sheets (assets/cars/pip/stickers*.webp), captions ours."""
import os
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from specials2 import stack

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
W, K = "#f6f6f2", "#101012"
BAR, LOB = dict(name="BarlowSemiCondensed-ExtraBoldItalic.ttf"), dict(name="Lobster.ttf")
DELA, REG = dict(name="DelaGothicOne-sub.ttf"), dict(name="ReggaeOne-sub.ttf")
MARK, BRUSH, THIN, KID = (dict(name=n) for n in ("PermanentMarker-Regular.ttf", "CaveatBrush-Regular.ttf", "CoveredByYourGrace.ttf", "GochiHand-Regular.ttf"))
MONO = dict(name="BarlowSemiCondensed-Bold.ttf")

CAPTIONS = [
    ["NOT A BIRD", "WHO PAYS?", "DON'T SIP", "IT STARES", "IT PUSHES BACK", "ASK IT WHY", "EXTRA SIGNAL", "SAFE CAR", "HE KNOWS", "NO COMMENT",
     "ALWAYS 2049", "TIME'S UP", "THEY WALK", "IT MEANS WELL", "STILL ON", "MY OLD TYRE", "CHARGING", "LOAD-BEARING", "THEM", "EYE BRAKE",
     "NIGHT SHIFT", "FLAT? NO.", "TRUST TORQUE", "I SAID WHAT", ""],
    ["FREE ADVICE", "STILL LATE", "DON'T ASK", None, "IT WENT HOME", "LISTENING", "ZIP IT", "WET CODE", "THE DEAL", "LATE ON PURPOSE",
     "DRIVES BETTER", "LOUDER", "I WON ONCE", "IT BLINKED", "NOT IN HERE", "PULLS LEFT", "MY LAWYER", "THEY GOSSIP", "CO-PILOT", "DON'T LOOK",
     "HOME BOOST", "COLD CALLS", "BAY 5??", "WRONG WAY", "BEST HONK"],
]
_cut = {}


def band(im):
    """The empty caption band of a sticker: the tallest block of rows, low down, with a long even run in them."""
    a = np.asarray(im.convert("RGB"), np.int16)
    al = np.asarray(im.getchannel("A")) > 200
    h, w = al.shape
    rows = []
    for y in range(int(h * 0.5), int(h * 0.985)):
        best = (0, 0)
        x = 0
        while x < w:
            if not al[y, x]:
                x += 1
                continue
            ok = al[y, x:] & (np.abs(a[y, x:] - a[y, x]).max(1) < 26)
            n = len(ok) if ok.all() else int(np.argmin(ok))
            if n > best[0]:
                best = (n, x)
            x += max(n, 3)
        light = a[y, best[1]].max() > 120
        rows.append((y, *best) if best[0] > w * 0.4 and light else None)
    groups, cur = [], []
    for r in rows + [None]:
        if r and (not cur or abs(r[2] - cur[-1][2]) < w * 0.12):
            cur.append(r)
        else:
            groups.append(cur)
            cur = [r] if r else []
    g = max((g for g in groups if len(g) > h * 0.045), key=lambda g: len(g) * (1 + g[0][0] / h), default=None)
    if not g:
        return None
    n = np.array(g)
    return int(np.median(n[:, 2])), int(n[0, 0]), int(np.median(n[:, 1])), int(len(g))


def sticker(a, i, wide):
    """Sticker i (0..49), `wide` metres across, with its caption; None where there is none."""
    s, k = divmod(i, 25)
    cap = CAPTIONS[s][k]
    if cap is None:
        return None
    if i not in _cut:
        im = Image.open(os.path.join(ROOT, "assets", "cars", "pip", "stickers2.webp" if s else "stickers.webp")).convert("RGB")
        c = im.width / 5
        q = im.crop((round(k % 5 * c), round(k // 5 * c), round((k % 5 + 1) * c), round((k // 5 + 1) * c)))
        p = np.asarray(q, np.float32)
        mag = np.minimum(p[..., 0], p[..., 2]) - p[..., 1]
        al = np.clip(1 - (mag - 40) / 80, 0, 1)
        # (only the ground outside counts: a purple can is no hole)
        out = Image.fromarray(((al < 0.5) * 255).astype(np.uint8)).copy()
        ImageDraw.floodfill(out, (0, 0), 128)
        ground = np.asarray(out.filter(ImageFilter.MaxFilter(3))) == 128
        ground |= np.asarray(out) == 128
        al = np.where(np.asarray(Image.fromarray((ground * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0, al, 1)
        fringe = (al < 0.98)[..., None]
        q = Image.fromarray(np.where(fringe, [238, 228, 200], p).astype(np.uint8)).convert("RGBA")
        q.putalpha(Image.fromarray((al * 255).astype(np.uint8)))
        q = q.crop(q.getchannel("A").point(lambda v: 255 if v > 128 else 0).getbbox())
        b = band(q)
        if cap and b:
            x, y, n, h = b
            t = a.word(cap, 0.1, K, weight=900)
            f = min(n * 0.92 / t.width, h * 0.8 / t.height)
            t = t.resize((max(1, round(t.width * f)), max(1, round(t.height * f))), Image.Resampling.LANCZOS)
            q.alpha_composite(t, (round(x + n / 2 - t.width / 2), round(y + h / 2 - t.height / 2)))
        _cut[i] = q
    q = _cut[i]
    n = round(a.m(wide))
    return q.resize((n, max(1, round(q.height * n / q.width))), Image.Resampling.LANCZOS)


def bumper(a, s, wide, bg, ink, r, font=None, cap=0.036):
    """A text bumper sticker; `|` breaks the line; `cap`: its capitals' height."""
    ls = s.split("|")
    h = 0.062 if len(ls) == 1 else (cap + 0.023) * len(ls) + 0.014
    t, d = a.tile(wide, h)
    d.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=a.m(0.006), fill=bg)
    d.rounded_rectangle((a.m(0.005), a.m(0.005), t.width - 1 - a.m(0.005), t.height - 1 - a.m(0.005)), radius=a.m(0.004), outline=ink, width=max(1, round(a.m(0.002))))
    n = stack([a.word(q, cap, ink, wide=wide * 0.9, **(font or {})) for q in ls], round(a.m(0.009)))
    t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
    return worn(t, r)


def worn(t, r):
    """Sun, scratches and a torn corner."""
    p = np.asarray(t, np.float32).copy()
    g = np.random.default_rng(r.randrange(1 << 30))
    n = np.asarray(Image.fromarray((g.random((5, 9)) * 255).astype(np.uint8)).resize(t.size, Image.Resampling.BICUBIC), np.float32) / 255
    p[..., :3] = p[..., :3] * (0.86 + 0.14 * n[..., None]) + 10
    q = Image.fromarray(np.clip(p, 0, 255).astype(np.uint8))
    if r.random() < 0.45:
        w, h = q.size
        e = h * r.uniform(0.18, 0.4)
        x, y, sx, sy = r.choice([(0, 0, 1, 1), (w, 0, -1, 1), (w, h, -1, -1), (0, h, 1, -1)])
        al = q.getchannel("A")
        ImageDraw.Draw(al).polygon([(x, y), (x + sx * e * 1.4, y), (x + sx * e * 0.5, y + sy * e * 0.4), (x, y + sy * e)], fill=0)
        q.putalpha(al)
    return q


def scrawl(a, lines, r, wide, gap=0.012, drips=False):
    """Hand lettering: lines of (text, cap height, colour, font); _x_ underlined, ~x~ struck out, @x@ ringed. Every word sits a
    little differently, a line too long for `wide` (m) gets cramped."""
    rows = []
    for s, h, ink, font in lines:
        parts, x = [], 0
        for w in s.split(" "):
            mode = w[0] if w[0] in "_~@" and w[-1] == w[0] and len(w) > 2 else ""
            t = a.word(w.strip("_~@") if mode else w, h * r.uniform(0.94, 1.06), ink, **font)
            m = round(a.m(h * 0.3))
            c = Image.new("RGBA", (t.width + 2 * m, t.height + 2 * m))
            c.alpha_composite(t, (m, m))
            d = ImageDraw.Draw(c)
            lw = max(2, round(a.m(h * 0.12)))
            y = lambda f: m + t.height * f + r.uniform(-1, 1) * a.m(h * 0.04)
            if mode == "_":
                for f in (1.08, 1.2)[: r.choice((1, 2))]:
                    d.line([(m * 0.6, y(f)), (c.width / 2, y(f + 0.05)), (c.width - m * 0.6, y(f - 0.03))], fill=ink, width=lw, joint="curve")
            elif mode == "~":
                d.line([(m * 0.5, y(0.6)), (c.width - m * 0.5, y(0.35))], fill=ink, width=lw)
                d.line([(m * 0.5, y(0.35)), (c.width - m * 0.5, y(0.62))], fill=ink, width=lw)
            elif mode == "@":
                d.ellipse((m * 0.15, m * 0.2, c.width - m * 0.15, c.height - m * 0.2), outline=ink, width=lw)
            c = c.rotate(r.uniform(-2.4, 2.4), Image.Resampling.BICUBIC, expand=True)
            parts.append((c, x - m, r.uniform(-0.07, 0.07) * a.m(h)))
            x += t.width + round(a.m(h * 0.38))
        H = max(c.height for c, *_ in parts) + round(a.m(h * 0.2))
        L = Image.new("RGBA", (max(1, x + round(a.m(h * 0.5))), H))
        for c, px, dy in parts:
            L.alpha_composite(c, (max(0, round(px + a.m(h * 0.3))), max(0, min(H - c.height, round((H - c.height) / 2 + dy)))))
        if L.width > a.m(wide):
            f = a.m(wide) / L.width
            L = L.resize((round(a.m(wide)), max(1, round(H * max(f, f**0.5 * 0.9)))), Image.Resampling.LANCZOS)
        rows.append((L, h))
    tot, ys = 0, []
    for L, h in rows:
        ys.append(tot)
        tot += round(L.height - a.m(h * 0.62) + a.m(gap))
    out = Image.new("RGBA", (max(L.width for L, _ in rows), tot + round(a.m(0.06))))
    for (L, h), y in zip(rows, ys):
        out.alpha_composite(L, (r.randrange(0, max(1, min(out.width - L.width + 1, round(a.m(0.03))))), y))
    if drips:
        p = np.asarray(out).copy()
        for _ in range(16):
            x = r.randrange(out.width)
            col = np.flatnonzero(p[:, x, 3] > 220)
            if len(col):
                y0, n, w = int(col[r.randrange(len(col))]), round(a.m(r.uniform(0.015, 0.05))), max(1, round(a.m(0.0028)))
                p[y0 : y0 + n, max(0, x - w) : x + w] = p[y0, x]
        out = Image.fromarray(p)
    return out


def arrow(a, L, ink, r, thick=0.012):
    """A hand-drawn arrow to the right."""
    t, d = a.tile(L, L * 0.42)
    w, h, k = t.width, t.height, round(a.m(thick))
    pts = [(k, h * 0.62), (w * 0.3, h * r.uniform(0.35, 0.5)), (w * 0.62, h * 0.58), (w * 0.93, h * 0.48)]
    d.line(pts, fill=ink, width=k, joint="curve")
    d.line([(w * 0.76, h * 0.12), pts[-1], (w * 0.72, h * 0.9)], fill=ink, width=k, joint="curve")
    return t


YEL, RED, BLU, CRM = "#ffe14a", "#c81e1c", "#1c3f9c", "#fbf3dc"


def crank(a):
    r = random.Random(2049)
    # the driver's door: the drink
    a.put("left", 0.075, -0.255, scrawl(a, [
        ("WHAT IS ZAPRA", 0.056, W, BRUSH), ("_REALLY_ PUTTING IN THE DRINK??", 0.044, YEL, BRUSH),
        ("LABEL SAYS LIGHTNING. LEFT A CAN OUT IN A STORM.", 0.03, K, MARK), ("THE _STORM_ LEFT.", 0.038, W, MARK),
        ("EVERY CAN SAYS @330@ . 330 WHAT??", 0.03, K, MARK), ("SWITCHED TO TAP WATER. THE TAP ~KNOWS~ KNEW.", 0.028, YEL, THIN)], r, 0.86, drips=True), 1.5)
    # the other door: the circlers
    a.put("right", 0.075, -0.255, scrawl(a, [
        ("WHY DO THE CPU DRIVERS", 0.046, YEL, BRUSH), ("GO ROUND IN _CIRCLES_ ??", 0.05, W, BRUSH),
        ("FOLLOWED ONE FOR ~3~ 4 HOURS.", 0.032, K, MARK), ("IT WAS FOLLOWING _ME_ .", 0.036, W, MARK),
        ("LAP 212: IT WAVED.", 0.032, K, MARK), ("THEY ARE WINDING SOMETHING UP. DO NOT LET THEM FINISH", 0.03, YEL, THIN)], r, 0.86, drips=True), -1.5)
    # over the rear arches
    a.put("left", -1.05, -0.062, scrawl(a, [("THE STADIUM HOOP IS NOT A HOOP.", 0.03, RED, BRUSH), ("IT IS A _COLLAR_ . FOR WHAT??", 0.03, K, MARK)], r, 0.72, gap=0.004), 0)
    a.put("right", -1.05, -0.062, scrawl(a, [("PIGEONS: 2 EYES. 1 ANTENNA.", 0.03, BLU, BRUSH), ("0 RECEIPTS. _I_ _ASKED._", 0.03, K, MARK)], r, 0.72, gap=0.004), 0)
    # front wings, ahead of the doors and over the arch
    a.put("left", 1.08, -0.075, scrawl(a, [("THEY _KNOW_", 0.05, CRM, BRUSH)], r, 0.5), 3)
    a.put("right", 1.08, -0.075, scrawl(a, [("THEY KNOW I KNOW", 0.044, CRM, BRUSH)], r, 0.62), -3)
    # the bonnet, for whoever is in front of it
    a.put("top", 1.55, 0, scrawl(a, [("THE MOON IS A", 0.046, BLU, BRUSH), ("_FLOODLIGHT_", 0.064, RED, BRUSH)], r, 0.62, gap=0.0), 180)
    a.put("top", 1.24, 0.0, scrawl(a, [("ON AT DUSK. OFF AT DAWN.", 0.032, K, MARK), ("WHO PAYS THE @BILL@ ??", 0.034, K, MARK)], r, 0.46), 180)
    a.put("top", 1.04, 0.0, scrawl(a, [("WROTE TO IT. NO REPLY.", 0.027, BLU, THIN), ("IT HUMS IN B FLAT. _LISTEN._", 0.027, RED, THIN)], r, 0.42), 180)
    # the roof, either side of the jet
    a.put("top", -0.62, 0.45, scrawl(a, [("BOOST", 0.06, RED, BRUSH), ("PADS", 0.06, RED, BRUSH), ("PUSH YOU.", 0.036, K, MARK), ("WHO", 0.036, K, MARK), ("_ASKED_", 0.044, K, MARK), ("THEM TO??", 0.036, K, MARK), ("THEY GLOW", 0.032, BLU, THIN), ("WHEN I'M", 0.032, BLU, THIN), ("NOT LOOKING", 0.032, BLU, THIN)], r, 0.31))
    a.put("top", -0.62, -0.45, scrawl(a, [("COUNT", 0.056, BLU, BRUSH), ("THE CONES", 0.044, BLU, BRUSH), ("41.", 0.044, K, MARK), ("COUNT", 0.036, K, MARK), ("AGAIN:", 0.036, K, MARK), ("~41~ @42@", 0.046, RED, MARK), ("ONE IS", 0.032, K, THIN), ("PRETENDING", 0.034, K, THIN)], r, 0.31))
    a.put("top", -1.6, 0.0, scrawl(a, [("IF YOU CAN READ THIS YOU ARE A DRONE. HELLO", 0.036, K, MARK)], r, 1.1))
    # the tailgate and the front
    a.put("rear", 0.0, -0.355, scrawl(a, [("TAILGATING? _GOOD._ TAKE NOTES", 0.036, RED, BRUSH)], r, 0.86))
    B = lambda s, w, bg, ink: bumper(a, s, w, bg, ink, r)
    # bumper stickers in words
    for v, x, y, s, w, bg, ink, t in (
        ("rear", -0.22, -0.055, "BOOST PADS REMEMBER", 0.40, "#1d1d22", YEL, 3),
        ("rear", 0.24, -0.115, "HONK IF THE|MOON HUMMED", 0.32, "#f4f0e2", BLU, -5),
        ("rear", -0.22, -0.265, "MY OTHER CAR|IS LISTENING", 0.32, "#d8342a", W, 4),
        ("rear", 0.0, -0.475, "THIS BUMPER IS EVIDENCE", 0.62, YEL, K, 1),
        ("left", -1.69, -0.30, "ASK ME|ABOUT THE|HOOP", 0.15, "#2c7a4a", W, 5),
        ("right", -1.69, -0.30, "ZAPRA IS|WARM.|WHY?", 0.15, "#5a2a8c", "#b8f03a", -5),
        ("front", -0.52, -0.385, "NO ADS (THEY WATCH)", 0.32, "#1d1d22", W, 4),
        ("top", -1.12, 0.44, "CPU DRIVERS:|LOST OR LOOKING?", 0.34, "#1c3f9c", W, 7),
        ("top", -1.12, -0.44, "I'M NOT LATE,|TIME IS EARLY", 0.34, "#d8342a", W, -6),
        ("top", 0.52, 0.0, "SAME TUESDAY. TWICE.", 0.44, "#f4f0e2", BLU, 3),
    ):
        a.put(v, x, y, B(s, w, bg, ink), t)
    # and in pictures, on every bit of paint that was left
    P = {
        "left": [(0, 1.62, -0.33, 0.15), (3, 1.62, -0.17, 0.13), (5, 0.62, -0.17, 0.17), (8, -0.68, -0.30, 0.13), (12, -1.42, 0.11, 0.2), (2, -1.52, 0.30, 0.15), (16, -1.68, -0.02, 0.15), (18, -1.44, 0.46, 0.14), (9, 1.3, -0.02, 0.12), (24, 0.79, 0.0, 0.10)],
        "right": [(33, 1.62, -0.33, 0.15), (40, 1.62, -0.17, 0.13), (30, 0.62, -0.17, 0.17), (43, -0.68, -0.30, 0.13), (26, -1.42, 0.11, 0.2), (31, -1.52, 0.30, 0.16), (45, -1.68, -0.02, 0.15), (38, -1.44, 0.46, 0.14), (34, 1.3, -0.02, 0.12), (49, 0.79, 0.0, 0.10)],
        "top": [(1, 1.66, 0.55, 0.19), (4, 1.66, -0.55, 0.2), (46, 1.05, 0.62, 0.17), (47, 1.05, -0.62, 0.17), (6, -0.1, 0.46, 0.2), (7, -0.1, -0.46, 0.22), (35, -1.44, 0.0, 0.19)],
        "rear": [(44, 0.42, -0.02, 0.12), (13, -0.44, -0.16, 0.12), (32, 0.0, -0.18, 0.15), (48, 0.42, -0.27, 0.13), (36, -0.44, -0.31, 0.11), (22, 0.5, -0.47, 0.13), (41, -0.5, -0.47, 0.12)],
        "front": [(19, 0.6, -0.39, 0.13)],
    }
    for v, l in P.items():
        for i, x, y, w in l:
            t = sticker(a, i, w)
            if t:
                a.put(v, x, y, worn(t, r), r.uniform(-14, 14) + (180 if v == "top" and x > 0.3 else 0))
    glass(a, r)


def glass(a, r):
    """The rear window, plastered: a picture with holes in it, its own file (src/view/specials.ts `art`)."""
    t, _ = a.tile(1.18, 0.42)
    at = lambda s, x, y, turn=0: t.alpha_composite(q := s.rotate(turn, Image.Resampling.BICUBIC, expand=True), (max(0, min(t.width - q.width, round(a.m(x) - q.width / 2))), max(0, min(t.height - q.height, round(a.m(y) - q.height / 2)))))
    for n, (i, x, y, w) in enumerate([(14, 0.10, 0.10, 0.16), (29, 0.29, 0.12, 0.15), (11, 0.31, 0.33, 0.14), (15, 0.88, 0.10, 0.14), (23, 0.88, 0.32, 0.17), (37, 1.07, 0.11, 0.17)]):
        at(worn(sticker(a, i, w), r), x, y, r.uniform(-12, 12))
    at(bumper(a, "KRONODYNE:|ENGINEERED BEYOND TIME.|WHOSE TIME??", 0.36, "#f4f0e2", K, r), 0.60, 0.095, -2)
    at(bumper(a, "NO CAMERAS INSIDE|(I CHECKED)", 0.32, YEL, K, r), 0.585, 0.235, 4)
    at(bumper(a, "I BRAKE FOR|PIGEONS", 0.25, "#f4f0e2", RED, r, cap=0.056), 0.13, 0.31, 6)
    at(bumper(a, "WHO RESPAWNS|THE RESPAWNER?", 0.24, "#f08a1c", K, r), 1.05, 0.33, -7)
    at(bumper(a, "BABY PIGEON ON BOARD", 0.34, "#2c7a4a", W, r), 0.60, 0.35, -3)
    f = os.path.join(ROOT, "public", "models", "cars", "special", "pip4-glass.webp")
    t.resize((1010, 360), Image.Resampling.LANCZOS).save(f, quality=88, method=6)


def logo(a, h, wide):
    """COMET COCO's title: white and pink, a dark edge round it."""
    t = a.word("COMET COCO", h, "#ffffff", stroke="#ff4fa0", line=0.2, **DELA)
    m = round(a.m(h * 0.12))
    out = Image.new("RGBA", (t.width + 2 * m, t.height + 2 * m))
    e = Image.new("L", out.size)
    e.paste(t.getchannel("A"), (m, m))
    e = e.filter(ImageFilter.MaxFilter(m | 1))
    out.paste(Image.new("RGBA", out.size, "#4a1c86"), (0, 0), e)
    out.alpha_composite(t, (m, m))
    f = min(1, a.m(wide) / out.width)
    return out.resize((round(out.width * f), round(out.height * f)), Image.Resampling.LANCZOS)


def sponsors(a, rows, cw, ch):
    t, _ = a.tile(cw * len(rows[0]), ch * len(rows))
    for j, row in enumerate(rows):
        for i, (s, bg, ink) in enumerate(row):
            b = a.board(s, cw * 0.95, ch * 0.86, bg, ink, k=0.62)
            t.alpha_composite(b, (round(a.m(cw * (i + 0.025))), round(a.m(ch * (j + 0.07)))))
    return t


def dusty(a, s, h, wide, turn=0):
    """Written in the dust with a finger: the paint shows."""
    t = a.word(s, h, "#4a1838", wide=wide, **KID)
    return t.rotate(turn, Image.Resampling.BICUBIC, expand=True)


def dress(skin, a):
    if skin == "pip4":
        crank(a)
    elif skin == "interceptor4":
        a.sides(-1.94, -0.36, a.word("全力疾走！", 0.075, "#ffffff", wide=0.42, stroke="#6a28b0", line=0.24, **REG))
        a.sides(0.05, -0.672, stack([a.word("ピットストップ・アイドル  コメット★ココ", 0.034, "#ffffff", wide=1.3, **DELA)]))
        a.put("rear", 0, -0.195, logo(a, 0.075, 0.68))
        a.put("rear", 0, -0.315, a.word("コメット★ココ", 0.04, "#5a22a0", wide=0.4, **DELA))
        a.put("front", 0, -0.135, a.word("最速", 0.05, "#6a28b0", **REG))
        a.sides(2.05, -0.33, sponsors(a, [[("GLIDEWAX", "#ff5cac", W)], [("HYPERGRIP", K, "#a6e22e")], [("PULSE", "#d0208a", W)]], 0.2, 0.045))
    elif skin == "cabbie4":
        a.sides(-0.05, -0.215, a.word("BOLT-ON BANDIT", 0.13, W, wide=0.92, slant=0.18, stroke="#2a0a52", line=0.2, **BAR))
        a.sides(-0.8, -0.185, sponsors(a, [
            [("WHIRLBOOST", "#0f7a80", W), ("NITRA", "#0f6b34", "#f0c040")], [("THUNDERPIPE", "#f2641a", K), ("VULCORE", "#c8161d", W)],
            [("ZAPRA", "#5a2a8c", "#b8f03a"), ("SPARKWELL", "#f28a1a", "#10306a")], [("HYPERGRIP", K, "#a6e22e"), ("RAZORBOLT", K, "#ffe01a")],
            [("IGNIQ", "#0b0d12", "#38a8ff"), ("STOPLINE", "#e9e9e6", "#c8161d")]], 0.165, 0.052))
        a.sides(-2.02, -0.36, sponsors(a, [[("+5 HP", "#ffe01a", K)], [("+5 HP", W, "#c8161d")], [("+5 HP", K, "#ffe01a")]], 0.17, 0.052))
        a.put("rear", 0, -0.135, a.word("TURBO*", 0.13, W, wide=0.8, slant=0.18, stroke="#2a0a52", line=0.2, **BAR))
        a.put("rear", 0, -0.265, a.word("*NOT INCLUDED", 0.045, "#2a0a52"))
        a.put("top", -1.74, 0, a.word("MAXIMUM NOISE", 0.12, "#c8ff3a", wide=1.2, slant=0.18, **BAR))
    elif skin == "vortex4":
        a.put("rear", 0, -0.425, a.word("KEEP THE CHANGE", 0.055, "#e8c04a", wide=0.33))
    elif skin == "brawler4":
        t, d = a.tile(0.86, 0.42)  # a good even coat to write in
        d.ellipse((t.width * 0.14, t.height * 0.2, t.width * 0.86, t.height * 0.8), fill=(190, 174, 144, 245))
        t = t.filter(ImageFilter.GaussianBlur(a.m(0.035)))
        a.sides(-0.46, -0.34, t)
        a.sides(-0.46, -0.315, dusty(a, "wash me", 0.08, 0.42, 4))
        a.sides(-0.42, -0.415, dusty(a, "(please don't)", 0.045, 0.32, -2))
        a.put("top", -1.95, -0.38, stack([dusty(a, "ran when", 0.1, 0.6), dusty(a, "parked", 0.1, 0.5)], round(a.m(0.03))), 3)
        a.put("rear", 0, -0.24, a.word("1979?", 0.055, "#d8c8a4", **KID))
    elif skin == "hauler4":
        a.sides(-0.02, -0.46, a.word("SUNDOWNER", 0.085, "#f3dfb4", wide=0.8, slant=0.1, **BAR))
        a.put("rear", 0, -0.42, a.word("SUNDOWNER", 0.12, "#f3dfb4", wide=1.05, slant=0.1, **BAR))
    elif skin == "stomper4":
        a.sides(0.14, 0.12, stack([a.word("BEACH", 0.095, "#ee4a2a", wide=0.36), a.word("PATROL", 0.095, "#1460ac", wide=0.36)], round(a.m(0.025))))
        a.put("rear", 0, 0.06, a.word("NO RUNNING", 0.1, W, wide=0.72))
    elif skin == "glider4":
        w = "#eaf2ff"
        n = lambda s, h=0.03, wide=None: a.word(s, h, w, wide=wide, **MONO)
        a.put("top", 0.98, 0, stack([n("KRONODYNE KD-49", 0.042), n("FIG. 1: FASTER (THEORETICAL)", 0.026)], round(a.m(0.014))))
        a.put("top", 1.9, 0, n("THIS END FIRST", 0.036))
        a.put("top", 1.98, 0.84, n("FIG. 2: SPRING, ANGRY", 0.022, 0.3))
        a.put("top", 1.98, -0.84, n("FIG. 3: ASK DAVE", 0.022, 0.3))
        a.put("top", -0.98, 0.84, n("SPARE HOLE", 0.024, 0.3))
        a.put("top", -0.98, -0.84, n("DO NOT INHALE", 0.024, 0.3))
        a.sides(0.02, -0.40, n("NOT TO SCALE. NOT TO CODE.", 0.036, 0.72))
        a.sides(1.42, -0.50, n("4900 mm OF REGRET", 0.03, 0.5))
        a.sides(-1.42, -0.50, n("REV. 49 (FINAL) (REALLY)", 0.03, 0.52))
    elif skin == "sandstorm4":
        t, d = a.tile(0.27, 0.115)
        d.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=a.m(0.006), fill="#f6eed8", outline="#5a3a1c", width=round(a.m(0.004)))
        q = stack([a.word("EXHIBIT 49", 0.034, "#3a2410", wide=0.24), a.word("DO NOT LICK", 0.026, "#b03010", wide=0.22)], round(a.m(0.012)))
        t.alpha_composite(q, ((t.width - q.width) // 2, (t.height - q.height) // 2))
        a.sides(-0.62, -0.3, t)
    elif skin == "freighter4":
        a.sides(-0.05, -0.585, a.word("Spellbound", 0.12, "#ffd27a", wide=0.62, stroke="#2a0a4a", line=0.24, **LOB))
        a.put("rear", 0, -0.5, a.word("IF THIS VAN'S A-ROCKIN', IT'S THE SUSPENSION", 0.055, "#ffd27a", wide=1.3))
        a.put("rear", 0, 0.735, a.word("Spellbound", 0.12, "#ffd27a", wide=0.9, stroke="#2a0a4a", line=0.24, **LOB))
    elif skin == "inferno4":
        a.sides(0.44, -0.715, a.word("MOTHER GOOSE", 0.043, "#3a1c0c", wide=0.32))
        a.put("rear", 0, -0.33, a.word("HONK BACK", 0.1, "#2c3034", wide=0.6))
    elif skin == "monarch4":
        gold = "#a87a2c"
        a.sides(0.02, -0.195, a.word("Just Married", 0.1, gold, wide=0.72, stroke="#fffaf0", line=0.22, **LOB))
        a.put("rear", 0, -0.325, a.word("AT LAST", 0.06, gold, wide=0.3))
    elif skin == "apex4":
        red, blue = "#d8281c", "#1c58c8"
        a.put("top", 1.30, 0, a.word("1", 0.14, red, **KID))
        a.sides(0.75, -0.55, a.word("1", 0.12, red, **KID))
        a.sides(-2.17, -0.13, a.word("1", 0.15, red, **KID))
        a.put("top", -2.2, 0.0, a.word("VROOOM", 0.17, red, wide=0.9, **KID))
        a.sides(-0.22, -0.49, a.word("by SAM age 7", 0.055, blue, wide=0.42, **KID))
