# Draws the plans of tools/boostplan.ts: runs/boostpads/plan/<arena>.png (north = +z up, east = +x right, 20 m grid).
import json, sys, glob, math
from PIL import Image, ImageDraw
S = 5
for f in (sys.argv[1:] or sorted(glob.glob("runs/boostpads/plan/*.json"))):
    d = json.load(open(f)); n = d["n"]; half = d["half"]
    hs = [v for v in d["h"] if v > -90]
    lo = min(hs); hi = max(min(max(hs), 30), lo + 1)
    im = Image.new("RGB", (n, n))
    px = im.load()
    for iz in range(n):
        for ix in range(n):
            v = d["h"][iz * n + ix]; s = d["s"][iz * n + ix]
            if v < -90: c = (0, 0, 0)
            else:
                t = max(0, min(1, (v - lo) / (hi - lo)))
                g = int(40 + 200 * t)
                c = (g, g, g)
                if s == 2: c = (g // 2, g // 2 + 60, 255)
                if s in (3, 5): c = (40, 255, 80)
                if v < -0.5: c = (30, 30, 90 + int(60 * t))
            px[ix, n - 1 - iz] = c
    im = im.resize((n * S, n * S), Image.NEAREST)
    dr = ImageDraw.Draw(im)
    P = lambda x, z: ((x + half) * S, (half - z) * S)
    for g in range(-(half // 20) * 20, half + 1, 20):
        dr.line([P(g, -half), P(g, half)], fill=(90, 60, 60) if g else (200, 80, 80))
        dr.line([P(-half, g), P(half, g)], fill=(90, 60, 60) if g else (200, 80, 80))
        dr.text((P(g, half)[0] + 2, 2), str(g), fill=(255, 200, 0))
        dr.text((2, P(-half, g)[1] + 2), str(g), fill=(255, 200, 0))
    for w in d["weapons"]:
        x, y, z = w["p"]; X, Y = P(x, z)
        dr.ellipse([X - 6, Y - 6, X + 6, Y + 6], outline=(255, 80, 80), width=2)
        dr.text((X + 8, Y - 6), f'{w["kind"]} y{y:.0f}', fill=(255, 120, 120))
    for i, (x, y, z) in enumerate(d["powerSpots"]):
        X, Y = P(x, z)
        dr.rectangle([X - 6, Y - 6, X + 6, Y + 6], outline=(80, 200, 255), width=2)
        dr.text((X + 8, Y - 6), f'pw{i} y{y:.0f}', fill=(120, 220, 255))
    for sp in d["spawns"]:
        x, y, z = sp["p"]; X, Y = P(x, z); a = math.radians(sp["yaw"])
        dr.line([X, Y, X + math.sin(a) * 25, Y - math.cos(a) * 25], fill=(255, 255, 0), width=2)
        dr.ellipse([X - 4, Y - 4, X + 4, Y + 4], fill=(255, 255, 0))
    for b in d["boosts"]:
        x, y, z = b["p"]; X, Y = P(x, z); a = math.radians(b["yaw"])
        dr.line([X, Y, X + math.sin(a) * 40, Y - math.cos(a) * 40], fill=(255, 0, 255) if b["ramp"] else (0, 255, 0), width=3)
    im.save(f.replace(".json", ".png"))
    print(f.replace(".json", ".png"), im.size, "heights", lo, hi)
