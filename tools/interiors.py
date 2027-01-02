#!/usr/bin/env python3
"""The rooms behind the windows (docs/handoff/interiors.md; src/view/interiors.ts): each room is a box in one-point
perspective (back wall = the middle half of the picture) in three pictures: the empty shell, and what stands in it on two
upright cards at depths of their own.

  python3 tools/interiors.py [--flat]     # assets/textures/rooms/{a,b,c}_{shell,cards}.webp -> public/textures/rooms_<set>_{shell,cards}.ktx2
                                 #   + data/interiors.json (rooms, the cards' depths, the panes of Downtown's fronts)

--flat: QUIK 24's window in the shopfront atlas as well (it is saved anew, with loss: only when its room changed).
Its counter is painted back into its shell (sheet c, first room): along a wall a card of it left bare shelves beside it.
Needs scipy (a venv will do). The sheets (4 x 4 rooms, Nano Banana 3, prompts in docs/handoff/interiors.md): a = the rooms of the shopfront atlas
(data/shops.json's order; QUIK 24's is in c), b = Station's shops and four rooms upstairs, c = flats, lofts, offices, a lobby.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textures import toktx

SRC = os.path.join(ROOT, "assets/textures/rooms")
N = 512
A = ["diner", "pawn", "laundry", "arcade", "parts", "noodles", "records", "barber", "pizza", "pharmacy", "radio",
     "donuts", "tattoo", "market", "tools", "tacos"]
B = ["bar", "clocks", "bakery", "tailor", "drinks", "books", "hats", "tobacco", "flowers", "cameras", "travel", "shoes",
     "office", "meeting", "living", "kitchen"]
C = ["quik", "hall", "bedroom", "oldkitchen", "tv", "dining", "study", "studio", "workshop", "store", "sewing", "print",
     "manager", "openplan", "board", "lobby"]
D = ["guest", "twin", "bunks", "suite", "sitting", "supper", "skis", "boots", "cafe", "range", "library", "radioroom", "billiards",
     "landing", "tickets", "stores"]
SHOPS = ["quik" if n == "market" else n for n in A]
# name: (the shells' size, the cards', the rooms)
SETS = {
    "downtown": (768, 512, SHOPS),
    "wall": (256, 256, ["hall", "bedroom", "oldkitchen", "tv", "dining", "study", "living", "kitchen", "studio", "workshop",
                        "store", "sewing", "print"]),
    "plaza": (512, 512, ["lobby", "manager", "openplan", "board", "office", "meeting"]),
    "lodge": (384, 384, D),
    "station": (256, 256, B + ["diner", "pawn", "radio", "tools", "parts", "quik", "bedroom", "oldkitchen", "dining", "study"]),
}


def cells(name, n=N):
    im = Image.open(os.path.join(SRC, name + ".webp")).convert("RGB")
    c = im.width // 4
    return [np.asarray(im.crop((x * c, y * c, x * c + c, y * c + c)).resize((n, n), Image.LANCZOS), np.float32) / 255
            for y in range(4) for x in range(4)]


yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N + 0.5 / N
FLOOR = (yy - 0.5 > np.abs(xx - 0.5)) & (yy > 0.75)


def room(shell, card, fine):
    """The shell with the cards' shadows on its floor, two cards (rgba), their depths (0 the glass .. 1 the back wall)."""
    green = card[..., 1] - np.maximum(card[..., 0], card[..., 2])
    solid = np.clip(1 - (green - 0.08) / 0.3, 0, 1)
    card = card.copy()
    card[..., 1] = np.minimum(card[..., 1], np.maximum(card[..., 0], card[..., 2]) + 0.06)
    # what the shell still shows (shelves on its walls) is no card
    diff = nd.uniform_filter(np.abs(card - shell).max(2), 9)
    new = nd.binary_opening((solid > 0.5) & (diff > 0.1), iterations=2)
    keep = np.zeros((N, N), bool)
    whole, n = nd.label(solid > 0.5)
    for i in range(1, n + 1):
        m = whole == i
        if m.sum() < 180:
            continue
        # a thing that is mostly not in the shell is whole; of one that partly is, what is new, its holes filled
        if new[m].mean() > 0.5:
            keep |= m
        else:
            q = nd.binary_fill_holes(nd.binary_closing(np.pad(new & m, 12), iterations=9)[12:-12, 12:-12]) & m
            big, k = nd.label(q)
            for j in range(1, k + 1):
                if (big == j).sum() > 700:
                    keep |= big == j
    lab, n = nd.label(keep)
    parts = []
    for i, box in enumerate(nd.find_objects(lab), 1):
        m = lab == i
        if m.sum() < 180:
            continue
        rows = np.where(m.any(0), N - np.argmax(m[::-1], 0), 0) / N  # each column's foot
        cols = np.where(m.any(0))[0]
        foot = rows[cols]
        if foot.max() < 0.6:
            parts.append((m, 0.45))  # it hangs
            continue
        z = np.clip(0.5 / np.maximum(foot - 0.5, 0.25) - 1, 0.05, 0.95)
        near, far = np.percentile(z, 12), np.percentile(z, 70)
        if far - near > 0.3 and len(cols) > 90:
            # a row along a wall: cut where it passes from the one card's place to the other's
            smooth = nd.median_filter(np.interp(np.arange(N), cols, z), 31)
            cut = (near + far) / 2
            for side in (smooth <= cut, smooth > cut):
                q = m & side[None, :]
                if q.sum() > 180:
                    parts.append((q, float(np.percentile(z[side[cols]], 45))))
        else:
            parts.append((m, float(np.percentile(z, 35))))
    zs = np.array([z for _, z in parts] or [0.3])
    w = np.array([m.sum() for m, _ in parts] or [1.0], np.float64)
    a, b = zs.min(), zs.max()
    for _ in range(12):
        g = np.abs(zs - a) <= np.abs(zs - b)
        a = float(np.average(zs[g], weights=w[g])) if g.any() else a
        b = float(np.average(zs[~g], weights=w[~g])) if (~g).any() else b
    if b - a < 0.08:
        b = a + 0.3
    out = []
    shade = np.zeros((N, N), np.float32)
    for k in range(2):
        m = np.zeros((N, N), bool)
        for q, z in parts:
            if (abs(z - a) <= abs(z - b)) == (k == 0):
                m |= q
        al = nd.gaussian_filter(m.astype(np.float32), 0.7) * np.where(nd.binary_erosion(m, iterations=2), 1, solid)
        al[:3] = al[-3:] = 0
        al[:, :3] = al[:, -3:] = 0
        # (colour carried out past the edge: no green, no black in the small copies)
        idx = nd.distance_transform_edt(~nd.binary_erosion(m, iterations=2) if m.any() else np.ones((N, N), bool),
                                        return_distances=False, return_indices=True)
        out.append(np.dstack([card[idx[0], idx[1]], al]))
        foot = m & ~np.roll(m, -10, 0)
        shade = np.maximum(shade, nd.gaussian_filter(foot.astype(np.float32), (8, 14)) * 3.6)
    dark = 1 - 0.5 * np.clip(shade, 0, 1) * FLOOR
    n = fine.shape[0]
    dark = np.asarray(Image.fromarray(dark.astype(np.float32)).resize((n, n), Image.BILINEAR))
    return fine * dark[..., None], out, [round(a, 3), round(b, 3)]


