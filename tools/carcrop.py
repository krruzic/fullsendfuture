#!/usr/bin/env python3
# Before / after crops of the same frame regions (tools/carlook.ts shots): python3 tools/carcrop.py out.png
#   <before.png> <after.png> x1,y1,x2,y2 [...] [--scale=2]  (rows: before on top, after under it)
import sys
from PIL import Image

args = [a for a in sys.argv[1:] if not a.startswith("--")]
scale = float(next((a[8:] for a in sys.argv if a.startswith("--scale=")), "1"))
out, before, after, boxes = args[0], Image.open(args[1]), Image.open(args[2]), [tuple(map(int, b.split(","))) for b in args[3:]]
h = max(b[3] - b[1] for b in boxes)
W = sum(b[2] - b[0] for b in boxes)
img = Image.new("RGB", (W, h * 2 + 4), (0, 0, 0))
x = 0
for b in boxes:
    img.paste(before.crop(b), (x, 0))
    img.paste(after.crop(b), (x, h + 4))
    x += b[2] - b[0]
if scale != 1:
    img = img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)
img.save(out)
print(out)
