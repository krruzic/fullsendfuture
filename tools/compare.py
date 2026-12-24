#!/usr/bin/env python3
"""ROM vs ours, per arena (docs/style.md): two ROM stills (ref/rom/battleN/, gitignored) beside our two stacked
2-player views at the same 960 x 480 (pnpm shots duo-<arena> first). Writes runs/shots/compare-<arena>.jpg and
runs/shots/compare_all.jpg. Usage: python3 tools/compare.py [arena ...]"""
import glob, os, sys
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"]
# hand-picked stills per arena (indices into the sorted list of *_top / *_bot frames that show the arena well)
PICK = {"stadium": (9, 21), "melee": (0, 3), "tundra": (0, 13), "atomic": (2, 5), "downtown": (3, 8),
        "plaza": (2, 5), "roadkill": (2, 7), "dungeon": (3, 14)}
W, H = 480, 240


def rom(i, k):
    files = sorted(glob.glob(f"{ROOT}/ref/rom/battle{i + 1}/*.jpg"))
    return Image.open(files[min(k, len(files) - 1)]).convert("RGB").resize((W, H))


def row(name):
    i = ARENAS.index(name)
    a, b = PICK[name]
    ours = Image.open(f"{ROOT}/runs/shots/duo-{name}/f001.png").convert("RGB")
    h = ours.height // 2
    top = ours.crop((0, 0, ours.width, h)).resize((W, H))
    bot = ours.crop((0, h, ours.width, 2 * h)).resize((W, H))
    img = Image.new("RGB", (W * 4 + 12, H + 22), (12, 12, 16))
    d = ImageDraw.Draw(img)
    d.text((4, 4), f"{name}: Rush ROM (Battle {i + 1})", fill=(255, 230, 120))
    d.text((W * 2 + 12, 4), f"{name}: ours (2 players, same size)", fill=(140, 230, 255))
    for k, im in enumerate([rom(i, a), rom(i, b), top, bot]):
        img.paste(im, (k * W + (12 if k >= 2 else 0), 22))
    return img


names = sys.argv[1:] or ARENAS
rows = []
for n in names:
    r = row(n)
    r.save(f"{ROOT}/runs/shots/compare-{n}.jpg", quality=90)
    rows.append(r)
if len(rows) > 1:
    out = Image.new("RGB", (rows[0].width, sum(r.height for r in rows)))
    y = 0
    for r in rows:
        out.paste(r, (0, y))
        y += r.height
    out.save(f"{ROOT}/runs/shots/compare_all.jpg", quality=88)
print("runs/shots/compare_all.jpg")
