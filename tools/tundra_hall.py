#!/usr/bin/env python3
"""The materials of Tundra's two halls (src/view/env/tundraBanks.ts) out of the fal sheets runs/gen/tundra3_{roofing,snow,ice}.png
and their painted height maps (_h.png; prompts in tools/prompts/tundra3/): public/textures/tundra_hall_{alb,nrm}.ktx2, one layer
a material in the order of LAYERS. Every layer is brought to a mean of 0.4 in each channel: the roof's picture (tools/tundra_roof.py)
or the piece's own colour says what it is, this gives it its seams, chips, rust, crust and grain. nrm: r, g the slope, b the height.
Also Tundra's ice for the arch, the spires and the cut blocks (icewall: carved by melt; icedeep: the inside of it), its decking
(`timber`) and ochre sheet (`ochre`) into assets/textures/tundra/ (then tools/textures.py --pack tundra)."""
import os, subprocess, tempfile
import numpy as np
from PIL import Image
import textures as T
from kit_tex import blur, lin, srgb
from tundra_tex import save

LAYERS = [("roofing", 0), ("roofing", 1), ("roofing", 2), ("roofing", 3), ("snow", 0), ("snow", 1), ("snow", 2), ("snow", 3), ("ice", 3)]


def cell(sheet, k, height=True):
    im = Image.open(f"{T.ROOT}/runs/gen/tundra3_{sheet}.png").convert("RGB")
    x0, y0, x1, y1 = T.cells(im)[k]
    box = (x0 + 12, y0 + 12, x1 - 12, y1 - 12)
    a = np.asarray(im.crop(box), dtype=np.float32)
    if not height: return a
    h = Image.open(f"{T.ROOT}/runs/gen/tundra3_{sheet}_h.png").convert("L").resize(im.size, Image.LANCZOS)
    return np.dstack([a, np.asarray(h.crop(box), dtype=np.float32)])


def tile(a, n=T.SIZE):
    a = T.wrap_x(a)
    a = np.ascontiguousarray(T.wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2))
    return np.dstack([np.asarray(Image.fromarray(a[..., c]).resize((n, n), Image.LANCZOS)) for c in range(a.shape[2])])


def even(c, k=0.85):
    l = c.mean(axis=2)
    return c / (np.clip(blur(l, 1.4) / l.mean(), 0.4, 2.5) ** k)[..., None]


def slopes(h, k):
    h = h / 255 - blur(h / 255, 1.5)
    h = blur(h, 230)
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([-gx * k, -gy * k, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return np.dstack([n[..., :2] * 0.5 + 0.5, np.clip(h * 0.8 + 0.5, 0, 1)])


if __name__ == "__main__":
    tool, lib = T.toktx()
    env = dict(os.environ, LD_LIBRARY_PATH=lib)
    with tempfile.TemporaryDirectory() as tmp:
        A, N = [], []
        for i, (sheet, k) in enumerate(LAYERS):
            a = tile(cell(sheet, k))
            c = even(np.clip(lin(np.clip(a[..., :3], 0, 255) / 255), 1e-4, 1))
            c = c / c.reshape(-1, 3).mean(axis=0) * 0.4
            A.append(f"{tmp}/a{i}.png"); N.append(f"{tmp}/n{i}.png")
            Image.fromarray((np.clip(srgb(np.clip(c, 0, 1)), 0, 1) * 255 + 0.5).astype(np.uint8)).save(A[-1])
            s = np.asarray(Image.fromarray(a[..., 3]).resize((T.NSIZE, T.NSIZE), Image.LANCZOS))
            Image.fromarray((slopes(s, 9 if sheet == "roofing" else 7) * 255 + 0.5).astype(np.uint8)).save(N[-1])
        common = [tool, "--t2", "--genmipmap", "--layers", str(len(A))]
        out = f"{T.ROOT}/public/textures/tundra_hall"
        subprocess.run([*common, "--encode", "etc1s", "--clevel", "2", "--qlevel", "210", "--assign_oetf", "srgb", out + "_alb.ktx2", *A], check=True, env=env)
        subprocess.run([*common, "--encode", "uastc", "--uastc_quality", "1", "--uastc_rdo_l", "1.5", "--zcmp", "18", "--assign_oetf", "linear", "--target_type", "RGB", out + "_nrm.ktx2", *N], check=True, env=env)
        for f in ("_alb.ktx2", "_nrm.ktx2"): print(f"  {out}{f}: {os.path.getsize(out + f) / 1e6:.2f} MB")

    to8 = lambda c: Image.fromarray((np.clip(srgb(np.clip(c, 0, 1)), 0, 1) * 255 + 0.5).astype(np.uint8))
    for name, k in (("icewall", 1), ("icedeep", 0), ("icicle", 3)):
        a = tile(cell("ice", k))
        c = even(np.clip(lin(np.clip(a[..., :3], 0, 255) / 255), 1e-4, 1), 0.7)
        save(to8(c), name, 1)
        s = np.asarray(Image.fromarray(a[..., 3]).resize((T.NSIZE, T.NSIZE), Image.LANCZOS))
        n = slopes(s, 9)
        n[..., 1] = 1 - n[..., 1]
        n[..., 2] = 0.2
        Image.fromarray((n * 255 + 0.5).astype(np.uint8)).save(f"{T.ROOT}/assets/textures/tundra/{name}.nrm.webp", quality=94, method=6)
    # the decking: sound boards in the upper half, worn ones in the lower; the shader cuts it into planks (`pave`), each its own window
    halves = []
    for k, level in ((0, 0.17), (1, 0.115)):
        a = T.wrap_x(cell("wood", k, False))
        a = np.ascontiguousarray(T.wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2))
        a = np.dstack([np.asarray(Image.fromarray(a[..., c]).resize((T.SIZE, T.SIZE), Image.LANCZOS)) for c in range(3)])[: T.SIZE // 2]
        c = even(np.clip(lin(np.clip(a, 0, 255) / 255), 1e-4, 1), 0.6)
        halves.append(c * level / c.mean())
    save(to8(np.vstack(halves)), "timber", 1.6)
    a = tile(cell("wood", 3, False))
    save(to8(even(np.clip(lin(np.clip(a, 0, 255) / 255), 1e-4, 1), 0.7)), "ochre", 1.2)
