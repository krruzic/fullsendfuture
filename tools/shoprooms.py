#!/usr/bin/env python3
"""The shops' rooms (docs/decisions.md "Polish: Downtown"): for each front of the shopfront atlas (data/shops.json,
tools/shopfronts.py) the room behind its glass, so the arena shader can draw it by interior mapping instead of the
front's flat painting.

  python3 tools/shoprooms.py     # runs/gen/dt/room_<n>.png + mask_<n>.png -> public/textures/shoprooms.ktx2

Two Nano Banana 3 edits per shopfront sheet (runs/gen/shops/shops_<n>.png): room_<n> = the four interiors repainted
as box rooms in one-point perspective (back wall = the middle half of the cell), mask_<n> = the same sheet with every
pane of glass flat green. Atlas cell = the front's cell: rgb the room, alpha the glass.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shopfronts import CELL, CFG, quadrants
from textures import toktx

GEN = os.path.join(ROOT, "runs/gen/dt")


def build():
    shops = CFG["shops"]
    n = int(np.ceil(np.sqrt(len(shops))))
    atlas = Image.new("RGBA", (CELL * n, CELL * n))
    rooms, masks = {}, {}
    for i, s in enumerate(shops):
        k = s["sheet"]
        if k not in rooms:
            rooms[k] = Image.open(os.path.join(GEN, f"room_{k}.png")).convert("RGB")
            masks[k] = Image.open(os.path.join(GEN, f"mask_{k}.png")).convert("RGB")
        room = rooms[k].crop(quadrants(rooms[k])[s["cell"]]).resize((CELL, CELL), Image.LANCZOS)
        m = masks[k]
        a = np.asarray(m.crop(quadrants(m)[s["cell"]]).resize((CELL * 2, CELL * 2), Image.LANCZOS), np.float32) / 255
        g = np.clip((a[..., 1] - np.maximum(a[..., 0], a[..., 2]) - 0.25) / 0.3, 0, 1)
        # only the glazed band (kickplate to awning rail), never the sign or the piers
        h = g.shape[0]
        g[: int(h * (1 - 3.42 / 5.0))] = 0
        g[int(h * (1 - 0.3 / 5.0)) :] = 0
        al = Image.fromarray((g * 255).astype(np.uint8)).resize((CELL, CELL), Image.LANCZOS)
        room.putalpha(al)
        atlas.paste(room, ((i % n) * CELL, (i // n) * CELL))
        print(f"  {s['name']}: glass {g.mean() * 100:.0f}%")
    src = os.path.join(ROOT, "assets/textures/shops")
    atlas.save(os.path.join(src, "rooms.webp"), quality=92, method=6, exact=True)
    tool, lib = toktx()
    out = os.path.join(ROOT, "public/textures/shoprooms.ktx2")
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "atlas.png")
        atlas.save(p)
        subprocess.run(
            [tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "4", "--qlevel", "255", "--assign_oetf",
             "srgb", out, p],
            check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  public/textures/shoprooms.ktx2: {os.path.getsize(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    build()
