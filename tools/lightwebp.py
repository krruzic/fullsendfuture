"""Lightmap PNG -> lossless WebP (exact: RGB kept under zero alpha, so bilinear taps at chart edges match the PNG).
An output named *.m.webp is the MOBILE preset's map at half size: each 2x2 block's decoded light (rgb x m) averaged
over its baked texels only (unbaked ones are zero and would darken chart edges), re-encoded as RGBM.
A direction map (*.d.png: rgb = direction, a = AO; --dir before the pair's input marks it) is lossless too: its charts lie
a texel or two apart and turn sharply from one to the next, so lossy WebP (half-size colour) or a half-size copy gives
faces their neighbour's light (off by up to 200 of 255). The MOBILE copy keeps the size and has its values in steps of 8:
half the bytes, no more than 4 of 255 off anywhere.
A day layer of plain numbers (*.s.png: the sky's light, where it comes from; *.k.png: four bounces; *.f.png: four sets of bad lamps; --flat) keeps its size
on both; the directions in steps of 8 as above, the bounces in steps of 3 (they are roots: 1 % of the light at most).
Usage: python3 tools/lightwebp.py <in.png> <out.webp> [<in.png> <out.webp> ...] (vite.config.ts runs it on build)."""
import sys
from concurrent.futures import ProcessPoolExecutor

from PIL import Image


def half(im):
    import numpy as np

    a = np.asarray(im.convert("RGBA"), dtype=np.float64)
    lin = a[..., :3] * a[..., 3:4] / 255.0  # 0..255 at m = 1
    on = (a[..., 3] > 0).astype(np.float64)
    h, w = on.shape
    blk = lambda x: x.reshape(h // 2, 2, w // 2, 2, *x.shape[2:]).sum(axis=(1, 3))
    n = blk(on)
    avg = blk(lin * on[..., None]) / np.maximum(n, 1)[..., None]
    m = np.clip(np.ceil(avg.max(axis=-1)), 1, 255)
    rgb = np.clip(np.round(avg * 255.0 / m[..., None]), 0, 255)
    out = np.dstack([rgb, m]) * (n > 0)[..., None]
    return Image.fromarray(out.astype(np.uint8), "RGBA")


def conv(pair):
    if pair[0].startswith("--dir="):
        im = Image.open(pair[0][6:]).convert("RGBA")
        if pair[1].endswith(".m.webp"):
            im = im.point([min(255, (v + 4) // 8 * 8) for v in range(256)] * 4)
        im.save(pair[1], "WEBP", lossless=True, quality=100, method=6, exact=True)
        return
    if pair[0].startswith("--flat="):
        im = Image.open(pair[0][7:]).convert("RGBA")
        step = lambda n: [min(255, (v + n // 2) // n * n) for v in range(256)]
        im = im.point(step(3) * 4 if pair[0].endswith((".k.png", ".f.png")) else list(range(256)) + step(8) * 3)
        im.save(pair[1], "WEBP", lossless=True, quality=100, method=6, exact=True)
        return
    im = Image.open(pair[0])
    if pair[1].endswith(".m.webp"):
        im = half(im)
    im.save(pair[1], "WEBP", lossless=True, quality=100, method=6, exact=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    with ProcessPoolExecutor() as ex:
        list(ex.map(conv, zip(a[::2], a[1::2])))
