"""The words and marks on the second and third special skins (docs/cars.md "Special liveries"; run by tools/specials.py): the art under
them is painted, the lettering is ours."""
import math
import random

import numpy as np
from PIL import Image, ImageDraw

W = "#f6f6f2"
K = "#101012"


GLYPH = {
    "A": "01110100011000111111100011000110001", "C": "01111100001000010000100001000001111", "E": "11111100001000011110100001000011111",
    "G": "01111100001000010011100011000101111", "H": "10001100011000111111100011000110001", "I": "11111001000010000100001000010011111",
    "L": "10000100001000010000100001000011111", "N": "10001110011010110011100011000110001", "O": "01110100011000110001100011000101110",
    "P": "11110100011000111110100001000010000", "R": "11110100011000111110101001001010001", "S": "01111100001000001110000010000111110",
    "T": "11111001000010000100001000010000100", "X": "10001100010101000100010101000110001", " ": "0" * 35,
    "0": "01110100011001110101110011000101110", "2": "01110100010000100110010001000011111", "4": "10010100101001011111000100001000010", "9": "01110100011000101111000010000101110",
}
CYAN, YELL, NAVY = "#18d0ff", "#ffd818", "#17103e"
WHITE = "#ffffff"


# ── words and marks ──


def pixels(a, s, h, c, shadow=None):
    """A word in our 5 x 7 pixel letters, h metres tall."""
    n = len(s)
    k = max(1, round(a.m(h) / 7))
    t = Image.new("RGBA", ((n * 6 + 1) * k, 8 * k))
    d = ImageDraw.Draw(t)
    for off, col in ((1, shadow), (0, c)):
        if not col:
            continue
        for i, ch in enumerate(s):
            for q, bit in enumerate(GLYPH[ch]):
                if bit == "1":
                    x, y = (i * 6 + q % 5) * k + off * k // 2, (q // 5) * k + off * k // 2
                    d.rectangle((x, y, x + k - 1, y + k - 1), fill=col)
    return t


