#!/usr/bin/env python3
"""HIRISE's lift deck texture: the NB3 top-down plate (runs/gen/hirise_liftdeck.png, prompt in runs/gen/prompts) with
LIFT and the load limit stencilled on it in Big Shoulders Display, worn -> public/models/arena/hirise_liftdeck.webp.
python3 tools/hirise_liftdeck.py   (needs PIL, numpy, fontTools + brotli for the woff2)"""
import os

import numpy as np
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2048
TTF = "/tmp/opencode/hirise_bs.ttf"
os.makedirs(os.path.dirname(TTF), exist_ok=True)
f = TTFont(os.path.join(ROOT, "assets/fonts/BigShouldersDisplay.woff2"))
f.flavor = None
f.save(TTF)


def stencil(text, px):
    fo = ImageFont.truetype(TTF, px)
    fo.set_variation_by_axes([900])
    t = Image.new("L", (S, px + 40), 0)
    d = ImageDraw.Draw(t)
    bb = d.textbbox((0, 0), text, font=fo)
    d.text(((S - (bb[2] - bb[0])) / 2 - bb[0], 20 - bb[1]), text, font=fo, fill=255)
    return t


im = Image.open(os.path.join(ROOT, "runs/gen/hirise_liftdeck.png")).convert("RGB").resize((S, S), Image.LANCZOS)
layer = Image.new("L", (S, S), 0)
layer.paste(stencil("LIFT", 340), (0, 320))
layer.paste(stencil("MAX 6 000 KG  ·  2 CARS", 100), (0, 700))
layer = Image.fromarray(np.maximum(np.asarray(layer), np.asarray(layer.rotate(180))))
rng = np.random.default_rng(7)
n = rng.random((S // 8, S // 8))
n = np.asarray(Image.fromarray((n * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC)).astype(float) / 255
fine = rng.random((S, S))
al = np.asarray(layer).astype(float) / 255
al *= np.clip((n - 0.1) * 3, 0.55, 1) * np.where(fine > 0.07, 1, 0.45)
base = np.asarray(im).astype(float)
lum = base.mean(axis=2, keepdims=True) / 255
paint = np.array([244, 200, 44.0]) * (0.6 + 0.55 * lum)
out = base * (1 - al[..., None] * 0.94) + paint * al[..., None] * 0.94
Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(
    os.path.join(ROOT, "public/models/arena/hirise_liftdeck.webp"), quality=90
)
print("public/models/arena/hirise_liftdeck.webp")
