"""The tyre atlases (docs/cars.md, Tyres) from the Nano Banana 3 sheet assets/tyres/sheet.jpg (the 4K png, re-saved) (greybox:
tools/blender/tyre_greybox.py; sheet: `cargen sheet ../tyres/sheet --tag tyre --ref assets/tyres/grey.png ...`).

python3 tools/tyres.py  ->  public/models/cars/tyres.webp (albedo, sRGB) + tyres_n.webp (tangent-space normals), 1024 x 512, +
tyres.json (each tread's height round the tyre, for the knob silhouette)
Laid out at 2048 x 1024: six bands of 2048 x 160 at y = 8 + 170 i (stock, all-terrain, off-road, slick, pro slick, sidewall), each cut to a
whole number of tread repeats with the seam cross-faded so it wraps round the tyre; heights from the luminance (the
sheet is flat-lit rubber: raised = lighter), normals from the heights; rows 1020..1023 are plain flat rubber (the
rims' second uv points there).
"""
import json
import os

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.join(ROOT, "assets", "tyres", "sheet.jpg")
OUT = os.path.join(ROOT, "public", "models", "cars")
W, H, BH, PITCH, TOP = 2048, 1024, 160, 170, 8
# normal strength per band (deep knobs vs moulded lettering)
DEPTH = [3.0, 4.0, 5.0, 1.2, 1.2, 2.5]


def bands(img):
    """(y0, y1, x0, x1) of the six strips: rows / columns that differ from the light background."""
    a = np.asarray(img.convert("L"), np.float32)
    bg = np.median(a[:20])
    dark = a < bg - 40
    rows = dark.mean(1) > 0.5
    out, y = [], 0
    while y < len(rows):
        if rows[y]:
            y0 = y
            while y < len(rows) and rows[y]:
                y += 1
            if y - y0 > 40:
                cols = dark[y0:y].mean(0) > 0.5
                xs = np.nonzero(cols)[0]
                out.append((y0, y, xs[0], xs[-1] + 1))
        y += 1
    assert len(out) == 6, out
    return out


def tileable(strip, inset):
    """Cut the strip to the length whose end best matches its start (whole repeats), cross-fade the seam."""
    s = strip[inset:-inset, inset:-inset].astype(np.float32)
    h, w = s.shape[:2]
    g = s.mean(2)
    probe = g[:, 40:72]
    f = 24
    best, bl = 1e18, w - 120
    for L in range(int(w * 0.55), w - 40 - max(32, f)):
        d = np.square(g[:, 40 + L : 72 + L] - probe).mean()
        if d < best:
            best, bl = d, L
    c = s[:, 40 : 40 + bl].copy()
    tail = s[:, 40 + bl : 40 + bl + f]
    t = np.linspace(0, 1, f)[None, :, None]
    c[:, :f] = c[:, :f] * t + tail * (1 - t)
    return c


def main():
    img = Image.open(SRC).convert("RGB")
    arr = np.asarray(img)
    alb = np.zeros((H, W, 3), np.float32)
    hgt = np.zeros((H, W), np.float32)
    alb[:] = 18
    prof = []
    for i, (y0, y1, x0, x1) in enumerate(bands(img)):
        strip = arr[y0:y1, x0:x1]
        inset = max(4, (y1 - y0) // 40)
        s = tileable(strip, inset) if i != 5 else strip[inset:-inset, inset:-inset].astype(np.float32)
        band = np.asarray(Image.fromarray(s.clip(0, 255).astype(np.uint8)).resize((W, BH), Image.LANCZOS), np.float32)
        lum = band.mean(2)
        lo, hi = np.percentile(lum, 3), np.percentile(lum, 97)
        h = np.clip((lum - lo) / max(hi - lo, 1), 0, 1)
        # rubber: keep the sheet's colour (lime stripes, dust) but pull it toward a dark charcoal
        sat = band.max(2) - band.min(2)
        k = np.clip((sat - 30) / 40, 0, 1)[..., None]
        a = (band * 0.55 + 6) * (1 - k) + band * 0.9 * k
        y = TOP + i * PITCH
        alb[y : y + BH] = a
        hgt[y : y + BH] = h
        if i < 5:
            mid = h[BH // 5 : BH - BH // 5].mean(0)
            prof.append([round(float(v), 3) for v in np.interp(np.linspace(0, W - 1, 256), np.arange(W), mid)])
        # pad the gap above / below with the band's edge rows (no mip bleed from the empty gap)
        for k in range(1, PITCH - BH - 1):
            if y - k >= 0:
                alb[y - k], hgt[y - k] = alb[y], hgt[y]
        for k in range(BH, PITCH - 1):
            if y + k < H:
                alb[y + k], hgt[y + k] = alb[y + BH - 1], hgt[y + BH - 1]
    hgt[1016:] = 0.5
    alb[1016:] = 14
    # normals: per band depth, heights blurred a little so the slopes read
    hb = np.asarray(Image.fromarray((hgt * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32) / 255
    depth = np.ones((H, 1), np.float32)
    for i, d in enumerate(DEPTH):
        depth[TOP + i * PITCH - 4 : TOP + i * PITCH + BH + 4] = d
    dx = (np.roll(hb, -1, 1) - np.roll(hb, 1, 1)) * depth
    dy = (np.roll(hb, -1, 0) - np.roll(hb, 1, 0)) * depth
    # three.js normal maps: +y = +v; the atlas is loaded with flipY off, so +v runs down the image
    n = np.stack([-dx, -dy, np.ones_like(dx)], 2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    n[1016:] = (0, 0, 1)
    nm = ((n * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8)
    os.makedirs(OUT, exist_ok=True)
    # built at 2048 x 1024, shipped at half size (the uvs are relative): 5.6 MB of GPU memory for both with mips
    half = (W // 2, H // 2)
    Image.fromarray(alb.clip(0, 255).astype(np.uint8)).resize(half, Image.LANCZOS).save(
        os.path.join(OUT, "tyres.webp"), quality=90
    )
    Image.fromarray(nm).resize(half, Image.LANCZOS).save(os.path.join(OUT, "tyres_n.webp"), quality=92)
    with open(os.path.join(OUT, "tyres.json"), "w") as f:
        json.dump({"_about": "tools/tyres.py: per tread band, the mean height across the middle of the tread along the tyre (256 samples round it), for the knobs' silhouette", "crown": prof}, f)
    print("wrote", os.path.join(OUT, "tyres.webp"), os.path.join(OUT, "tyres_n.webp"))


main()
