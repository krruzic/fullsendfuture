"""The menu kit (docs/menus-reference.md, docs/style.md Menus): cuts the Nano Banana 3 sheets in runs/gen/ui/ (pieces
on flat magenta) into the pieces the front end uses: magenta keyed with soft edges and despilled, downscaled with
premultiplied alpha (no fringes) to 4x the menus' layout size (the layout is 640 x 360 units; 4x keeps every piece
sharp up to 4K), full colour. Writes public/ui/*.png. The logos (logo.png, logo_s.png) are kept as they are.
Usage: python3 tools/uikit.py
"""
import os
from collections import deque

import numpy as np
from PIL import Image

SRC = "runs/gen/ui"
X = 4  # pixels per layout unit
OUT = "public/ui"
os.makedirs(OUT, exist_ok=True)



def load(name):
    im = np.asarray(Image.open(f"{SRC}/{name}").convert("RGB")).astype(np.float32)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    # magenta (and the darker magenta grid lines): red and blue high, green low
    key = (r > 120) & (b > 120) & (g < 0.55 * np.minimum(r, b))
    a = (~key).astype(np.float32)
    return np.dstack([im, a * 255])


def components(rgba, min_px=400, step=4):
    """Bounding boxes of the opaque islands (found on a 1/step grid), top-to-bottom, left-to-right."""
    m = rgba[::step, ::step, 3] > 0
    h, w = m.shape
    seen = np.zeros_like(m)
    boxes = []
    for y in range(h):
        for x in range(w):
            if not m[y, x] or seen[y, x]:
                continue
            q = deque([(y, x)])
            seen[y, x] = True
            y0 = y1 = y
            x0 = x1 = x
            n = 0
            while q:
                cy, cx = q.popleft()
                n += 1
                y0, y1, x0, x1 = min(y0, cy), max(y1, cy), min(x0, cx), max(x1, cx)
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and m[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            if n * step * step >= min_px:
                boxes.append((x0 * step, y0 * step, (x1 + 1) * step, (y1 + 1) * step))
    # rows: group by vertical centre
    boxes.sort(key=lambda b: ((b[1] + b[3]) // 2 // 120, b[0]))
    return boxes


def crop(rgba, box, pad=2):
    x0, y0, x1, y1 = box
    h, w = rgba.shape[:2]
    return rgba[max(0, y0 - pad) : min(h, y1 + pad), max(0, x0 - pad) : min(w, x1 + pad)]


def resize(rgba, size):
    """Box downscale with premultiplied alpha, then 1-bit alpha."""
    a = rgba[..., 3:4] / 255.0
    pm = np.dstack([rgba[..., :3] * a, a * 255])
    im = Image.fromarray(np.clip(pm, 0, 255).astype(np.uint8), "RGBA").resize(size, Image.Resampling.BOX)
    o = np.asarray(im).astype(np.float32)
    al = o[..., 3:4] / 255.0
    rgb = np.where(al > 0.02, o[..., :3] / np.maximum(al, 1e-3), 0)
    alpha = np.clip((al[..., 0] - 0.1) / 0.8, 0, 1) * 255
    return np.dstack([np.clip(rgb, 0, 255), alpha])


def save(rgba, name):
    Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA").save(f"{OUT}/{name}.png", optimize=True)
    print(f"{OUT}/{name}.png", rgba.shape[1], "x", rgba.shape[0])


def piece(rgba, box, h=None, w=None, name=None):
    c = crop(rgba, box)
    ch, cw = c.shape[:2]
    if h and not w:
        w = max(1, round(cw * h / ch))
    if w and not h:
        h = max(1, round(ch * w / cw))
    out = resize(c, (w * X, h * X))
    if name:
        save(out, name)
    return out


# ── buttons: 3 pills, the title pill, 2 orbs, 4 arrows ──
b = load("buttons.png")
bx = components(b)
print("buttons", bx)
pills = [x for x in bx if (x[2] - x[0]) > 4 * (x[3] - x[1])]
pills.sort(key=lambda x: (x[1] // 100, x[0]))
for box, name in zip(pills[:3], ["pill", "pill_sel", "pill_dim"]):
    piece(b, box, h=20, name=name)
piece(b, pills[3], h=30, name="titlebar")
small = [x for x in bx if x not in pills]
orbs = [x for x in small if (x[3] - x[1]) > 130]
arrows = [x for x in small if x not in orbs]
orbs.sort(key=lambda x: x[0])
arrows.sort(key=lambda x: x[0])
for box, name in zip(orbs, ["orb_back", "orb_fwd"]):
    piece(b, box, h=22, name=name)
for box, name in zip(arrows, ["arrow_back", "arrow_fwd", "tri_l", "tri_r"]):
    piece(b, box, h=12, name=name)

# ── panels: the big frame and the plate (9-slices) ──
p = load("panels.png")
px = sorted(components(p), key=lambda x: -(x[2] - x[0]) * (x[3] - x[1]))
piece(p, px[0], w=120, name="panel")
piece(p, sorted(px[1:2])[0], w=96, name="plate")

# ── rings: the menu disc and the porthole ──
r = load("rings.png")
rx = sorted(components(r), key=lambda x: x[0])
piece(r, rx[0], w=300, name="disc")
piece(r, rx[1], w=150, name="porthole")

# ── icons: 4 x 4 grid ──
ic = load("icons.png")
ib = []
cw = ic.shape[1] / 4
for gy in range(4):
    for gx in range(4):
        cell = ic[round(gy * cw) + 20 : round((gy + 1) * cw) - 20, round(gx * cw) + 20 : round((gx + 1) * cw) - 20, 3]
        ys, xs = np.nonzero(cell)
        ox, oy = round(gx * cw) + 20, round(gy * cw) + 20
        ib.append((ox + xs.min(), oy + ys.min(), ox + xs.max() + 1, oy + ys.max() + 1))
names = ["engine", "trans", "tyres", "frame", "paint", "livery", "rim", "team",
         "video", "audio", "controls", "cheats", "trophy", "wreck", "lock", "helmet"]
I = 32 * X
sheet = np.zeros((I, I * 16, 4), np.float32)
for i, box in enumerate(ib[:16]):
    c = crop(ic, box, pad=6)
    ch, cw = c.shape[:2]
    s = (I - 2 * X) / max(ch, cw)
    one = resize(c, (max(1, round(cw * s)), max(1, round(ch * s))))
    oy, ox = (I - one.shape[0]) // 2, (I - one.shape[1]) // 2
    sheet[oy : oy + one.shape[0], i * I + ox : i * I + ox + one.shape[1]] = one
save(sheet, "icons")
print("icons:", ",".join(names[: len(ib)]))

# ── arena icons: 4 x 2, small (56) and big (232) ──
ar = load("arenas.png")
ab = [x for x in components(ar, min_px=20000) if (x[2] - x[0]) > 200]
ab.sort(key=lambda x: ((x[1] + x[3]) // 2 // (ar.shape[0] // 2), x[0]))
for size, name in ((48, "arenas_s"), (64, "arenas_m"), (160, "arenas_l")):
    size *= X
    sh = np.zeros((size, size * 8, 4), np.float32)
    for i, box in enumerate(ab[:8]):
        one = resize(crop(ar, box, pad=0), (size, size))
        sh[:, i * size : (i + 1) * size] = one
    save(sh, name)

# ── backdrop: 1920 x 1080 ──
bg = np.asarray(Image.open(f"{SRC}/bg2.png").convert("RGB")).astype(np.float32)
bg = np.dstack([bg, np.full(bg.shape[:2], 255.0)])
save(resize(bg, (1920, 1080)), "bg")
