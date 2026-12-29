#!/usr/bin/env python3
"""The Plaza's planting (docs/handoff/plazagreen.md), from three fal sheets in runs/gen/pg (prompts: tools/prompts/plazagreen):

  leaves.png  four sprays on magenta -> four dense 512 px clusters (each several copies of its spray, laid over one another
              smaller and turned, so that a card holds hundreds of leaves)
  tufts.png   four border plants on magenta
  ground.png  lawn, flower bed, worn grass (layers of the Plaza's arena arrays), plane bark

Writes assets/textures/plaza/{lawn,blooms,worn}.webp (then: python3 tools/textures.py --pack plaza),
assets/textures/env/green.webp and public/textures/green.ktx2: 2048 x 1024, clusters in the left half (2 x 2), bark in
the next quarter (wraps round the trunk), plants in the last (4 rows). src/view/trees.ts has the same places.
Usage: python3 tools/green_tex.py
"""
import os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T
from backfac import key

GEN = os.path.join(T.ROOT, "runs/gen/pg")
SRC = os.path.join(T.ROOT, "assets/textures")
load = lambda n: Image.open(os.path.join(GEN, n + ".png")).convert("RGB")


def cut(img):
    """Keyed, trimmed to what is there, as RGBA floats; no pink left in fine leaves."""
    c, m = key(np.asarray(img, dtype=np.float32) / 255)
    a = 1 - m
    ys, xs = np.where(a > 0.5)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    return np.dstack([c, a])[y0:y1, x0:x1]


def green(c):
    c = c.copy()
    c[..., 0] = np.minimum(c[..., 0], c[..., 1] * 0.95)
    c[..., 2] = np.minimum(c[..., 2], c[..., 1] * 0.6)
    return c


def pil(a):
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def bleed(img):
    """The colour of what is there carried on under what is not: no dark rims in the small mips."""
    a = np.asarray(img, dtype=np.float32) / 255
    w = (a[..., 3] > 0.6).astype(np.float32)
    mean = (a[..., :3] * w[..., None]).sum(axis=(0, 1)) / max(w.sum(), 1)
    from backfac import blur

    out, got = np.where(w[..., None] > 0, a[..., :3], mean), w > 0
    for r in (3, 9, 27):
        k = blur(w, r)
        f = blur(a[..., :3] * w[..., None], r) / np.maximum(k, 1e-4)[..., None]
        new = ~got & (k > 0.01)
        out[new] = f[new]
        got |= new
    return np.dstack([out, a[..., 3]])


def cluster(spray, seed):
    R = np.random.default_rng(seed)
    S = 1024
    out = Image.new("RGBA", (S, S))
    src = pil(spray)
    # (the far ones first, darker: depth inside one card)
    laid = [(0.30, 0.52), (0.70, 0.50), (0.50, 0.34), (0.36, 0.70), (0.66, 0.70), (0.50, 0.56), (0.26, 0.36), (0.75, 0.34), (0.50, 0.78)]
    for i, (x, y) in enumerate(laid):
        k = 0.40 + 0.06 * R.random()
        w = int(S * k)
        im = src.resize((w, int(w * src.height / src.width)), Image.LANCZOS)
        if R.random() < 0.5:
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
        shade = 0.72 + 0.32 * i / (len(laid) - 1)
        b = np.asarray(im, dtype=np.float32) / 255
        b = b.copy()
        b[..., :3] *= shade
        ang = np.degrees(np.arctan2(x - 0.5, 0.62 - y)) * -0.8 + (R.random() - 0.5) * 50
        im = pil(b).rotate(ang, expand=True, resample=Image.BICUBIC)
        out.alpha_composite(im, (max(0, min(S - im.width, int(x * S - im.width / 2))), max(0, min(S - im.height, int(y * S - im.height / 2)))))
    return out


if __name__ == "__main__":
    ground = load("ground")
    boxes = T.cells(ground)
    for nm, box in zip(("lawn", "blooms", "worn"), boxes):
        tile = T.seamless(ground.crop(box))
        print(f"  plaza/{nm}: seam {T.seam_score(tile):.2f}")
        tile.putalpha(0)
        f = os.path.join(SRC, "plaza", nm + ".webp")
        tile.save(f, quality=88, method=6, exact=True)
        T.even(f)
    atlas = np.zeros((1024, 2048, 4), np.float32)

    def put(a, x, y, w, h, pad=6):
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
        rgb, al = im.convert("RGB"), im.getchannel("A")
        atlas[y : y + h, x : x + w, :3] = np.asarray(rgb.resize((w, h), Image.LANCZOS), np.float32) / 255
        inner = np.asarray(al.resize((w - 2 * pad, h - pad), Image.LANCZOS), np.float32) / 255
        atlas[y + pad : y + h, x + pad : x + w - pad, 3] = inner
        atlas[y + pad : y + h, x + pad : x + w - pad, :3] = np.asarray(rgb.resize((w - 2 * pad, h - pad), Image.LANCZOS), np.float32) / 255

    lv = load("leaves")
    W, H = lv.size
    for i in range(4):
        x, y = i % 2, i // 2
        s = cut(lv.crop((x * W // 2, y * H // 2, (x + 1) * W // 2, (y + 1) * H // 2)))
        s[..., :3] = green(s[..., :3])
        put(bleed(cluster(s, 5 + i)), x * 512, y * 512, 512, 512)
    # the bark, seamless round the trunk
    b = np.asarray(ground.crop(boxes[3]).convert("RGB"), dtype=np.float32)
    n = b.shape[1]
    b = T.wrap_x(b[:, int(n * 0.08) : int(n * 0.92)])
    b = np.asarray(Image.fromarray(np.ascontiguousarray(np.clip(b, 0, 255).astype(np.uint8))).resize((512, 1024), Image.LANCZOS), np.float32) / 255
    atlas[:, 1024:1536, :3] = b
    atlas[:, 1024:1536, 3] = 1
    tf = load("tufts")
    W, H = tf.size
    for i, (x0, x1) in enumerate(((0.0, 0.2566), (0.2566, 0.504), (0.504, 0.754), (0.754, 1.0))):
        s = cut(tf.crop((int(x0 * W), 0, int(x1 * W), H)))
        if i == 0:
            s[..., :3] = green(s[..., :3])
        put(bleed(pil(s)), 1536, i * 256, 512, 256)
    im = Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    os.makedirs(os.path.join(SRC, "env"), exist_ok=True)
    f = os.path.join(SRC, "env", "green.webp")
    im.save(f, quality=90, method=6, exact=True)
    tool, lib = T.toktx()
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "green.png")
        im.save(p)
        k = os.path.join(T.ROOT, "public/textures/green.ktx2")
        subprocess.run([tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "2", "--qlevel", "220", "--assign_oetf", "srgb", k, p],
                       check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
        print(f"  green.ktx2: {os.path.getsize(k) / 1e6:.2f} MB")
