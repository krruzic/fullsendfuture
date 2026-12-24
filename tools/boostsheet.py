# The boost pads' sheet: per placement a chase view approaching it (tools/boostshots.ts) and a side-on trace of the
# launch arcs for a light / stock / heavy car at every approach speed (tools/boostcheck.ts --json).
#   python3 tools/boostsheet.py [out.jpg]
import json, math, os, sys
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1] if len(sys.argv) > 1 else "runs/boostpads/sheet.jpg"
ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon", "hirise"]
W, H = 560, 315
COL = {"apex": (90, 200, 255), "interceptor": (255, 255, 255), "stomper": (255, 150, 60)}
try:
    F = ImageFont.truetype("/usr/share/fonts/TTF/DejaVuSans.ttf", 13)
    FB = ImageFont.truetype("/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", 15)
except Exception:
    F = FB = ImageFont.load_default()
cells = []
for a in ARENAS:
    f = f"runs/boostpads/check/{a}.json"
    if not os.path.exists(f):
        continue
    d = json.load(open(f))
    for k, P in enumerate(d["pieces"]):
        runs = [r for r in d["runs"] if r["piece"] == k]
        yaw = math.radians(P["yaw"]); fx, fz = math.sin(yaw), math.cos(yaw)
        span = max(40, min(150, max([r["dist"] for r in runs] + [20]) + P["d"] / 2 + 18))
        top = max(12, max([r["apex"] for r in runs] + [6]) + 3)
        sc = min((W - 20) / (span + 15), (H - 70) / (top + 4))
        im = Image.new("RGB", (W, H), (18, 20, 26)); dr = ImageDraw.Draw(im)
        X = lambda s: 10 + (s + 15) * sc
        Y = lambda y: H - 22 - (y + 3) * sc
        prof = d["profiles"][k]
        pts = [(X(i - 15), Y(max(v, -3))) for i, v in enumerate(prof) if i - 15 <= span]
        dr.polygon(pts + [(pts[-1][0], H), (pts[0][0], H)], fill=(58, 62, 72))
        for g in range(0, int(span) + 1, 10):
            dr.line([X(g), Y(0) + 3, X(g), Y(0) + 8], fill=(150, 150, 150)); dr.text((X(g) - 6, H - 16), str(g), font=F, fill=(150, 150, 150))
        for g in range(5, int(top) + 1, 5):
            dr.line([X(-15), Y(g), X(span), Y(g)], fill=(40, 44, 52)); dr.text((2, Y(g) - 7), str(g), font=F, fill=(120, 120, 120))
        for r in runs:
            pp = [(X((q[0] - P["p"][0]) * fx + (q[2] - P["p"][2]) * fz), Y(q[1] - P["p"][1] - 0.6)) for q in r["path"]]
            pp = [q for q in pp if q[0] <= W - 4]
            if len(pp) > 1: dr.line(pp, fill=COL[r["car"]], width=1)
        rng = lambda key: f'{min(r[key] for r in runs):.0f}-{max(r[key] for r in runs):.0f}'
        if P["kind"] == "ramp":
            t = f'{a} boost ramp ({P["p"][0]:.0f}, {P["p"][2]:.0f}) launch {P["launch"]:g} m/s: apex {rng("apex")} m, lands {rng("dist")} m on'
        else:
            t = f'{a} pad ({P["p"][0]:.0f}, {P["p"][2]:.0f}){" cap %g m/s" % P.get("cap", 0) if P.get("cap") else ""}: leaves at {rng("lip")} m/s'
        dr.text((8, 6), t, font=F, fill=(255, 230, 120))
        dr.text((8, 24), "light", font=F, fill=COL["apex"]); dr.text((50, 24), "stock", font=F, fill=COL["interceptor"]); dr.text((95, 24), "heavy", font=F, fill=COL["stomper"])
        dr.text((140, 24), "from 0 / 12 / 25 / 45 m/s, throttle held (m)", font=F, fill=(150, 150, 150))
        sh = f"runs/boostpads/shots/{a}-{k}-chase.jpg"
        ch = Image.open(sh).convert("RGB").resize((W, H), Image.LANCZOS) if os.path.exists(sh) else Image.new("RGB", (W, H), (0, 0, 0))
        cell = Image.new("RGB", (W * 2 + 4, H), (0, 0, 0)); cell.paste(ch, (0, 0)); cell.paste(im, (W + 4, 0))
        cells.append(cell)
cols = 2
rows = math.ceil(len(cells) / cols)
sheet = Image.new("RGB", (cols * (W * 2 + 4) + (cols - 1) * 10, rows * (H + 8) + 34), (0, 0, 0))
ImageDraw.Draw(sheet).text((10, 8), "FULL SEND FUTURE: boost pads and boost ramps, every placement (chase view approaching it; side-on launch arcs from the sim)", font=FB, fill=(255, 255, 255))
for i, c in enumerate(cells):
    sheet.paste(c, ((i % cols) * (W * 2 + 14), 34 + (i // cols) * (H + 8)))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
sheet.save(OUT, quality=88)
print(OUT, sheet.size, len(cells), "placements")
