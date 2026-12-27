#!/usr/bin/env python3
"""Top-down clips of tools/cpufight.ts --dump files: python3 tools/cpufight.py out.mp4 a.json [b.json] [--labels=BEFORE,AFTER] [--sheet]
Follows the middle of the living cars, 100 m across. Cars with a nose, their last 2 s as a trail, white ring = trigger held,
rounds as dots, mines as crosses, sonic as a circle, health bar. Two files play side by side."""
import json, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

args = [a for a in sys.argv[1:] if not a.startswith("--")]
opts = dict(a[2:].split("=", 1) if "=" in a else (a[2:], "1") for a in sys.argv[1:] if a.startswith("--"))
out, files = args[0], args[1:]
labels = opts.get("labels", "BEFORE,AFTER").split(",")
S, SPAN = 640, float(opts.get("span", 100))
COL = [(255, 90, 70), (80, 170, 255), (255, 210, 60), (120, 230, 120)]
FONT = ImageFont.load_default(size=20)
SMALL = ImageFont.load_default(size=13)
K = S / SPAN


def floor(d):
    n = d["nodes"]
    lo, hi = min(p[1] for p in n), max(p[1] for p in n)
    half = d["size"] / 2 + 60
    im = Image.new("RGB", (int(half * 2 * K),) * 2, (16, 17, 22))
    g = ImageDraw.Draw(im)
    for x, y, z in sorted(n, key=lambda p: p[1]):
        v = int(48 + 80 * (y - lo) / max(1, hi - lo))
        g.rectangle([(x - 1.5 + half) * K, (z - 1.5 + half) * K, (x + 1.5 + half) * K, (z + 1.5 + half) * K], fill=(v, v, v + 8))
    return im, half


def draw(d, bg, half, i, cam, label):
    f = d["frames"][i]
    ox, oz = cam[0] - SPAN / 2, cam[1] - SPAN / 2
    P = lambda x, z: ((x - ox) * K, (z - oz) * K)
    a, b = int((ox + half) * K), int((oz + half) * K)
    im = bg.crop((a, b, a + S, b + S))
    g = ImageDraw.Draw(im)
    for c in range(len(f["cars"])):
        for j in range(max(1, i - 60), i + 1):
            p, q = d["frames"][j - 1]["cars"][c], d["frames"][j]["cars"][c]
            if p[4] and q[4] and abs(p[0] - q[0]) + abs(p[1] - q[1]) < 6:
                k = (j - i + 60) / 60
                g.line([P(p[0], p[1]), P(q[0], q[1])], fill=tuple(int(40 + (v - 40) * k * 0.7) for v in COL[c]), width=3)
    for x, z, o, kind in f["shots"]:
        px, pz = P(x, z)
        col = COL[o] if o >= 0 else (255, 255, 255)
        if kind == 0: g.ellipse([px - 4, pz - 4, px + 4, pz + 4], fill=col, outline=(255, 255, 255))
        elif kind == 1: g.line([px - 5, pz - 5, px + 5, pz + 5], fill=col, width=3), g.line([px - 5, pz + 5, px + 5, pz - 5], fill=col, width=3)
        else: g.ellipse([px - 20 * K, pz - 20 * K, px + 20 * K, pz + 20 * K], outline=(200, 240, 255), width=2)
    for c, (x, z, fx, fz, alive, hp, fire, _) in enumerate(f["cars"]):
        if not alive: continue
        q = lambda u, v: P(x + fx * u - fz * v, z + fz * u + fx * v)
        g.polygon([q(2.4, 0), q(1.4, 1), q(-2.2, 1), q(-2.2, -1), q(1.4, -1)], fill=COL[c], outline=(0, 0, 0))
        px, pz = P(x, z)
        if fire: g.ellipse([px - 22, pz - 22, px + 22, pz + 22], outline=(255, 255, 255), width=2)
        g.rectangle([px - 16, pz - 28, px - 16 + 32 * max(0, min(1, hp)), pz - 25], fill=(90, 230, 90))
        name = "PLAYER " if c < d["first"] else ""
        g.text((px - 18, pz + 18), name + f["ev"][c], fill=(230, 230, 230), font=SMALL)
    g.text((10, 8), label, fill=(255, 255, 255), font=FONT)
    return im


D = [json.load(open(f)) for f in files]
B = [floor(d) for d in D]
n = min(len(d["frames"]) for d in D)
cams = [None] * len(D)
ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{S * len(D)}x{S}", "-r", "30", "-i", "-",
                       "-pix_fmt", "yuv420p", "-crf", "24", "-movflags", "+faststart", out], stdin=subprocess.PIPE)
stills = []
for i in range(n):
    im = Image.new("RGB", (S * len(D), S))
    for k, d in enumerate(D):
        live = [c for c in d["frames"][i]["cars"] if c[4]] or d["frames"][i]["cars"]
        # the closest pair is the fight to watch
        best = min(((abs(a[0] - b[0]) + abs(a[1] - b[1]), a, b) for p, a in enumerate(live) for b in live[p + 1:]), default=(0, live[0], live[0]), key=lambda t: t[0])
        want = ((best[1][0] + best[2][0]) / 2, (best[1][1] + best[2][1]) / 2)
        cams[k] = want if cams[k] is None else tuple(c + (w - c) * 0.06 for c, w in zip(cams[k], want))
        im.paste(draw(d, *B[k], i, cams[k], labels[k] if k < len(labels) else ""), (S * k, 0))
    ff.stdin.write(im.tobytes())
    if i % max(1, n // 12) == 0 and len(stills) < 12: stills.append(im.resize((im.width // 2, im.height // 2)))
ff.stdin.close()
ff.wait()
if "sheet" in opts:
    w, h = stills[0].size
    cols = 3 if len(D) > 1 else 4
    sh = Image.new("RGB", (w * cols, h * ((len(stills) + cols - 1) // cols)))
    for i, s in enumerate(stills): sh.paste(s, (w * (i % cols), h * (i // cols)))
    sh.save(out.rsplit(".", 1)[0] + ".jpg", quality=85)
print(out)
