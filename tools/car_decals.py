"""Rim atlas and the menus' livery icons (tools/ui2kit.py) from the Nano Banana sheets (assets/cars/rims.png, liveries.png; tools/cargen.ts sheet).

python3 tools/car_decals.py
- public/models/cars/rims.webp: the 3x3 rim sheet, each cell masked to its circle (outside = white, so the tyre's
  UV corner samples white), 512 px cells
- assets/cars/liveries_atlas.webp: the 2x4 livery sheet, cell borders trimmed, black shapes -> white in the red
  channel (alpha mask), 512x256 cells
"""
import os

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "assets", "cars")
OUT = os.path.join(ROOT, "public", "models", "cars")


def rims():
    im = Image.open(os.path.join(SRC, "rims.png")).convert("RGB")
    w, h = im.size
    C = 512
    atlas = Image.new("RGB", (C * 3, C * 3), "white")
    for i in range(9):
        cx, cy = i % 3, i // 3
        cell = im.crop((cx * w // 3, cy * h // 3, (cx + 1) * w // 3, (cy + 1) * h // 3))
        a = np.asarray(cell.convert("L"), np.float32)
        ys, xs = np.nonzero(a < 235)
        x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        s = max(x1 - x0, y1 - y0)
        mx, my = (x0 + x1) / 2, (y0 + y1) / 2
        rim = cell.crop((int(mx - s / 2), int(my - s / 2), int(mx + s / 2), int(my + s / 2))).resize((C - 8, C - 8))
        mask = Image.new("L", rim.size, 0)
        ImageDraw.Draw(mask).ellipse((1, 1, rim.size[0] - 2, rim.size[1] - 2), fill=255)
        atlas.paste(rim, (cx * C + 4, cy * C + 4), mask)
    atlas.save(os.path.join(OUT, "rims.webp"), quality=88)


def liveries():
    im = Image.open(os.path.join(SRC, "liveries.png")).convert("L")
    w, h = im.size
    CW, CH = 512, 256
    atlas = np.zeros((CH * 4, CW * 2), np.uint8)
    for i in range(8):
        cx, cy = i % 2, i // 2
        m = 0.025
        x0, x1 = (cx + m) * w / 2, (cx + 1 - m) * w / 2
        y0, y1 = (cy + m * 2) * h / 4, (cy + 1 - m * 2) * h / 4
        cell = im.crop((int(x0), int(y0), int(x1), int(y1))).resize((CW, CH), Image.LANCZOS)
        a = 1 - np.asarray(cell, np.float32) / 255
        a = np.clip((a - 0.25) / 0.5, 0, 1)
        atlas[cy * CH : (cy + 1) * CH, cx * CW : (cx + 1) * CW] = (a * 255).astype(np.uint8)
    Image.fromarray(atlas).convert("RGB").save(os.path.join(SRC, "liveries_atlas.webp"), quality=90)


rims()
liveries()
