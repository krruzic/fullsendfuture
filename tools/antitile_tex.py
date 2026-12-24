#!/usr/bin/env python3
"""Anti-tiling sources (docs/handoff/antitile.md): cuts the jointless slab sheets (runs/gen/anti_*.png, quadrants TL TR
BL BR) into assets/textures/<arena>/<layer>.webp, seamless, each brought to the mean colour of the jointed layer it
replaces (so the layer's tint / gain in data/textures.json still hold). The joints are drawn by the arena shader
(`pave`). Then: python3 tools/textures.py --pack <arena>.

  python3 tools/antitile_tex.py [sheet ...]
"""
import os, subprocess, sys
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import textures as T

# sheet -> per quadrant (arena, layer, mean sRGB of the layer it replaces) or None
SHEETS = {
    "anti_a": [
        None,
        ("plaza", "travertine", "D1C0A2"),
        ("melee", "floor", "538278"),
        ("atomic", "floor", "6B675D"),
    ],
    "plaza_p1": [("plaza", "floor", ""), ("plaza", "band", ""), ("plaza", "asphalt", ""), ("plaza", "carpark", "")],
    # (HIRISE's decks are the same sealed concrete: assets/textures/hirise/floor.webp is a copy of plaza/carpark)
    "anti_dirt": [("stadium", "floor", "4A3A2E"), ("stadium", "churn", "54402F"), ("stadium", "mud", "33281F"), None],
    "anti_asphalt": [
        ("downtown", "street", "636360"),
        ("roadkill", "floor", "434A4E"),
        ("shared", "patch", "1E1F22"),
        ("hirise", "roof", "3E3E3C"),
    ],
    "anti_snow": [("tundra", "floor", "B6C2C9"), ("tundra", "snow", "D4DFE6"), None, ("melee", "worn", "5E7774")],
    "plaza_p2": [("plaza", "ramp", ""), ("plaza", "tactile", ""), ("plaza", "drain", ""), ("plaza", "setts", "")],
    # quality pass 2: Plaza's walls (granite cladding and its rain-streaked state, cast concrete, a hedge's side)
    "plaza_w1": [
        ("plaza", "cladding", "A2A3A6"),
        ("plaza", "stained", "9C9EA2"),
        ("plaza", "cast", "B0AEA8"),
        ("plaza", "hedge", ""),
    ],
}


def period(prof):
    """Fundamental period (px) of a 1-D profile, by autocorrelation."""
    x = prof - prof.mean()
    ac = np.correlate(x, x, "full")[len(x) - 1 :]
    ac /= ac[0]
    lo = max(8, len(x) // 40)
    k = lo + int(np.argmax(ac[lo : len(x) // 2]))
    # the first strong peak (a multiple of the period scores as well: take the shortest within 8 % of the best)
    for j in range(lo, k):
        if ac[j] > ac[k] * 0.92 and ac[j] >= ac[j - 1] and ac[j] >= ac[j + 1]:
            return j
    return k


def periodic(img):
    """Crop a regular pattern (studs, slots, setts) to a whole number of its periods on both axes, starting where
    the two edges match best, so it wraps without a doubled or cut row."""
    a = np.asarray(img.convert("L"), dtype=np.float32)
    box = [0, 0, a.shape[1], a.shape[0]]
    for ax in (0, 1):
        prof = a.mean(axis=ax)
        p = period(prof)
        n = (len(prof) - p // 2) // p
        span = n * p
        best = min(range(0, len(prof) - span), key=lambda o: float(np.abs(a.take(o, axis=1 - ax) - a.take(o + span, axis=1 - ax)).mean()) + abs(o - (len(prof) - span) / 2) * 0.002)
        box[ax], box[ax + 2] = best, best + span
        print(f"    period {p} px x {n}")
    return img.crop(box)


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def srgb(a):
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, None) ** (1 / 2.4) - 0.055)


def match(img, hexc):
    """Scale each channel (in linear light) so the mean is the old layer's."""
    want = lin(np.array([int(hexc[i : i + 2], 16) / 255 for i in (0, 2, 4)]))
    a = lin(np.asarray(img, dtype=np.float32) / 255)
    a *= want / a.reshape(-1, 3).mean(axis=0)
    return Image.fromarray((np.clip(srgb(a), 0, 1) * 255 + 0.5).astype(np.uint8))


for sheet in sys.argv[1:] or SHEETS:
    img = Image.open(os.path.join(T.ROOT, "runs/gen", sheet + ".png")).convert("RGB")
    for spec, box in zip(SHEETS[sheet], T.cells(img)):
        if not spec:
            continue
        arena, layer, mean = spec
        lspec = T.group_cfg(arena)["layers"][layer]
        tile = img.crop(box)
        tile = periodic(tile).resize((T.SIZE, T.SIZE), Image.LANCZOS) if lspec.get("module") else T.seamless(tile)
        if mean:
            tile = match(tile, mean)
        alb = tile.copy()
        alb.putalpha(Image.fromarray((T.emissive(tile, lspec.get("emit")) * 255).astype(np.uint8)))
        out = os.path.join(T.ROOT, "assets/textures", arena, layer + ".webp")
        alb.save(out, quality=88, method=6, exact=True)
        print(f"{sheet} -> {arena}/{layer}: seam {T.seam_score(tile):.2f}")
