# Draws tools/hiplan.ts: runs/hiplan/<tag>.png, the four decks (P1 P2 / P3 roof), north up.
#   python3 tools/hiplan.py <tag> [scale]
import json, math, sys
from PIL import Image, ImageDraw, ImageFont
tag = sys.argv[1]; S = int(sys.argv[2]) if len(sys.argv) > 2 else 7
d = json.load(open(f"runs/hiplan/{tag}.json"))
X, Z, C, nx, nz = d["X"], d["Z"], d["C"], d["nx"], d["nz"]
try: F = ImageFont.truetype("DejaVuSans-Bold.ttf", 13)
except OSError: F = ImageFont.load_default()
W, H = int(2 * X * S), int(2 * Z * S)
out = Image.new("RGB", (W * 2 + 10, H * 2 + 10), (255, 255, 255))
def col(h):
    if h < -20: return (0, 0, 0)
    if h < -0.7: return (22, 26, 44)
    if h < 0.06: return (112, 116, 122)
    if h < 0.3: return (140, 150, 120)
    if h < 0.75: return (190, 160, 90)
    return (235, 120, 60) if h < 3 else (235, 225, 210)
for k, dk in enumerate(d["decks"]):
    im = Image.new("RGB", (nx, nz)); px = im.load()
    for j in range(nz):
        for i in range(nx): px[i, nz - 1 - j] = col(dk["h"][j * nx + i])
    im = im.resize((W, H), Image.NEAREST); dr = ImageDraw.Draw(im, "RGBA")
    P = lambda x, z: ((x + X) * S, (Z - z) * S)
    for g in range(-60, 61, 10):
        a = 90 if g % 20 == 0 else 35
        dr.line([P(g, -Z), P(g, Z)], fill=(255, 255, 255, a)); dr.text((P(g, 0)[0] + 1, H - 15), str(g), fill=(255, 220, 0), font=F)
        if abs(g) <= 40: dr.line([P(-X, g), P(X, g)], fill=(255, 255, 255, a)); dr.text((2, P(0, g)[1]), str(g), fill=(255, 220, 0), font=F)
    on = lambda y: dk["y"] - 3 <= y < dk["y"] + 5 or (k == 3 and y >= dk["y"])
    for e in d["stuck"]:
        p = e["p"]
        if on(p["y"]):
            r = (0.8 + min(4, math.sqrt(e["dur"]))) * S; x, y = P(p["x"], p["z"])
            dr.ellipse([x - r, y - r, x + r, y + r], fill=(255, 0, 40, 70), outline=(255, 0, 40, 200))
    for w in d["weapons"]:
        if on(w["p"][1] - 1):
            x, y = P(w["p"][0], w["p"][2]); dr.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(255, 40, 40)); dr.text((x + 9, y - 8), w["kind"], fill=(255, 255, 255), font=F)
    for q in d["powerSpots"]:
        if on(q[1] - 1):
            x, y = P(q[0], q[2]); dr.rectangle([x - 6, y - 6, x + 6, y + 6], fill=(40, 170, 255)); dr.text((x + 9, y - 8), "power", fill=(255, 255, 255), font=F)
    for s in d["spawns"]:
        if on(s["p"][1] - 1):
            x, y = P(s["p"][0], s["p"][2]); a = math.radians(s["yaw"])
            dr.line([x, y, x + math.sin(a) * 6 * S, y - math.cos(a) * 6 * S], fill=(255, 255, 0), width=3); dr.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 255, 0))
    for b in d["boosts"]:
        if on(b["p"][1]):
            x, y = P(b["p"][0], b["p"][2]); a = math.radians(b["yaw"])
            dr.line([x, y, x + math.sin(a) * 9 * S, y - math.cos(a) * 9 * S], fill=(255, 0, 255) if b["ramp"] else (0, 255, 90), width=5)
    dr.text((8, 6), ["P1", "P2", "P3", "ROOF"][k], fill=(255, 255, 0), font=F)
    out.paste(im, ((k % 2) * (W + 10), (k // 2) * (H + 10)))
out.save(f"runs/hiplan/{tag}.png")