def stack(tiles, gap=0):
    w, h = max(t.width for t in tiles), sum(t.height for t in tiles) + gap * (len(tiles) - 1)
    out, y = Image.new("RGBA", (w, h)), 0
    for t in tiles:
        out.alpha_composite(t, ((w - t.width) // 2, y))
        y += t.height + gap
    return out


def lplate(a, d):
    t, g = a.tile(d, d)
    s = t.width
    g.rounded_rectangle((0, 0, s - 1, s - 1), radius=s * 0.08, fill="white", outline=K, width=max(2, round(s * 0.025)))
    g.polygon([(x * s, y * s) for x, y in ((0.27, 0.14), (0.45, 0.14), (0.45, 0.7), (0.78, 0.7), (0.78, 0.87), (0.27, 0.87))], fill="#d81018")
    return t


def warn(a, d, rows):
    """A yellow warning diamond."""
    t, g = a.tile(d, d)
    s = t.width
    q = lambda r: [(s / 2, s * (0.5 - r)), (s * (0.5 + r), s / 2), (s / 2, s * (0.5 + r)), (s * (0.5 - r), s / 2)]
    g.polygon(q(0.5), fill=K), g.polygon(q(0.465), fill="#ffc814"), g.polygon(q(0.43), fill=K), g.polygon(q(0.41), fill="#ffc814")
    w = stack([a.word(r, d * 0.16, K, wide=d * 0.56) for r in rows], round(s * 0.03))
    t.alpha_composite(w, ((s - w.width) // 2, (s - w.height) // 2))
    return t


def burst(a, w, h, s, fill, ink, n=13, seed=4, k=0.4):
    """A comic burst with a word in it."""
    t, g = a.tile(w, h)
    r = random.Random(seed)
    W2, H2 = t.width / 2, t.height / 2

    def ring(f, off=0.0):
        pts = []
        q = random.Random(seed)
        for i in range(n * 2):
            e = (q.uniform(0.9, 1.0) if i % 2 == 0 else q.uniform(0.62, 0.7)) * f
            an = i * math.pi / n
            pts.append((W2 + W2 * e * math.sin(an) + off, H2 - H2 * e * math.cos(an) + off))
        return pts

    g.polygon(ring(1.0), fill="#101012"), g.polygon(ring(0.9), fill="white"), g.polygon(ring(0.82), fill=fill)
    n1 = a.word(s, h * k, ink, wide=w * 0.62, slant=0.12, stroke="#101012", line=0.2).rotate(6, Image.Resampling.BICUBIC, expand=True)
    t.alpha_composite(n1, ((t.width - n1.width) // 2, (t.height - n1.height) // 2))
    return t


def stopsign(a, d):
    t, g = a.tile(d, d)
    s = t.width
    q = lambda r: [(s / 2 + s * r * math.sin(math.pi / 8 + i * math.pi / 4), s / 2 + s * r * math.cos(math.pi / 8 + i * math.pi / 4)) for i in range(8)]
    g.polygon(q(0.5), fill="white"), g.polygon(q(0.455), fill="#d01018")
    w = a.word("STOP", d * 0.3, "white", wide=d * 0.74)
    t.alpha_composite(w, ((s - w.width) // 2, (s - w.height) // 2))
    return t


def plate(a, s, w, h, bg, ink, edge):
    """A cast name plate."""
    t, g = a.tile(w, h)
    e = max(2, round(a.m(h * 0.07)))
    g.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=a.m(h * 0.18), fill=edge)
    g.rounded_rectangle((e, e, t.width - 1 - e, t.height - 1 - e), radius=a.m(h * 0.14), fill=bg)
    n = a.word(s, h * 0.6, ink, wide=w * 0.88)
    t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
    return t


def ghost(a, s, h, c, alpha, wide=None):
    """Where a word used to be: its shape, thin and patchy."""
    t = a.word(s, h, c, wide=wide, slant=0.12)
    r = np.random.default_rng(7)
    n = Image.fromarray((r.random((9, 34)) * 255).astype(np.uint8)).resize(t.size, Image.Resampling.BICUBIC)
    k = np.clip((np.asarray(n, np.float32) / 255 - 0.28) * 4, 0.25, 1) * alpha
    t.putalpha(Image.fromarray((np.asarray(t.getchannel("A"), np.float32) * k).astype(np.uint8)))
    return t


def crest(a, d):
    """HOLDFAST's crest: a shield with a portcullis and a key."""
    t, g = a.tile(d, d * 1.14)
    s = t.width
    P = lambda *p: [(x * s, y * s) for x, y in p]
    out = ((0.5, 0.0), (0.96, 0.10), (0.93, 0.66), (0.5, 1.12), (0.07, 0.66), (0.04, 0.10))
    k = lambda f: [(0.5 + (x - 0.5) * f, 0.52 + (y - 0.52) * f) for x, y in out]
    g.polygon(P(*k(1.0)), fill="#d8b048"), g.polygon(P(*k(0.92)), fill="#12402a"), g.polygon(P(*k(0.83)), fill="#d8b048"), g.polygon(P(*k(0.80)), fill="#12402a")
    w = round(0.034 * s)
    for x in (0.26, 0.38, 0.62, 0.74):
        g.line(P((x, 0.24), (x, 0.60)), fill="#e8ecea", width=w)
    for y in (0.28, 0.42, 0.56):
        g.line(P((0.20, y), (0.80, y)), fill="#e8ecea", width=w)
    g.ellipse([c * s for c in (0.36, 0.26, 0.64, 0.54)], fill="#12402a"), g.ellipse([c * s for c in (0.39, 0.29, 0.61, 0.51)], fill="#d8b048"), g.ellipse([c * s for c in (0.45, 0.35, 0.55, 0.45)], fill="#12402a")
    g.rectangle([c * s for c in (0.465, 0.49, 0.535, 0.90)], fill="#d8b048")
    g.rectangle([c * s for c in (0.535, 0.74, 0.63, 0.79)], fill="#d8b048"), g.rectangle([c * s for c in (0.535, 0.83, 0.60, 0.88)], fill="#d8b048")
    return t


def dress(skin, a):
    lob, bar = dict(name="Lobster.ttf"), dict(name="BarlowSemiCondensed-ExtraBoldItalic.ttf")
    if skin == "cabbie2":
        teal = "#0c8c8c"
        a.sides(0.13, -0.155, a.word("FIRST GEAR", 0.17, teal, wide=0.98, slant=0.1))
        a.sides(-0.66, -0.16, lplate(a, 0.27))
        a.sides(0.2, -0.475, a.word("DRIVING SCHOOL", 0.08, W, wide=0.74))
        a.put("top", 1.94, 0, lplate(a, 0.4))
        a.put("top", 0.12, 0, a.word("DUAL CONTROLS", 0.15, W, wide=1.1))
        a.put("top", -1.12, 0, a.word("TOO CLOSE!", 0.3, W, wide=1.2))
        t, g = a.tile(0.98, 0.2)
        g.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=a.m(0.03), fill="#f4f4ee")
        a.put("rear", 0, -0.13, t)
        a.put("rear", 0, -0.13, a.word("TOO CLOSE!", 0.18, "#d81018", wide=0.86, stroke=W, line=0.34))
    elif skin == "stomper2":
        a.sides(0.05, 0.035, a.word("SCHOOL BUS", 0.12, K, wide=0.68))
        a.sides(0.14, -0.1, a.word("DISTRICT 49", 0.085, K, wide=0.5))
        a.sides(-0.24, -0.1, stopsign(a, 0.17))
        a.put("rear", 0, 0.0, a.word("STOPS FOR NOBODY", 0.13, K, wide=0.88))
        a.put("top", -1.5, 0, a.word("49", 0.5, K))
    elif skin == "pip2":
        a.put("rear", 0, -0.08, pixels(a, "INSERT COIN", 0.062, YELL, NAVY))
        a.put("rear", 0, -0.27, pixels(a, "PIXEL PALACE", 0.062, CYAN))
        a.sides(0.07, -0.45, pixels(a, "HIGH SCORE 2049", 0.062, YELL, NAVY))
    elif skin == "glider2":
        a.sides(-1.32, -0.25, a.word("KRONODYNE", 0.07, "#9c9cac", wide=0.6))
        a.sides(1.45, -0.25, a.word("KRONODYNE", 0.07, "#9c9cac", wide=0.6))
    elif skin == "vortex2":
        a.sides(-0.05, -0.42, a.word("SIDEWAYS", 0.16, W, wide=0.56, slant=0.2, stroke=K, line=0.2, **bar))
        a.put("rear", 0, -0.452, a.word("SEND IT", 0.075, "#f03c94", slant=0.16, wide=0.36))
        a.put("top", 1.9, 0, a.word("OOPS", 0.2, "#f03c94", slant=0.16, stroke=K, line=0.14))
        a.sides(0.55, -0.45, a.board("HYPERGRIP", 0.28, 0.07, K, "#a6e22e", k=0.62))
        a.sides(-2.02, -0.32, a.board("GLIDEWAX", 0.24, 0.065, "#ff5cac", W, k=0.62))
        a.put("front", 0.0, -0.33, a.board("PITSTOP 49", 0.34, 0.075, "#ffc814", K, k=0.62))
    elif skin == "brawler2":
        a.sides(-0.29, -0.345, burst(a, 0.98, 0.50, "POW!", "#f8cc10", "#e02420", 13, 4, 0.46))
        a.put("top", -1.96, 0, burst(a, 1.3, 0.64, "KABLAM!", "#ffffff", "#e02420", 15, 9, 0.42))
        a.sides(-2.2, -0.42, a.word("BONK!", 0.13, "#f8cc10", slant=0.12, stroke=K, line=0.2, wide=0.36))
        a.put("rear", 0, -0.42, a.word("THE END?", 0.14, "#e02420", slant=0.12, stroke=K, line=0.14))
        a.sides(2.1, -0.265, a.word("VROOM", 0.075, "#f8cc10", slant=0.12, stroke=K, line=0.2, wide=0.24))
    elif skin == "interceptor2":
        for v, s in (("left", -1), ("right", 1)):  # (it has to read EX- POLICE on both sides)
            a.put(v, s * 0.17, -0.27, ghost(a, "POLICE", 0.2, "#5c7468", 0.75, 0.72))
            a.put(v, s * -0.37, -0.27, a.word("EX-", 0.19, "#c8281c", slant=-0.08))
        t, g = a.tile(0.3, 0.3)
        g.ellipse((0, 0, t.width - 1, t.height - 1), fill="#ff6a10")
        n = stack([a.word("LOT", 0.07, W), a.word("49", 0.12, W)], round(a.m(0.012)))
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        a.put("top", 1.72, 0.52, t)
        a.put("rear", 0.0, -0.21, a.board("MY OTHER CAR IS A TAXI", 0.62, 0.1, "#ffd21a", K, k=0.6))
        a.put("top", -1.55, 0, a.board("SOLD AS SEEN", 1.1, 0.2, "#f4f4ee", "#c8281c", k=0.7))
    elif skin == "hauler2":
        a.sides(-2.14, -0.3, a.word("67", 0.3, WHITE, wide=0.38, **bar))
        a.put("rear", 0, -0.31, a.word("CANADA", 0.27, WHITE, wide=1.36, **bar))
        a.put("top", -2.11, 0, a.word("TRUE NORTH", 0.2, WHITE, wide=1.36, **bar))
    elif skin == "sandstorm2":
        y, g = "#ffd21a", "#1c4a1c"
        a.sides(0.02, -0.42, a.board("DO NOT FEED", 0.62, 0.17, y, g, edge=g, k=0.62))
        a.put("top", 1.32, 0, a.board("49", 0.3, 0.26, y, g, edge=g))
    elif skin == "freighter2":
        pink = "#e8206c"
        a.sides(-0.6, 0.3, stack([a.word("Brain Freeze", 0.2, pink, wide=1.32, stroke="#fff6e4", line=0.24, **lob), a.word("SOFT SERVE  ·  HARD HITS", 0.075, "#8a4a1c", wide=1.2)], round(a.m(0.03))))
        a.put("rear", 0, 0.73, a.word("STOP ME AND BUY ONE", 0.13, "#ffffff", wide=1.5, stroke=pink, line=0.3))
        a.nose(a.word("Brain Freeze", 0.1, "#ffffff", wide=0.8, stroke=pink, line=0.3, **lob))
    elif skin == "inferno2":
        gold, green = "#f0c860", "#14341e"
        a.sides(0.3, -0.42, plate(a, "MIDNIGHT EXPRESS", 0.86, 0.13, "#a81410", gold, "#d0a040"))
        a.sides(-0.665, -0.42, plate(a, "1049", 0.25, 0.14, green, gold, "#d0a040"))
        a.put("rear", 0, -0.33, plate(a, "1049", 0.44, 0.17, "#a81410", gold, "#d0a040"))
        a.put("top", -1.95, 0, a.word("1049", 0.24, gold))
    elif skin == "monarch2":
        a.sides(-2.13, 0.15, a.word("Wanderer", 0.15, "#5a2c10", wide=0.6, **lob))
        t = a.board("", 0.46, 0.17, "#f6f2e4", K)
        n = stack([a.word("ARE WE", 0.055, "#b03010"), a.word("THERE YET?", 0.055, "#b03010")], round(a.m(0.015)))
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        a.put("rear", 0.44, -0.33, t)
        a.sides(-0.05, -0.42, a.word("Wanderer", 0.14, "#f6e4b4", stroke="#3c1c08", line=0.16, **lob))
    elif skin == "apex2":
        a.sides(0.03, -0.555, a.word("KOI", 0.15, "#16161c", wide=0.32, slant=0.1, stroke=W, line=0.24))
    elif skin == "vortex3":
        pass  # (its name is on the wing: tools/blender/skin_props.py wing_words)
    elif skin == "brawler3":
        gold = "#ffd05a"
        a.sides(-0.25, -0.335, a.word("EL KABOOM", 0.17, gold, wide=0.84, slant=0.12, stroke="#1a0c1c", line=0.18))
        a.put("rear", 0, -0.42, a.word("EL KABOOM", 0.12, gold, wide=0.9, slant=0.12, stroke="#1a0c1c", line=0.2))
    elif skin == "pip3":
        a.put("rear", 0, -0.085, a.word("Toast", 0.15, "#c81c1c", wide=0.6, **lob))
        a.put("rear", 0, -0.215, a.word("EXTRA CRISPY", 0.05, "#2c3a36", wide=0.5))
    elif skin == "interceptor3":
        ink = "#3a2010"
        a.sides(-0.09, -0.315, stack([a.word("JUST A", 0.075, ink, wide=0.4), a.word("HEDGE", 0.10, ink, wide=0.42)], round(a.m(0.012))))
        a.put("rear", 0, -0.268, stack([a.word("NOTHING TO", 0.048, ink, wide=0.34), a.word("SEE HERE", 0.058, ink, wide=0.34)], round(a.m(0.012))))
    elif skin == "hauler3":
        blue = "#46667e"
        t = stack([a.word("DRY CREEK", 0.115, blue, wide=0.6), a.word("RANCH", 0.075, "#7a2030", wide=0.34)], round(a.m(0.02)))
        r = np.random.default_rng(4)
        n = np.asarray(Image.fromarray((r.random((16, 40)) * 255).astype(np.uint8)).resize(t.size, Image.Resampling.BICUBIC), np.float32) / 255
        t.putalpha(Image.fromarray((np.asarray(t.getchannel("A"), np.float32) * np.clip(0.55 + n * 0.6, 0, 0.92)).astype(np.uint8)))
        a.sides(-0.13, -0.33, t.resize((round(t.width * 0.85), round(t.height * 0.85)), Image.Resampling.LANCZOS))
        a.put("rear", 0, -0.42, a.word("DRY CREEK", 0.10, blue, wide=0.62))
    elif skin == "stomper3":
        a.sides(0.05, 0.03, stack([a.word("Nan\'s", 0.13, "#b8465a", wide=0.42, **lob), a.word("GOOD SOFA", 0.055, "#6a4a38", wide=0.42)], round(a.m(0.015))))
        a.put("rear", 0, 0.028, a.word("Shoes off, please", 0.085, "#b8465a", wide=0.76, **lob))
    elif skin == "glider3":
        pass
    elif skin == "sandstorm3":
        pass
    elif skin == "freighter3":
        grn, gold = "#12402a", "#e0b84a"
        a.sides(-0.58, 0.145, stack([a.word("HOLDFAST", 0.145, grn, wide=1.05), a.word("SECURE DELIVERY", 0.055, grn, wide=0.9)], round(a.m(0.028))))
        a.sides(0.52, 0.40, crest(a, 0.32))
        a.sides(-0.45, -0.09, a.word("NO CASH KEPT ON THIS VEHICLE OVERNIGHT", 0.055, "#eef0ea", wide=1.25))
        a.sides(0.865, 0.30, a.word("H17", 0.09, grn, wide=0.17))
        a.nose(a.word("HOLDFAST", 0.11, grn, wide=0.8))
        a.put("rear", -0.62, 0.36, a.word("H17", 0.10, grn, wide=0.22))
        a.put("rear", 0.62, 0.36, crest(a, 0.21))
        a.put("rear", 0, -0.57, a.word("STAY BACK  ·  POLICE FOLLOW THIS VEHICLE", 0.058, "#eef0ea", wide=1.35))
        a.put("top", -1.12, 0, a.word("H17", 0.62, grn, wide=0.95))
    elif skin == "inferno3":
        gold = "#f0c860"
        a.sides(0.42, -0.47, plate(a, "ONE-MAN BAND", 0.72, 0.15, "#f4ead2", "#7a1424", "#d8a634"))
        a.put("rear", 0, -0.33, plate(a, "LOUDER!", 0.46, 0.15, "#f4ead2", "#7a1424", "#d8a634"))
    elif skin == "monarch3":
        red = "#e02034"
        a.sides(-0.46, -0.44, a.word("Count Vroomula", 0.105, "#d8dce4", wide=0.74, stroke="#0c0a0e", line=0.12, **lob))
        t = a.board("", 0.46, 0.17, "#0c0a0e", K, edge="#c8ccd4")
        n = stack([a.word("I VANT", 0.055, "#d8dce4"), a.word("TO DRIVE", 0.055, "#ff5a68")], round(a.m(0.015)))
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        a.put("rear", 0.44, -0.33, t)
    elif skin == "apex3":
        for z, x in ((0.08, 0.49), (0.08, -0.49), (1.24, 0)):
            a.put("top", z, x, a.word("No.1", 0.075, WHITE, wide=0.15))
        a.sides(-0.08, -0.57, stack([a.word("SLIPSTREAM", 0.036, "#ffd21c", wide=0.22), a.word("No.1", 0.075, WHITE, wide=0.2)], round(a.m(0.012))))
        a.put("top", -2.2, 0, a.word("SLIPSTREAM", 0.16, "#6a4420", wide=1.0, slant=0.12, **bar))
    elif skin == "cabbie3":
        a.sides(0.03, -0.25, a.word("Boogie Cab", 0.15, "#ffe9a8", wide=0.82, stroke="#3a0c60", line=0.26, **lob))
        a.put("rear", 0, -0.18, a.word("HONK IF YOU'RE FUNKY", 0.085, "#ffd24a", wide=0.82))
