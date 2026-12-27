#!/usr/bin/env python3
"""Facade modules (docs/decisions.md "Textures 2"): composed wall layers for the arena shader's facade cells (each
cell of a wall face picks one of a layer's variants; data/textures.json `var`).

  python3 tools/facades.py [roadkill|downtown ...]   then  python3 tools/textures.py --pack <arena>

A module is 4 m x 4 m (1024 px): a seamless brick background (two 2 m brick tiles each way, so every variant tiles
with every other), and on it windows / doors / vents cut from Nano Banana 3 element sheets (runs/gen/tex2/f*.png),
cast-stone lintels and sills, soot and drip stains. Each layer gets its own normal / roughness from a height map
built with the parts (recessed openings, proud stone, mortar joints), not from the colours; alpha = emissive (lit
rooms, the open dock, the door lamp). Variant 0 is the plain wall (where a storey doesn't fit; bands use them all). Writes
assets/textures/<arena>/<layer>.webp and <layer>.nrm.webp, plus runs/tex2/facades_<arena>.jpg.
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from textures import ROOT, wrap_x  # noqa: E402
from shopfronts import quadrants  # noqa: E402

GEN = os.path.join(ROOT, "runs/gen/tex2")
S = 1024  # module px
PM = S / 4.0  # px per metre
_sheets = {}


def sheet(n):
    if n not in _sheets:
        _sheets[n] = Image.open(os.path.join(GEN, f"f{n}.png")).convert("RGB")
    return _sheets[n]


def quad(n, k, crop=(0, 0, 1, 1)):
    img = sheet(n)
    x0, y0, x1, y1 = quadrants(img)[k]
    w, h = x1 - x0, y1 - y0
    return img.crop((int(x0 + crop[0] * w), int(y0 + crop[1] * h), int(x0 + crop[2] * w), int(y0 + crop[3] * h)))


def seamless_np(img):
    a = np.asarray(img.convert("RGB"), dtype=np.float32)
    a = wrap_x(a)
    a = wrap_x(a.transpose(1, 0, 2)).transpose(1, 0, 2)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def lum(a):
    return a[..., :3] @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def blur(a, r):
    if a.ndim == 2:
        im = Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
        return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
    return np.stack([blur(a[..., i], r) for i in range(a.shape[2])], axis=2)


class Module:
    """One 4 m x 4 m layer: albedo (0..1), emissive, height, roughness; y measured up from the foot (m)."""

    def __init__(self, brick, stone, rough=0.85, grade=(1, 1, 1)):
        self.alb = np.tile(brick, (2, 2, 1)) * np.array(grade, np.float32)
        self.stone = stone
        l = lum(np.tile(brick, (2, 2, 1)))
        self.h = (blur(l, 1.5) - l.mean()) * 1.6  # mortar joints sit back
        self.r = np.full((S, S), rough, np.float32) + (0.5 - l) * 0.15
        self.e = np.zeros((S, S), np.float32)

    def box(self, x, y, w, h):
        """Metres (x from the left, y up from the foot) -> px slices."""
        x0, x1 = int(round(x * PM)), int(round((x + w) * PM))
        y1, y0 = S - int(round(y * PM)), S - int(round((y + h) * PM))
        return slice(max(0, y0), min(S, y1)), slice(max(0, x0), min(S, x1))

    def paste(self, img, x, y, w, h, depth=-0.7, rough=0.3, emit=None, frame=None):
        ys, xs = self.box(x, y, w, h)
        a = np.asarray(img.convert("RGB").resize((xs.stop - xs.start, ys.stop - ys.start), Image.LANCZOS), np.float32) / 255
        self.alb[ys, xs] = a
        hh = np.full(a.shape[:2], depth, np.float32)
        if frame is not None:  # dark bars proud of the glass
            hh += frame(a)
        self.h[ys, xs] = hh
        self.r[ys, xs] = rough
        if emit is not None:
            self.e[ys, xs] = emit(a)
        # the reveal: shade the opening's top and left edges a little (light from above)
        sh = np.ones(a.shape[:2], np.float32)
        n = int(0.12 * PM)
        sh[:n] *= np.linspace(0.55, 1, n)[:, None]
        sh[:, :n // 2] *= np.linspace(0.75, 1, n // 2)[None, :]
        self.alb[ys, xs] *= sh[..., None]

    def stone_band(self, x, y, w, h, proud=0.6):
        ys, xs = self.box(x, y, w, h)
        st = self.stone
        hh, ww = ys.stop - ys.start, xs.stop - xs.start
        ox = (int(x * 131) % (st.shape[1] - ww)) if st.shape[1] > ww else 0
        oy = (int(y * 71) % (st.shape[0] - hh)) if st.shape[0] > hh else 0
        self.alb[ys, xs] = st[oy : oy + hh, ox : ox + ww]
        self.h[ys, xs] = proud + (lum(st[oy : oy + hh, ox : ox + ww]) - 0.5) * 0.2
        self.r[ys, xs] = 0.75
        # its shadow on the wall below
        n = int(0.14 * PM)
        y1 = ys.stop
        if y1 + n < S:
            self.alb[y1 : y1 + n, xs] *= np.linspace(0.6, 1, n)[:, None, None]

    def soot(self, x, y, w, h, k):
        """Darken a soft patch (smoke above a window, k = strength), fading upward."""
        ys, xs = self.box(x, y, w, h)
        m = np.zeros((S, S), np.float32)
        m[ys, xs] = np.linspace(0, 1, ys.stop - ys.start)[:, None] ** 1.5
        m = blur(m, PM * 0.15)
        self.alb *= (1 - k * m)[..., None]

    def drips(self, x, y, w, h, k, seed):
        rng = np.random.default_rng(seed)
        ys, xs = self.box(x, y, w, h)
        cols = rng.random(xs.stop - xs.start)
        cols = np.convolve(cols, np.ones(5) / 5, mode="same")
        fall = np.linspace(1, 0, ys.stop - ys.start) ** 0.7
        m = np.zeros((S, S), np.float32)
        m[ys, xs] = np.clip((cols[None, :] - 0.55) * 4, 0, 1) * fall[:, None]
        self.alb *= (1 - k * blur(m, 1.5))[..., None]

    def lamp(self, x, y, col):
        hy, hx = self.box(x - 0.2, y + 0.1, 0.4, 0.14)
        self.alb[hy, hx] = 0.12
        self.h[hy, hx] = 1.0
        ys, xs = self.box(x - 0.13, y, 0.26, 0.11)
        self.alb[ys, xs] = np.array(col, np.float32)
        self.h[ys, xs] = 0.8
        self.e[ys, xs] = 1.0
        glow = np.zeros((S, S), np.float32)
        glow[ys, xs] = 1
        g = blur(glow, PM * 0.35) * 0.9
        self.alb = self.alb * (1 - g[..., None] * 0.6) + np.array(col, np.float32) * g[..., None] * 0.6
        self.e = np.maximum(self.e, g * 0.6)

    def save(self, path, bump=5.0):
        alb = np.clip(self.alb, 0, 1)
        rgba = np.concatenate([alb, np.clip(self.e, 0, 1)[..., None]], axis=2)
        Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), "RGBA").save(path + ".webp", quality=90, method=6, exact=True)
        h = blur(np.clip(self.h * 0.5 + 0.5, 0, 1), 1.0) * 2 - 1
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
        gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
        n = np.stack([-gx * bump, gy * bump, np.ones_like(h)], axis=2)
        n /= np.linalg.norm(n, axis=2, keepdims=True)
        out = np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.clip(self.r, 0.04, 1)], axis=2)
        Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB").save(path + ".nrm.webp", lossless=True)
        return alb, self.e


def lit(lo=0.2, span=0.45, k=0.95):
    return lambda a: np.clip((lum(a) - lo) / span, 0, 1) ** 1.1 * k


def inner(f, x0=0.17, y0=0.07, x1=0.83, y1=0.86):
    """Only the glass glows (not a pale frame round it)."""

    def g(a):
        h, w = a.shape[:2]
        m = np.zeros((h, w), np.float32)
        m[int(h * y0) : int(h * y1), int(w * x0) : int(w * x1)] = 1
        return f(a) * blur(m, 2)

    return g


def bars(a):
    """Window bars / frames: the dark, low-saturation parts stand proud of the glass."""
    l = lum(a)
    return np.clip((0.16 - l) / 0.1, 0, 1) * 0.5


def materials(grade):
    brick = seamless_np(quad(1, 1)).resize((S // 2, S // 2), Image.LANCZOS)
    stone = seamless_np(quad(1, 2)).resize((S, S), Image.LANCZOS)
    b = np.asarray(brick, np.float32) / 255
    g = np.array(grade, np.float32)
    return b * g, np.asarray(stone, np.float32) / 255


def frosted(img, tint, seed):
    """A factory window's glass made obscure (wired / dirty glazing lit from within): the bars stay, what was seen
    through them is blurred right out to a soft glow in `tint`, with dirt gathered at the foot of each pane and a
    soft unevenness. No room behind it."""
    a = np.asarray(img.convert("RGB"), np.float32) / 255
    l = lum(a)
    h, w = l.shape
    # the bars: dark AND thin (a dark corner of the room behind is glass, not steel)
    dk = (l < 0.11).astype(np.float32)
    thin = dk * (blur(dk, w * 0.02) < 0.62)
    barm = np.clip(blur(thin, 1.2) * 2.2, 0, 1)
    glass = 1 - barm
    r = w * 0.09
    glow = blur(a * glass[..., None], r) / np.maximum(blur(glass, r)[..., None], 0.05)
    g = lum(glow)[..., None]
    glow = (g * 0.75 + 0.2) * np.array(tint, np.float32)
    rng = np.random.default_rng(seed)
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    pane = 0.8 + 0.4 * blur(rng.random((h, w)).astype(np.float32), w * 0.06)
    dirt = 1 - 0.3 * np.clip(((gy / (h / 4)) % 1) - 0.55, 0, 1) * 2.2
    grain = 1 + (rng.random((h, w)).astype(np.float32) - 0.5) * 0.08
    wire = 1 - 0.06 * (((gx + gy) % 9 < 1) | ((gx - gy) % 9 < 1))
    out = glow * (pane * dirt * grain * wire)[..., None]
    out = a * barm[..., None] + out * (1 - barm[..., None])
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))


def steel_window(tint, seed, cols=6, rows=5):
    """A wide industrial window drawn square: six panes by five of dirty wired glass in `tint`, each its own shade,
    a transom across and a hinged middle light, dark steel bars."""
    rng = np.random.default_rng(seed)
    h, w = 600, 675
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    px, py = x / w * cols, y / h * rows
    shade = rng.uniform(0.72, 1.12, (rows, cols)).astype(np.float32)
    g = shade[np.minimum(py.astype(int), rows - 1), np.minimum(px.astype(int), cols - 1)]
    fx, fy = px % 1, py % 1
    g = g * (1 - 0.35 * fy**3) * (0.94 + 0.12 * blur(rng.random((h, w)).astype(np.float32), 30))
    out = g[..., None] * np.array(tint, np.float32)
    ex = np.minimum(fx, 1 - fx) * w / cols
    ey = np.minimum(fy, 1 - fy) * h / rows
    bar = (ex < 5) | (ey < 5)
    X, Y = cols, rows
    heavy = (np.abs(px - 2) * w / X < 9) | (np.abs(px - 4) * w / X < 9) | (np.abs(py - 1) * h / Y < 9)
    edge = (x < 14) | (x > w - 15) | (y < 14) | (y > h - 15)
    out[bar | heavy | edge] = (0.05, 0.052, 0.058)
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))


def stencil(text, px, col=(0.86, 0.82, 0.7)):
    """Stencilled paint from our own typeface (never generated lettering): RGBA, worn."""
    from PIL import ImageDraw, ImageFont
    from fontTools.ttLib import TTFont
    import tempfile

    ttf = os.path.join(tempfile.gettempdir(), "rb_bigshoulders.ttf")
    if not os.path.exists(ttf):
        f = TTFont(os.path.join(ROOT, "assets/fonts/BigShouldersDisplay.woff2"))
        f.flavor = None
        f.save(ttf)
    fo = ImageFont.truetype(ttf, px)
    try:
        fo.set_variation_by_axes([800])
    except Exception:
        pass
    x0, y0, x1, y1 = fo.getbbox(text)
    im = Image.new("L", (x1 - x0 + 8, y1 - y0 + 8), 0)
    ImageDraw.Draw(im).text((4 - x0, 4 - y0), text, font=fo, fill=255)
    m = np.asarray(im, np.float32) / 255
    rng = np.random.default_rng(len(text) * 7 + px)
    wear = blur(rng.random(m.shape).astype(np.float32), 2.5)
    m = m * np.clip((wear - 0.38) * 6, 0.15, 1)
    return m, np.array(col, np.float32)


def roadkill():
    """Brick warehouses: a storey module with a steel factory window (obscure glass lit warm, lit fluorescent, dark
    and broken, boarded) and a ground-floor dock band (roller doors shut, one with its bay number stencilled, a
    steel door with a lamp and a vent, a big louvre). No interiors are painted in: lit windows are frosted glass
    and every dock door is down."""
    brick, stone = materials((0.86, 0.78, 0.76))
    stone = stone * np.array([0.62, 0.58, 0.56], np.float32)
    win = [quad(2, k, (0.01, 0.01, 0.99, 0.99)) for k in range(4)]
    win[0] = frosted(win[0], (1.0, 0.66, 0.34), 3)
    win[1] = frosted(win[1], (0.72, 0.92, 0.8), 5)
    out = []
    mk = lambda: Module(brick, stone)
    m = mk()
    m.drips(0.3, 0.0, 3.4, 4.0, 0.12, 1)
    out.append(("warehouse", m))
    modes = [lit(0.16, 0.5, 0.85), lit(0.18, 0.5, 0.75), None, None]
    for k in range(4):
        m = mk()
        m.soot(0.5, 3.35, 3.0, 0.65, 0.35)
        m.paste(win[k], 0.75, 0.85, 2.5, 2.3, emit=modes[k], frame=bars, rough=0.25 if k < 3 else 0.8)
        m.stone_band(0.6, 3.15, 2.8, 0.25)
        m.stone_band(0.65, 0.72, 2.7, 0.13)
        m.drips(0.7, 0.0, 2.6, 0.72, 0.25, k + 7)
        out.append((f"warehouse_{k + 1}", m))
    # dock band (4 m)
    roll_shut = quad(4, 0)
    door = quad(4, 2)
    vent = quad(4, 3)
    ribs = lambda a: (lum(a) - 0.4) * 0.4
    m = mk()
    m.paste(vent, 0.9, 1.3, 2.2, 1.6, depth=0.2, rough=0.6, frame=bars)
    m.drips(0.9, 0.0, 2.2, 1.3, 0.35, 4)
    out.append(("dock", m))
    m = mk()
    m.paste(roll_shut, 0.3, 0.0, 3.4, 3.6, depth=-0.3, rough=0.45, frame=ribs)
    out.append(("dock_1", m))
    # a second shutter: mirrored, a touch warmer and darker, kicked-up dirt at the foot, hazard paint on the posts
    m = mk()
    sh2 = np.asarray(roll_shut.transpose(Image.FLIP_LEFT_RIGHT).convert("RGB"), np.float32) / 255
    sh2 = np.clip(sh2 * np.array([0.84, 0.8, 0.74], np.float32), 0, 1)
    m.paste(Image.fromarray((sh2 * 255).astype(np.uint8)), 0.3, 0.0, 3.4, 3.6, depth=-0.3, rough=0.5, frame=ribs)
    for x in (0.3, 3.52):
        ys, xs = m.box(x, 0.0, 0.18, 1.2)
        yy = np.arange(ys.stop - ys.start)[:, None] + np.arange(xs.stop - xs.start)[None, :]
        st = ((yy // int(0.15 * PM)) % 2).astype(np.float32)
        paint = st[..., None] * np.array([0.78, 0.6, 0.1], np.float32) + (1 - st[..., None]) * 0.06
        m.alb[ys, xs] = m.alb[ys, xs] * 0.35 + paint * 0.65
    ys, xs = m.box(0.3, 0.0, 3.4, 0.5)
    m.alb[ys, xs] *= np.linspace(1, 0.6, ys.stop - ys.start)[:, None, None]
    out.append(("dock_2", m))
    m = mk()
    m.paste(door, 0.6, 0.0, 1.4, 2.5, depth=-0.3, rough=0.5)
    m.lamp(1.3, 2.75, (1.0, 0.72, 0.38))
    m.paste(vent, 2.5, 1.6, 1.0, 1.0, depth=0.2, rough=0.6, frame=bars)
    m.drips(2.5, 0.2, 1.0, 1.4, 0.35, 3)
    out.append(("dock_3", m))
    return out


def downtown():
    """Tenement brick: two sash windows a module (warm room, blind down, dark reflecting the dusk, a TV), stone
    lintels and sills; the plain wall for the tops."""
    brick, stone = materials((1.0, 0.97, 0.95))
    win = [quad(3, k, (0.07, 0.035, 0.94, 0.975)) for k in range(4)]
    tv = lambda a: np.clip((a[..., 2] - a[..., 0] - 0.05) / 0.3, 0, 1) * np.clip((lum(a) - 0.1) / 0.3, 0, 1) * 0.9
    modes = [inner(lit(0.25, 0.4, 1.0)), inner(lit(0.3, 0.4, 0.9)), None, inner(tv)]
    pairs = [(0, 2), (1, 3), (2, 2), (0, 1), (3, 0)]
    out = []
    m = Module(brick, stone)
    m.stone_band(0.0, 3.82, 4.0, 0.18, proud=0.3)
    out.append(("brick", m))
    for i, (a, b) in enumerate(pairs):
        m = Module(brick, stone)
        for x, k in ((0.45, a), (2.45, b)):
            m.paste(win[k], x, 0.95, 1.1, 2.15, emit=modes[k], rough=0.3)
            m.stone_band(x - 0.12, 3.1, 1.34, 0.22)
            m.stone_band(x - 0.1, 0.84, 1.3, 0.11)
            m.drips(x, 0.1, 1.1, 0.74, 0.15, i * 2 + k)
        m.stone_band(0.0, 3.82, 4.0, 0.18, proud=0.3)
        out.append((f"brick_{i + 1}", m))
    # the perimeter's warehouses (src/sim/arenas/downtownWall.ts): a wide steel window lit through dirty wired glass,
    # the same dark, and a loading door
    fw = [steel_window((0.95, 0.66, 0.36), 3), steel_window((0.3, 0.35, 0.44), 5)]
    for k, md in enumerate([lit(0.16, 0.4, 1.0), None]):
        m = Module(brick, stone)
        m.soot(0.5, 3.35, 3.0, 0.5, 0.3)
        m.paste(fw[k], 0.65, 0.8, 2.7, 2.4, emit=md, frame=bars, rough=0.25)
        m.stone_band(0.5, 3.2, 3.0, 0.24)
        m.stone_band(0.55, 0.66, 2.9, 0.14)
        m.drips(0.6, 0.0, 2.8, 0.66, 0.2, k + 21)
        out.append((f"wh_{k + 1}", m))
    m = Module(brick, stone)
    m.paste(quad(4, 0), 0.5, 0.0, 3.0, 3.3, depth=-0.3, rough=0.45, frame=lambda a: (lum(a) - 0.4) * 0.4)
    m.stone_band(0.35, 3.3, 3.3, 0.3)
    out.append(("wh_door", m))
    return out


def noise(shape, cell, seed):
    rng = np.random.default_rng(seed)
    small = rng.random((max(2, shape[0] // cell), max(2, shape[1] // cell))).astype(np.float32)
    # wrap: tile 3x3, resize, crop the middle so the noise tiles
    big = np.tile(small, (3, 3))
    im = Image.fromarray((big * 255).astype(np.uint8)).resize((shape[1] * 3, shape[0] * 3), Image.BICUBIC)
    return np.asarray(im, np.float32)[shape[0] : shape[0] * 2, shape[1] : shape[1] * 2] / 255


class Flat(Module):
    def __init__(self, alb, h, r):
        self.alb, self.h, self.r = alb, h, r
        self.e = np.zeros(h.shape, np.float32)


def shared():
    """Awning canvas (1.5 m, neutral off-white: the shader stripes and colours it per shop) and the gas station's
    painted steel canopy (3 m: fascia panels with seams and rivets, grime)."""
    out = []
    # canvas: a coarse basket weave, slow sag folds across the slope, water stains and dust
    y, x = np.mgrid[0:S, 0:S].astype(np.float32)
    thr = 6.0  # px per thread (~9 mm)
    wx = np.sin(x / thr * np.pi) ** 2
    wy = np.sin(y / thr * np.pi) ** 2
    over = (np.floor(x / thr) + np.floor(y / thr)) % 2
    weave = np.where(over > 0, wx * 0.6 + 0.4, wy * 0.6 + 0.4)
    folds = np.sin(x / S * np.pi * 2 * 3 + noise((S, S), 256, 3) * 2.0) * 0.5 + 0.5
    stain = noise((S, S), 128, 5) * 0.6 + noise((S, S), 32, 6) * 0.4
    base = 0.82 - 0.05 * np.clip((stain - 0.6) * 4, 0, 1) - 0.05 * (1 - folds)
    alb = np.repeat((base * (0.9 + 0.1 * weave))[..., None], 3, axis=2) * np.array([1.0, 0.98, 0.94], np.float32)
    h = weave * 0.25 + folds * 1.2
    r = np.full((S, S), 0.85, np.float32)
    out.append(("canvas", Flat(alb, h - h.mean(), r)))
    # canopy: off-white enamel fascia panels 1.5 m wide (two a module), recessed seams, rivet rows, dirt at the bottom
    pan = np.full((S, S), 0.78, np.float32)
    h = np.zeros((S, S), np.float32)
    seam = (np.abs(((x + S / 4) % (S / 2)) - S / 4) > S / 4 - 3).astype(np.float32)
    hseam = (np.abs(((y + S / 4) % (S / 2)) - S / 4) > S / 4 - 3).astype(np.float32)
    s2 = np.maximum(seam, hseam)
    pan -= 0.35 * s2
    h -= s2
    rv = ((np.abs(((x + S / 4) % (S / 2)) - S / 4) > S / 4 - 14) & (np.abs(((x + S / 4) % (S / 2)) - S / 4) < S / 4 - 8)) & (
        (y % 32) < 5
    )
    pan += 0.08 * rv
    h += 0.6 * rv
    dirt = noise((S, S), 64, 9)
    streak = noise((8, S), 4, 10)
    streak = np.asarray(Image.fromarray((streak * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC), np.float32) / 255
    pan *= 1 - 0.06 * np.clip((dirt - 0.55) * 3, 0, 1) - 0.1 * np.clip((streak - 0.55) * 4, 0, 1)
    alb = np.repeat(pan[..., None], 3, axis=2) * np.array([1.0, 0.99, 0.96], np.float32)
    r = 0.35 + 0.25 * dirt + 0.3 * s2
    out.append(("canopy", Flat(alb, h, r)))
    return out


def main(names):
    for name in names:
        mods = {"roadkill": roadkill, "downtown": downtown, "shared": shared}[name]()
        d = os.path.join(ROOT, "assets/textures", name)
        os.makedirs(d, exist_ok=True)
        tiles = []
        for nm, m in mods:
            alb, e = m.save(os.path.join(d, nm))
            lit_img = alb * (0.45 + 1.2 * e[..., None])
            tiles.append(Image.fromarray((np.clip(lit_img, 0, 1) * 255).astype(np.uint8)).resize((384, 384)))
            print(f"  {name}/{nm}")
        sheet_img = Image.new("RGB", (384 * min(5, len(tiles)), 384 * ((len(tiles) + 4) // 5)))
        for i, t in enumerate(tiles):
            sheet_img.paste(t, ((i % 5) * 384, (i // 5) * 384))
        sheet_img.save(os.path.join(ROOT, f"runs/tex2/facades_{name}.jpg"), quality=88)


if __name__ == "__main__":
    main(sys.argv[1:] or ["roadkill", "downtown", "shared"])
