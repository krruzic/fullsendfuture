"""The broadcast front end's small art kit (public/ui2), from art we already have (no new generation):
- brands/<id>.webp: the 28 made-up sponsors (runs/gen/ads/logo1.png, logo2.png: 4 x 4 grids in brands.md order),
  for the ticker and sponsor bugs;
- plans.png: the nine arena plans as white line art on transparent (eight from public/ui/arenas_l.png, HIRISE's
  drawn here), 9 x 256 px;
- liveries.png: the eight livery masks as white on transparent (public/models/cars/liveries.webp), 8 x 192 x 96.
Usage: python3 tools/ui2kit.py"""
import os

import numpy as np
from PIL import Image

OUT = "public/ui2"
BRANDS = [
    "hypergrip", "roadhound", "vulcore", "zephyr", "slipstream", "nitra", "pulse", "helionex", "sparkwell", "igniq",
    "novacola", "zapra", "razorbolt", "torquebarn", "axleworks", "stopline", "whirlboost", "thunderpipe",
    "bumperguard", "crashcove", "kronodyne", "turbolux", "aerovance", "voltex", "omnitek", "lumenx", "glidewax",
    "pitstop49",
]
ARENAS = ["stadium", "melee", "tundra", "atomic", "downtown", "plaza", "roadkill", "dungeon"]


def brands():
    os.makedirs(f"{OUT}/brands", exist_ok=True)
    k = 0
    for sheet in ["logo1", "logo2"]:
        L = Image.open(f"runs/gen/ads/{sheet}.png").convert("RGBA")
        W, H = L.size
        for row in range(4):
            for col in range(4):
                if k >= len(BRANDS):
                    break
                c = L.crop((col * W // 4, row * H // 4, (col + 1) * W // 4, (row + 1) * H // 4))
                bb = c.getchannel("A").point(lambda v: 255 if v > 20 else 0).getbbox()
                if not bb:
                    continue
                c = c.crop(bb)
                c.thumbnail((360, 200), Image.Resampling.LANCZOS)
                c.save(f"{OUT}/brands/{BRANDS[k]}.webp", quality=88, method=6)
                k += 1


def hirise_plan():
    """The ninth plan (HIRISE has no sheet art): the car park's deck drawn here in the others' line weight: the
    corkscrew in the south-west corner, the atrium with the lift, the three straight ramps, the corner cores."""
    from PIL import ImageDraw

    S = 4
    im = Image.new("L", (256 * S, 256 * S), 0)
    d = ImageDraw.Draw(im)
    k = 220 / 133 * S
    ox, oy = 128 * S, 128 * S
    P = lambda x, z: (ox + x * k, oy - z * k)
    w = 4 * S
    d.rectangle([P(-66.5, 44.5), P(66.5, -44.5)], outline=255, width=w + S)
    d.rectangle([P(-66, -6), P(-28, -44)], outline=255, width=w)
    for r in (18, 8):
        d.ellipse([P(-47 - r, -25 + r), P(-47 + r, -25 - r)], outline=255, width=w)
    d.rectangle([P(4, 9), P(26, -9)], outline=255, width=w)
    d.rectangle([P(-6, 5), P(4, -5)], fill=255)
    for x0, x1, z0, z1, n in ((54, 66, -20, 20, 0), (6, 46, 32, 44, 1), (-40, 0, 32, 44, 1)):
        d.rectangle([P(x0, z1), P(x1, z0)], outline=255, width=w)
        for i in range(1, 5):
            if n:
                x = x0 + (x1 - x0) * i / 5
                d.line([P(x, z0), P(x, z1)], fill=255, width=S * 2)
            else:
                z = z0 + (z1 - z0) * i / 5
                d.line([P(x0, z), P(x1, z)], fill=255, width=S * 2)
    for sx, sz, leg in ((1, 1, 13), (1, -1, 10), (-1, 1, 13)):
        d.polygon([P(sx * 66.5, sz * 44.5), P(sx * (66.5 - leg), sz * 44.5), P(sx * 66.5, sz * (44.5 - leg))], fill=255)
    a = im.resize((256, 256), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (256, 256), (255, 255, 255, 0))
    out.putalpha(a)
    return out


def plans():
    src = Image.open("public/ui/arenas_l.png").convert("RGBA")
    s = src.height
    sheet = Image.new("RGBA", (256 * 9, 256))
    for i in range(8):
        a = np.asarray(src.crop((i * s, 0, i * s + s, s))).astype(float)
        w = np.clip((a[..., :3].min(axis=2) - 120) / 100, 0, 1) * (a[..., 3] / 255)
        o = np.zeros(a.shape, np.uint8)
        o[..., :3] = 255
        o[..., 3] = (w * 255).astype(np.uint8)
        sheet.paste(Image.fromarray(o).resize((256, 256), Image.Resampling.LANCZOS), (i * 256, 0))
    sheet.paste(hirise_plan(), (8 * 256, 0))
    sheet.save(f"{OUT}/plans.png", optimize=True)


def liveries():
    L = Image.open("public/models/cars/liveries.webp").convert("L")
    sheet = Image.new("RGBA", (192 * 8, 96))
    for i in range(8):
        c = L.crop(((i % 2) * 512, (i // 2) * 256, (i % 2 + 1) * 512, (i // 2 + 1) * 256))
        c = c.crop(c.getbbox() or (0, 0, 512, 256))
        c.thumbnail((184, 88), Image.Resampling.LANCZOS)
        o = Image.new("RGBA", c.size, (255, 255, 255, 0))
        o.putalpha(c)
        sheet.paste(o, (i * 192 + (192 - c.width) // 2, (96 - c.height) // 2))
    sheet.save(f"{OUT}/liveries.png", optimize=True)


os.makedirs(OUT, exist_ok=True)
brands()
plans()
liveries()
print("public/ui2 written")
