#!/usr/bin/env python3
"""Road Kill's extra textures from its sheet C (runs/gen/roadkill_c.png, tools/prompts/roadkill_c.txt):

  python3 tools/roadkill_tex.py   then  python3 tools/textures.py --pack roadkill

- assets/textures/roadkill/container.webp: the container side (wrapped left to right only: its top and bottom rails
  stay where they are; one repeat = one container height).
- public/textures/roadkill_dress.webp: ground stamps for src/view/roadkillDress.ts, as multipliers round mid grey
  (drawn dst x 2 x stamp: 0.5 = no change): the wall-foot dirt strip (1024 x 256, wraps left to right, fades out
  downward), a storm drain (512, feathered into the asphalt; the sheet's manhole cover is not used: the
  generator scratched letter-like marks into it).
- Quality pass 2, from runs/gen/roadkill_q2.png (tools/prompts/roadkill_q2.txt): assets/textures/roadkill/panel.webp
  and panelb.webp (jointless precast concrete, clean and stained: the shader draws the panel joints, `pave`),
  deck.webp (the sealed concrete of plaza/carpark: the decks' lane paint is in the dressing now), and two more
  stamps in the dress atlas: a manhole cover (no marks on this one) and a steel utility hatch.
"""
import os, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textures import ROOT, cells, seamless, wrap_x  # noqa: E402
from facades import blur  # noqa: E402

img = Image.open(os.path.join(ROOT, "runs/gen/roadkill_c.png")).convert("RGB")
Q = [img.crop(b) for b in cells(img)]


def arr(im):
    return np.asarray(im, np.float32) / 255


# container
a = wrap_x(arr(Q[0]) * 255)
Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).convert("RGBA").save(
    os.path.join(ROOT, "assets/textures/roadkill/container.webp"), quality=90, method=6, exact=True
)

atlas = np.full((1024, 1024, 3), 0.5, np.float32)


def ratio(a, ref):
    """Multiplier against the stamp's own clean asphalt (ref rgb), softly limited to 0..1 round 0.5."""
    return np.clip(a / ref * 0.5, 0.03, 1.0)


# wall-foot dirt: the top band of the swatch, below the wall's own lip
d = arr(Q[2])
h, w, _ = d.shape
ref = d[int(h * 0.6) :, :].reshape(-1, 3).mean(0)
band = d[int(h * 0.055) : int(h * 0.055) + w // 4]
band = wrap_x(band * 255) / 255
band = np.asarray(Image.fromarray((band * 255).astype(np.uint8)).resize((1024, 256), Image.LANCZOS), np.float32) / 255
m = ratio(band, ref)
# keep the dirt (what differs from asphalt), drop the asphalt's own grain; a damp dark line at the wall; fade down
dev = blur(np.abs(band - blur(band, 6)).mean(2), 2)
keep = np.clip((np.abs(m - 0.5).mean(2) * 6 + dev * 5), 0, 1)
fade = np.clip(1.15 - np.linspace(0, 1, 256) ** 1.2 * 1.15, 0, 1)[:, None]
damp = 1 - 0.6 * np.exp(-np.linspace(0, 1, 256) * 6)[:, None]
m = np.clip(0.5 + (m - 0.5) * 2.4 * ((0.5 + 0.5 * keep) * fade)[..., None], 0.02, 1)
m = m * (1 - (1 - damp) * 1.0)[..., None]
atlas[0:256] = m


def stamp(q, box, x0, y0, round_, clean=None, gain=1.0, bias=0.0):
    a = arr(q)
    hh, ww, _ = a.shape
    bx = [int(box[0] * ww), int(box[1] * hh), int(box[2] * ww), int(box[3] * hh)]
    c = a[bx[1] : bx[3], bx[0] : bx[2]]
    ref = np.concatenate([a[: int(hh * 0.15)].reshape(-1, 3), a[int(hh * 0.9) :].reshape(-1, 3)]).mean(0)
    c = np.asarray(Image.fromarray((c * 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS), np.float32) / 255
    if clean:
        c = clean(c)
    m = np.clip(0.5 + (ratio(c, ref) - 0.5) * gain + bias, 0.03, 1.0)
    yy, xx = np.mgrid[0:512, 0:512].astype(np.float32) / 511 * 2 - 1
    r = np.sqrt(xx**2 + yy**2) if round_ else np.maximum(np.abs(xx), np.abs(yy))
    f = np.clip((1.0 - r) / 0.2, 0, 1)[..., None]
    atlas[y0 : y0 + 512, x0 : x0 + 512] = 0.5 + (m - 0.5) * f


def no_marks_frame(c):
    """Same for the grating's side frames: each column takes its own median (plain cast steel)."""
    c = c.copy()
    for x0, x1 in ((0.25, 0.325), (0.745, 0.825)):
        xs = slice(int(x0 * 512), int(x1 * 512))
        ys = slice(int(0.2 * 512), int(0.9 * 512))
        med = np.median(c[ys, xs], axis=0, keepdims=True)
        c[ys, xs] = med + (np.random.default_rng(5).random(c[ys, xs].shape[:2])[..., None] - 0.5) * 0.04
    return c


stamp(Q[3], (0.585, 0.285, 0.965, 0.665), 512, 256, False, no_marks_frame)

# quality pass 2
Image.MAX_IMAGE_PIXELS = None
q2 = Image.open(os.path.join(ROOT, "runs/gen/roadkill_q2.png")).convert("RGB")
Q2 = [q2.crop(b) for b in cells(q2)]
for q, name in ((Q2[0], "panel"), (Q2[1], "panelb")):
    seamless(q).convert("RGBA").save(
        os.path.join(ROOT, "assets/textures/roadkill", name + ".webp"), quality=88, method=6, exact=True
    )
deck = Image.open(os.path.join(ROOT, "assets/textures/plaza/carpark.webp"))
deck.save(os.path.join(ROOT, "assets/textures/roadkill/deck.webp"), quality=88, method=6, exact=True)
# the atlas grows to 2048 wide (the dirt strip still wraps over the whole width): manhole at x 0, hatch at x 1024
wide = np.full((1024, 2048, 3), 0.5, np.float32)
wide[0:256] = np.asarray(
    Image.fromarray((np.clip(atlas[0:256], 0, 1) * 255 + 0.5).astype(np.uint8)).resize((2048, 256), Image.LANCZOS),
    np.float32,
) / 255
wide[256:768, 512:1024] = atlas[256:768, 512:1024]
atlas = wide
# (cast iron and worn plate sit close to the asphalt's own value: their relief is pushed, the iron darkened)
stamp(Q2[2], (0.04, 0.04, 0.96, 0.96), 0, 256, True, gain=2.6, bias=-0.1)
stamp(Q2[3], (0.03, 0.03, 0.97, 0.97), 1024, 256, False, gain=3.0, bias=0.1)
out = os.path.join(ROOT, "public/textures/roadkill_dress.webp")
Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, quality=90, method=6)
print(out, os.path.getsize(out) // 1024, "KB")
