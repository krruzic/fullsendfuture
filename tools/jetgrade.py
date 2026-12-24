#!/usr/bin/env python3
"""Melee's jet albedo grade (polish pass): the Tripo bake is a pale studio grey that washes out under the hangar's
teal light. assets/env/jet/albedo_raw.webp (jet_build.py's output, kept) -> public/models/arena/jet.webp: a contrast
curve about the mid grey (the two-tone camouflage and the panel lines separate), the orange livery saturated, dark
detail (intakes, nozzles, gear, canopy frame) deepened; alpha (lit parts) untouched. Run again after jet_build.py
(copy its output over albedo_raw.webp first)."""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = Image.open(os.path.join(ROOT, "assets/env/jet/albedo_raw.webp")).convert("RGBA")
a = np.asarray(src, dtype=np.float32) / 255
rgb, alpha = a[..., :3], a[..., 3:]
lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
# local contrast: panel lines and rivets against their surroundings
blur = np.asarray(src.convert("L").filter(ImageFilter.GaussianBlur(6)), dtype=np.float32) / 255
local = np.clip(lum - blur, -0.2, 0.2)
# tone curve: pale greys come down, the camouflage's two tones move apart
piv = 0.72
t = np.clip(piv + (lum - piv) * 1.35 + local * 1.5, 0, 1) ** 1.25
sat = rgb.max(axis=2) - rgb.min(axis=2)
chroma = rgb - lum[..., None]
k = np.where(sat > 0.12, 1.5, 0.9)[..., None]
out = np.clip(t[..., None] + chroma * k, 0, 1)
# the orange stays bright
orange = (sat > 0.2) & (rgb[..., 0] > rgb[..., 2] + 0.15)
out[orange] = np.clip(out[orange] * 1.12, 0, 1)
img = Image.fromarray((np.concatenate([out, alpha], axis=2) * 255 + 0.5).astype(np.uint8), "RGBA")
img.save(os.path.join(ROOT, "public/models/arena/jet.webp"), quality=90, method=6, exact=True)
print("public/models/arena/jet.webp", img.size)
