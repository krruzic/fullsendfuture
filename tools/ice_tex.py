#!/usr/bin/env python3
"""Tundra's river ice out of two fal sheets (runs/gen/ice_macro.png, ice_detail.png; prompts beside them): `ice`, the tile
seen close up, without anything large enough to be recognised at its repeat, brought to a mean linear albedo of 0.18
(the shader multiplies it over the sheet: arenaView.ts HAS_ICE); `icesheet`, the river's whole surface in one picture.
  python3 tools/ice_tex.py && python3 tools/textures.py --pack tundra"""
import os
import numpy as np
from PIL import Image
from textures import ROOT, SIZE, cells, even, seamless

OUT = os.path.join(ROOT, "assets/textures/tundra")


def save(img, name):
    img = img.convert("RGB")
    img.putalpha(0)
    img.save(os.path.join(OUT, name + ".webp"), quality=92, method=6, exact=True)


d = Image.open(os.path.join(ROOT, "runs/gen/ice_detail.png")).convert("RGB")
save(seamless(d.crop(cells(d)[0])), "ice")
even(os.path.join(OUT, "ice.webp"))
a = np.asarray(Image.open(os.path.join(OUT, "ice.webp")).convert("RGB"), dtype=np.float32) / 255
lin = a**2.2
lin *= 0.18 / lin.mean()
save(Image.fromarray((np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8)), "ice")

m = Image.open(os.path.join(ROOT, "runs/gen/ice_macro.png")).convert("RGB")
# (the river runs along x and is mirrored at its middle: only the other way has to wrap; doing both costs nothing)
save(seamless(m), "icesheet")
