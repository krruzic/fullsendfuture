#!/usr/bin/env python3
"""The Station's materials and pictures out of its fal sheets (runs/gen/station_*.png, prompts in tools/prompts/station/):

  python3 tools/station_tex.py [layers] [art] [walls] [mural] [train]      (default: all)

  layers  assets/textures/station/*.webp + .nrm.webp (then `python3 tools/textures.py --pack station`). Each is even over the whole
          tile (no mark in it that would come round again); reliefs from the painted height sheets, or from the grain
  art     public/models/arena/station.webp + data/stationart.json: fronts, machines, posters and every sign (set here in our own
          fonts), drawn by the arena's own shader; alpha under 1 glows
  walls   public/textures/station_wall.webp + data/stationwall.json: graffiti, stencils, paste-ups, what is multiplied into walls
  mural   public/textures/station_mural.webp (the vault's painting)
  train   public/textures/station_train.webp + data/stationtrain.json
Needs PIL and numpy."""
import json, os, shutil, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
import textures as T
from kit_tex import blur, lin, lum_of, srgb

GEN = f"{T.ROOT}/runs/gen"
OUT = f"{T.ROOT}/assets/textures/station"
os.makedirs(OUT, exist_ok=True)
FONTS = f"{T.ROOT}/assets/fonts"


def quarter(sheet, k, height=True):
    im = Image.open(f"{GEN}/station_{sheet}.png").convert("RGB")
    x0, y0, x1, y1 = T.cells(im)[k]
    a = np.asarray(im.convert("L"), dtype=np.float32)[y0:y1, x0:x1]
    # (the gutters are wide: the cell from its first bright row and column to its last)
    ys, xs = np.where(a.mean(axis=1) > 14)[0], np.where(a.mean(axis=0) > 14)[0]
    m = 8
    box = (x0 + xs[0] + m, y0 + ys[0] + m, x0 + xs[-1] - m, y0 + ys[-1] - m)
    c = np.asarray(im.crop(box), dtype=np.float32)
    if not height:
        return c, None
    h = Image.open(f"{GEN}/station_{sheet}_h.png").convert("L").resize(im.size, Image.LANCZOS)
    return c, np.asarray(h.crop(box), dtype=np.float32)


def resize(a, n):
    if a.ndim == 2:
        return np.asarray(Image.fromarray(a).resize((n, n), Image.LANCZOS))
    return np.dstack([np.asarray(Image.fromarray(a[..., c]).resize((n, n), Image.LANCZOS)) for c in range(a.shape[2])])


def wrap(a):
    a = T.wrap_x(a)
    return np.ascontiguousarray(T.wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2))


def normal(h, k, rough, spread=0.35):
    gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([-gx * k, gy * k, np.ones_like(h)], axis=2)
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    r = np.clip(rough - (h - h.mean()) * spread, 0.02, 1)
    return Image.fromarray((np.dstack([n[..., :2] * 0.5 + 0.5, r]) * 255 + 0.5).astype(np.uint8), "RGB")


