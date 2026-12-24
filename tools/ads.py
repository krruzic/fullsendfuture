#!/usr/bin/env python3
"""Billboard ad atlas (brands.md): cuts the fal ad sheets (runs/gen/ads/{wide,square,tall,logo}{1,2}.png, true
alpha between the ads) into one 4096 atlas and writes public/textures/ads.ktx2 (ETC1S, mipmaps) + data/ads.json
(the rect of every brand's wide / square / tall ad and logo, in 0..1 atlas uv, brand order as brands.md).

  python3 tools/ads.py

Cells are found by XY-cut on the alpha: rows split at fully transparent bands, then columns within each row.
"""
import json, os, re, subprocess, tempfile
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "runs/gen/ads")
ATLAS = 4096
# kind: (cell w, cell h, columns, y0)
LAYOUT = {"wide": (768, 192, 5, 0), "square": (384, 384, 10, 1152), "tall": (192, 576, 21, 2304), "logo": (256, 256, 16, 3456)}


def bands(mask, axis, min_gap=6, min_len=40):
    """Runs of non-empty lines along axis (0 = rows)."""
    filled = mask.any(axis=1 - axis)
    out, start, gap = [], None, 0
    for i, f in enumerate(filled):
        if f:
            if start is None:
                start = i
            gap = 0
        elif start is not None:
            gap += 1
            if gap >= min_gap:
                if i - gap + 1 - start >= min_len:
                    out.append((start, i - gap + 1))
                start, gap = None, 0
    if start is not None and len(filled) - start >= min_len:
        out.append((start, len(filled)))
    return out


def cut(path):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im)[..., 3] > 24
    boxes = []
    for y0, y1 in bands(a, 0):
        for x0, x1 in bands(a[y0:y1], 1):
            sub = a[y0:y1, x0:x1]
            ys = np.where(sub.any(axis=1))[0]
            boxes.append((x0, y0 + ys[0], x1, y0 + ys[-1] + 1))
    return im, boxes


def main():
    brands = [l for l in open(os.path.join(ROOT, "brands.md")) if re.match(r"\| \d+ \|", l)]
    names = [l.split("|")[2].strip() for l in brands]
    atlas = Image.new("RGBA", (ATLAS, ATLAS), (0, 0, 0, 0))
    rects = {n: {} for n in names}
    for kind, (cw, ch, cols, y0) in LAYOUT.items():
        k = 0
        for sheet in (1, 2):
            im, boxes = cut(os.path.join(SRC, f"{kind}{sheet}.png"))
            print(f"{kind}{sheet}: {len(boxes)} cells")
            for box in boxes[:14]:
                tile = im.crop(box)
                if kind == "logo":
                    tile.thumbnail((cw - 8, ch - 8), Image.LANCZOS)
                    cell = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
                    cell.alpha_composite(tile, ((cw - tile.width) // 2, (ch - tile.height) // 2))
                    tile = cell
                else:
                    # ads are opaque rectangles: trim the soft edge, fill the cell
                    w, h = tile.size
                    tile = tile.crop((int(w * 0.01), int(h * 0.01), w - int(w * 0.01), h - int(h * 0.01)))
                    tile = tile.convert("RGB").resize((cw, ch), Image.LANCZOS).convert("RGBA")
                x, y = (k % cols) * cw, y0 + (k // cols) * ch
                atlas.alpha_composite(tile, (x, y))
                if k < len(names):
                    rects[names[k]][kind] = [x / ATLAS, y / ATLAS, (x + cw) / ATLAS, (y + ch) / ATLAS]
                k += 1
    out = os.path.join(ROOT, "public/textures")
    os.makedirs(out, exist_ok=True)
    atlas.save(os.path.join(ROOT, "runs/gen/ads/atlas.png"))
    home = os.environ.get("KTX_HOME") or __import__("glob").glob(os.path.expanduser("~/.local/opt/KTX-Software-*"))[0]
    env = dict(os.environ, LD_LIBRARY_PATH=os.path.join(home, "lib"))
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "ads.png")
        atlas.save(p)
        subprocess.run(
            [os.path.join(home, "bin/toktx"), "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "3", "--qlevel",
             "255", "--assign_oetf", "srgb", os.path.join(out, "ads.ktx2"), p],
            check=True, env=env)
    print(f"public/textures/ads.ktx2: {os.path.getsize(os.path.join(out, 'ads.ktx2')) / 1e6:.2f} MB")
    json.dump({"_about": "Ad atlas rects (tools/ads.py): brand -> kind -> [u0, v0, u1, v1], v down.", "brands": rects},
              open(os.path.join(ROOT, "data/ads.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
