#!/usr/bin/env python3
"""Shopfront atlas (data/shops.json, docs/decisions.md "Textures 2"): 16 made-up shops, one front per cell of a 4 x 4
atlas (cell = 6.25 m x 5 m), used by Downtown's shop band and the city surroundings' street-level shops.

  python3 tools/shopfronts.py template     # runs/gen/shops/template_<n>.png + prompt_<n>.txt (send with pnpm fal)
  python3 tools/shopfronts.py build        # paintings -> signs drawn from our fonts -> public/textures/shops.ktx2

The fronts are Nano Banana 3 paintings on a layout template (kickplate, glazing, door, transom, awning rail, a flat
black sign fascia), so every cell has the same bands at the same heights. The fascia is then painted over by this
tool: a sign panel with the shop's name in one of our fonts (assets/fonts), lit as a box sign, neon tubes or channel
letters, so no AI lettering survives. Albedo alpha = emissive mask (lit interiors, transom, sign light).
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = json.load(open(os.path.join(ROOT, "data/shops.json")))
GEN = os.path.join(ROOT, "runs/gen/shops")
CW, CH = CFG["cell"]["w"], CFG["cell"]["h"]
# bands, metres from the pavement
KICK, GLAZE, TRANSOM, RAIL, FASCIA, TOP = 0.45, 2.9, 3.35, 3.6, 4.6, 5.0
PIER = 0.3
CELL = 512  # atlas cell (px)

KIND = {
    "diner": "a chrome diner counter with red stools, booths along the window, a pie case, black and white checker floor, warm light",
    "pawn shop": "glass display cases of watches and jewellery, electric guitars and saxophones hanging on the back wall, a half-raised steel security grille over the upper window, yellowish light",
    "laundromat": "rows of white front-loading washers, stacked steel dryers along the back wall, orange plastic chairs, bright cool fluorescent light",
    "arcade": "rows of upright arcade cabinets with glowing abstract colourful screens, a dark interior lit purple and cyan by the screens",
    "auto parts": "tall shelves of plain coloured boxes of parts, stacked tyres and chrome exhaust pipes in the window, unlabelled oil cans, a counter, bright fluorescent light",
    "noodle bar": "a wooden counter with stools, steaming pots behind it, hanging red paper lanterns, a plain dark blue cloth curtain over the top of the door, warm light",
    "record shop": "wooden bins of vinyl records, framed abstract art prints on the walls, a turntable on the counter, warm light",
    "barber": "two red leather barber chairs facing big mirrors, white tiled walls, a red white and blue striped barber pole beside the door, warm light",
    "pizzeria": "a counter with whole pizzas under heat lamps, a glowing brick pizza oven at the back, tables with red and white checked cloths",
    "pharmacy": "bright white aisles of shelves with small plain coloured boxes, a counter at the back, very bright cool light, sliding double glass doors",
    "electronics": "walls of old CRT televisions showing coloured abstract pictures, radios and hi-fi on shelves, cool blue light",
    "donut shop": "a glass display case of rows of glazed donuts in pastel colours, pink and white tiled walls, bright light",
    "tattoo parlour": "dark red walls covered with small framed pictures of roses, swallows and skulls, a black tattoo chair, red light",
    "convenience store": "bright shelves of snacks and glass-door drinks fridges full of coloured bottles, a counter, fluorescent light, a few plain coloured poster boards on the glass",
    "hardware store": "shelves of tools, paint tins and rope, ladders, rakes and a wheelbarrow in the window, warm light, wooden floor",
    "taqueria": "a counter with a griddle, colourful cut-paper bunting hanging from the ceiling, painted tiles, warm orange light",
}


def cell_px(w, h):
    return w / CW, h / CH


def door_spans(door):
    """Door spans across the glazed width (m from the cell's left edge)."""
    dw = 1.15
    if door == "l":
        return [(PIER + 0.35, PIER + 0.35 + dw)]
    if door == "r":
        return [(CW - PIER - 0.35 - dw, CW - PIER - 0.35)]
    if door == "lr":
        return [(CW / 2 - 1.2, CW / 2 + 1.2)]
    return [(CW / 2 - dw / 2, CW / 2 + dw / 2)]


def draw_template(d, x0, y0, w, h, shop):
    sx, sy = cell_px(w, h)
    Y = lambda m: y0 + h - m * sy  # metres up -> px
    X = lambda m: x0 + m * sx
    d.rectangle([x0, y0, x0 + w, y0 + h], fill=(120, 110, 104))  # wall / piers
    d.rectangle([X(PIER), Y(KICK), X(CW - PIER), Y(0)], fill=(70, 70, 74))  # kickplate
    d.rectangle([X(PIER), Y(GLAZE), X(CW - PIER), Y(KICK)], fill=(170, 196, 214))  # display glass
    for a, b in door_spans(shop["door"]):
        d.rectangle([X(a), Y(2.6), X(b), Y(0)], fill=(96, 120, 140))  # door
    d.rectangle([X(PIER), Y(TRANSOM), X(CW - PIER), Y(GLAZE)], fill=(200, 214, 224))  # transom
    d.rectangle([X(PIER - 0.1), Y(RAIL), X(CW - PIER + 0.1), Y(TRANSOM)], fill=(40, 40, 44))  # awning rail
    d.rectangle([X(PIER - 0.1), Y(FASCIA), X(CW - PIER + 0.1), Y(RAIL)], fill=(0, 0, 0))  # sign fascia
    d.rectangle([x0, Y(TOP), x0 + w, Y(FASCIA + 0.12)], fill=(150, 140, 130))  # cornice


def sheet_shops(n):
    return sorted([s for s in CFG["shops"] if s["sheet"] == n], key=lambda s: s["cell"])


def template(n):
    os.makedirs(GEN, exist_ok=True)
    W, H = 4096, 3276
    g = 24
    im = Image.new("RGB", (W, H), (0, 0, 0))
    d = ImageDraw.Draw(im)
    cw, ch = (W - g) // 2, (H - g) // 2
    shops = sheet_shops(n)
    for s in shops:
        cx, cy = s["cell"] % 2, s["cell"] // 2
        draw_template(d, cx * (cw + g), cy * (ch + g), cw, ch, s)
    im.save(os.path.join(GEN, f"template_{n}.png"))
    pos = ["Top-left", "Top-right", "Bottom-left", "Bottom-right"]
    doors = {"l": "on the left", "r": "on the right", "c": "in the middle", "lr": "a wide double door in the middle"}
    lines = [
        f"- {pos[s['cell']]}: a {s['kind']}: {KIND[s['kind']]}. Its door is {doors[s['door']]}." for s in shops
    ]
    prompt = (
        "The first image is a flat colour LAYOUT TEMPLATE of four ground-floor shopfronts in a 2x2 grid, separated by "
        "black gutters. Repaint it as four detailed, photo-sourced game textures of city shopfronts at night, keeping "
        "EXACTLY the template's layout, proportions and band heights in every quadrant: masonry piers at both sides, a "
        "dark low kickplate, big display windows and the door where the template has them (glass and door frames in "
        "painted metal or wood, matching the shop), a row of small transom windows above, a dark metal awning rail, "
        "then the BLACK band (the sign fascia) which must stay PLAIN FLAT MATTE BLACK, completely empty, and a stone "
        "cornice at the top.\n\n"
        "Strict front-on orthographic elevation (no perspective, no vanishing lines, no street, no pavement, no sky, "
        "no awnings, no people, no cars), even neutral exterior light, and through the glass a deep, detailed, "
        "brightly lit interior seen straight on:\n"
        + "\n".join(lines)
        + "\n\nABSOLUTELY NO TEXT: no letters, words, numbers, logos, symbols, signs, price tags, labels or writing "
        "anywhere in the image, not on the glass, the door, the boxes, the posters, the screens or the walls; every "
        "poster, box, label and screen is blank or a picture. Style: the late-1990s arcade racer San Francisco Rush "
        "2049 rendered modern: grimy, weathered, rich saturated colour, chunky readable detail, crisp. The second "
        "image is only a mood reference for the city (colour, grime), do not copy it."
    )
    open(os.path.join(GEN, f"prompt_{n}.txt"), "w").write(prompt)
    print(f"runs/gen/shops/template_{n}.png, prompt_{n}.txt")


def quadrants(img):
    """The four cells of a 2x2 sheet, split at the dark gutters near the middle."""
    a = np.asarray(img.convert("L"), dtype=np.float32)
    h, w = a.shape

    def split(profile, n):
        lo, hi = int(n * 0.44), int(n * 0.56)
        seg = profile[lo:hi]
        k = int(np.argmin(seg))
        a, b = k, k
        while a > 0 and seg[a - 1] < seg[k] + 10:
            a -= 1
        while b < len(seg) - 1 and seg[b + 1] < seg[k] + 10:
            b += 1
        return lo + a, lo + b + 1

    x0, x1 = split(a.mean(axis=0), w)
    y0, y1 = split(a.mean(axis=1), h)
    m = 4
    return [(m, m, x0 - m, y0 - m), (x1 + m, m, w - m, y0 - m), (m, y1 + m, x0 - m, h - m), (x1 + m, y1 + m, w - m, h - m)]


def fascia(cell):
    """The sign band: the template's (the paintings keep it to a few px)."""
    w, h = cell.size
    return (int(w * (PIER - 0.1) / CW), int(h * (TOP - FASCIA) / CH), int(w * (CW - PIER + 0.1) / CW), int(h * (TOP - RAIL) / CH) - int(h * 0.012))


def fascia_found(cell):
    """The flat dark sign band the painting kept: (x0, y0, x1, y1) in px."""
    a = np.asarray(cell.convert("L"), dtype=np.float32)
    h, w = a.shape
    rows = np.median(a[: h // 2, int(w * 0.15) : int(w * 0.85)], axis=1)
    thr = rows.min() + 22
    dark = rows < thr
    best, run, start = (0, 0, 0), 0, 0
    for y, d in enumerate(dark):
        if d:
            if run == 0:
                start = y
            run += 1
            if run > best[0]:
                best = (run, start, y)
        else:
            run = 0
    _, y0, y1 = best
    band = a[y0 : y1 + 1]
    cols = np.median(band, axis=0) < thr + 6
    xs = np.where(cols)[0]
    return int(xs.min()), int(y0), int(xs.max()), int(y1)


def font(spec, px):
    f = ImageFont.truetype(os.path.join(ROOT, "assets/fonts", spec[0]), px)
    if spec[1]:
        axes = f.get_variation_axes()
        vals = []
        for ax in axes:
            nm = ax["name"].decode() if isinstance(ax["name"], bytes) else ax["name"]
            vals.append(spec[1] if nm == "Weight" else ax["default"])
        f.set_variation_by_axes(vals)
    return f


def rgb(c):
    c = c.lstrip("#")
    return tuple(int(c[i : i + 2], 16) for i in (0, 2, 4))


def fit_text(spec, text, maxw, maxh, track=0.0):
    """The largest font size whose text fits maxw x maxh; returns (font, width, height, top offset)."""
    lo, hi = 8, int(maxh * 1.6)
    best = None
    while lo <= hi:
        mid = (lo + hi) // 2
        f = font(spec, mid)
        l, t, r, b = f.getbbox(text)
        tw = r - l + track * mid * max(0, len(text) - 1)
        if tw <= maxw and b - t <= maxh:
            best = (f, tw, b - t, t, l)
            lo = mid + 1
        else:
            hi = mid - 1
    return best


def draw_text(img, xy, text, f, fill, track=0.0):
    d = ImageDraw.Draw(img)
    x, y = xy
    if not track:
        d.text((x, y), text, font=f, fill=fill)
        return
    sz = f.size
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + track * sz


def sign(cell, emit, box, shop):
    """Paint the shop's sign over the fascia: panel, frame, name (+ a smaller second line), its light."""
    x0, y0, x1, y1 = box
    w, h = cell.size
    pad = int(h * 0.004)
    x0, y0, x1, y1 = max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)
    bw, bh = x1 - x0, y1 - y0
    panel, letters, glow = (rgb(c) for c in shop["sign"])
    style = shop["style"]
    rng = np.random.default_rng(abs(hash(shop["name"])) % 2**32)
    # the panel: colour with a soft top-to-bottom falloff, a little grime, a darker frame
    p = np.ones((bh, bw, 3), np.float32) * np.array(panel, np.float32)
    grad = np.linspace(1.04, 0.9, bh, dtype=np.float32)[:, None, None]
    grime = 1 - 0.07 * np.asarray(
        Image.fromarray((rng.random((max(2, bh // 24), max(2, bw // 24))) * 255).astype(np.uint8)).resize(
            (bw, bh), Image.BICUBIC
        ),
        np.float32,
    )[:, :, None] / 255
    p = np.clip(p * grad * grime, 0, 255)
    fr = max(4, bh // 22)
    p[:fr] *= 0.45
    p[-fr:] *= 0.45
    p[:, :fr] *= 0.45
    p[:, -fr:] *= 0.45
    pimg = Image.fromarray(p.astype(np.uint8))
    e = np.zeros((bh, bw), np.float32)
    if style == "box":
        e[fr:-fr, fr:-fr] = 0.3
    # text block
    sub = shop.get("sub") or ""
    inner_w, inner_h = bw - 2 * fr - bw * 0.08, bh - 2 * fr - bh * 0.16
    nh = inner_h * (0.62 if sub else 0.86)
    name = fit_text(shop["font"], shop["name"], inner_w, nh, 0.02)
    subf = fit_text(["Archivo.woff2", 700], sub, inner_w * 0.8, inner_h * 0.2, 0.18) if sub else None
    gap = inner_h * 0.08 if sub else 0
    total = name[2] + (gap + subf[2] if subf else 0)
    ty = (bh - total) / 2
    mask = Image.new("L", (bw, bh), 0)
    nx = (bw - name[1]) / 2 - name[4]
    draw_text(mask, (nx, ty - name[3]), shop["name"], name[0], 255, 0.02)
    smask = Image.new("L", (bw, bh), 0)
    if subf:
        sx = (bw - subf[1]) / 2 - subf[4]
        draw_text(smask, (sx, ty + name[2] + gap - subf[3]), sub, subf[0], 255, 0.18)
    m = np.asarray(mask, np.float32) / 255
    sm = np.asarray(smask, np.float32) / 255
    out = np.asarray(pimg, np.float32)
    L, G = np.array(letters, np.float32), np.array(glow, np.float32)
    if style == "neon":
        # tubes: the letters' outline as a bright core with a soft halo on the dark panel
        sw = max(3, int(name[0].size * 0.07))
        edge = mask.filter(ImageFilter.MaxFilter(sw | 1))
        ring = np.clip(np.asarray(edge, np.float32) / 255 - np.asarray(mask.filter(ImageFilter.MinFilter(sw | 1)), np.float32) / 255, 0, 1)
        tube = np.clip(ring + m * 0.25, 0, 1)
        halo = np.asarray(Image.fromarray((tube * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(sw * 2.2)), np.float32) / 255
        core = np.minimum(L * 0.55 + 255 * 0.45, 255)
        out = out * (1 - np.clip(halo * 0.9, 0, 1)[..., None]) + G * np.clip(halo * 0.9, 0, 1)[..., None]
        out = out * (1 - tube[..., None]) + core * tube[..., None]
        out = out * (1 - sm[..., None]) + G * sm[..., None]
        e = np.maximum(e, np.maximum(np.maximum(tube, sm * 0.9), halo * 0.5))
    elif style == "channel":
        halo = np.asarray(mask.filter(ImageFilter.GaussianBlur(name[0].size * 0.12)), np.float32) / 255
        out = out * (1 - halo[..., None] * 0.5) + G * (halo[..., None] * 0.5)
        both = np.clip(m + sm, 0, 1)
        out = out * (1 - both[..., None]) + L * both[..., None]
        e = np.maximum(e, np.maximum(both * 0.95, halo * 0.25))
    else:
        both = np.clip(m + sm, 0, 1)
        out = out * (1 - both[..., None]) + L * both[..., None]
        e = e * (1 - both * 0.8)
    cell.paste(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)), (x0, y0))
    emit[y0:y1, x0:x1] = np.maximum(emit[y0:y1, x0:x1] * 0, e)


def interior(cell, box):
    """Lit interior / transom glow below the sign: bright, saturated-or-white pixels inside the glazed span."""
    a = np.asarray(cell.convert("RGB"), np.float32) / 255
    h, w, _ = a.shape
    lum = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    e = np.clip((lum - 0.22) / 0.4, 0, 1) ** 1.2 * 0.85
    region = np.zeros((h, w), np.float32)
    y_top = box[3] + int(h * 0.03)
    region[y_top : int(h * 0.93), int(w * 0.06) : int(w * 0.94)] = 1
    region = np.asarray(Image.fromarray((region * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)), np.float32) / 255
    return e * region


def build():
    shops = CFG["shops"]
    n = int(np.ceil(np.sqrt(len(shops))))
    work = 2048
    atlas = Image.new("RGBA", (CELL * n, CELL * n))
    debug = Image.new("RGB", (CELL * n, CELL * n))
    sheets = {}
    for i, s in enumerate(shops):
        if s["sheet"] not in sheets:
            sheets[s["sheet"]] = Image.open(os.path.join(GEN, f"shops_{s['sheet']}.png")).convert("RGB")
        img = sheets[s["sheet"]]
        cell = img.crop(quadrants(img)[s["cell"]]).resize((work, work), Image.LANCZOS)
        box = fascia(cell)
        emit = interior(cell, box)
        sign(cell, emit, box, s)
        alb = cell.resize((CELL, CELL), Image.LANCZOS)
        al = Image.fromarray((np.clip(emit, 0, 1) * 255).astype(np.uint8)).resize((CELL, CELL), Image.LANCZOS)
        rgba = alb.copy()
        rgba.putalpha(al)
        x, y = (i % n) * CELL, (i // n) * CELL
        atlas.paste(rgba, (x, y))
        lit = np.asarray(alb, np.float32) * (0.35 + 1.4 * np.asarray(al, np.float32)[..., None] / 255)
        debug.paste(Image.fromarray(np.clip(lit, 0, 255).astype(np.uint8)), (x, y))
        print(f"  {s['name']}: fascia {box}")
    src = os.path.join(ROOT, "assets/textures/shops")
    os.makedirs(src, exist_ok=True)
    atlas.save(os.path.join(src, "atlas.webp"), quality=92, method=6, exact=True)
    debug.save(os.path.join(ROOT, "runs/tex2/shops_atlas_lit.jpg"), quality=90)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from textures import toktx

    tool, lib = toktx()
    out = os.path.join(ROOT, "public/textures/shops.ktx2")
    with tempfile.TemporaryDirectory() as tmp:
        p = os.path.join(tmp, "atlas.png")
        atlas.save(p)
        subprocess.run(
            [tool, "--t2", "--genmipmap", "--encode", "etc1s", "--clevel", "4", "--qlevel", "255", "--assign_oetf",
             "srgb", out, p],
            check=True, env=dict(os.environ, LD_LIBRARY_PATH=lib))
    print(f"  public/textures/shops.ktx2: {os.path.getsize(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "build"
    if cmd == "template":
        for n in (1, 2, 3, 4):
            template(n)
    else:
        build()
