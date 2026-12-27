"""The words and marks on the second special skins (docs/cars.md "Special liveries"; run by tools/specials.py): the art under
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


def dress(skin, a):
    lob, bar = dict(name="Lobster.ttf"), dict(name="BarlowSemiCondensed-ExtraBoldItalic.ttf")
    if skin == "cabbie2":
        teal = "#0c8c8c"
        a.sides(0.2, -0.155, a.word("FIRST GEAR", 0.19, teal, wide=1.15, slant=0.1))
        a.sides(-0.66, -0.16, lplate(a, 0.27))
        a.sides(0.2, -0.43, a.word("DRIVING SCHOOL", 0.09, W, wide=0.8))
        a.put("top", 1.5, 0, lplate(a, 0.62))
        a.put("top", 0.12, 0, a.word("DUAL CONTROLS", 0.15, W, wide=1.1))
        a.put("top", -1.12, 0, a.word("TOO CLOSE!", 0.3, W, wide=1.2))
        t, g = a.tile(0.98, 0.2)
        g.rounded_rectangle((0, 0, t.width - 1, t.height - 1), radius=a.m(0.03), fill="#f4f4ee")
        a.put("rear", 0, -0.13, t)
        a.put("rear", 0, -0.13, a.word("TOO CLOSE!", 0.18, "#d81018", wide=0.86, stroke=W, line=0.34))
        a.put("rear", 0, -0.29, a.word("FIRST GEAR DRIVING SCHOOL", 0.055, teal, wide=0.8))
        a.put("front", 0, -0.08, a.word("LEARNER", 0.08, "#d81018"))
    elif skin == "stomper2":
        a.sides(0.05, 0.06, a.word("SCHOOL BUS", 0.13, K, wide=0.72))
        a.sides(0.14, -0.09, a.word("DISTRICT 49", 0.085, K, wide=0.5))
        a.sides(-0.24, -0.1, stopsign(a, 0.17))
        a.put("rear", 0, 0.0, a.word("STOPS FOR NOBODY", 0.14, K, wide=0.98))
        a.put("top", -1.5, 0, a.word("49", 0.5, K))
    elif skin == "pip2":
        a.put("rear", 0, -0.08, pixels(a, "INSERT COIN", 0.075, YELL, NAVY))
        a.put("rear", 0, -0.27, pixels(a, "PIXEL PALACE", 0.062, CYAN))
        a.sides(-0.12, -0.45, pixels(a, "HIGH SCORE 2049", 0.062, YELL, NAVY))
    elif skin == "glider2":
        a.sides(-1.42, -0.37, a.word("KRONODYNE", 0.06, "#6c6c78", wide=0.6))
        a.sides(1.42, -0.37, a.word("KRONODYNE", 0.06, "#6c6c78", wide=0.6))
    elif skin == "vortex2":
        a.sides(0.27, -0.36, a.word("SIDEWAYS", 0.2, W, wide=0.62, slant=0.2, stroke=K, line=0.2, **bar))
        a.put("top", -2.02, 0, a.word("SIDEWAYS", 0.33, W, wide=1.75, slant=0.2, stroke=K, line=0.16, **bar))
        a.put("rear", 0, -0.42, a.word("SEND IT", 0.1, "#f03c94", slant=0.16, wide=0.36))
        a.put("top", 1.12, 0, a.word("OOPS", 0.3, "#f03c94", slant=0.16, stroke=K, line=0.14))
        a.sides(1.5, -0.14, a.board("HYPERGRIP", 0.3, 0.07, K, "#a6e22e", k=0.62))
        a.sides(-2.02, -0.24, a.board("GLIDEWAX", 0.24, 0.065, "#ff5cac", W, k=0.62))
        a.put("front", 0.0, -0.33, a.board("PITSTOP 49", 0.34, 0.075, "#ffc814", K, k=0.62))
    elif skin == "brawler2":
        a.sides(-0.02, -0.31, burst(a, 1.25, 0.72, "POW!", "#f8cc10", "#e02420", 13, 4, 0.46))
        a.put("top", -1.96, 0, burst(a, 1.5, 0.84, "KABLAM!", "#ffffff", "#e02420", 15, 9, 0.42))
        a.sides(-2.2, -0.42, a.word("BONK!", 0.13, "#f8cc10", slant=0.12, stroke=K, line=0.2, wide=0.36))
        a.put("rear", 0, -0.42, a.word("THE END?", 0.14, "#e02420", slant=0.12, stroke=K, line=0.14))
        a.sides(1.98, -0.32, a.word("VROOM", 0.09, "#f8cc10", slant=0.12, stroke=K, line=0.2, wide=0.3))
    elif skin == "interceptor2":
        a.sides(-0.02, -0.27, ghost(a, "POLICE", 0.25, "#5c7468", 0.75, 1.06))
        a.sides(0.78, -0.27, a.word("EX-", 0.21, "#c8281c", slant=-0.08))
        t, g = a.tile(0.3, 0.3)
        g.ellipse((0, 0, t.width - 1, t.height - 1), fill="#ff6a10")
        n = stack([a.word("LOT", 0.07, W), a.word("49", 0.12, W)], round(a.m(0.012)))
        t.alpha_composite(n, ((t.width - n.width) // 2, (t.height - n.height) // 2))
        a.put("top", 1.72, 0.52, t)
        a.put("rear", 0.0, -0.21, a.board("MY OTHER CAR IS A TAXI", 0.62, 0.1, "#ffd21a", K, k=0.6))
        a.put("top", -1.66, 0, a.word("SOLD AS SEEN", 0.17, "#c8281c", wide=1.2))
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
        a.put("front", 0, -0.02, a.word("Brain Freeze", 0.12, "#ffffff", wide=0.8, stroke=pink, line=0.3, **lob))
    elif skin == "inferno2":
        gold, green = "#f0c860", "#14341e"
        a.sides(0.3, -0.42, plate(a, "MIDNIGHT EXPRESS", 0.86, 0.13, "#a81410", gold, "#d0a040"))
        a.sides(-0.62, -0.42, plate(a, "1049", 0.3, 0.16, green, gold, "#d0a040"))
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
        a.sides(-0.35, -0.55, a.word("KOI", 0.17, "#16161c", slant=0.1))