def panes():
    """The glass of each front of the atlas as rectangles in its cell [x0, y0, x1, y1, bars] (0..1, y up), out of the
    mask of the fronts' glass (painted from the fronts themselves)."""
    m = Image.open(os.path.join(ROOT, "assets/textures/shops/glass.webp")).convert("L")
    c, out = m.width // 4, []
    for i in range(16):
        g = np.asarray(m.crop((i % 4 * c, i // 4 * c, i % 4 * c + c, i // 4 * c + c))) > 128
        k = 6
        big = nd.binary_closing(np.pad(g, k), np.ones((7, 7)))[k:-k, k:-k]
        lab, _ = nd.label(big)
        rects = []
        for j, (sy, sx) in enumerate(nd.find_objects(lab), 1):
            q = lab[sy, sx] == j
            if q.sum() < 150 or sx.stop - sx.start < 5:
                continue
            # (rows and columns that are mostly glass: a door's handle or a shade cut into it does not count)
            r, s = np.where(q.mean(1) > 0.6)[0], np.where(q.mean(0) > 0.6)[0]
            if not len(r) or not len(s):
                continue
            x0, x1, y0, y1 = sx.start + s[0], sx.start + s[-1] + 1, sy.start + r[0], sy.start + r[-1] + 1
            bars = int(g[y0:y1, x0:x1].mean() < 0.9)
            rects.append([round(x0 / c, 4), round(1 - y1 / c, 4), round(x1 / c, 4), round(1 - y0 / c, 4), bars])
        out.append(rects)
    return out


def main():
    made = {}
    # --only=lodge: that set alone, the others' files and numbers as they are
    only = next((a[7:] for a in sys.argv if a.startswith("--only=")), None)
    for names, k in ((A, "a"), (B, "b"), (C, "c"), (D, "d")):
        for nm, s, f, q in zip(names, cells(k + "_shell"), cells(k + "_shell", 768), cells(k + "_cards")):
            if k == "d":
                # (pine from floor to ceiling swallows the light: every room to one level)
                g = float(np.clip(0.44 / f.mean(), 1, 1.9))
                s, f = (1 - (1 - np.clip(x, 0, 1)) ** g for x in (s, f))
                keep = q[..., 1] > np.maximum(q[..., 0], q[..., 2]) + 0.12
                q = np.where(keep[..., None], q, 1 - (1 - np.clip(q, 0, 1)) ** g)
            made[nm] = room(s, q, f)
            print(f"  {nm}: cards at {made[nm][2]}, {[round(float(c[..., 3].mean()) * 100) for c in made[nm][1]]}%")
    tool, lib = toktx()
    data = {"_about": "tools/interiors.py: rooms in the order of the arrays' layers with their cards' depths; the panes of the "
                      "shopfront atlas's fronts.", "sets": {}, "panes": panes()}
    with tempfile.TemporaryDirectory() as tmp:
        if only:
            data = json.load(open(os.path.join(ROOT, "data/interiors.json")))
        for arena, (big, small, names) in SETS.items():
            if only and arena != only:
                continue
            data["sets"][arena] = {n: made[n][2] for n in names}

            def save(a, size, f):
                im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
                im.resize((size, size), Image.LANCZOS).save(f)
                return f

            shells = [save(made[n][0], big, f"{tmp}/{arena}_s{i:02d}.png") for i, n in enumerate(names)]
            # (near cards first, then the far ones)
            cards = [save(made[n][1][k], small, f"{tmp}/{arena}_c{k}{i:02d}.png") for k in (0, 1) for i, n in enumerate(names)]
            for kind, files in (("shell", shells), ("cards", cards)):
                out = os.path.join(ROOT, f"public/textures/rooms_{arena}_{kind}.ktx2")
                subprocess.run([tool, "--t2", "--genmipmap", "--layers", str(len(files)), "--encode", "etc1s", "--clevel", "4",
                                "--qlevel", "230", "--assign_oetf", "srgb", out, *files], check=True,
                               env=dict(os.environ, LD_LIBRARY_PATH=lib))
                print(f"  {os.path.basename(out)}: {len(files)} layers, {os.path.getsize(out) / 1e6:.2f} MB")
    with open(os.path.join(ROOT, "data/interiors.json"), "w") as f:
        json.dump(data, f)
    if "--flat" in sys.argv:
        flat_front(made["quik"])


def flat_front(r):
    """QUIK 24's window in the flat atlas (LOW, MOBILE and the shops far away): the new room, seen straight on."""
    path = os.path.join(ROOT, "assets/textures/shops/atlas.webp")
    atlas = Image.open(path).convert("RGBA")
    c, i = atlas.width // 4, 13
    x, y = i % 4 * c, i // 4 * c
    pic = np.asarray(Image.fromarray((np.clip(r[0], 0, 1) * 255).astype(np.uint8)).resize((N, N), Image.LANCZOS), np.float32) / 255
    for q in reversed(r[1]):
        pic = pic * (1 - q[..., 3:]) + q[..., :3] * q[..., 3:]
    pic = Image.fromarray((np.clip(pic, 0, 1) * 255).astype(np.uint8)).resize((round(c * 0.904), round(c * 0.9)), Image.LANCZOS)
    cell = atlas.crop((x, y, x + c, y + c))
    laid = cell.convert("RGB")
    laid.paste(pic, (round(c * 0.048), round(c * 0.09)))
    m = Image.open(os.path.join(ROOT, "assets/textures/shops/glass.webp")).convert("L")
    m = m.resize(atlas.size, Image.LANCZOS).crop((x, y, x + c, y + c))
    rgb = Image.composite(laid, cell.convert("RGB"), m)
    rgb.putalpha(cell.split()[3])
    atlas.paste(rgb, (x, y))
    atlas.save(path, quality=95, method=6, exact=True)
    tool, lib = toktx()
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "atlas.png")
        atlas.save(p)
        subprocess.run([tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "4", "--qlevel", "255", "--assign_oetf",
                        "srgb", os.path.join(ROOT, "public/textures/shops.ktx2"), p], check=True,
                       env=dict(os.environ, LD_LIBRARY_PATH=lib))


if __name__ == "__main__":
    main()
