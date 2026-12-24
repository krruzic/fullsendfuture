#!/usr/bin/env python3
"""The surroundings' shared materials (data/envtex.json) -> assets/textures/env/<layer>.webp -> public/textures/
env_alb.ktx2 (an ETC1S array, layers in the file's order). Every layer is brought to the same mean (linear 0.3 in each
channel) with its slow gradients taken out: the builder's colours stay what a surface's colour is, the layer gives it
its grain. Needs what tools/textures.py needs.

  python3 tools/env_tex.py [--pack | --arenas] [layer ...]
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T

MEAN = 0.3
SRC = os.path.join(T.ROOT, "assets/textures/env")
CFG = json.load(open(os.path.join(T.ROOT, "data/envtex.json")))
LAYERS = CFG["layers"]


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)


def period(img):
    """Whole periods of a regular pattern on both axes: the span whose edges agree best over an eighth of the cut."""
    a = np.asarray(img.convert("L"), dtype=np.float32)
    box = [0, 0, a.shape[1], a.shape[0]]
    for ax in (0, 1):
        n = a.shape[1 - ax]
        w = n // 8
        prof = np.moveaxis(a, 1 - ax, 0)[:, ::8]
        best = None
        for span in range(int(n * 0.55), n - w - 2, 2):
            for o in range(0, n - span - w, 16):
                e = float(np.abs(prof[o : o + w] - prof[o + span : o + span + w]).mean()) + (n - span) / n
                if best is None or e < best[0]:
                    best = (e, o, span)
        box[ax], box[ax + 2] = best[1], best[1] + best[2]
    return img.crop(box)


def even(tile, boost):
    a = lin(np.asarray(tile.convert("RGB"), dtype=np.float32) / 255)
    # slow gradients out (wrapped blur), so no corner of the tile is the bright one
    n = a.shape[0]
    f = np.fft.fftfreq(n) * n
    g = np.exp(-(f[:, None] ** 2 + f[None, :] ** 2) / 8.0)  # (wraps by itself)
    big = np.stack([np.fft.ifft2(np.fft.fft2(a[..., c]) * g).real for c in range(3)], axis=2)
    a = a / np.maximum(big, 1e-4)
    a = 1 + (a - 1) * boost
    a = np.clip(a, 0.02, 3.2)
    a *= MEAN / a.reshape(-1, 3).mean(axis=0)
    return Image.fromarray((np.clip(srgb(a), 0, 1) * 255 + 0.5).astype(np.uint8))


def build(nm):
    L = LAYERS[nm]
    if isinstance(L["src"], str):
        tile = Image.open(os.path.join(T.ROOT, "assets/textures", L["src"] + ".webp")).convert("RGB")
    else:
        sheet, q = L["src"]
        img = Image.open(os.path.join(T.ROOT, "runs/gen", sheet + ".png")).convert("RGB")
        tile = img.crop(T.cells(img)[q])
        fit = L.get("fit", "wrap")
        if isinstance(fit, list):
            tile, fit = tile.crop([round(f * tile.size[i % 2]) for i, f in enumerate(fit)]), "whole"
        tile = tile if fit == "whole" else period(tile) if fit == "period" else T.seamless(tile)
        tile = tile.resize((T.SIZE, T.SIZE), Image.LANCZOS)
    tile = even(tile, L.get("boost", 1))
    os.makedirs(SRC, exist_ok=True)
    tile.save(os.path.join(SRC, nm + ".webp"), quality=90, method=6)
    print(f"  env/{nm}: seam {T.seam_score(tile):.2f}")


def pack():
    tool, lib = T.toktx()
    out = os.path.join(T.ROOT, "public/textures/env_alb.ktx2")
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for nm in LAYERS:
            f = os.path.join(tmp, nm + ".png")
            Image.open(os.path.join(SRC, nm + ".webp")).convert("RGB").save(f)
            files.append(f)
        subprocess.run(
            [tool, "--t2", "--genmipmap", "--layers", str(len(files)), "--encode", "etc1s", "--clevel", "2", "--qlevel", "160",
             "--assign_oetf", "srgb", out, *files], check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  public/textures/env_alb.ktx2: {os.path.getsize(out) / 1e6:.2f} MB")


def arenas():
    """The arenas' own layers cut from these (then: tools/textures.py --pack <arena>)."""
    for path, (nm, mean) in CFG["arenas"].items():
        a = lin(np.asarray(Image.open(os.path.join(SRC, nm + ".webp")).convert("RGB"), dtype=np.float32) / 255)
        a *= lin(np.array([int(mean[i : i + 2], 16) / 255 for i in (0, 2, 4)])) / a.reshape(-1, 3).mean(axis=0)
        im = Image.fromarray((np.clip(srgb(a), 0, 1) * 255 + 0.5).astype(np.uint8))
        im.putalpha(0)
        im.save(os.path.join(T.ROOT, "assets/textures", path + ".webp"), quality=88, method=6, exact=True)


if __name__ == "__main__":
    if "--arenas" in sys.argv:
        arenas()
        sys.exit()
    want = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--pack" not in sys.argv:
        for nm in want or LAYERS:
            build(nm)
    pack()