def layer(name, sheet, k, level=None, relief=1.0, even=1.4, amount=0.9, height=False, tiles=None, rough=0.5, trim=0.0, mirror=False):
    """level: the mean it is brought to (linear). even: what is slower than so many waves a tile goes. tiles: (across, up) of a
    regular bond: cut to whole courses, so it wraps on its own joints."""
    c, h = quarter(sheet, k, height)
    if trim:
        m = int(c.shape[0] * trim)
        c, h = c[m:-m, m:-m], (h[m:-m, m:-m] if h is not None else None)
    if even and not tiles:
        # (the light over the picture out first, or the seam that joins its ends shows as an edge)
        g = Image.fromarray(np.clip(c.mean(axis=2), 1, 255).astype(np.uint8)).resize((256, 256)).filter(ImageFilter.GaussianBlur(34))
        g = np.asarray(g.resize((c.shape[1], c.shape[0]), Image.BICUBIC), dtype=np.float32)
        c = c * (g.mean() / np.maximum(g, 1))[..., None]
    a = c if h is None else np.dstack([c, h])
    if tiles:
        a = a[bond(a, 0), :][:, bond(a, 1)]
    elif not height:
        a = wrap(a)
    if mirror:
        # (a picture whose light runs up it: its upper half and that half turned over)
        a = np.vstack([a[: a.shape[0] // 2], a[: a.shape[0] // 2][::-1]])
    a = resize(a, T.SIZE)
    rgb = np.clip(lin(np.clip(a[..., :3], 0, 255) / 255), 1e-4, 1)
    lum = rgb.mean(axis=2)
    if even:
        rgb = rgb / (np.clip(blur(lum, even) / lum.mean(), 0.4, 2.5) ** amount)[..., None]
    if level:
        rgb = rgb * (np.array(level) / rgb.reshape(-1, 3).mean(axis=0))
    out = Image.fromarray((np.clip(srgb(np.clip(rgb, 0, 1)), 0, 1) * 255 + 0.5).astype(np.uint8))
    n = resize(a[..., 3] if h is not None else np.asarray(out.convert("L"), dtype=np.float32), T.NSIZE) / 255
    if h is None:
        n = n - blur(n, 6)
    n = np.asarray(Image.fromarray((np.clip(n + (0.5 if h is None else 0), 0, 1) * 65535).astype(np.uint16)).filter(ImageFilter.GaussianBlur(0)) if False else n)
    normal(blur(n, 200) if h is not None else blur(n, 160), relief * (14 if h is not None else 6), rough).save(f"{OUT}/{name}.nrm.webp", quality=94, method=6)
    out = out.convert("RGBA")
    out.putalpha(0)
    out.save(f"{OUT}/{name}.webp", quality=90, method=6, exact=True)
    print("  station/" + name, "mean", np.round(rgb.reshape(-1, 3).mean(axis=0), 3))


def bond(a, ax):
    """The slice between the first and the last joint line along an axis (brickwork: wraps on whole courses / two bricks)."""
    g = a[..., :3].mean(axis=2)
    p = g.mean(axis=1 - ax)
    n = len(p)
    p = p - np.convolve(np.pad(p, 60, mode="edge"), np.ones(121) / 121, "valid")
    if ax == 0:
        dark = [i for i in range(2, n - 2) if p[i] == p[max(0, i - 12) : i + 13].min() and p[i] < -0.35 * p.std() * 2]
        rows = [dark[0]]
        for d in dark[1:]:
            if d - rows[-1] > n / 40:
                rows.append(d)
        if (len(rows) - 1) % 2:
            rows = rows[:-1]
        return slice(rows[0], rows[-1])
    # (every second course has its joints between the others': the period is a whole brick; found by correlation)
    f = np.abs(np.fft.rfft(p * np.hanning(n)))
    k = 4 + int(np.argmax(f[4:40]))
    per = n / k
    best = min((np.abs(g[:, 20 : 20 + 8] - g[:, 20 + int(round(per * m * 2)) : 28 + int(round(per * m * 2))]).mean(), m) for m in range(max(1, k // 2 - 3), (n - 40) * 1 // int(per * 2)))
    w = int(round(per * best[1] * 2))
    print("   bond: period", round(per, 1), "of", n, "width", w)
    return slice(20, 20 + w)


def recut(name, of, level, vein, keep, turn=0):
    """Another stone out of a scan: its light and dark `vein` times as strong, `keep` of its own hue, brought to `level`."""
    a = lin(np.rot90(np.asarray(Image.open(f"{OUT}/{of}.webp").convert("RGB"), dtype=np.float32), turn) / 255)
    g = lum_of(a)
    v = (g / g.mean()) ** vein
    hue = (a / g[..., None]) / (a / g[..., None]).reshape(-1, 3).mean(axis=0)
    rgb = v[..., None] * (1 + (hue - 1) * keep) * np.array(level)
    rgb *= np.array(level) / rgb.reshape(-1, 3).mean(axis=0)
    out = Image.fromarray((np.clip(srgb(np.clip(rgb, 0, 1)), 0, 1) * 255 + 0.5).astype(np.uint8)).convert("RGBA")
    out.putalpha(0)
    out.save(f"{OUT}/{name}.webp", quality=90, method=6, exact=True)
    shutil.copy(f"{OUT}/{of}.nrm.webp", f"{OUT}/{name}.nrm.webp")
    print("  station/" + name, "mean", np.round(rgb.reshape(-1, 3).mean(axis=0), 3))


def layers():
    layer("marble", "hall1", 0, (0.63, 0.585, 0.505), relief=0.15, even=1.2, rough=0.2)
    layer("verde", "hall1", 1, (0.035, 0.085, 0.062), relief=0.15, even=1.2, rough=0.2)
    # (its slabs do not all come from one block: a greyer one with bolder veins; honey, red and black marble out of the same scans)
    recut("marbleb", "marble", (0.58, 0.56, 0.52), 2.6, 0.5, turn=1)
    recut("honey", "marble", (0.52, 0.385, 0.225), 2.2, 0.8, turn=2)
    recut("rosso", "verde", (0.2, 0.03, 0.022), 0.9, 0.35)
    recut("nero", "verde", (0.016, 0.015, 0.017), 1.25, 0.12, turn=1)
    layer("stone", "hall1", 2, (0.47, 0.385, 0.265), relief=0.7, even=1.6, rough=0.62)
    layer("plaster", "hall1", 3, (0.60, 0.55, 0.46), relief=0.5, even=1.6, rough=0.7)
    layer("coffer", "hall2", 0, None, relief=1.5, even=0, height=True, rough=0.55, trim=0.012)
    layer("frieze", "hall2", 1, None, relief=1.3, even=0, height=True, rough=0.6)
    layer("brass", "hall2", 2, (0.56, 0.37, 0.13), relief=0.35, even=2.2, rough=0.3, mirror=True)
    layer("walnut", "hall2", 3, (0.115, 0.055, 0.028), relief=0.6, even=1.4, rough=0.4, mirror=True)
    layer("conc", "plat1", 0, (0.22, 0.21, 0.19), relief=1.0, even=2.4, rough=0.75)
    layer("tile", "plat1", 1, (0.55, 0.48, 0.35), relief=0.9, even=1.2, tiles=(8, 16), rough=0.25)
    layer("oxblood", "plat1", 2, (0.16, 0.022, 0.018), relief=0.9, even=1.2, tiles=(8, 16), rough=0.25)
    layer("cast", "plat1", 3, (0.20, 0.185, 0.16), relief=1.2, even=2.0, rough=0.85)
    layer("ballast", "plat2", 0, (0.12, 0.105, 0.09), relief=1.6, even=2.4, rough=0.9)
    layer("sleeper", "plat2", 1, (0.045, 0.034, 0.026), relief=1.2, even=1.6, rough=0.8)
    layer("green", "plat2", 2, (0.02, 0.085, 0.05), relief=0.8, even=2.0, rough=0.45)
    # (the frieze starts half a tile up: its bands stand on y = 13.6 + 1.6 k; the trim is the stone without joints)
    for f in ("frieze.webp", "frieze.nrm.webp"):
        a = np.asarray(Image.open(f"{OUT}/{f}"))
        Image.fromarray(np.roll(a, a.shape[0] // 2, 0)).save(f"{OUT}/{f}", quality=92, method=6, exact=True)
    for e in (".webp", ".nrm.webp"):
        shutil.copy(f"{OUT}/stone{e}", f"{OUT}/trim{e}")
    shutil.copy(f"{OUT}/../melee/checker.webp", f"{OUT}/tread.webp")
    layer("terrazzo", "plat2", 3, (0.30, 0.25, 0.21), relief=0.2, even=2.0, rough=0.3)


# ── the pictures ──
def fnt(name, size, wght=None):
    f = ImageFont.truetype(f"{FONTS}/{name}", size)
    if wght:
        try:
            f.set_variation_by_axes([wght] if name.startswith("Fredoka") is False else [wght, 100])
        except Exception:
            pass
    return f


def ttf(name):
    """The brand faces are woff2: unpacked once for PIL."""
    out = f"/tmp/opencode/station2/{name}.ttf"
    if not os.path.exists(out):
        os.makedirs(os.path.dirname(out), exist_ok=True)
        from fontTools.ttLib import TTFont
        f = TTFont(f"{FONTS}/{name}.woff2")
        f.flavor = None
        f.save(out)
    return out


def text(s, size, face="BigShouldersDisplay", wght=800, track=0):
    """White letters on clear, cropped to their ink."""
    path = ttf(face) if os.path.exists(f"{FONTS}/{face}.woff2") else f"{FONTS}/{face}"
    f = ImageFont.truetype(path, size)
    if face == "BigShouldersDisplay":
        try:
            f.set_variation_by_axes([wght])
        except Exception:
            pass
    w = sum(f.getlength(c) + track + (size * 0.16 if c == " " else 0) for c in s) + size
    im = Image.new("L", (int(w), int(size * 1.6)), 0)
    d = ImageDraw.Draw(im)
    x = size * 0.3
    for c in s:
        d.text((x, size * 0.15), c, 255, f)
        x += f.getlength(c) + track + (size * 0.16 if c == " " else 0)
    return im.crop(im.getbbox())


RNG = np.random.default_rng(49)


def worn(im, k, chip=(70, 74, 72)):
    """Chips along the edges and scuffs, by k."""
    a = np.asarray(im.convert("RGB"), dtype=np.float32)
    h, w = a.shape[:2]
    n = np.asarray(Image.fromarray((RNG.random((h // 6 + 2, w // 6 + 2)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), dtype=np.float32) / 255
    m = np.asarray(Image.fromarray((RNG.random((h // 28 + 2, w // 28 + 2)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), dtype=np.float32) / 255
    yy, xx = np.mgrid[0:h, 0:w]
    e = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / min(h, w)
    q = n * 0.6 + m * 0.4 + np.clip(0.12 - e, 0, 1) * 2.2 * k
    cut = np.clip((q - (0.93 - 0.16 * k)) / 0.03, 0, 1)[..., None]
    a = a * (1 - 0.35 * k * m[..., None]) * (1 - cut) + np.array(chip) * (0.6 + 0.6 * n[..., None]) * cut
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def plate(s, h, ground, ink, rim=None, wear=0.0, face="BigShouldersDisplay", pad=0.55, arrow=None, glow=0.0, wide=None):
    """An enamel or glass sign: letters on a ground with a rim; glow: how much the letters light up."""
    t = text(s, int(h * 0.62), face, track=int(h * 0.03)) if s else Image.new("L", (1, 1))
    ar = int(h * 0.7) if arrow else 0
    w = wide or int(t.width + h * pad * 2 + ar * 1.25)
    im = Image.new("RGB", (w, h), ground)
    d = ImageDraw.Draw(im)
    if rim:
        m = max(3, h // 22)
        d.rounded_rectangle([m, m, w - 1 - m, h - 1 - m], h // 10, outline=rim, width=max(2, h // 26))
    lit = Image.new("L", (w, h), 0)
    x = (w - t.width - ar * 1.25) // 2
    if arrow == "left":
        x += int(ar * 1.25)
    im.paste(ink, (int(x), (h - t.height) // 2), t)
    lit.paste(255, (int(x), (h - t.height) // 2), t)
    if arrow:
        cx = int(w - ar * 0.95) if arrow != "left" else int(ar * 0.95)
        a = ar * 0.42
        tri = {"left": [(-a, 0), (a * 0.3, -a), (a * 0.3, a)], "right": [(a, 0), (-a * 0.3, -a), (-a * 0.3, a)], "down": [(0, a), (-a, -a * 0.3), (a, -a * 0.3)]}[arrow]
        for q in (d, ImageDraw.Draw(lit)):
            c = ink if q is d else 255
            q.polygon([(cx + px, h / 2 + py) for px, py in tri], fill=c)
            bar = {"left": (0.2, -0.3, 1.0, 0.3), "right": (-1.0, -0.3, -0.2, 0.3), "down": (-0.3, -1.0, 0.3, -0.2)}[arrow]
            q.rectangle([cx + bar[0] * a, h / 2 + bar[1] * a, cx + bar[2] * a, h / 2 + bar[3] * a], fill=c)
    if wear:
        im = worn(im, wear)
    im = im.convert("RGBA")
    im.putalpha(Image.eval(lit, lambda v: int(255 - v * glow)))
    return im


def gilded(s, h, face="BigShouldersDisplay"):
    """Raised gold letters on black glass."""
    im = plate(s, h, (14, 15, 17), (222, 172, 82), (150, 112, 50), glow=0.25, face=face)
    return im


def carved(s, h):
    """Letters cut into the stone, their bottoms gilded."""
    st = Image.open(f"{OUT}/stone.webp").convert("RGB")
    t = text(s, int(h * 0.7), wght=700, track=int(h * 0.09))
    w = t.width + h
    im = Image.new("RGB", (w, h))
    for x in range(0, w, st.width):
        im.paste(st.crop((0, 200, st.width, 200 + h)), (x, 0))
    m = Image.new("L", (w, h), 0)
    m.paste(t, ((w - t.width) // 2, (h - t.height) // 2))
    a = np.asarray(im, dtype=np.float32)
    k = np.asarray(m, dtype=np.float32) / 255
    o = max(2, h // 40)
    up, dn = np.roll(np.roll(k, o, 0), o, 1), np.roll(np.roll(k, -o, 0), -o, 1)
    a = a * (1 - 0.9 * k[..., None]) + np.array([92, 54, 16]) * 0.9 * k[..., None]
    a *= (1 - 0.6 * np.clip(k - up, 0, 1) + 1.5 * np.clip(k - dn, 0, 1) + 0.3 * np.clip(up * (1 - k), 0, 1))[..., None]
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert("RGBA")
    return out


def clock(n):
    im = Image.new("RGB", (n, n), (240, 232, 208))
    d = ImageDraw.Draw(im)
    c = n / 2
    d.ellipse([1, 1, n - 2, n - 2], outline=(150, 108, 44), width=n // 22)
    d.ellipse([n * 0.07, n * 0.07, n * 0.93, n * 0.93], outline=(30, 28, 26), width=max(2, n // 130))
    for i in range(60):
        a = i / 60 * 2 * np.pi
        r0, r1 = (0.36, 0.42) if i % 5 == 0 else (0.395, 0.42)
        d.line([c + np.sin(a) * n * r0, c - np.cos(a) * n * r0, c + np.sin(a) * n * r1, c - np.cos(a) * n * r1], fill=(26, 24, 24), width=n // (60 if i % 5 == 0 else 160))
    for i, s in enumerate(["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]):
        a = i / 12 * 2 * np.pi
        t = text(s, n // 10, wght=700).rotate(0, expand=True)
        im.paste((26, 24, 24), (int(c + np.sin(a) * n * 0.3 - t.width / 2), int(c - np.cos(a) * n * 0.3 - t.height / 2)), t)
    im = im.convert("RGBA")
    m = Image.new("L", (n, n), 255)
    ImageDraw.Draw(m).ellipse([n * 0.05, n * 0.05, n * 0.95, n * 0.95], fill=120)
    im.putalpha(m)
    return im


def timetable(w, h):
    """A printed timetable: columns of times, set small: nobody reads it, everybody sees what it is."""
    im = Image.new("RGB", (w, h), (232, 224, 200))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, w, h // 9], fill=(18, 62, 46))
    t = text("TIMETABLE", h // 13)
    im.paste((236, 226, 198), ((w - t.width) // 2, h // 36), t)
    f = ImageFont.truetype(ttf("BigShouldersDisplay"), h // 38)
    towns = ["BANFF", "OKOTOKS", "VULCAN", "MOOSE JAW", "GLEICHEN", "BROOKS", "OLDS", "RED DEER", "NANTON", "CANMORE", "DRUMHELLER", "HANNA", "TABER", "LANGDON", "STRATHMORE", "BASSANO", "SUFFIELD"]
    for i, s in enumerate(towns):
        y = h // 7 + i * (h - h // 6) // len(towns)
        if i % 2:
            d.rectangle([8, y - 2, w - 8, y + h // 30], fill=(218, 208, 180))
        d.text((14, y), s, (40, 34, 30), f)
        for k in range(5):
            if RNG.random() > 0.15:
                d.text((int(w * (0.42 + k * 0.115)), y), f"{RNG.integers(5, 24)}:{RNG.integers(0, 60):02d}", (40, 34, 30) if RNG.random() > 0.2 else (160, 30, 24), f)
    return im.convert("RGBA")


def wet(w, h):
    """The yellow board that stands in a puddle."""
    im = Image.new("RGB", (w, h), (232, 184, 20))
    d = ImageDraw.Draw(im)
    d.rectangle([8, 8, w - 9, h - 9], outline=(24, 22, 20), width=5)
    for s, y, k in (("WET", 0.62, 0.2), ("FLOOR", 0.8, 0.13)):
        t = text(s, int(h * k))
        im.paste((24, 22, 20), ((w - t.width) // 2, int(h * y)), t)
    # (a car on its roof, skid marks under it)
    d.polygon([(w * 0.24, h * 0.3), (w * 0.76, h * 0.3), (w * 0.7, h * 0.4), (w * 0.3, h * 0.4)], fill=(24, 22, 20))
    d.rectangle([w * 0.16, h * 0.21, w * 0.84, h * 0.3], fill=(24, 22, 20))
    for x in (0.3, 0.7):
        d.ellipse([w * (x - 0.08), h * 0.12, w * (x + 0.08), h * 0.22], fill=(24, 22, 20))
    for x in (0.28, 0.5, 0.72):
        d.line([(w * x, h * 0.44), (w * (x - 0.06), h * 0.49), (w * (x + 0.05), h * 0.53), (w * x, h * 0.58)], fill=(24, 22, 20), width=6)
    return worn(im, 0.6).convert("RGBA")


def roundel(n, wear):
    """The station's name on every wall: a green lozenge in brass, the winged wheel's spokes behind an oxblood ribbon."""
    im = Image.new("RGB", (n, n), (214, 204, 176))
    d = ImageDraw.Draw(im)
    c = n / 2
    for r, col in ((0.48, (186, 140, 62)), (0.45, (18, 66, 50)), (0.36, (186, 140, 62)), (0.345, (18, 66, 50))):
        d.polygon([(c, c - n * r), (c + n * r, c), (c, c + n * r), (c - n * r, c)], fill=col)
    for i in range(16):
        a = i / 16 * 2 * np.pi
        d.line([c + np.cos(a) * n * 0.06, c + np.sin(a) * n * 0.06, c + np.cos(a) * n * 0.22, c + np.sin(a) * n * 0.22], fill=(222, 180, 90), width=n // 70)
    d.ellipse([c - n * 0.24, c - n * 0.24, c + n * 0.24, c + n * 0.24], outline=(222, 180, 90), width=n // 34)
    d.polygon([(0, n * 0.4), (n, n * 0.4), (n * 0.96, c), (n, n * 0.6), (0, n * 0.6), (n * 0.04, c)], fill=(128, 26, 22))
    d.line([(n * 0.02, n * 0.42), (n * 0.98, n * 0.42)], fill=(222, 180, 90), width=n // 90)
    d.line([(n * 0.02, n * 0.58), (n * 0.98, n * 0.58)], fill=(222, 180, 90), width=n // 90)
    t = text("MERIDIAN", int(n * 0.2), track=int(n * 0.012))
    t = t.resize((int(n * 0.86), int(t.height * n * 0.8 / t.width)), Image.LANCZOS)
    im.paste((238, 232, 214), ((n - t.width) // 2, (n - t.height) // 2), t)
    return worn(im, wear, (92, 88, 80)).convert("RGBA")


def pack(items, W, H, pad=6):
    """Shelves: (name, image) by height; rects as u0 v0 u1 v1 and width over height."""
    sheet = Image.new("RGBA", (W, H), (60, 56, 50, 255))
    rects, x, y, row = {}, pad, pad, 0
    for name, im in sorted(items, key=lambda q: -q[1].height):
        if x + im.width + pad > W:
            x, y, row = pad, y + row + pad * 2, 0
        assert y + im.height + pad <= H, f"{name} does not fit ({y + im.height})"
        # (its own edge goes on into the gap: no neighbour bleeds in at a distance)
        ed = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad))
        ed.paste(im.resize(ed.size), (0, 0))
        ed.paste(im, (pad, pad))
        for k in range(pad):
            ed.paste(im.crop((0, 0, 1, im.height)), (k, pad)), ed.paste(im.crop((im.width - 1, 0, im.width, im.height)), (pad + im.width + k, pad))
            ed.paste(im.crop((0, 0, im.width, 1)), (pad, k)), ed.paste(im.crop((0, im.height - 1, im.width, im.height)), (pad, pad + im.height + k))
        sheet.paste(ed, (x - pad, y - pad))
        rects[name] = [round((x + 0.5) / W, 6), round((y + 0.5) / H, 6), round((x + im.width - 0.5) / W, 6), round((y + im.height - 0.5) / H, 6), round(im.width / im.height, 4)]
        x += im.width + pad * 2
        row = max(row, im.height)
    print("   filled to", y + row, "of", H)
    return sheet, rects


def grid(sheet, cols, rows, alpha=False):
    """The cells of a regular art sheet, each cropped to what is in it."""
    im = Image.open(f"{GEN}/station_{sheet}.png").convert("RGBA")
    out = []
    for r in range(rows):
        for c in range(cols):
            q = im.crop((im.width * c // cols, im.height * r // rows, im.width * (c + 1) // cols, im.height * (r + 1) // rows))
            if alpha:
                b = Image.eval(q.getchannel("A"), lambda v: 255 if v > 24 else 0).getbbox()
            else:
                g = np.asarray(q.convert("L").filter(ImageFilter.GaussianBlur(2)), dtype=np.float32)
                ys, xs = np.where((g > 26).mean(axis=1) > 0.12)[0], np.where((g > 26).mean(axis=0) > 0.12)[0]
                b = (int(xs[0]) + 2, int(ys[0]) + 2, int(xs[-1]) - 2, int(ys[-1]) - 2)
            out.append(q.crop(b))
    return out


def fit(im, h=None, w=None):
    if h:
        return im.resize((max(1, round(im.width * h / im.height)), h), Image.LANCZOS)
    return im.resize((w, max(1, round(im.height * w / im.width))), Image.LANCZOS)


def glowing(im, lo, hi, most, warm=False):
    """What is bright in a picture lights up: alpha down to 1 - most."""
    a = np.asarray(im.convert("RGB"), dtype=np.float32) / 255
    l = a.max(axis=2) if not warm else a[..., 0] * 0.6 + a[..., 1] * 0.4
    m = np.asarray(Image.fromarray((np.clip((l - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), dtype=np.float32) / 255
    out = im.convert("RGB").convert("RGBA")
    out.putalpha(Image.fromarray((255 * (1 - most * m)).astype(np.uint8)))
    return out


def art():
    items = []
    F = grid("fronts", 3, 2)
    for name, im, k in zip(["ticket", "ticketshut", "news", "coffee", "luggage", "barber"], F, [0.55, 0.12, 0.5, 0.55, 0.45, 0.45]):
        g = glowing(im.resize((620, 620), Image.LANCZOS), 0.42, 0.95, k, True)
        # (the stone round a ticket window does not glow)
        if name.startswith("ticket"):
            m = Image.new("L", g.size, 0)
            ImageDraw.Draw(m).rounded_rectangle([620 * 0.27, 620 * 0.17, 620 * 0.73, 620 * 0.86], 120, fill=255)
            g.putalpha(ImageChops.lighter(g.getchannel("A"), Image.eval(m, lambda v: 255 - v)))
        items.append((name, g))
    for name, sheet, cx, cy in (("bowl", 2, 1, 0), ("sharp", 2, 1, 1), ("donut", 3, 1, 1)):
        im = Image.open(f"{GEN}/shops_{sheet}.png").convert("RGB")
        w, h = im.width / 2, im.height / 2
        q = im.crop((int((cx + 0.09) * w), int((cy + 0.325) * h), int((cx + 0.9) * w), int((cy + 0.955) * h)))
        items.append((name, glowing(fit(q, h=400), 0.4, 0.95, 0.5)))
    for name, im, k in zip(["cola", "zapra", "ticketm", "snack", "phone", "cabinet", "hose", "bin"], grid("props", 4, 2), [0.6, 0.6, 0, 0.65, 0, 0, 0, 0]):
        im = fit(im, h=400)
        items.append((name, glowing(im, 0.55, 1.0, k) if k else im.convert("RGB").convert("RGBA")))
    for name, im in zip(["p_chinook", "p_badlands", "p_north", "p_nova", "p_zapra", "p_smash", "p_hand", "p_wheat", "p_boots", "p_krono", "p_rodeo", "p_coffee"], grid("posters", 6, 2)):
        items.append((name, im.convert("RGB").resize((236, 354), Image.LANCZOS).convert("RGBA")))
    for name, im, k in zip(["colabust", "relays", "locker", "pigeon", "flapback", "flowers", "cart", "menu"], grid("props2", 4, 2), [0.5, 0.75, 0, 0, 0.35, 0, 0.3, 0]):
        im = fit(im, h=430)
        items.append((name, glowing(im, 0.72 if name in ("relays", "flapback") else 0.6, 1.0, k) if k else im.convert("RGB").convert("RGBA")))
    for i, im in enumerate(grid("banners", 6, 1)):
        w, h = im.size
        # (its pole and tassels are built: the cloth alone)
        items.append((f"b{i}", im.crop((int(w * 0.1), int(h * 0.055), int(w * 0.9), int(h * 0.99))).convert("RGB").resize((214, 700), Image.LANCZOS).convert("RGBA")))
        items[-1][1].putalpha(215)
    for name, im in zip(["ad_cola", "ad_coffee", "ad_tyres", "ad_banff"], grid("paint", 2, 2)):
        items.append((name, im.convert("RGB").resize((660, 660), Image.LANCZOS).convert("RGBA")))
    cream, green, navy, red = (236, 226, 198), (18, 62, 46), (20, 38, 78), (140, 26, 22)
    brass = (196, 148, 66)
    S = [
        ("MERIDIAN TERMINAL", carved("MERIDIAN TERMINAL", 190)),
        ("carved tracks", carved("TO THE TRACKS", 120)),
        ("carved tickets", carved("TICKETS", 120)),
        ("DEPARTURES", plate("DEPARTURES", 110, (16, 17, 20), (240, 214, 150), None, glow=0.75)),
        ("INFORMATION", gilded("INFORMATION", 96)),
        ("TO TRACKS", plate("TO TRACKS", 100, green, cream, brass, arrow="down", glow=0.35)),
        ("TRACK 1", plate("TRACK 1", 110, navy, cream, cream, 0.5, glow=0.3)),
        ("TRACK 2", plate("TRACK 2", 110, navy, cream, cream, 0.6, glow=0.3)),
        ("TO TRACK 1", plate("TRACK 1", 90, green, cream, brass, arrow="left", glow=0.35)),
        ("TO TRACK 2", plate("TRACK 2", 90, green, cream, brass, arrow="right", glow=0.35)),
        ("TO THE HALL", plate("CONCOURSE", 84, navy, cream, cream, 0.55, arrow="right", glow=0.3)),
        ("name plate", plate("MERIDIAN TERMINAL", 96, navy, cream, cream, 0.8)),
        ("name plate 2", plate("MERIDIAN TERMINAL", 96, (28, 44, 84), cream, cream, 1.0)),
        ("DONUT ORBIT", plate("DONUT ORBIT", 92, (238, 150, 176), (255, 250, 244), (255, 240, 240), glow=0.6, face="Lobster.ttf")),
        ("GOLDEN BOWL", plate("GOLDEN BOWL", 92, (120, 16, 14), (250, 190, 70), (250, 190, 70), glow=0.6)),
        ("SHARP & SONS", plate("SHARP & SONS", 92, (18, 28, 58), (240, 236, 224), (180, 186, 200), glow=0.4)),
        ("NIGHT TRAIN COFFEE", plate("NIGHT TRAIN COFFEE", 92, (38, 24, 16), (240, 206, 140), brass, glow=0.5, face="Lobster.ttf")),
        ("NEWS", plate("NEWS", 92, red, cream, cream, glow=0.5)),
        ("LEFT LUGGAGE", gilded("LEFT LUGGAGE", 88)),
        ("SHOESHINE", gilded("SHOESHINE", 80)),
        ("DANGER", plate("DANGER  LIVE RAIL", 84, (226, 178, 20), (20, 20, 20), (20, 20, 20), 0.7)),
        ("KEEP BACK", plate("KEEP BACK", 80, (196, 32, 24), (246, 240, 226), (246, 240, 226), 0.6)),
        ("clock", clock(330)),
        ("HANDS OFF", plate("HANDS OFF THE LETTERS", 70, (226, 178, 20), (20, 20, 20), (20, 20, 20), 0.5)),
        ("HIGH VOLTAGE", plate("HIGH VOLTAGE", 70, (196, 32, 24), (246, 240, 226), (246, 240, 226), 0.7)),
        ("LOST PROPERTY", gilded("LOST PROPERTY", 80)),
        ("FLOWERS", plate("FLOWERS", 80, green, cream, brass, glow=0.35, face="Lobster.ttf")),
        ("POST ROOM", gilded("POST ROOM", 80)),
        ("WAITING ROOM", gilded("WAITING ROOM", 80)),
        ("TIMETABLE", timetable(360, 520)),
        ("PLATFORM 1", plate("TRACK 1", 150, navy, cream, brass, arrow="down", glow=0.5)),
        ("PLATFORM 2", plate("TRACK 2", 150, navy, cream, brass, arrow="down", glow=0.5)),
        ("WET", wet(200, 330)),
        ("roundel", roundel(420, 0.35)),
        ("roundel2", roundel(420, 0.75)),
        ("OUT OF ORDER", plate("OUT OF ORDER", 60, (232, 228, 214), (170, 24, 18), None, 0.35)),
    ]
    items += S
    for name, c in dict(s_black=(24, 25, 27), s_brass=(190, 140, 62), s_red=(150, 30, 26), s_purple=(84, 40, 130), s_blue=(26, 54, 98), s_green=(46, 84, 62), s_grey=(118, 122, 124), s_cream=(214, 202, 172), s_white=(240, 236, 226), s_yellow=(214, 166, 26)).items():
        im = Image.new("RGB", (72, 72), c)
        items.append((name, worn(im, 0.25 if name not in ("s_brass", "s_white") else 0.0, tuple(int(v * 0.6) for v in c)).convert("RGBA")))
    lamp = Image.new("RGBA", (72, 72), (255, 214, 150, 20))
    items.append(("s_lamp", lamp))
    items.append(("s_tube", Image.new("RGBA", (72, 72), (226, 246, 226, 20))))
    sheet, rects = pack(items, 4096, 4096)
    used = int(np.ceil(max(r[3] for r in rects.values()) * 4096 / 256 + 0.02)) * 256
    sheet = sheet.crop((0, 0, 4096, used))
    for r in rects.values():
        r[1], r[3] = round(r[1] * 4096 / used, 6), round(r[3] * 4096 / used, 6)
    sheet.save(f"{T.ROOT}/public/models/arena/station.webp", quality=90, method=6, exact=True)
    json.dump(rects, open(f"{T.ROOT}/data/stationart.json", "w"), indent=1)
    print("  station.webp", os.path.getsize(f"{T.ROOT}/public/models/arena/station.webp") // 1024, "KB,", len(rects), "pictures")


def feather(im):
    """A patch of wall whose whole tiles at the rim melt into the wall it is laid on."""
    a = np.asarray(im.getchannel("A"), dtype=np.float32) / 255
    h, w = a.shape
    yy, xx = np.mgrid[0:h, 0:w]
    e = np.minimum(np.minimum(xx, w - 1 - xx) / w, np.minimum(yy, h - 1 - yy) / h)
    n = np.asarray(Image.fromarray((RNG.random((9, 9)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), dtype=np.float32) / 255
    k = np.clip((e + (n - 0.5) * 0.08 - 0.03) / 0.09, 0, 1)
    im = im.copy()
    im.putalpha(Image.fromarray((a * k * 255).astype(np.uint8)))
    return im


def walls():
    items = []
    names = ["chinook", "mindit", "lava", "loco", "late", "ghost", "raven", "jump", "nofear", "sun", "volts", "waitforit"]
    for name, im in zip(names, grid("graf", 3, 4, True)):
        items.append((name, fit(im, h=330 if im.width < im.height * 1.6 else 250)))
    for name, im in zip(["send", "refunds", "wheat", "rats", "badlands", "derail", "buffalo", "hotrod", "skull", "laststop", "kaboom", "g2049"], grid("graf2", 3, 4, True)):
        items.append((name, fit(im, h=320 if im.width < im.height * 1.5 else 270)))
    for i, (name, im) in enumerate(zip(["t_ok", "t_honk", "t_bzzt", "t_slo", "t_yyc", "t_vroom", "t_mo49", "t_kilo", "t_rusty", "t_mouche", "t_hex", "t_zed", "s_pigeon", "s_wrench", "s_arrow", "s_robot", "s_cactus", "s_tyre", "k_bolt", "k_hello", "k_car", "k_eye", "k_ticket", "k_permit"], grid("graf3", 6, 4, True))):
        items.append((name, fit(im, h=170 if i < 6 else 140 if i < 18 else 90)))
    for i, im in enumerate(grid("torn", 2, 3, True)):
        items.append((f"torn{i}", fit(im, w=600)))
    for name, im in zip(["hole", "holebrick", "crackt", "patch", "holewire", "lime", "missing", "ruststain"], grid("tiles", 4, 2, True)):
        items.append((name, fit(feather(im), h=260)))
    R = json.load(open(f"{T.ROOT}/data/roadkillwall.json"))
    rk = Image.open(f"{T.ROOT}/public/textures/roadkill_wall.webp").convert("RGBA")
    for k in ("cracks", "crackrun", "chips", "mortar", "spallwide", "spallround", "spalltall", "spallstrip", "rat", "crown", "nobrakes", "zoom", "goat", "oops"):
        u0, v0, u1, v1, _ = R[k]
        items.append((k, rk.crop((round(u0 * rk.width), round(v0 * rk.height), round(u1 * rk.width), round(v1 * rk.height)))))
    for name, im in zip(["w_chinook", "w_badlands", "w_north", "w_nova", "w_zapra", "w_smash", "w_hand", "w_wheat", "w_boots", "w_krono", "w_rodeo", "w_coffee"], grid("posters", 6, 2)):
        # (paste-ups: torn, wrinkled, half of it gone)
        q = im.convert("RGB").resize((150, 225), Image.LANCZOS)
        a = np.asarray(q, dtype=np.float32)
        n = np.asarray(Image.fromarray((RNG.random((9, 7)) * 255).astype(np.uint8)).resize((150, 225), Image.BICUBIC), dtype=np.float32) / 255
        f = np.asarray(Image.fromarray((RNG.random((60, 40)) * 255).astype(np.uint8)).resize((150, 225), Image.BICUBIC), dtype=np.float32) / 255
        yy, xx = np.mgrid[0:225, 0:150]
        e = np.minimum(np.minimum(xx, 149 - xx) / 150, np.minimum(yy, 224 - yy) / 225)
        keep = np.clip((n * 0.7 + f * 0.25 + e * 1.6 - 0.36) / 0.02, 0, 1)
        rim = np.clip((n * 0.7 + f * 0.25 + e * 1.6 - 0.4) / 0.02, 0, 1)
        a = (a * (0.62 + 0.3 * f[..., None]) + 14) * rim[..., None] + 205 * (1 - rim[..., None])
        q = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert("RGBA")
        q.putalpha(Image.fromarray((keep * 255).astype(np.uint8)))
        items.append((name, q))
    for s, h in (("STAND BEHIND THE LINE", 64), ("NO ENTRY", 70), ("MIND THE GAP", 72), ("TRACK 1", 72), ("TRACK 2", 72), ("M&W 2049", 56), ("EMERGENCY STOP OUT OF ORDER", 44), ("INSPECTED 1998", 40), ("LIVE 750 V", 64), ("A", 72), ("B", 72), ("C", 72), ("D", 72)):
        t = text(s, h)
        im = Image.new("RGBA", t.size, (255, 255, 255, 0))
        im.putalpha(t)
        items.append((s, im))
    sheet, rects = pack(items, 4096, 2048, 4)
    a = np.asarray(sheet).copy()
    # (between the pictures: clear)
    m = np.zeros(a.shape[:2], bool)
    for u0, v0, u1, v1, _ in rects.values():
        m[int(v0 * 2048) : int(v1 * 2048) + 1, int(u0 * 4096) : int(u1 * 4096) + 1] = True
    a[~m] = 0
    Image.fromarray(a).save(f"{T.ROOT}/public/textures/station_wall.webp", quality=88, method=6, exact=False)
    json.dump(rects, open(f"{T.ROOT}/data/stationwall.json", "w"), indent=1)
    print("  station_wall.webp", os.path.getsize(f"{T.ROOT}/public/textures/station_wall.webp") // 1024, "KB")


def mural():
    im = Image.open(f"{GEN}/station_ceiling.png").convert("RGB")
    im.resize((4096, 1754), Image.LANCZOS).save(f"{T.ROOT}/public/textures/station_mural.webp", quality=84, method=6)
    print("  station_mural.webp", os.path.getsize(f"{T.ROOT}/public/textures/station_mural.webp") // 1024, "KB")


def train():
    """THE CHINOOK: a coach's side twice (as painted; and scrubbed, with our own pieces on it), the roof's plant, the nose. What is
    lit (windows, blind) is in alpha. The numbers the view needs are in its own head (src/view/trains.ts): the body runs the whole
    width, from the sill (v 1) to the roof's crown (v 0)."""
    W, SH, NH = 3072, 556, 600
    side = Image.open(f"{GEN}/station_coach.png").convert("RGB")
    k = 5745 / 2400  # (px of the sheet to one of the numbers below)
    X = lambda x: round(189 + x * k)
    Y = lambda y: round(747 + y * k)
    body = side.crop((X(46), Y(59), X(2356), Y(474)))
    # the roof's ends are cut round in the picture: straight on, in the metal beside them
    a = np.asarray(body).copy()
    s = body.width / 2310
    for x0, x1, src in ((0, 30, 34), (2196, 2310, 2100)):
        w = int((x1 - x0) * s)
        h = int(82 * s)
        a[:h, int(x0 * s) : int(x0 * s) + w] = a[:h, int(src * s) : int(src * s) + w][:, ::-1]
    a[: int(400 * s), int(2292 * s) :] = a[: int(400 * s), int(2292 * s) - 1 : int(2292 * s)]
    body = Image.fromarray(a).resize((W, SH), Image.LANCZOS)
    u = W / 2310
    v = SH / 415
    B = lambda x0, y0, x1, y1: tuple(int(q) for q in ((x0 - 46) * u, (y0 - 59) * v, (x1 - 46) * u, (y1 - 59) * v))
    wins = [(107, 230, 189, 322), (265, 230, 348, 322), (685, 231, 824, 322), (863, 231, 1001, 322), (1040, 231, 1180, 322), (1218, 231, 1357, 322), (1395, 231, 1534, 322), (1573, 231, 1713, 322), (2043, 231, 2173, 322),
            (441, 197, 499, 321), (535, 197, 593, 321), (1801, 197, 1860, 321), (1893, 197, 1952, 321)]

    def lit(im):
        g = np.asarray(im, dtype=np.float32).max(axis=2) / 255
        m = np.zeros(g.shape, np.float32)
        for q in wins:
            x0, y0, x1, y1 = B(*q)
            m[y0 + 4 : y1 - 4, x0 + 4 : x1 - 4] = 1
        m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), dtype=np.float32) / 255
        out = im.convert("RGBA")
        out.putalpha(Image.fromarray((255 * (1 - 0.92 * m * np.clip((g - 0.1) / 0.4, 0, 1))).astype(np.uint8)))
        return out

    second = body.copy()
    # clean flank over the lower panels (it is the same ribs all along), the doors' own from the cleaner one
    x0, y0, x1, y1 = B(905, 333, 985, 474)
    clean = second.crop((x0, y0, x1, y1))
    for q0, q1 in ((250, 412), (622, 890), (1412, 1770), (1986, 2250)):
        a0, _, a1, _ = B(q0, 333, q1, 474)
        t = a0
        flip = False
        while t < a1:
            w = min(clean.width, a1 - t)
            second.paste((clean.transpose(Image.FLIP_LEFT_RIGHT) if flip else clean).crop((0, 0, w, clean.height)), (t, y0))
            t += w
            flip = not flip
    dl, dr = B(414, 160, 620, 474), B(1774, 160, 1980, 474)
    second.paste(second.crop(dr).resize((dl[2] - dl[0], dl[3] - dl[1])), dl[:2])
    G = grid("graf", 3, 4, True)
    for idx, x, h, y in ((3, 640, 118, 352), (6, 1500, 100, 364), (10, 1995, 88, 372), (1, 262, 96, 366)):
        g = fit(G[idx], h=int(h * v))
        g.putalpha(Image.eval(g.getchannel("A"), lambda q: int(q * 0.94)))
        second.paste(g, B(x, y, 0, 0)[:2], g)

    nose = Image.open(f"{GEN}/station_nose.png").convert("RGB")
    kn = 1492 / 600
    n = nose.crop((round(277 + 34 * kn), round(107 + 62 * kn), round(277 + 567 * kn), round(107 + 732 * kn)))
    nw = round(NH * n.width / n.height)
    n = n.resize((nw, NH), Image.LANCZOS)
    a = np.asarray(n, dtype=np.float32)
    m = np.ones(a.shape[:2], np.float32)
    # the blind and the lenses light up
    q = lambda x, y: (int((x - 34) / 533 * nw), int((y - 62) / 670 * NH))
    (bx0, by0), (bx1, by1) = q(222, 136), q(378, 164)
    m[by0:by1, bx0:bx1] = 1 - 0.8 * np.clip((a[by0:by1, bx0:bx1].max(axis=2) / 255 - 0.4) / 0.3, 0, 1)
    n = n.convert("RGBA")
    n.putalpha(Image.fromarray((m * 255).astype(np.uint8)))

    H = SH * 2 + 8 + NH
    sheet = Image.new("RGBA", (W, H), (60, 62, 64, 255))
    sheet.paste(lit(body), (0, 0))
    sheet.paste(lit(second), (0, SH + 4))
    sheet.paste(n, (0, 2 * SH + 8))
    plant = side.crop((X(900), Y(2), X(1150), Y(62))).resize((900, 216), Image.LANCZOS).convert("RGBA")
    sheet.paste(plant, (nw + 8, 2 * SH + 8))
    out = f"{T.ROOT}/public/textures/station_train.webp"
    sheet.save(out, quality=88, method=6, exact=True)
    json.dump(dict(w=W, h=H, side=SH, nose=[nw, NH], plant=[nw + 8, 900, 216]), open(f"{T.ROOT}/data/stationtrain.json", "w"))
    print("  station_train.webp", sheet.size, os.path.getsize(out) // 1024, "KB")


if __name__ == "__main__":
    want = sys.argv[1:] or ["layers", "art", "walls", "mural", "train"]
    for w in want:
        print(w)
        globals()[w]()
