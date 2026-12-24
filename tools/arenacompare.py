#!/usr/bin/env python3
"""Before / after rows per arena from tools/arenashots.ts output: overview, three-quarter view, a 1p chase view and the
4p view, before on the left half, after on the right. Writes runs/shots/arenas2/compare-<arena>.jpg and compare_all.jpg.
Usage: python3 tools/arenacompare.py <before tag> <after tag> [arena ...]"""
import os, sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"]
SHOTS = ["cam0.jpg", "cam1.jpg", "solo0.jpg", "quad.jpg"]
W, H = 400, 225


def row(before, after, name):
    img = Image.new("RGB", (W * 8 + 12, H + 22), (12, 12, 16))
    d = ImageDraw.Draw(img)
    d.text((4, 4), f"{name}: before", fill=(255, 230, 120))
    d.text((W * 4 + 16, 4), f"{name}: after", fill=(140, 230, 255))
    for side, tag in enumerate([before, after]):
        for k, s in enumerate(SHOTS):
            p = f"{ROOT}/runs/shots/arenas2/{tag}/{name}/{s}"
            if os.path.exists(p):
                img.paste(Image.open(p).convert("RGB").resize((W, H)), (side * (W * 4 + 12) + k * W, 22))
    return img


before, after = sys.argv[1], sys.argv[2]
names = sys.argv[3:] or ARENAS
rows = [row(before, after, n) for n in names]
for n, r in zip(names, rows):
    r.save(f"{ROOT}/runs/shots/arenas2/compare-{n}.jpg", quality=88)
out = Image.new("RGB", (rows[0].width, sum(r.height for r in rows)))
y = 0
for r in rows:
    out.paste(r, (0, y))
    y += r.height
out.save(f"{ROOT}/runs/shots/arenas2/compare_all.jpg", quality=85)
print("runs/shots/arenas2/compare_all.jpg")
