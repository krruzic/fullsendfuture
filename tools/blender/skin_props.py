"""The special skins' solid extras (docs/cars.md "Special liveries"): the ice-cream cone and its bulbs, the giant pencil (animals and
figures are generated: `scan`),
light bars, lamps, the brass headlamp ... (and two cars' standard bars, <car>0) modelled here from measured mounting points on each body.

blender -b --python tools/blender/skin_props.py -- [skin ...]     (CPU only, a few seconds a skin)

Every part is a parametric surface with its own patch of the skin's atlas, painted here too (colour, height, coat,
roughness, metal), so words are crisp and nothing is unwrapped. Out, per skin, in public/models/cars/props/:
  <skin>.glb    meshes `solid` (vertex colour = occlusion, traced against the car's body) and `lens` (vertex colour =
                the lamp's colour, second uv = its beat), and the lamps' middles and light pools as the `rig` property
  <skin>_a.webp colour   <skin>_n.webp normals (v down the picture)   <skin>_m.webp r coat, g roughness, b metal
Game frame throughout: x left, y up, z forward, metres. Beats: 0 / 1 the two sides of a flasher, 2 steady, 3..4 a place
in a chase (3 + phase).
"""
import json
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "cars", "props")
FONTS = os.path.join(ROOT, "assets", "fonts")
TAU = math.pi * 2
rng = np.random.default_rng(49)

RED, BLUE, AMBER, WARM = "#ff1420", "#1450ff", "#ff8a10", "#ffdca0"


def rgb(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


def norm(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9)


def noise(h, w, cell, seed=0, octaves=3):
    """Smooth noise 0..1, features about `cell` px."""
    r = np.random.default_rng(seed + 1000)
    out, amp, tot = np.zeros((h, w), np.float32), 1.0, 0.0
    for _ in range(octaves):
        gh, gw = max(2, round(h / cell) + 1), max(2, round(w / cell) + 1)
        g = Image.fromarray(r.random((gh, gw)).astype(np.float32))
        out += amp * np.asarray(g.resize((w, h), Image.Resampling.BICUBIC))
        tot += amp
        amp *= 0.5
        cell = max(1.0, cell / 2)
    return np.clip(out / tot, 0, 1)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ── the atlas ──


class Patch:
    """A painted rectangle: colour, height (m), roughness, metal, coat; `m` its size in metres."""

    def __init__(self, w, h, mw, mh, color="#808080", rough=0.5, metal=0.0, coat=0.0):
        self.w, self.h, self.mw, self.mh = w, h, mw, mh
        self.c = np.ones((h, w, 3), np.float32) * rgb(color)
        self.z = np.zeros((h, w), np.float32)
        self.r = np.full((h, w), rough, np.float32)
        self.m = np.full((h, w), metal, np.float32)
        self.k = np.full((h, w), coat, np.float32)
        self.x = self.y = 0

    def grid(self):
        """u, v (0..1, v down)."""
        return np.meshgrid((np.arange(self.w) + 0.5) / self.w, (np.arange(self.h) + 0.5) / self.h)

    def lay(self, a, color=None, rough=None, metal=None, coat=None, lift=0.0):
        """Lays a coat where the mask `a` (0..1) says."""
        a = np.clip(a, 0, 1).astype(np.float32)
        if color is not None:
            c = rgb(color) if isinstance(color, str) else color
            self.c = self.c * (1 - a[..., None]) + c * a[..., None]
        for name, val in (("r", rough), ("m", metal), ("k", coat)):
            if val is not None:
                setattr(self, name, getattr(self, name) * (1 - a) + val * a)
        self.z += a * lift
        return self

    def wear(self, amount=0.06, seed=0, cell=40):
        n = noise(self.h, self.w, cell, seed) - 0.5
        self.c = np.clip(self.c * (1 + n[..., None] * amount * 2), 0, 1)
        self.r = np.clip(self.r + n * amount * 2.5, 0.04, 1)
        return self


class Atlas:
    def __init__(self, size):
        self.s, self.items, self.shelves = size, [], []

    def add(self, p):
        self.items.append(p)
        return p

    def pack(self, pad=4):
        """Places every patch, tallest first, in shelves."""
        for p in sorted(self.items, key=lambda q: (-q.h, -q.w)):
            w, h = p.w + 2 * pad, p.h + 2 * pad
            sh = next((q for q in self.shelves if h <= q[1] and (q[2] + w <= self.s or any(c[1] >= w and c[2] + h <= q[1] for c in q[3]))), None)
            if not sh:
                y = sum(q[1] for q in self.shelves)
                if w > self.s or y + h > self.s:
                    raise RuntimeError(f"atlas full: {w}x{h} at {y} of {self.s}")
                sh = [y, h, 0, []]
                self.shelves.append(sh)
            # (a low patch goes on top of the last one where there is room above it)
            col = next((c for c in sh[3] if c[1] >= w and c[2] + h <= sh[1]), None)
            if not col:
                col = [sh[2], w, 0]
                sh[2] += w
                sh[3].append(col)
            p.x, p.y, p.pad = col[0] + pad, sh[0] + col[2] + pad, pad
            col[2] += h

    def uv(self, p, u, v):
        """Patch 0..1 to the atlas (v down), half a texel in from the edge."""
        return np.stack([(p.x + 0.5 + u * (p.w - 1)) / self.s, (p.y + 0.5 + v * (p.h - 1)) / self.s], -1)

    def write(self, skin):
        s = self.s
        a, n, m = (np.zeros((s, s, 3), np.float32) for _ in range(3))
        n[:] = (0.5, 0.5, 1)
        m[:] = (0, 0.6, 0)
        for p in self.items:
            gy, gx = np.gradient(p.z, p.mh / p.h, p.mw / p.w)
            nn = norm(np.stack([-gx, -gy, np.ones_like(gx)], -1)) * 0.5 + 0.5
            k = p.pad
            sl = np.s_[p.y - k : p.y + p.h + k, p.x - k : p.x + p.w + k]
            e = lambda q: np.pad(q, ((k, k), (k, k), (0, 0)), mode="edge")
            a[sl], n[sl], m[sl] = e(p.c), e(nn), e(np.stack([p.k, p.r, p.m], -1))
        os.makedirs(OUT, exist_ok=True)
        size = 0
        for tag, im, q in (("a", a, 90), ("n", n, 92), ("m", m, 86)):
            f = os.path.join(OUT, f"{skin}_{tag}.webp")
            Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f, quality=q, method=6)
            size += os.path.getsize(f)
        return size


def text(w, h, s, size, font="BigShouldersDisplay.woff2", weight=900, at=(0.5, 0.5), wide=None, turn=0):
    """A mask (0..1) of a word on a w x h picture; `size` its capitals' height in px."""
    f = ImageFont.truetype(os.path.join(FONTS, font), max(6, round(size * 4 / 0.73)))
    if font.startswith("Big"):
        f.set_variation_by_axes([weight])
    elif font.startswith("Fredoka"):
        f.set_variation_by_axes([min(weight, 700), 100])
    x0, y0, x1, y1 = f.getbbox(s)
    t = Image.new("L", (x1 - x0 + 8, y1 - y0 + 8))
    ImageDraw.Draw(t).text((4 - x0, 4 - y0), s, font=f, fill=255)
    tw, th = t.width / 4, t.height / 4
    if wide and tw > wide:
        tw = wide
    t = t.resize((max(1, round(tw)), max(1, round(th))), Image.Resampling.LANCZOS)
    if turn:
        t = t.rotate(turn, expand=True)
    im = Image.new("L", (w, h))
    im.paste(t, (round(at[0] * w - t.width / 2), round(at[1] * h - t.height / 2)))
    return np.asarray(im, np.float32) / 255


def blur(a, r):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255


# ── shapes ──

# (the second time round, the same model for the distance)
FAR = False


def frame(at=(0, 0, 0), y=(0, 1, 0), z=(0, 0, 1)):
    """A frame standing at `at` with its own up along y, facing z: (3x3 with x, y, z as columns, origin)."""
    y = norm(np.array(y, float))
    z = np.array(z, float)
    z = norm(z - y * z.dot(y))
    return np.stack([np.cross(y, z), y, z], 1), np.array(at, float)


class Model:
    def __init__(self, skin, size):
        self.skin, self.atlas = skin, Atlas(size)
        self.parts = {"solid": [], "lens": [], "spin": []}
        self.spin = None
        self.lamps, self.pools, self.memo = [], [], {}

    def patch(self, *a, **k):
        return self.atlas.add(Patch(*a, **k))

    def turning(self, at, axis=(0, 1, 0), rate=0.12):
        """What is made next turns about an axis (one such part a model); None: back to what stands still."""
        self.spin_on = at is not None
        if at is not None:
            self.spin = dict(at=[float(v) for v in at], axis=[float(v) for v in axis], rate=rate)

    spin_on = False

    def mesh(self, P, N, UV, F, patch, fr=None, to="solid", color=None, beat=0.0):
        """Points, normals, patch uvs and triangles into the model (in a frame)."""
        if self.spin_on and to == "solid":
            to = "spin"
        P, N, UV, F = (np.asarray(q) for q in (P, N, UV, F))
        if fr is not None:
            R, o = fr
            P, N = P @ R.T + o, N @ R.T
        a, b, c = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
        g = np.cross(b - a, c - a)
        ok = np.linalg.norm(g, axis=1) > 1e-9
        F, g = F[ok], g[ok]
        back = (g * (N[F[:, 0]] + N[F[:, 1]] + N[F[:, 2]])).sum(1) < 0
        F = np.where(back[:, None], F[:, ::-1], F)
        col = np.ones((len(P), 3), np.float32) if color is None else np.tile(rgb(color) ** 2.2, (len(P), 1))
        self.parts[to].append((P, norm(N), UV, F, col, np.full(len(P), beat, np.float32), patch))

    def grid(self, P, patch, fr=None, N=None, wrap=False, core=None, uv=None, **k):
        """A sheet of (m, n) points; `wrap`: its first and last columns are the same line; `core`: points it faces
        away from."""
        P = np.asarray(P, float)
        m, n = P.shape[:2]
        size = np.linalg.norm(P.reshape(-1, 3).max(0) - P.reshape(-1, 3).min(0))
        if FAR and size < 0.055:
            return
        if N is None:
            du = np.gradient(P, axis=1)
            if wrap:
                du[:, 0] = du[:, -1] = (P[:, 1] - P[:, -2]) / 2
            dv = np.gradient(P, axis=0)
            N = np.cross(du, dv)
            dead = np.linalg.norm(N, axis=-1) < 1e-10
            N = norm(N)
            if core is not None:
                s = (N * (P - core)).sum(-1)
                if s[~dead].mean() < 0:
                    N = -N
                N[dead] = norm((P - core)[dead])
        if uv is None:
            uu, vv = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, m))
            uv = np.stack([uu, vv], -1)
        if FAR:
            ring = np.abs(P[:, 0] - P[:, -1]).max() < 1e-6
            few = lambda k, low: np.unique(np.linspace(0, k - 1, k if k <= low else max(low, math.ceil(k / 2.6))).round().astype(int))
            a, b = few(m, 2 if m <= 5 else 4), few(n, 7 if ring else 2 if n <= 5 else 4)
            P, N, uv = (np.asarray(q_)[a][:, b] for q_ in (P, N, uv))
            m, n = len(a), len(b)
        i = np.arange(m * n).reshape(m, n)
        q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
        F = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
        self.mesh(P.reshape(-1, 3), N.reshape(-1, 3), uv.reshape(-1, 2), F, patch, fr, **k)

    def lathe(self, prof, seg, patch, fr=None, crease=50, arc=(0, TAU), **k):
        """A turned shape: (radius, height) from bottom to top, outside to the right. Long flats keep their normal and
        the short bevels between them bend."""
        p = np.array(prof, float)
        d = np.diff(p, axis=0)
        L = np.maximum(np.linalg.norm(d, axis=1), 1e-9)
        sn = np.stack([d[:, 1], -d[:, 0]], 1) / L[:, None]
        cum = np.concatenate([[0], np.cumsum(L)]) / L.sum()
        cut = [0]
        for i in range(1, len(d)):
            if sn[i].dot(sn[i - 1]) < math.cos(math.radians(crease)):
                cut.append(i)
        cut.append(len(d))
        th = np.linspace(arc[0], arc[1], seg + 1)
        C, S = np.cos(th), np.sin(th)
        for a, b in zip(cut, cut[1:]):
            q, w = p[a : b + 1], L[a:b] ** 2
            nn = np.zeros((b - a + 1, 2))
            nn[:-1] += sn[a:b] * w[:, None]
            nn[1:] += sn[a:b] * w[:, None]
            nn = norm(nn)
            P = np.stack([q[:, :1] * S, np.repeat(q[:, 1:], seg + 1, 1), q[:, :1] * C], -1)
            N = np.stack([nn[:, :1] * S, np.repeat(nn[:, 1:], seg + 1, 1), nn[:, :1] * C], -1)
            uu, vv = np.meshgrid(np.linspace(0, 1, seg + 1), 1 - cum[a : b + 1])
            self.grid(P, patch, fr, N=N, uv=np.stack([uu, vv], -1), **k)

    def tube(self, path, r, seg, patch, fr=None, up=(0, 1, 0), section=None, twist=None, caps=True, **k):
        """A tube along points; `r` a number or one per point; `section`: radius factors round it."""
        path = np.asarray(path, float)
        r = np.broadcast_to(np.asarray(r, float), (len(path),))
        t = norm(np.gradient(path, axis=0))
        a = norm(np.cross(np.array(up, float), t[0]))
        fr_a = [a]
        for i in range(1, len(t)):  # (carried along, so it does not spin)
            a = fr_a[-1] - t[i] * fr_a[-1].dot(t[i])
            fr_a.append(norm(a))
        A = np.array(fr_a)
        B = np.cross(t, A)
        th = np.linspace(0, TAU, seg + 1)
        f = np.ones(seg + 1) if section is None else np.append(section, section[0])
        tw = np.zeros(len(path)) if twist is None else np.asarray(twist)
        ang = th[None] + tw[:, None]
        P = path[:, None] + (r[:, None] * f)[..., None] * (np.cos(ang)[..., None] * A[:, None] + np.sin(ang)[..., None] * B[:, None])
        self.grid(P, patch, fr, wrap=True, core=path[:, None], **k)
        if caps:
            for e, s in ((0, -1), (-1, 1)):
                c = np.repeat(path[e][None], seg + 1, 0)
                NN = np.tile(t[e] * s, (2, seg + 1, 1))
                self.grid(np.stack([P[e], c]), patch, fr, N=NN, uv=np.tile(np.array([0.5, 0.5]), (2, seg + 1, 1)), **k)

    def rbox(self, size, r, patch, fr=None, n=1, faces=None, **k):
        """A box with rounded edges; `faces`: patches for single sides ('+z' ...), the rest take `patch`."""
        h = np.array(size, float) / 2
        r = min(r, h.min() * 0.999)
        ax = lambda H: np.unique(np.concatenate([-H + r * (1 - np.cos(np.linspace(0, math.pi / 2, n + 1))), H - r * (1 - np.cos(np.linspace(0, math.pi / 2, n + 1)))]).round(6))
        for i, name in enumerate("xyz"):
            u, v = [(2, 1), (0, 2), (0, 1)][i]
            for s in (1, -1):
                gu, gv = np.meshgrid(ax(h[u]), ax(h[v]))
                p = np.zeros(gu.shape + (3,))
                p[..., i], p[..., u], p[..., v] = s * h[i], gu, gv
                inner = np.clip(p, -(h - r), h - r)
                N = norm(p - inner)
                P = inner + r * N
                # read upright from outside
                uu = gu / h[u] / 2 + 0.5
                if (name, s) in (("x", 1), ("z", -1), ("y", 1)):
                    uu = 1 - uu
                q = (faces or {}).get(("+" if s > 0 else "-") + name)
                self.grid(P, q or patch, fr, N=N, uv=np.stack([uu, 0.5 - gv / h[v] / 2], -1), **k)

    def disc(self, r, dome, seg, patch, fr, rows=4, **k):
        """A round lens facing +z of its frame, `dome` proud at its middle."""
        t = np.linspace(0, 1, rows + 1)[:, None]
        th = np.linspace(0, TAU, seg + 1)[None]
        x, y = r * t * np.cos(th), r * t * np.sin(th)
        z = np.broadcast_to(dome * (1 - t**2), x.shape)
        N = norm(np.stack([2 * dome * x / r**2, 2 * dome * y / r**2, np.ones_like(x)], -1))
        self.grid(np.stack([x, y, z], -1), patch, fr, N=N, uv=np.stack([0.5 + x / r / 2, 0.5 - y / r / 2], -1), **k)

    def ellipsoid(self, radii, seg, rows, patch, fr=None, shape=None, **k):
        """A ball squashed to three radii, its poles along y; `shape(P)` may bend its points."""
        t = np.linspace(-math.pi / 2, math.pi / 2, rows + 1)[:, None]
        a = np.linspace(0, TAU, seg + 1)[None]
        P = np.stack([radii[0] * np.cos(t) * np.sin(a), radii[1] * np.sin(t) * np.ones_like(a), radii[2] * np.cos(t) * np.cos(a)], -1)
        if shape:
            P = shape(P)
        self.grid(P[::-1], patch, fr, wrap=True, core=P.reshape(-1, 3).mean(0), **k)

    def ribbon(self, path, side, half, patch, fr=None, thick=0.006, crown=0.0, **k):
        """A band along points: `side` its cross direction (one or per point), `half` its half width (one or per point);
        `crown` lifts its middle."""
        path = np.asarray(path, float)
        t = norm(np.gradient(path, axis=0))
        sd = np.broadcast_to(np.asarray(side, float), path.shape)
        sd = norm(sd - t * (sd * t).sum(-1, keepdims=True))
        up = np.cross(t, sd)
        hw = np.broadcast_to(np.asarray(half, float), (len(path),))[:, None]
        w = np.linspace(-1, 1, 5)
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        uv = np.stack(np.meshgrid((w + 1) / 2, ln / ln[-1]), -1)[..., ::-1]
        for s in (1, -1):
            P = path[:, None] + (hw * w)[..., None] * sd[:, None] + (up * thick / 2 * s)[:, None] + (crown * (1 - w**2))[None, :, None] * up[:, None]
            N = np.gradient(P, axis=0)
            N = norm(np.cross(N, np.gradient(P, axis=1)))
            N *= np.sign((N * up[:, None]).sum(-1, keepdims=True)) * s
            self.grid(P, patch, fr, N=N, uv=uv, **k)
        for s in (0, -1):  # its cut edges
            e = path[:, None] + (hw * w[s])[:, None] * sd[:, None] + np.array([-0.5, 0.5])[None, :, None] * thick * up[:, None]
            self.grid(e, patch, fr, N=np.repeat((sd * w[s])[:, None], 2, 1), uv=uv[:, [s, s]], **k)

    def bolt(self, at, up, r, patch):
        if FAR:
            return
        self.lathe([(r, 0), (r, r * 0.75), (r * 0.82, r), (0, r * 1.02)], 6, patch, frame(at, up, (0.3, 0.1, 1)), crease=30)

    def lamp(self, at, size, color, beat):
        self.lamps.append(dict(at=[round(float(v), 4) for v in at], size=round(float(size), 3), color=color, beat=round(float(beat), 3)))

    def pool(self, at, a, b, color, beat):
        """Light lying on a panel: middle and its two half axes; it falls off to the rim."""
        r = lambda q: [round(float(v), 4) for v in q]
        self.pools.append(dict(at=r(at), a=r(a), b=r(b), color=color, beat=round(float(beat), 3)))

    # ── out ──

    def merged(self, which):
        P, N, UV, F, C, B, n = [], [], [], [], [], [], 0
        for p, nn, uv, f, c, b, q in self.parts[which]:
            P.append(p), N.append(nn), UV.append(self.atlas.uv(q, uv[:, 0], uv[:, 1])), F.append(f + n), C.append(c), B.append(b)
            n += len(p)
        return [np.concatenate(q) for q in (P, N, UV, F, C, B)] if P else None

    def finish(self):
        """The first time the full model is put by; the second time round, the distance version joins it and both go out."""
        self.atlas.pack()
        if not FAR:
            Model.near = self
            return
        self.near.far = self
        self.near.write()

    def write(self):
        body = os.path.join(ROOT, "public", "models", "cars", f"{self.skin.rstrip('023')}.glb")
        bpy.ops.wm.read_factory_settings(use_empty=True)
        if os.path.exists(body):  # (the hot potato's bomb rides on any car)
            bpy.ops.import_scene.gltf(filepath=body)
        vs, ts = [], []
        for o in bpy.data.objects:
            if o.type == "MESH":
                o.data.calc_loop_triangles()
                b = len(vs)
                vs += [tuple(o.matrix_world @ v.co) for v in o.data.vertices]
                ts += [[b + i for i in t.vertices] for t in o.data.loop_triangles]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        solid, lens, spin = (self.merged(q) for q in ("solid", "lens", "spin"))
        far = {f"{q}_far": self.far.merged(q) for q in ("solid", "lens", "spin")}
        flip = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)  # game to Blender
        for m in (solid, lens, spin):
            if m:
                b = len(vs)
                vs += [tuple(v) for v in flip(m[0])]
                ts += [[int(b + i) for i in t] for t in m[3]]
        tree = BVHTree.FromPolygons([Vector(v) for v in vs], ts)
        # occlusion: a cosine fan of rays from each point
        k = 40
        i = np.arange(k) + 0.5
        cz, ph = np.sqrt(1 - i / k), i * 2.399963
        fan = np.stack([np.sqrt(1 - cz**2) * np.cos(ph), np.sqrt(1 - cz**2) * np.sin(ph), cz], 1)
        for m in (solid, spin, far["solid_far"], far["spin_far"]):
            if not m:
                continue
            P, N = flip(m[0]), flip(m[1])
            ao = np.empty(len(P), np.float32)
            for j in range(len(P)):
                n = N[j]
                t = norm(np.cross(n, [0.0, 0, 1] if abs(n[2]) < 0.9 else [1.0, 0, 0]))
                d = fan[:, :1] * t + fan[:, 1:2] * np.cross(n, t) + fan[:, 2:] * n
                o = Vector(P[j] + n * (0.004 if m is solid or m is spin else 0.02))
                hit = 0.0
                for q in d:
                    h = tree.ray_cast(o, Vector(q), 0.6)
                    if h[0]:
                        hit += 1 - 0.5 * (h[3] / 0.6)
                ao[j] = 1 - hit / k
            m[4] = np.repeat(np.clip(0.18 + 0.95 * ao, 0, 1)[:, None], 3, 1)
        tris = {}
        for name, m in (("solid", solid), ("lens", lens), ("spin", spin), *far.items()):
            if not m:
                continue
            p, nn, uv, f, c, beat = m
            tris["_far" in name] = tris.get("_far" in name, 0) + len(f)
            me = bpy.data.meshes.new(name)
            me.from_pydata([tuple(v) for v in flip(p)], [], [tuple(int(i) for i in t) for t in f])
            loops = np.empty(len(me.loops), np.int64)
            me.loops.foreach_get("vertex_index", loops)
            me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.stack([uv[loops, 0], 1 - uv[loops, 1]], 1).ravel())
            if name.startswith("lens"):
                b = beat[loops] / 8
                me.uv_layers.new(name="Beat").data.foreach_set("uv", np.stack([b, 1 - b * 0], 1).ravel())
            col = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
            col.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
            me.normals_split_custom_set_from_vertices([tuple(v) for v in flip(nn)])
            o = bpy.data.objects.new(name, me)
            bpy.context.scene.collection.objects.link(o)
            if name == "solid":
                o["rig"] = json.dumps(dict(lamps=self.lamps, pools=self.pools, spin=self.spin))
        os.makedirs(OUT, exist_ok=True)
        f = os.path.join(OUT, f"{self.skin}.glb")
        bpy.ops.export_scene.gltf(filepath=f, export_format="GLB", export_materials="NONE", export_extras=True,
                                  export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                                  export_draco_position_quantization=14, export_draco_texcoord_quantization=12,
                                  export_draco_normal_quantization=10, export_draco_color_quantization=10)
        px = self.atlas.write(self.skin)
        used = sum(s[1] for s in self.atlas.shelves) / self.atlas.s
        print(f"== {self.skin}: {tris.get(False, 0)} triangles ({tris.get(True, 0)} far), {len(self.lamps)} lamps, glb {os.path.getsize(f) // 1024} kB, "
              f"pictures {px // 1024} kB, atlas {self.atlas.s} {used:.0%} full")


def round_corners(prof, b, n=2):
    """A turned profile with every inner corner rounded by b."""
    p = [np.array(q, float) for q in prof]
    out = [p[0]]
    for a, c, d in zip(p, p[1:], p[2:]):
        u, v = a - c, d - c
        k = min(b, np.linalg.norm(u) * 0.45, np.linalg.norm(v) * 0.45)
        s, e = c + norm(u) * k, c + norm(v) * k
        for i in range(n + 1):
            t = i / n
            out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * c + t * t * e)
    return [tuple(q) for q in out + [p[-1]]]


# ── materials used by many ──


def shared(fn):
    """One patch per model for the same material."""
    def got(M, *a, **k):
        key = (fn.__name__, a, tuple(sorted(k.items())))
        if key not in M.memo:
            M.memo[key] = fn(M, *a, **k)
        return M.memo[key]
    return got


@shared
def plain(M, color, rough, metal=0.0, coat=0.0, px=64, wear=0.05, seed=0, size=0.3):
    return M.patch(px, px, size, size, color, rough, metal, coat).wear(wear, seed, px / 3)


def chrome(M):
    return plain(M, "#eef0f3", 0.24, 0.82, coat=0.6, wear=0.05, seed=3)


def black(M):
    return plain(M, "#15161a", 0.45, coat=0.15, wear=0.08, seed=4)


@shared
def leds(M, w=0.24, h=0.08, cols=6, rows=2, px=640):
    """The face of an LED module behind its lens: rows of dies in bright cups under fine flutes."""
    W, H = max(24, round(w * px)), max(16, round(h * px))
    p = M.patch(W, H, w, h, "#ffffff", 0.12, 0.0, 1.0)
    u, v = p.grid()
    cu, cv = (u * cols) % 1 - 0.5, (v * rows) % 1 - 0.5
    d = np.hypot(cu * (w / cols), cv * (h / rows)) / (min(w / cols, h / rows) / 2)
    hot = np.clip(1.15 - d, 0, 1) ** 1.2
    cup = step(0.8, 1.0, d) * (1 - step(1.0, 1.15, d))
    k = 0.28 + 0.85 * hot + 0.16 * cup
    p.c = np.repeat(np.clip(k, 0, 1)[..., None], 3, 2)
    p.z = 0.0012 * np.abs(np.sin(u * cols * 2 * math.pi)) + 0.0015 * (1 - step(0.75, 1.0, d))
    return p


@shared
def flutes(M, d=0.13, ribs=9, px=700):
    """A round headlamp glass: upright flutes, hot in the middle."""
    n = max(48, round(d * px))
    p = M.patch(n, n, d, d, "#ffffff", 0.08, 0.0, 1.0)
    u, v = p.grid()
    r = np.hypot(u - 0.5, v - 0.5) * 2
    k = 0.42 + 0.75 * np.exp(-((r / 0.42) ** 2)) + 0.1 * np.cos(u * ribs * TAU)
    k *= 1 - 0.45 * step(0.82, 1.0, r)
    p.c = np.repeat(np.clip(k, 0, 1)[..., None], 3, 2)
    p.z = 0.0016 * np.abs(np.sin(u * ribs * math.pi)) + 0.001 * np.abs(np.sin(v * 3 * math.pi))
    return p


@shared
def glow_dome(M):
    """A small glass bulb: its filament's light from the base up."""
    p = M.patch(48, 32, 0.12, 0.05, "#ffffff", 0.06, 0.0, 1.0)
    u, v = p.grid()
    p.c = np.repeat(np.clip(0.62 + 0.4 * np.sin(v * math.pi) ** 2, 0, 1)[..., None], 3, 2)
    return p


def bulb(M, at, out, r, glass, socket, color, beat, halo=0.16):
    """A round bulb in a flared cup."""
    fr = frame(at, out, (0.2, 0.3, 1))
    M.lathe([(r * 0.78, -r * 0.7), (r * 0.82, 0), (r * 1.3, r * 0.42), (r * 0.9, r * 0.36)], 8, socket, fr, crease=60)
    a = np.linspace(-0.45, math.pi / 2, 4)
    M.lathe([(r * math.cos(t), r * 1.0 + r * 1.06 * math.sin(t)) for t in a], 8, glass, fr, crease=180, to="lens", color=color, beat=beat)
    M.lamp(np.array(at) + fr[0][:, 1] * r, halo, color, beat)


def light_bar(M, y, z, half, sections, h=0.09, d=0.16, feet=(), solid_base=None, trim=None, top=None, drop=0.03):
    """A light bar across the roof from x = half[0] to half[1]: a rail, lenses with LED modules in them, ribs between and
    caps at the ends. feet: where it stands, `drop` m above the roof (or a (x, roof height) each). sections: (x0, x1, colour, beat) or None colours for a module whose lens is gone."""
    base, trim, top = solid_base or black(M), trim or chrome(M), top or black(M)
    x0, x1 = half
    mid, w = (x0 + x1) / 2, x1 - x0
    M.rbox((w, 0.034, d * 1.08), 0.012, base, frame((mid, y + 0.017, z)))
    M.rbox((w * 0.985, 0.012, d * 1.13), 0.005, trim, frame((mid, y + 0.036, z)))
    cy = y + 0.042 + h / 2
    face, side = leds(M, 0.24, h, 6, 2), leds(M, 0.1, h, 2, 2)
    lid = leds(M, 0.24, d, 6, 3)
    for a, b, color, beat in sections:
        s = ((b - a) - 0.008, h, d)
        c = ((a + b) / 2, cy, z)
        if color is None:
            tray = plain(M, "#a9adb2", 0.3, 0.9, wear=0.25, seed=8)
            M.rbox((s[0] - 0.02, h * 0.45, d * 0.6), 0.008, tray, frame((c[0], y + 0.042 + h * 0.22, z)))
            continue
        M.rbox(s, 0.024, lid, frame(c), n=2, faces={"+z": face, "-z": face, "+x": side, "-x": side}, to="lens", color=color, beat=beat)
        M.rbox((s[0] - 0.05, 0.006, d * 0.34), 0.0028, top, frame((c[0], cy + h / 2 + 0.001, z)))
        M.lamp(c, 0.2 + s[0] * 0.75, color, beat)
        M.pool((c[0], y + 0.004, z), (s[0] * 0.8, 0, 0), (0, 0, d * 2.4), color, beat)
    for x in sorted({q for s in sections for q in s[:2]}):
        M.rbox((0.014, h + 0.012, d + 0.014), 0.006, top, frame((x, cy, z)))
    for x in feet:
        x, roof = x if isinstance(x, tuple) else (x, y - drop)
        t = y - roof + 0.012
        M.rbox((0.034, t, d * 0.5), 0.008, base, frame((x, roof + t / 2 - 0.004, z)))
        M.rbox((0.08, 0.014, d * 0.8), 0.006, trim, frame((x, roof + 0.004, z)))
        for s in (1, -1):
            M.bolt((x + 0.026, roof + 0.01, z + s * d * 0.3), (0, 1, 0), 0.007, trim)


def strobe(M, at, w, h, color, beat, back=False, face=None):
    """A surface-mounted flasher: a bezel with two screws and an LED face, looking ahead (or back)."""
    fr = frame(at, (0, 1, 0), (0, 0, -1 if back else 1))
    b = black(M)
    M.rbox((w + 0.035, h + 0.028, 0.034), 0.01, b, fr)
    f = face or leds(M, w, h, 4, 1)
    R, o = fr
    M.rbox((w, h, 0.022), 0.009, f, (R, o + R[:, 2] * 0.014), to="lens", color=color, beat=beat)
    for s in (1, -1):
        M.disc(0.0055, 0.002, 6, chrome(M), (R, o + R[:, 2] * 0.0172 + R[:, 0] * s * (w / 2 + 0.009)), rows=1)
    M.lamp(o + R[:, 2] * 0.03, 0.12 + w * 0.6, color, beat)


# ── the skins ──


CRUISER_Z = -0.455


def cruiser_bar(M, left, right, **k):
    """The one bar across the cruiser's roof, where its own used to be: two modules either side of a centre block, which the
    roof weapon's ring stands on (data/cars.json `mount`, y 0.65). left / right: (inner, outer) colours and beats."""
    y, d = 0.568, 0.165
    base, trim = k.get("solid_base") or black(M), k.get("trim") or chrome(M)
    secs = []
    for s, mods in ((1, left), (-1, right)):
        for (a, b), (c, beat) in zip(((0.335, 0.53), (0.54, 0.735)), mods):
            secs.append(tuple(sorted((s * a, s * b))) + (c, beat))
    feet = [(s * x, roof) for s in (1, -1) for x, roof in ((0.40, 0.530), (0.655, 0.514))]
    light_bar(M, y, CRUISER_Z, (-0.745, 0.745), secs, d=d, feet=feet, **k)
    # the block: its lid level with the weapon's ring, a speaker grille ahead and behind, two white alley lamps
    M.rbox((0.655, 0.075, d * 1.02), 0.016, base, frame((0, y + 0.042 + 0.034, CRUISER_Z)), n=2)
    M.rbox((0.60, 0.008, d * 0.72), 0.003, trim, frame((0, y + 0.081, CRUISER_Z)))
    M.rbox((0.56, 0.008, d * 0.60), 0.003, base, frame((0, y + 0.0835, CRUISER_Z)))
    g = M.patch(180, 40, 0.3, 0.05, "#0c0d10", 0.6, coat=0.1)
    u, v = g.grid()
    hole = (np.hypot((u * 30) % 1 - 0.5, (v * 5) % 1 - 0.5) < 0.33).astype(np.float32)
    g.lay(1 - hole, "#3a3d43", rough=0.35, metal=0.6, lift=0.0015)
    for s in (1, -1):
        M.rbox((0.30, 0.046, 0.012), 0.004, g, frame((0, y + 0.076, CRUISER_Z + s * d * 0.51), (0, 1, 0), (0, 0, s)))


def cruiser():
    """The cruiser in standard colours: the same bar, smoked, off."""
    M = Model("interceptor0", 512)
    cruiser_bar(M, (("#8890a0", 2), ("#8890a0", 2)), (("#8890a0", 2), ("#8890a0", 2)))
    M.lamps, M.pools = [], []
    M.finish()


def police():
    M = Model("interceptor", 512)
    cruiser_bar(M, ((BLUE, 1), (RED, 0)), ((RED, 0), (BLUE, 1)))
    for s in (1, -1):
        a, i = (RED, 0) if s > 0 else (BLUE, 1)
        strobe(M, (s * 0.2, -0.2, 2.31), 0.13, 0.05, a, i)
        strobe(M, (s * 0.55, 0.035, -2.14), 0.17, 0.03, a, i, back=True)
    M.finish()


def excop():
    M = Model("interceptor2", 512)
    # what was left on the roof at the auction: the bar, one lens with a lamp that still fires, open cups for the rest
    rust = plain(M, "#2b2826", 0.8, 0.2, wear=0.5, seed=21)
    cruiser_bar(M, ((None, 0), (BLUE, 0)), ((None, 0), (None, 0)), solid_base=rust, trim=plain(M, "#8d8f90", 0.5, 0.8, wear=0.4, seed=22), top=rust)
    # the spotlight on the pillar: a chrome bowl on its swivel, the handle's rod going in through the pillar
    shell, bl, glass = chrome(M), black(M), flutes(M, 0.16)
    c, ahead = np.array([0.88, 0.235, 0.56]), norm(np.array([0.1, -0.03, 1.0]))
    fr = frame(c, ahead, (0, 1, 0))
    a = np.linspace(0, math.pi / 2, 6)
    bowl = [(0.088 * math.sin(t) ** 0.8, -0.115 * math.cos(t)) for t in a]
    M.lathe(bowl + [(0.09, 0.012), (0.098, 0.016), (0.098, 0.034), (0.09, 0.04), (0.08, 0.036)], 20, shell, fr, crease=65)
    M.disc(0.081, 0.014, 20, glass, frame(c + ahead * 0.032, (0, 1, 0), ahead), to="lens", color=WARM, beat=2)
    M.lamp(c + ahead * 0.05, 0.34, WARM, 2)
    j = np.array([0.72, 0.1, 0.46])
    M.tube([c + np.array([-0.01, -0.07, -0.05]), c + np.array([-0.03, -0.11, -0.06]), (j + c) / 2 + np.array([0, -0.06, 0]), j, j + np.array([-0.05, 0, -0.01])], 0.014, 8, shell)
    M.lathe(round_corners([(0.036, 0), (0.036, 0.016), (0.02, 0.028), (0, 0.028)], 0.006), 12, bl, frame(j + np.array([-0.012, 0, -0.004]), (0.92, 0.25, 0.3), (0, 0, 1)))
    M.finish()


def ambulance():
    M = Model("freighter", 512)
    light_bar(M, 1.03, 1.13, (-0.88, 0.88),
              [(-0.87, -0.45, BLUE, 1), (-0.43, -0.2, "#e8f0ff", 0), (0.2, 0.43, "#e8f0ff", 1), (0.45, 0.87, BLUE, 0)], h=0.095, d=0.17, feet=(-0.7, 0.7))
    M.rbox((0.38, 0.05, 0.12), 0.02, plain(M, "#cde800", 0.35, coat=1.0, wear=0.05, seed=5), frame((0, 1.09, 1.13)))
    for s in (1, -1):
        i = 0 if s > 0 else 1
        light_bar(M, 1.03, -2.26, tuple(sorted((s * 0.6, s * 0.9))), [tuple(sorted((s * 0.61, s * 0.89))) + (BLUE, i)], h=0.095, d=0.15)
        strobe(M, (s * 0.42, -0.3, 2.39), 0.15, 0.055, BLUE, i)
    M.finish()


PICKUP_FEET = [(s * x, roof) for s in (1, -1) for x, roof in ((0.2, 0.737), (0.58, 0.727))]


def pickup():
    """The pickup in standard colours: a row of clear work lamps, off."""
    M = Model("hauler0", 512)
    light_bar(M, 0.772, 0.2, (-0.62, 0.62), [((i - 2) * 0.244 - 0.12, (i - 2) * 0.244 + 0.12, "#e8e4d6", 2) for i in range(5)], h=0.07, d=0.12, feet=PICKUP_FEET)
    M.lamps, M.pools = [], []
    M.finish()


def recovery():
    M = Model("hauler", 512)
    light_bar(M, 0.772, 0.2, (-0.66, 0.66), [(-0.65, -0.335, AMBER, 1), (-0.325, -0.01, AMBER, 0), (0.01, 0.325, AMBER, 1), (0.335, 0.65, AMBER, 0)], h=0.085, d=0.16, feet=PICKUP_FEET)
    M.finish()


def canadiana():
    M = Model("hauler2", 512)
    # a slim works bar: one long red lens in a white shell, light running out from its middle
    shell = plain(M, "#f4f4f4", 0.3, coat=1.0, wear=0.04, seed=6)
    n = 8
    M.rbox((1.34, 0.026, 0.15), 0.011, shell, frame((0, 0.784, 0.2)))
    f, lid = leds(M, 0.16, 0.05, 4, 1), leds(M, 0.16, 0.12, 4, 2)
    for i in range(n):
        x = (i - (n - 1) / 2) * 0.158
        beat = 3 + (abs(i - (n - 1) / 2) - 0.5) / 4 * 0.6
        M.rbox((0.15, 0.052, 0.12), 0.016, lid, frame((x, 0.823, 0.2)), n=2, faces={"+z": f, "-z": f}, to="lens", color="#ff0a14", beat=beat)
        M.lamp((x, 0.823, 0.2), 0.26, "#ff0a14", beat)
        if i:
            M.rbox((0.01, 0.06, 0.13), 0.004, shell, frame((x - 0.079, 0.823, 0.2)))
    M.rbox((1.3, 0.012, 0.075), 0.005, shell, frame((0, 0.852, 0.2)))
    for s in (1, -1):
        M.rbox((0.05, 0.068, 0.145), 0.02, shell, frame((s * 0.655, 0.818, 0.2)), n=3)
    for x, roof in PICKUP_FEET:
        M.rbox((0.034, 0.05, 0.075), 0.008, shell, frame((x, roof + 0.02, 0.2)))
        M.rbox((0.08, 0.014, 0.12), 0.006, chrome(M), frame((x, roof + 0.004, 0.2)))
        for t in (1, -1):
            M.bolt((x + 0.026, roof + 0.01, 0.2 + t * 0.044), (0, 1, 0), 0.007, chrome(M))
    M.pool((0, 0.745, 0.08), (0.8, 0, 0), (0, 0, 0.42), "#ff0a14", 2)
    M.finish()


def learner():
    M = Model("cabbie2", 512)
    W, H = 420, 190
    p = M.patch(W, H, 0.56, 0.42, "#ff5208", 0.5, coat=0.15)
    u, v = p.grid()
    n = noise(H, W, 22, 5)
    band = step(0.3, 0.31, v) * (1 - step(0.56, 0.57, v))
    hexa = np.abs(np.sin(u * 56 * math.pi)) * np.abs(np.sin(v * 40 * math.pi))
    p.lay(band, "#f2f3ee", rough=0.3, coat=0.6, lift=0.0016)
    p.c *= 1 - (band * 0.1 * hexa)[..., None]
    scuff = step(0.6, 0.72, noise(H, W, 34, 9)) * step(0.35, 0.9, v)
    tread = (np.sin((u * 9 + v * 2.0) * TAU * 2) > 0.1) & (np.abs(u - 0.3 - v * 0.12) < 0.07)
    p.lay(scuff * 0.55 + blur(tread.astype(np.float32), 1) * 0.65 * (n > 0.4), "#2a2320", rough=0.85, coat=0)
    p.z += 0.0015 * n
    rub = M.patch(96, 96, 0.3, 0.3, "#18181b", 0.8).wear(0.2, 12, 14)
    inside = plain(M, "#8a2c06", 0.8, seed=2)
    up = norm(np.array([0.1, 1, -0.06]))
    fr = frame((-0.62, 0.0, -1.94), up, (0.35, 0, 1))
    M.rbox((0.29, 0.034, 0.29), 0.014, rub, (fr[0], fr[1] + fr[0][:, 1] * 0.008), n=2)
    for a in range(4):
        q = a * math.pi / 2 + math.pi / 4
        M.rbox((0.06, 0.02, 0.06), 0.008, rub, (fr[0], fr[1] + fr[0] @ np.array([0.165 * math.sin(q), -0.012, 0.165 * math.cos(q)])))
    M.lathe([(0.112, 0.024), (0.11, 0.034), (0.092, 0.042), (0.086, 0.06), (0.0715, 0.17), (0.0725, 0.173), (0.0565, 0.285), (0.0545, 0.287), (0.034, 0.42), (0.031, 0.427), (0.025, 0.428), (0.021, 0.42)], 24, p, fr, crease=75)
    M.lathe([(0.0, 0.33), (0.021, 0.42)][::-1], 24, inside, fr)
    M.finish()


def school():
    M = Model("stomper2", 1024)
    pencil(M)
    bl, ch = black(M), chrome(M)
    lens_r, lens_a = flutes(M, 0.13, 7), None
    plate_ = M.patch(520, 128, 0.8, 0.185, "#f7a400", 0.42, coat=0.6)
    u, v = plate_.grid()
    e = np.minimum(np.minimum(u * 0.8, (1 - u) * 0.8), np.minimum(v, 1 - v) * 0.185)
    plate_.lay(step(0.008, 0.01, e) * (1 - step(0.0135, 0.0155, e)), K, lift=0.0012)
    t = text(520, 128, "SCHOOL BUS", 76, wide=455)
    plate_.lay(t, K, rough=0.35, lift=0.0018)
    plate_.wear(0.05, 31)
    for z, back in ((0.297, False), (-0.645, True)):
        fr = frame((0, 1.012, z), (0, 1, 0), (0, 0, -1 if back else 1))
        R, o = fr
        M.rbox((1.42, 0.215, 0.085), 0.03, bl, fr, n=3)
        M.rbox((0.8, 0.185, 0.03), 0.012, bl, (R, o + R[:, 2] * 0.036), faces={"+z": plate_})
        for s in (1, -1):
            for x, color, beat in ((0.475, AMBER, 1 if s > 0 else 0), (0.62, RED, 0 if s > 0 else 1)):
                c = o + R @ np.array([s * x, 0, 0.04])
                face = frame(c, R[:, 2], (0, 1, 0))
                M.lathe([(0.066, 0), (0.066, 0.014), (0.06, 0.02), (0.052, 0.016)], 18, ch, face, crease=60)
                M.disc(0.054, 0.016, 18, lens_r, frame(c + R[:, 2] * 0.013, (0, 1, 0), R[:, 2]), rows=3, to="lens", color=color, beat=beat)
                # the hood: a shell over the top of each lamp, longest at its crown
                th = np.linspace(-0.62 * math.pi, 0.62 * math.pi, 15)
                for r, flip_ in ((0.0705, 1), (0.066, -1)):
                    rows = np.stack([np.stack([r * np.sin(th), r * np.cos(th), np.full_like(th, 0.0)], -1),
                                     np.stack([r * np.sin(th), r * np.cos(th), 0.02 + 0.062 * np.cos(th * 0.8) ** 1.0], -1)])
                    N = np.tile(np.stack([np.sin(th), np.cos(th), 0 * th], -1) * flip_, (2, 1, 1))
                    M.grid(rows, bl, (R, c), N=N)
                M.lamp(c + R[:, 2] * 0.03, 0.27, color, beat)
        for s in (1, -1):
            M.rbox((0.07, 0.03, 0.12), 0.008, ch, (R, o + R @ np.array([s * 0.4, 0.085, -0.075])))
    M.finish()


K = "#101012"


def pencil(M):
    """The giant pencil across the rear deck: L is measured from the eraser's end."""
    LE, LF, LB = 0.17, 0.36, 2.06  # ends of the eraser, the ferrule, the painted body at its corners
    Rc, tip = 0.152, 2.56
    ap = Rc * math.cos(math.pi / 6)
    ang = math.radians(13)
    axis = np.array([math.cos(ang), 0.0, math.sin(ang)])
    # it lies in its cradles with a flat up: the frame's y along the pencil, z up
    origin = np.array([0.03, 0.375 + 0.085 + ap, -1.42]) - axis * tip / 2
    fr = (np.stack([np.cross(axis, [0, 1, 0]), axis, [0, 1, 0]], 1), origin)

    # round it: corners 3 points wide, flats 4 more
    bev = 0.05
    th, nn, us = [], [], []
    for k in range(6):
        c = k * math.pi / 3 + math.pi / 6  # (a flat faces z: up)
        for f in (-1, 0, 1):
            th.append(c + f * bev), nn.append(c + f * math.pi / 6 * (0.97 if f else 0)), us.append(None)
        for f in (0.25, 0.5, 0.75):
            th.append(c + bev + (math.pi / 3 - 2 * bev) * f), nn.append(c + math.pi / 6)
    th.append(th[0] + TAU), nn.append(nn[0] + TAU)
    th, nn = np.array(th), np.array(nn)

    def rad(t):
        q = (t - math.pi / 6 + math.pi / 6) % (math.pi / 3) - math.pi / 6  # from the nearest corner
        r = ap / np.cos(np.abs(q) - math.pi / 6)
        return np.minimum(r, Rc * 0.985)

    rr = rad(th)
    half = math.atan(Rc / (tip + 0.03 - LB))
    meet = tip + 0.03 - rr / math.tan(half)  # where the sharpener's cone comes out through each face: the scallops

    # paint: along the pencil x round it
    W, H = 1008, 420
    p = M.patch(W, H, LB + 0.08 - LF, TAU * ap, "#f6a21a", 0.3, coat=1.0)
    u, v = p.grid()
    span = LB + 0.08 - LF
    x = u * span + LF
    a = v * TAU + th[0]
    flat = (np.abs((a % (math.pi / 3)) - math.pi / 6 + 0) )
    # the band and its rings by the ferrule
    for x0, x1, col in ((LF, LF + 0.085, "#12663c"), (LF + 0.1, LF + 0.112, "#12663c"), (LF + 0.125, LF + 0.131, "#d9b45a")):
        p.lay(step(x0 - 0.001, x0, x) * (1 - step(x1, x1 + 0.001, x)), col)
    p.wear(0.035, 41, 60)
    foil = dict(color="#157a48", rough=0.25, metal=0.35, coat=0.6, lift=-0.0014)
    px_m = W / span
    perim = lambda k: ((k * math.pi / 3 + math.pi / 2 - math.pi / 2 - th[0]) % TAU) / TAU  # flat k's middle, up = 0
    for k, turn in ((0, 180), (1, 0), (5, 180), (2, 0), (4, 180), (3, 0)):
        y = perim(k)
        s = 0.085 * px_m
        big = text(W, H, "SCRAWLER", s, at=(0.40, y), turn=turn)
        no = text(W, H, "No.2", s * 0.86, at=(0.70, y), turn=turn, weight=700)
        hb = text(W, H, "HB", s * 0.86, at=(0.86, y), turn=turn)
        p.lay(np.maximum(np.maximum(big, no), hb) * (0.55 + 0.45 * step(0.30, 0.42, noise(H, W, 10, k + 60))), **foil)
    # chips and tooth marks down to the wood, by the ferrule and along two corners
    wood = np.array([0.80, 0.58, 0.36], np.float32)
    corner = np.abs(((a - math.pi / 6) + math.pi / 6) % (math.pi / 3) - math.pi / 6)
    chips = step(0.70, 0.735, noise(H, W, 13, 71) + 0.13 * (corner < 0.07) - 0.12 * (corner > 0.12))
    bites = [(LF + 0.2, 0, 0.026), (LF + 0.27, 0.35, 0.03), (LF + 0.24, -0.5, 0.024), (LF + 0.34, 0.1, 0.026), (LF + 0.31, 2.9, 0.028), (LF + 0.22, 2.6, 0.024), (LF + 0.40, 3.3, 0.022)]
    B = np.zeros_like(u)
    for bx, ba, br in bites:
        da = ((a - ba + math.pi) % TAU - math.pi) * ap
        B = np.maximum(B, np.exp(-(((x - bx) / (br * 0.62)) ** 2) - (da / br) ** 2))
    rag = noise(H, W, 7, 73)
    p.lay(step(0.72, 0.86, B + 0.3 * (rag - 0.5)), "#e8b874", rough=0.75, coat=0)
    p.lay(np.maximum(chips * (corner < 0.16), step(0.8, 0.92, B + 0.34 * (rag - 0.5))), wood, rough=0.8, coat=0, lift=-0.0012)
    # where the sharpener cut: a thin pale line of primer, a little ragged
    edge = np.interp(a % TAU, *(lambda o: (np.sort(th[:-1] % TAU), meet[:-1][o]))(np.argsort(th[:-1] % TAU)), period=TAU)
    p.lay(step(-0.012, -0.004, x - edge + 0.008 * (rag - 0.5)), "#f3dcb0", rough=0.8, coat=0)

    # the body: rows closer together where it was bitten
    xs = np.concatenate([[LF], LF + np.linspace(0.13, 0.46, 12), [1.3, 1.75]])
    rows, uvs = [], []
    for i, xv in enumerate(list(xs) + ["end"]):
        X = meet if xv == "end" else np.full(len(th), xv)
        d = np.zeros(len(th))
        for bx, ba, br in bites:
            da = ((th - ba + math.pi) % TAU - math.pi) * ap
            d = np.maximum(d, 0.011 * np.exp(-(((X - bx) / (br * 0.8)) ** 2) - (da / (br * 1.2)) ** 2))
        r = rr - d
        rows.append(np.stack([r * np.sin(th), X, r * np.cos(th)], -1))
        uvs.append(np.stack([(X - LF) / span, (th - th[0]) / TAU], -1))
    N0 = np.stack([np.sin(nn), 0 * nn, np.cos(nn)], -1)
    P = np.array(rows)
    M.grid(P, p, fr, N=np.tile(N0, (len(rows), 1, 1)), uv=np.array(uvs))

    # the cut wood: shaved facets, grain running to the point, then the lead
    W, H = 300, 320
    q = M.patch(W, H, tip - LB + 0.1, TAU * Rc * 0.6, "#dcae72", 0.62, coat=0.08)
    u, v = q.grid()
    grain = noise(H, W, 5, 81, 2)
    g = Image.fromarray(np.random.default_rng(5).random((H, 9)).astype(np.float32)).resize((W, H), Image.Resampling.BICUBIC)
    streak = np.asarray(g)
    q.c = np.clip(q.c * (0.80 + 0.32 * streak[..., None] + 0.08 * grain[..., None]), 0, 1)
    fine = step(0.72, 0.85, streak)
    q.lay(fine * 0.4, "#a8713c")
    cuts = 17
    sv = (v * cuts) % 1
    q.z = 0.0035 * np.abs(sv - 0.5) * 2 * (1 - u * 0.6) + 0.0005 * streak
    q.c *= (1 - 0.13 * step(0.9, 1.0, np.abs(sv - 0.5) * 2))[..., None]
    lead = 0.72
    wob = 0.018 * np.sin(v * TAU * 5) + 0.012 * np.sin(v * TAU * 11 + 1)
    smear = step(lead - 0.16, lead, u + wob) * 0.45 * noise(H, W, 12, 83)
    q.lay(smear, "#5a5550")
    q.lay(step(lead, lead + 0.012, u + wob), "#33353a", rough=0.3, metal=0.55, coat=0.15)
    base = np.concatenate([meet])
    rows, uvs = [], []
    a0 = min(meet)
    ends = [None, 0.25, 0.5, 0.72, 0.9, 0.975, 1.0]
    for i, t in enumerate(ends):
        if t is None:
            X = base
        else:
            X = base + (tip - base) * t
        r = (tip + 0.03 - X) * math.tan(half)
        if t is not None and t >= 0.975:
            r = r * (0.86 if t < 1 else 0.0)
        rows.append(np.stack([r * np.sin(th), X, r * np.cos(th)], -1))
        uvs.append(np.stack([np.clip((X - a0) / (tip - a0), 0, 1), (th - th[0]) / TAU], -1))
    P = np.array(rows)
    Nc = norm(np.stack([np.sin(th), np.full_like(th, math.tan(half)), np.cos(th)], -1))
    N = np.tile(Nc, (len(rows), 1, 1))
    N[-1] = [0, 1, 0]
    N[-2] = norm(N[-2] + np.array([0, 0.8, 0]))
    M.grid(P, q, fr, N=N, uv=np.array(uvs))

    # the ferrule: rolled ends, two bands of ridges, punched crimps
    W, H = 500, 120
    f = M.patch(W, H, TAU * 0.158, LF - LE + 0.03, "#c9cdd1", 0.24, metal=1.0)
    u, v = f.grid()
    f.wear(0.12, 91, 18)
    dent = np.zeros_like(u)
    for i in range(16):
        dent = np.maximum(dent, np.exp(-((((u * 16 + 0.5 * 0) % 1 - 0.5) * 0.062 / 0.013) ** 2) - (((v - 0.5) * 0.22) / 0.012) ** 2))
    f.z -= dent * 0.008
    f.c *= (1 - 0.35 * dent)[..., None]
    green = step(0.40, 0.41, v) * (1 - step(0.59, 0.60, v))
    f.lay(green * (1 - 0.5 * step(0.5, 0.8, dent)), "#1d8a52", rough=0.25, metal=0.8, coat=0.5)
    R0 = 0.158
    prof = [(R0 - 0.012, LE - 0.012), (R0 - 0.001, LE - 0.012), (R0 + 0.005, LE - 0.004), (R0 + 0.001, LE + 0.006)]
    for y0 in (LE + 0.012, LF - 0.058):
        for i in range(3):
            c = y0 + i * 0.016
            prof += [(R0, c), (R0 + 0.0065, c + 0.004), (R0 + 0.0065, c + 0.008), (R0, c + 0.012)]
    prof += [(R0 + 0.001, LF + 0.0), (R0 + 0.004, LF + 0.008), (R0 - 0.004, LF + 0.013), (ap - 0.004, LF + 0.012)]
    M.lathe(prof, 32, f, fr, crease=180)

    # the rubber: rubbed away to one side, grey where it worked
    W, H = 380, 190
    e = M.patch(W, H, TAU * 0.145, 0.32, "#ef7f8a", 0.78, coat=0.02)
    u, v = e.grid()
    n = noise(H, W, 16, 95)
    e.c = np.clip(e.c * (0.94 + 0.12 * n[..., None]), 0, 1)
    side = 0.5 + 0.5 * np.cos((u - 0.62) * TAU)
    top_ = 1 - v
    dirt = step(0.42, 0.95, top_ + 0.3 * (n - 0.5) + 0.22 * (side - 0.5))
    e.lay(dirt * 0.55, "#6d5f63", rough=0.9)
    e.lay(step(0.6, 0.7, noise(H, W, 10, 97)) * dirt * 0.5, "#3a3538")
    e.z += 0.003 * noise(H, W, 8, 98) * dirt + 0.0008 * n
    prof = np.array([(0.147, LE), (0.149, LE - 0.04), (0.149, 0.075), (0.145, 0.045), (0.133, 0.02), (0.112, 0.006), (0.07, 0.0), (0.0, -0.002)])
    t2 = np.linspace(0, TAU, 29)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    P = np.stack([np.stack([r * np.sin(t2), np.full_like(t2, y), r * np.cos(t2)], -1) for r, y in prof])
    lean = 0.5 + 0.5 * np.cos(t2 - 0.7)
    for i, (r, y) in enumerate(prof):
        w = float(step(0.10, 0.0, np.array(y))) if y < 0.1 else 0.0
        w = max(0.0, 1 - y / 0.1) if y < 0.1 else 0.0
        P[i, :, 1] += w * (0.075 * lean * (r / 0.149) + 0.0375 * (1 - r / 0.149)) + w * 0.006 * np.sin(t2 * 3 + 1)
    uu, vv = np.meshgrid(np.linspace(0, 1, 29), 1 - L / L[-1])
    M.grid(P, e, fr, wrap=True, core=np.array([0, 0.12, 0]), uv=np.stack([uu, vv], -1))

    # two steel cradles, bolted to the deck, lined with rubber, and webbing straps ratcheted down over the top
    steel = plain(M, "#2a2d33", 0.42, 0.7, wear=0.2, seed=45)
    rub, ch = plain(M, "#141416", 0.85, seed=46), chrome(M)
    web = M.patch(300, 40, 0.8, 0.055, "#d8321e", 0.8)
    u, v = web.grid()
    web.c *= (0.85 + 0.15 * np.abs(np.sin(u * 150 * math.pi)) * np.abs(np.sin(v * 9 * math.pi)))[..., None]
    web.lay((np.abs(v - 0.5) > 0.36).astype(np.float32), "#8f1a10")
    web.z = 0.0006 * np.abs(np.sin(u * 150 * math.pi))
    R, o = fr
    for L0 in (0.80, 1.72):
        c = o + R[:, 1] * L0
        side_, along = R[:, 0], R[:, 1]
        deck = 0.38 if abs(c[0]) < 0.52 else 0.352
        loc = (np.stack([side_, [0, 1, 0], along], 1), np.array([c[0], deck, c[2]]))
        cy = c[1] - deck
        w = 0.235
        xs_ = np.array([-w, -0.155, -Rc * 0.99, -ap * math.tan(math.pi / 6), ap * math.tan(math.pi / 6), Rc * 0.99, 0.155, w])
        seat = lambda g: np.array([0.05, 0.11, cy - 0.004, cy - ap - g, cy - ap - g, cy - 0.004, 0.11, 0.05])
        for g, d, pat in ((0.012, 0.035, steel), (0.0, 0.028, rub)):
            ys = seat(g) if pat is steel else seat(0.0)
            x_ = xs_ if pat is steel else xs_ * np.array([0, 0, 0.985, 1, 1, 0.985, 0, 0])
            sl = slice(None) if pat is steel else slice(2, 6)
            lo = np.zeros(8) + 0.012 if pat is steel else ys - 0.013
            x_, ys, lo = x_[sl], ys[sl], lo[sl]
            for s in (1, -1):
                face = np.stack([np.stack([x_, lo, np.full_like(x_, s * d)], -1), np.stack([x_, ys, np.full_like(x_, s * d)], -1)])
                M.grid(face, pat, loc, N=np.tile(np.array([0, 0, s * 1.0]), (2, len(x_), 1)))
            for i in range(len(x_) - 1):
                a_, b_ = np.array([x_[i], ys[i]]), np.array([x_[i + 1], ys[i + 1]])
                nrm = norm(np.array([-(b_ - a_)[1], (b_ - a_)[0]]))
                strip = np.array([[[*a_, -d], [*b_, -d]], [[*a_, d], [*b_, d]]])
                M.grid(strip, pat, loc, N=np.tile(np.array([nrm[0], nrm[1], 0]), (2, 2, 1)))
            if pat is steel:
                for s in (1, -1):
                    M.grid(np.array([[[s * w, 0, -d], [s * w, 0, d]], [[s * w, 0.05, -d], [s * w, 0.05, d]]]), pat, loc, N=np.tile(np.array([s * 1.0, 0, 0]), (2, 2, 1)))
        M.rbox((0.6, 0.014, 0.13), 0.005, steel, (loc[0], loc[1] + np.array([0, 0.006, 0])))
        for sx in (1, -1):
            for sz in (1, -1):
                M.bolt(loc[1] + loc[0] @ np.array([sx * 0.272, 0.013, sz * 0.042]), (0, 1, 0), 0.013, ch)
        # the strap over the hexagon's upper faces and down to the plate
        g = 0.005
        ring = [(math.sin(t) * (Rc + g), cy + math.cos(t) * (Rc + g)) for t in (math.pi / 2, math.pi / 6, -math.pi / 6, -math.pi / 2)]
        path = np.array([(0.25, 0.02), (Rc + 0.012, cy - 0.05)] + ring + [(-Rc - 0.012, cy - 0.05), (-0.25, 0.02)])
        dense = [path[0]]
        for a_, b_, c_ in zip(path, path[1:], path[2:]):
            k = min(0.02, np.linalg.norm(a_ - b_) * 0.4, np.linalg.norm(c_ - b_) * 0.4)
            dense += [b_ + norm(a_ - b_) * k, b_ * 0.5 + (b_ + norm(a_ - b_) * k + b_ + norm(c_ - b_) * k) * 0.25, b_ + norm(c_ - b_) * k]
        dense = np.array(dense + [path[-1]])
        tg = norm(np.gradient(dense, axis=0))
        nr = np.stack([tg[:, 1], -tg[:, 0]], 1)
        if (nr[len(nr) // 2] * [0, 1]).sum() < 0:
            nr = -nr
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))])
        for off, sg in ((0.004, 1), (0.0, -1)):
            q_ = dense + nr * off
            S = np.stack([np.stack([q_[:, 0], q_[:, 1], np.full(len(q_), zz)], -1) for zz in (-0.026, 0.026)])
            NN = np.tile(np.stack([nr[:, 0], nr[:, 1], 0 * nr[:, 0]], -1) * sg, (2, 1, 1))
            uv = np.stack([np.tile(ln / ln[-1], (2, 1)), np.tile(np.array([[0.0], [1.0]]), (1, len(ln)))], -1)
            M.grid(S, web, loc, N=NN, uv=uv)
        # its ratchet, on the side the chase camera sees, and hooks at the plate
        rs = 1 if (loc[0] @ np.array([1.0, 0, 0]))[2] < 0 else -1
        m1, m2 = np.array([rs * 0.25, 0.02]), np.array([rs * (Rc + 0.012), cy - 0.05])
        dn = norm(m2 - m1)
        at = loc[1] + loc[0] @ np.array([*((m1 + m2) / 2), 0])
        out_ = loc[0] @ np.array([dn[1] * rs, -dn[0] * rs, 0])
        if out_[1] < 0:
            out_ = -out_
        rf = frame(at + out_ * 0.016, loc[0] @ np.array([dn[0], dn[1], 0]), out_)
        M.rbox((0.074, 0.085, 0.022), 0.006, ch, rf)
        M.rbox((0.06, 0.06, 0.016), 0.006, steel, (rf[0], rf[1] + out_ * 0.017 + rf[0][:, 1] * 0.02))
        M.tube([rf[1] + rf[0] @ np.array([s * 0.042, -0.028, 0.004]) for s in (-1, 1)], 0.011, 8, ch, up=out_)
        for s in (1, -1):
            M.rbox((0.03, 0.022, 0.07), 0.006, ch, (loc[0], loc[1] + loc[0] @ np.array([s * 0.253, 0.022, 0])))


def engine():
    M = Model("inferno2", 512)
    brass = plain(M, "#d8a740", 0.2, 1.0, wear=0.13, seed=51, px=128)
    dark, iron = plain(M, "#8a6420", 0.38, 1.0, wear=0.25, seed=52), black(M)
    glass = flutes(M, 0.24, 11, 800)
    red = plain(M, "#b81c16", 0.35, coat=1.0, seed=53)
    # the headlamp on its bracket over the buffer beam
    c, z = np.array([0, 0.045, 2.06]), (0, 0, 1)
    fr = frame(c, z, (0, 1, 0))
    a = np.linspace(0.12, math.pi / 2, 6)
    back_ = [(0.118 * math.sin(t), -0.075 - 0.05 * math.cos(t)) for t in a]
    M.lathe([(0.0, -0.127)] + back_ + round_corners([(0.119, -0.07), (0.119, 0.05), (0.132, 0.052), (0.138, 0.062), (0.138, 0.078), (0.13, 0.088), (0.116, 0.086)], 0.004), 28, brass, fr, crease=70)
    for y in (-0.045, 0.028):
        M.lathe([(0.119, y - 0.005), (0.1235, y - 0.003), (0.1235, y + 0.003), (0.119, y + 0.005)], 28, dark, fr)
    M.disc(0.118, 0.022, 28, glass, frame(c + np.array([0, 0, 0.078]), (0, 1, 0), z), rows=4, to="lens", color=WARM, beat=2)
    M.lamp(c + np.array([0, 0, 0.13]), 0.42, WARM, 2)
    # its chimney
    M.lathe(round_corners([(0.034, 0.0), (0.034, 0.045), (0.05, 0.05), (0.05, 0.06), (0.038, 0.064), (0.038, 0.076), (0.052, 0.081), (0.044, 0.094), (0.0, 0.106)], 0.003), 16, brass, frame(c + np.array([0, 0.108, -0.01])), crease=60)
    for s in (1, -1):
        M.tube([c + np.array([s * 0.1, -0.055, 0]), c + np.array([s * 0.108, -0.12, 0]), c + np.array([s * 0.1, -0.165, 0])], 0.014, 8, iron)
        M.bolt(c + np.array([s * 0.122, 0, 0]), (s, 0, 0), 0.016, dark)
    M.rbox((0.3, 0.018, 0.13), 0.006, iron, frame((0, -0.118, 2.06)))
    for sx in (1, -1):
        for sz in (1, -1):
            M.bolt((sx * 0.128, -0.11, 2.06 + sz * 0.045), (0, 1, 0), 0.011, brass)
    # the bell in its yoke behind it
    b = np.array([0, 0.0, 1.83])
    bell = [(0.0, 0.092), (0.03, 0.09), (0.05, 0.072), (0.057, 0.03), (0.064, -0.01), (0.083, -0.045), (0.086, -0.055), (0.08, -0.057), (0.06, -0.02), (0.045, 0.03)][::-1]
    M.lathe(bell, 24, brass, frame(b, (0.06, 1, 0.18)), crease=75)
    M.lathe([(0.0, -0.075), (0.013, -0.07), (0.013, -0.058), (0.004, -0.045), (0.004, 0.0)], 8, dark, frame(b, (0.06, 1, 0.18)))
    M.tube([b + np.array([s_, y, 0]) for s_, y in ((-0.115, -0.165), (-0.115, 0.03), (-0.1, 0.085), (-0.05, 0.115), (0.05, 0.115), (0.1, 0.085), (0.115, 0.03), (0.115, -0.165))], 0.011, 8, iron, up=(0, 0, 1))
    M.rbox((0.29, 0.014, 0.06), 0.005, iron, frame(b + np.array([0, -0.168, 0])))
    M.lathe([(0.012, 0.09), (0.012, 0.115), (0.0, 0.118)], 8, brass, frame(b))
    # the tail lamps: red bullseyes in black cans with a carrying loop
    eye = flutes(M, 0.09, 1, 700)
    for s in (1, -1):
        t = np.array([s * 0.74, -0.122, -2.1])
        M.lathe(round_corners([(0.052, 0.0), (0.052, 0.012), (0.046, 0.016), (0.046, 0.105), (0.053, 0.109), (0.053, 0.117), (0.03, 0.135), (0.022, 0.148), (0.0, 0.15)], 0.003), 16, iron, frame(t), crease=55)
        M.tube([t + np.array([math.cos(q) * 0.036, 0.135 + math.sin(q) * 0.05, 0]) for q in np.linspace(0, math.pi, 9)], 0.004, 6, brass, up=(0, 0, 1))
        for d in ((0, 0, -1), (s, 0, 0)):
            d = np.array(d, float)
            e = t + np.array([0, 0.06, 0]) + d * 0.043
            M.lathe([(0.037, 0), (0.037, 0.012), (0.03, 0.013)], 14, brass, frame(e, d, (0, 1, 0)), crease=50)
            M.disc(0.031, 0.014, 14, eye, frame(e + d * 0.01, (0, 1, 0), d), rows=3, to="lens", color=RED, beat=2)
        M.lamp(t + np.array([0, 0.06, -0.06]), 0.2, RED, 2)
        M.rbox((0.12, 0.01, 0.12), 0.004, brass, frame(t + np.array([0, 0.002, 0])))
    M.finish()


def icecream():
    M = Model("freighter2", 1024)
    CH = chrome(M)
    dome, sock = glow_dome(M), chrome(M)
    SWEET = ["#ff3c8c", "#30e0b8", "#ffc428", "#3cb0ff"]
    C = np.array([0.0, 1.10, -1.93])
    fr = frame(C)

    # the plinth: a moulded pink drum on a bolted steel flange, a skirt down over the roof's step
    W, H = 420, 110
    g = M.patch(W, H, TAU * 0.33, 0.42, "#f0608f", 0.3, coat=1.0)
    u, v = g.grid()
    n = noise(H, W, 20, 3)
    swag = step(0.0, 0.02, 0.56 + 0.05 * np.sin(u * TAU * 12) - v) * step(0.33, 0.34, v)
    g.lay(swag, "#fff0d4", lift=0.001)
    g.wear(0.04, 6, 30)
    g.lay(step(0.70, 0.76, n) * step(0.7, 0.95, v), "#7e6a60", rough=0.85, coat=0.1)
    steel = plain(M, "#6f747a", 0.36, 0.9, wear=0.15, seed=7)
    M.lathe(round_corners([(0.372, -0.085), (0.372, -0.052), (0.33, -0.046)], 0.005), 32, steel, fr)
    M.lathe(round_corners([(0.332, -0.05), (0.332, 0.03), (0.308, 0.072), (0.225, 0.095), (0.215, 0.125), (0.10, 0.132)], 0.013, 3), 40, g, fr, crease=180)
    M.lathe([(0.331, -0.012), (0.34, -0.007), (0.34, 0.005), (0.331, 0.01)], 40, CH, fr, crease=180)
    for i in range(10):
        t = i / 10 * TAU
        M.bolt(C + np.array([0.352 * math.sin(t), -0.05, 0.352 * math.cos(t)]), (0, 1, 0), 0.0105, CH)
    N = 12
    for i in range(N):
        t = (i + 0.5) / N * TAU
        d = np.array([math.sin(t), 0, math.cos(t)])
        out = norm(d * 0.55 + np.array([0, 1, 0]))
        bulb(M, C + d * 0.268 + np.array([0, 0.094, 0]), out, 0.0215, dome, sock, SWEET[i % 4], 3 + (i % 4) / 4, 0.15)
    for k, col in enumerate(SWEET):
        M.pool(C + np.array([0, 0.015, 0]), (0.62, 0, 0), (0, 0, 0.62), col, 3 + k / 4)

    # the socket the cone stands in, and three stays up to a hoop round it
    M.lathe(round_corners([(0.135, 0.12), (0.135, 0.15), (0.118, 0.162), (0.128, 0.225), (0.136, 0.23), (0.134, 0.24), (0.11, 0.238)], 0.004), 28, CH, fr, crease=60)

    # the cone: a real lattice, ridges on every fourth line both ways
    y0, y1, r0, r1 = 0.15, 0.60, 0.078, 0.222
    W, H = 560, 230
    w = M.patch(W, H, TAU * 0.17, 0.47, "#d18a3c", 0.42, coat=0.75)
    seg, rows = 56, 20
    u, v = w.grid()
    a_, b_ = u * seg + (1 - v) * rows, u * seg - (1 - v) * rows
    ridge = lambda q: np.clip(1 - np.abs((q + 2) % 4 - 2) / 0.95, 0, 1)
    lat = np.maximum(ridge(a_), ridge(b_))
    n = noise(H, W, 26, 13)
    w.c = np.clip(w.c * (0.70 + 0.52 * lat[..., None]) * (0.9 + 0.2 * n[..., None]), 0, 1)
    w.lay(step(0.62, 0.8, n) * 0.35, "#8f4e1a")
    w.z = 0.0055 * step(0, 1, lat)
    w.r += 0.12 * (1 - lat)
    w.lay(step(0.76, 0.79, noise(H, W, 9, 17)) * lat * step(0.55, 0.9, v), "#efe2c8", rough=0.8, coat=0)
    th = np.linspace(0, TAU, seg + 1)
    P, Nn = [], []
    slope = (r1 - r0) / (y1 - y0)
    for j in range(rows + 1):
        t = j / rows
        i = np.arange(seg + 1)
        up = np.maximum((i + j) % 4 == 0, (i - j) % 4 == 0)
        r = r0 + (r1 - r0) * t + np.where(up, 0.0055, -0.0015)
        P.append(np.stack([r * np.sin(th), np.full_like(th, y0 + (y1 - y0) * t), r * np.cos(th)], -1))
        Nn.append(norm(np.stack([np.sin(th), np.full_like(th, -slope), np.cos(th)], -1)))
    uu, vv = np.meshgrid(np.linspace(0, 1, seg + 1), 1 - np.linspace(0, 1, rows + 1))
    M.grid(np.array(P), w, fr, N=np.array(Nn), uv=np.stack([uu, vv], -1))
    # the rolled lip
    lipw = M.patch(420, 56, TAU * 0.23, 0.14, "#c67d32", 0.42, coat=0.75)
    u, v = lipw.grid()
    k = np.clip(1 - np.abs(((u * 42 + v * 2.2) % 1) - 0.5) / 0.2, 0, 1)
    lipw.c = np.clip(lipw.c * (0.82 + 0.4 * k[..., None]), 0, 1)
    lipw.z = 0.003 * k
    a = np.linspace(-2.5, 1.9, 9)
    M.lathe([(r1 + 0.012 + 0.028 * math.cos(t), y1 + 0.004 + 0.028 * math.sin(t)) for t in a], 48, lipw, fr, crease=180)
    hy = 0.40
    hr = r0 + (r1 - r0) * (hy - y0) / (y1 - y0) + 0.007
    M.lathe([(hr - 0.004, hy - 0.016), (hr + 0.004, hy - 0.015), (hr + 0.012, hy + 0.014), (hr + 0.006, hy + 0.016)], 32, CH, fr, crease=180)
    for i in range(3):
        t = i / 3 * TAU + math.pi / 3 + TAU / 24
        d = np.array([math.sin(t), 0, math.cos(t)])
        M.tube([C + d * 0.222 + np.array([0, 0.085, 0]), C + d * 0.232 + np.array([0, 0.18, 0]), C + d * 0.222 + np.array([0, 0.33, 0]), C + d * (hr + 0.012) + np.array([0, hy, 0])], 0.0095, 8, CH, up=(0.3, 0, 1))
        M.lathe(round_corners([(0.026, 0), (0.026, 0.01), (0.012, 0.018)], 0.003), 10, CH, frame(C + d * 0.222 + np.array([0, 0.088, 0]), norm(d * 0.25 + np.array([0, 1, 0]))))

    # what has melted over the lip: a glossy skirt with runs of its own length
    seg = 64
    th = np.linspace(0, TAU, seg + 1)
    runs = [(0.35, 0.16, 0.13), (1.0, 0.07, 0.10), (1.55, 0.19, 0.12), (2.35, 0.10, 0.14), (3.0, 0.21, 0.12), (3.75, 0.08, 0.12), (4.4, 0.15, 0.13), (5.05, 0.23, 0.11), (5.75, 0.10, 0.13)]
    dl = np.full(seg + 1, 0.028)
    for c, ln, wd in runs:
        dl += ln * np.exp(-((((th - c + math.pi) % TAU - math.pi) / wd) ** 4))
    cone_r = lambda y: r0 + (r1 - r0) * (y - y0) / (y1 - y0)
    P = []
    yt = y1 + 0.03
    prof = [(r1 - 0.05, yt + 0.02), (r1 - 0.01, yt + 0.016), (r1 + 0.027, yt + 0.008), (r1 + 0.046, y1 + 0.008), (r1 + 0.044, y1 - 0.012)]
    for r, y in prof:
        P.append(np.stack([r * np.sin(th), np.full_like(th, y), r * np.cos(th)], -1))
    for t, fat in ((0.35, 0.020), (0.7, 0.019), (0.88, 0.023), (0.97, 0.016), (1.0, -0.004)):
        y = (y1 - 0.012) - dl * t
        blend = np.clip((y1 - 0.012 - y) / 0.05, 0, 1)
        r = (r1 + 0.044) * (1 - blend) + (cone_r(y) + 0.005 + fat) * blend
        P.append(np.stack([r * np.sin(th), y, r * np.cos(th)], -1))
    m_ = M.patch(360, 96, TAU * 0.24, 0.3, "#ff7fa6", 0.18, coat=1.0)
    u, v = m_.grid()
    m_.wear(0.04, 23, 40)
    M.grid(np.array(P)[::-1], m_, fr, wrap=True, core=np.array([0, y1 - 0.06, 0]))

    # the swirl: a fluted rope of soft serve wound up to a curled tip, strawberry down one side, vanilla the other
    steps, seg = 84, 14
    s = np.linspace(0, 1, steps)
    turns = 3.35
    ph = s**0.92 * turns * TAU
    Rc = 0.128 * (1 - s) ** 0.85
    yc = yt + 0.028 + 0.375 * s**1.02
    rt = 0.092 * (1 - s) ** 0.62 + 0.010
    path = np.stack([Rc * np.sin(ph), yc, Rc * np.cos(ph)], -1)
    tail = np.clip((s - 0.93) / 0.07, 0, 1)
    path[:, 0] += 0.05 * tail**1.6
    path[:, 1] += 0.012 * np.sin(tail * math.pi) - 0.012 * tail**3
    W, H = 260, 740
    o = M.patch(W, H, TAU * 0.075, 2.2, "#fff1d8", 0.24, coat=1.0)
    u, v = o.grid()
    along = 1 - v
    lob = 0.5 + 0.5 * np.cos((u * 9 + along * 7) * TAU)
    straw = step(0.47, 0.53, 0.5 + 0.5 * np.sin((u + 0.22 + along * 0.55) * TAU) + 0.05 * (noise(H, W, 18, 27) - 0.5))
    o.lay(straw, "#ff86ac")
    o.c = np.clip(o.c * (0.78 + 0.27 * lob[..., None]), 0, 1)
    o.z = 0.010 * lob**0.7 * (1 - 0.6 * along)
    # raspberry sauce, thick where it stopped
    n = noise(H, W, 52, 29, 2)
    sauce = step(0.575, 0.60, n + 0.10 * np.sin(u * TAU * 2 + along * 40) - 0.04)
    o.lay(sauce, "#a80a2c", rough=0.08, coat=1.0)
    o.z += blur(sauce, 4) * 0.006
    P0 = len(M.parts["solid"])
    M.tube(path[::-1], rt[::-1], seg, o, fr, up=(0, 0, 1), caps=False)
    swirl = M.parts["solid"][P0]
    M.lathe([(0.19, yt + 0.0), (0.15, yt + 0.09), (0.10, yt + 0.2), (0.05, yt + 0.3), (0.0, yt + 0.36)], 16, m_, fr, crease=180)

    # sprinkles, sunk a little into it
    pal = M.patch(60, 12, 0.3, 0.05, "#ffffff", 0.3, coat=0.9)
    for i, c in enumerate(["#ff3b30", "#ffd21f", "#28c76f", "#2f9bff", "#ffffff"]):
        pal.c[:, i * 12 : (i + 1) * 12] = rgb(c)
    SP, SN = swirl[0], swirl[1]
    r = np.random.default_rng(12)
    got = []
    good = np.where((SN[:, 1] > -0.1) & (SP[:, 1] < C[1] + yt + 0.33))[0]
    while len(got) < 44:
        i = r.choice(good)
        out = SP[i] - np.array([0, SP[i][1], C[2]])
        if SN[i].dot(np.array([out[0], 0.05, out[2]])) < 0.02 or any(np.linalg.norm(SP[i] - q) < 0.045 for q in got):
            continue
        got.append(SP[i])
        t = norm(np.cross(SN[i], r.normal(size=3)))
        R_ = np.stack([np.cross(t, SN[i]), t, SN[i]], 1)
        L, q = 0.021, 0.0072
        prof = [(0, -L), (q, -L + 0.006), (q, L - 0.006), (0, L)]
        th5 = np.linspace(0, TAU, 6)
        PP = np.stack([np.stack([a * np.sin(th5), np.full(6, b), a * np.cos(th5)], -1) for a, b in prof])
        col = (len(got) % 5 + 0.5) / 5
        M.grid(PP, pal, (R_, SP[i] + SN[i] * 0.003), wrap=True, core=np.zeros(3), uv=np.tile(np.array([col, 0.5]), PP.shape[:2] + (1,)))

    # the chocolate flake: a crumbling fold of ribbons
    f = M.patch(150, 150, TAU * 0.032, 0.36, "#5a2f1a", 0.62, coat=0.12)
    u, v = f.grid()
    n = noise(150, 150, 10, 33)
    ribs = np.abs(np.sin((u * 7 + 0.35 * np.sin(v * 7) + 0.2 * n) * math.pi))
    f.c = np.clip(f.c * (0.62 + 0.75 * ribs[..., None]), 0, 1)
    f.z = 0.006 * ribs + 0.002 * n
    d = norm(np.array([-0.42, 1.0, -0.30]))
    b0 = C + np.array([-0.075, yt + 0.10, -0.055])
    sect = 1 + 0.10 * np.sin(np.arange(12) * 2.6) + 0.05 * np.cos(np.arange(12) * 4.1)
    ts = np.linspace(0, 0.37, 8)
    M.tube([b0 + d * t for t in ts], 0.034 * (1 + 0.05 * np.sin(ts * 40)), 12, f, section=sect, up=(0, 0, 1))

    # ── the van's other lights ──
    # the header over the windscreen: a lit box in a chrome frame, its name ahead and what it sells behind
    shell = plain(M, "#f0608f", 0.3, coat=1.0, wear=0.05, seed=36)

    def pane(word, font, ink, size, wide):
        p = M.patch(700, 84, 1.36, 0.155, "#fff3da", 0.2, coat=1.0)
        u, v = p.grid()
        lampk = 0.80 + 0.20 * np.abs(np.sin(u * 5 * math.pi)) ** 0.7
        p.c *= (lampk * (0.82 + 0.18 * np.sin(v * math.pi)))[..., None]
        e = np.minimum(np.minimum(u * 1.36, (1 - u) * 1.36), np.minimum(v, 1 - v) * 0.155)
        p.lay(step(0.008, 0.009, e) * (1 - step(0.012, 0.0135, e)), ink)
        p.lay(text(700, 84, word, size, font=font, wide=wide), ink)
        return p

    ahead, behind = pane("Brain Freeze", "Lobster.ttf", "#e0105e", 50, 520), pane("ICE CREAM", "BigShouldersDisplay.woff2", "#e0105e", 50, 420)
    hc = np.array([0, 1.155, 1.0])
    M.rbox((1.56, 0.225, 0.13), 0.05, shell, frame(hc), n=3)
    for s, p in ((1, ahead), (-1, behind)):
        hf = frame(hc + np.array([0, 0, s * 0.066]), (0, 1, 0), (0, 0, s))
        M.rbox((1.40, 0.178, 0.014), 0.006, CH, hf)
        M.rbox((1.36, 0.155, 0.018), 0.007, p, hf, faces={"+z": p}, to="lens", color="#b4b4b4", beat=2)
    for s in (1, -1):
        M.rbox((0.07, 0.05, 0.16), 0.012, steel, frame((s * 0.55, 1.035, 1.0)))
    for i in range(11):
        bulb(M, (0.70 - i * 0.14, 1.262, 1.0), (0, 1, 0), 0.02, dome, sock, SWEET[i % 4], 3 + (i % 4) / 4, 0.14)
    M.pool((0, 1.026, 0.80), (0.95, 0, 0), (0, 0, 0.34), "#ffd9a0", 2)
    # bulbs on a rail down both edges of the roof and across the back
    rail = 1.128
    for s in (1, -1):
        M.tube([(s * 0.905, 1.03, 0.86), (s * 0.905, rail - 0.02, 0.84), (s * 0.905, rail, 0.79), (s * 0.905, rail, -2.30), (s * 0.89, rail, -2.36), (s * 0.84, rail, -2.385), (s * 0.02, rail, -2.385)], 0.0095, 6, CH, up=(1, 0, 0.01))
        for i in range(10):
            z = 0.70 - i * 0.325
            bulb(M, (s * 0.915, rail + 0.004, z), (s * 0.75, 1, 0), 0.0205, dome, sock, SWEET[i % 4], 3 + (i % 4) / 4, 0.15)
        for z in (0.2, -0.8, -1.7):
            M.tube([(s * 0.905, rail, z), (s * 0.90, 1.0, z)], 0.008, 6, CH, up=(0, 0, 1))
        for x in (0.75, 0.42):
            M.tube([(s * x, rail, -2.385), (s * x, 0.985, -2.37)], 0.008, 6, CH, up=(1, 0, 0))
        for i, x in enumerate((0.72, 0.48, 0.24)):
            bulb(M, (s * x, rail + 0.004, -2.392), (0, 1, -0.75), 0.0205, dome, sock, SWEET[(i + (1 if s > 0 else 2)) % 4], 3 + ((i + (1 if s > 0 else 2)) % 4) / 4, 0.15)
        # a strip light under the painted awning, washing the hatch
        z0 = -0.6
        strip = leds(M, 0.3, 0.02, 12, 1)
        M.rbox((0.026, 0.024, 1.22), 0.008, CH, frame((s * 1.028, 0.655, z0)))
        M.rbox((0.018, 0.012, 1.16), 0.005, strip, frame((s * 1.032, 0.641, z0)), to="lens", color="#ffe6b8", beat=2)
        M.pool((s * 1.034, 0.42, z0), (0, 0, 0.72), (0, 0.26, 0), "#ffcf8a", 2)
    M.finish()


# ── the thirds ──


_trees = {}


_skins = {}


def car_tree(car):
    if car not in _trees:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "cars", f"{car}.glb"))
        vs, ts = [], []
        for o in bpy.data.objects:
            if o.type == "MESH":
                o.data.calc_loop_triangles()
                vs = [tuple(o.matrix_world @ v.co) for v in o.data.vertices]
                ts = [t.vertices[:] for t in o.data.loop_triangles]
                uv = o.data.uv_layers.active.data
                _skins[car] = np.array(vs), np.array(ts), np.array([[uv[i].uv[:] for i in t.loops] for t in o.data.loop_triangles])
        _trees[car] = BVHTree.FromPolygons([Vector(v) for v in vs], ts)
    return _trees[car]


def cast(M, o, d):
    """Where a ray first meets the car's body (game frame), or None."""
    h = car_tree(M.skin.rstrip("0234")).ray_cast(Vector((o[0], -o[2], o[1])), Vector((d[0], -d[2], d[1])))
    return np.array([h[0].x, h[0].z, -h[0].y]) if h[0] else None


def top(M, x, z):
    h = cast(M, (x, 5, z), (0, -1, 0))
    return h[1] if h is not None else 0.0


def sunstrip(M, view, share, cols=65, rows=7):
    """A vinyl band along the top of the front or rear glass, cut to the pane in the car's zone mask: its upper edge runs
    along the seal, its ends along the pillars, its lower edge is the roof line's own curve `share` of the glass further
    down. Gives its points, normals, uvs (true to scale: letters keep their shape) and its size in metres."""
    car = M.skin.rstrip("0234")
    tree = car_tree(car)
    vs, ts, uvs = _skins[car]
    g = json.load(open(os.path.join(ROOT, "data", "glass.json")))[car]
    mask = np.asarray(Image.open(os.path.join(ROOT, "public", "models", "cars", f"{car}_mask.webp")).convert("RGB"), np.float32).min(-1) / 255
    n = norm(np.array([0, *g[view][1:]], float))
    right = np.array([math.copysign(1, n[2]), 0, 0])  # (as read from outside)
    up = norm(np.array([0, 1, 0]) - n * n[1])
    mid = cast(M, (0, g["y"][0] + 0.75 * (g["y"][1] - g["y"][0]), math.copysign(5, n[2])), (0, 0, -math.copysign(1, n[2])))
    game = lambda v: Vector((v[0], -v[2], v[1]))

    def hit(x, t):
        """The body there, and how far inside a pane it is (0.5: on its edge)."""
        h = tree.ray_cast(game(mid + right * x + up * t + n * 0.6), game(-n))
        if not h[0]:
            return None, 0.0
        a, b, c = vs[ts[h[2]]]
        q = np.array(h[0])
        k = np.linalg.lstsq(np.stack([b - a, c - a], 1), q - a, rcond=None)[0]
        u, v = uvs[h[2]].T @ np.array([1 - k.sum(), *k])
        x_, y_ = u % 1 * mask.shape[1] - 0.5, (1 - v % 1) * mask.shape[0] - 0.5
        i, j = int(np.clip(y_, 0, mask.shape[0] - 2)), int(np.clip(x_, 0, mask.shape[1] - 2))
        fy, fx = np.clip(y_ - i, 0, 1), np.clip(x_ - j, 0, 1)
        m = mask[i : i + 2, j : j + 2]
        return np.array([q[0], q[2], -q[1]]), float((1 - fy) * (m[0, 0] * (1 - fx) + m[0, 1] * fx) + fy * (m[1, 0] * (1 - fx) + m[1, 1] * fx))

    xs, tt = np.arange(-0.96, 0.961, 0.01), np.arange(-0.75, 0.6, 0.006)
    V = np.array([[hit(x, t)[1] for x in xs] for t in tt])
    im = Image.fromarray(((V > 0.5) * 255).astype(np.uint8)).copy()
    ImageDraw.floodfill(im, (int(np.abs(xs).argmin()), int(np.abs(tt).argmin())), 128)
    pane = np.asarray(im) == 128

    def edge(on, val, at, last):
        i = np.flatnonzero(on)
        i = i[-1] if last else i[0]
        j = min(max(i + (1 if last else -1), 0), len(at) - 1)
        return at[i] + (at[j] - at[i]) * np.clip((val[i] - 0.5) / max(val[i] - val[j], 1e-3), 0, 1)

    has = np.flatnonzero(pane.sum(0) > 8)
    cx = xs[has]
    T = np.array([edge(pane[:, i], V[:, i], tt, True) for i in has])
    B = np.array([edge(pane[:, i], V[:, i], tt, False) for i in has])
    T[1:-1] = np.median([T[:-2], T[1:-1], T[2:]], 0)
    # the roof line between the top corners: a curve through the seal, past any notch in it (found from its outer parts)
    l, r = cx[np.where(cx < 0, T, -9).argmax()], cx[np.where(cx > 0, T, -9).argmax()]
    flat = (cx > l * 0.96) & (cx < r * 0.96)
    fit = lambda on, deg: np.polyfit(cx[on] ** 2, T[on], deg)
    ok = flat & (np.abs(cx) > 0.55 * r)
    for _ in range(4):
        k = fit(ok, 1)
        ok = flat & (T > np.polyval(k, cx**2) - 0.012)
    if ok.sum() > flat.sum() - 3:
        ok, k = flat, fit(flat, 2)
    line = lambda x: np.polyval(k, x**2)
    D = share * np.max(T - B)
    rim = lambda x: np.minimum(line(x), np.interp(x, cx, T)) - 0.004
    side = {}
    for s in (-1, 1):
        i = np.flatnonzero((tt < line(0.6) - 0.035) & (tt > line(0.6) - D - 0.06) & (pane.sum(1) > 8))
        e = np.array([edge(pane[j], V[j], xs, s > 0) for j in i])
        side[s] = np.polyfit(tt[i], e, 1)
    q = np.linspace(0, 1, rows)[:, None]
    ends = {}
    for s in (-1, 1):
        x = np.full((rows, 1), 0.7 * s)
        for _ in range(12):
            x = np.polyval(side[s], rim(x) * (1 - q) + (line(x) - D) * q) - 0.004 * s
        ends[s] = x
    X = ends[-1] + (ends[1] - ends[-1]) * np.linspace(0, 1, cols)[None]
    Y = rim(X) * (1 - q) + (line(X) - D) * q
    P, inside = np.empty(X.shape + (3,)), np.empty(X.shape)
    for i in np.ndindex(X.shape):
        p, inside[i] = hit(X[i], Y[i])
        # (it lies on the highest of what is close by, so no lip or dent of the model comes through it)
        near = [hit(X[i] + a, Y[i] + b)[0] for a in (-0.018, -0.009, 0, 0.009, 0.018) for b in (-0.016, -0.008, 0, 0.008, 0.016)]
        z = [(q_ - mid) @ n for q_ in near if q_ is not None]
        base = (p - mid) @ n if p is not None else np.median(z)
        P[i] = mid + right * X[i] + up * Y[i] + n * min(max(z), base + 0.014)
    P += n * (0.007 if FAR else 0.003)
    N = norm(n + np.stack([P[..., 0] * 0.24, 0 * X, 0 * X], -1))
    w = 2 * np.abs(X).max()
    if not FAR:
        print(f"== {M.skin} {view} band: {w:.2f} x {D:.3f} m, {100 * (inside > 0.45).mean():.0f}% on glass, notch {np.max(line(X[0]) - Y[0]):.3f}, seal off its curve by {np.abs(T - line(cx))[ok].max():.3f}")
    return P, N, np.stack([0.5 + X / w, (line(X) - Y) / D], -1), w, D


def thick(a, r):
    """A mask grown by r px."""
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * r + 1))
    return blur(np.asarray(im, np.float32) / 255, 0.7)


def star(p, x, y, r, turn=0.0, inner=0.5):
    """A five-pointed star on a patch, middle and radius in px."""
    im = Image.new("L", (p.w * 4, p.h * 4))
    a = np.arange(10) * math.pi / 5 + turn - math.pi / 2
    q = np.where(np.arange(10) % 2, inner, 1.0) * r
    ImageDraw.Draw(im).polygon([((x + d * math.cos(b)) * 4, (y + d * math.sin(b)) * 4) for d, b in zip(q, a)], fill=255)
    return np.asarray(im.resize((p.w, p.h), Image.Resampling.LANCZOS), np.float32) / 255


def vinyl(M, view, share, color, px=1000):
    """A sunstrip and its patch, to be lettered before it is laid on (`M.grid(P, patch, N=N, uv=uv)`)."""
    P, N, uv, w, h = sunstrip(M, view, share)
    p = M.patch(px, round(px * h / w), w, h, color, 0.36, coat=0.5)
    return p, lambda: M.grid(P, p, N=N, uv=uv)


def smooth(points, n):
    """A curve through points (Catmull-Rom), n steps between each two."""
    p = np.asarray(points, float)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for i in range(1, len(q) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, d = q[i - 1 : i + 3]
            out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    return np.array(out + [p[-1]])


_scans = {}


def scan(M, name, height, tris, px, fr, punch=1.0, marks=None, **mat):
    """A generated model (assets/props/<name>/tripo.glb, tools/skingen.ts): welded, trimmed to `tris`, standing in a frame
    facing its +z, its picture in the atlas at px x px with the gutters filled; `punch` deepens its markings,
    `marks(points, colours)` paints on it by where a texel lies on the model."""
    if FAR:
        tris //= 6
    if (name, tris) not in _scans:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "assets", "props", name, "tripo.glb"))
        o = next(q for q in bpy.data.objects if q.type == "MESH")
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        w = o.modifiers.new("w", "WELD")
        w.merge_threshold = 0.0004
        full = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        from mathutils.kdtree import KDTree

        tree = KDTree(len(full.vertices))
        for i, q in enumerate(full.vertices):
            tree.insert(q.co, i)
        tree.balance()
        fine = np.array([tuple(n.vector) for n in full.vertex_normals])
        d = o.modifiers.new("d", "DECIMATE")
        d.ratio = tris / max(1, len(o.data.polygons))
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        me.calc_loop_triangles()
        co = np.array([o.matrix_world @ v.co for v in me.vertices])
        # (it shades as the full mesh does: the mean of the nearest points' normals)
        no = np.array([norm(fine[[h[1] for h in tree.find_n(v.co, 6)]].sum(0)) for v in me.vertices])
        no = no @ np.array(o.matrix_world.to_3x3().normalized()).T
        uv = np.array([tuple(q.uv) for q in me.uv_layers[0].data])
        lt = np.array([t.loops[:] for t in me.loop_triangles])
        vt = np.array([t.vertices[:] for t in me.loop_triangles])
        flat = np.concatenate([co[vt].reshape(-1, 3), no[vt].reshape(-1, 3), uv[lt].reshape(-1, 2)], 1)
        _, first, idx = np.unique(flat.round(5), axis=0, return_index=True, return_inverse=True)
        img = next(i for i in bpy.data.images if i.size[0])
        W, H = img.size
        a = (np.array(img.pixels[:], np.float32).reshape(H, W, -1)[::-1, :, :3] * 255).astype(np.uint8)
        _scans[name, tris] = (flat[first], idx.reshape(-1, 3), Image.fromarray(a))
    V, F, pic = _scans[name, tris]
    # colour outside the islands: grown outward from them
    big = 1024
    cover = Image.new("L", (big, big))
    dr = ImageDraw.Draw(cover)
    for t in V[F][:, :, 6:8]:
        dr.polygon([(float(u) * big, (1 - float(v)) * big) for u, v in t], fill=255)
    c = np.asarray(pic.resize((big, big), Image.Resampling.LANCZOS), np.float32) / 255
    k = (np.asarray(cover.filter(ImageFilter.MinFilter(3)), np.float32) / 255)[..., None]
    c = c * k
    for rad in (2, 4, 8, 16):
        bl = lambda q: np.asarray(Image.fromarray((np.clip(q, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(rad)), np.float32) / 255
        w_ = bl(k[..., 0])[..., None]
        got = np.where(w_ > 0.01, bl(c) / np.maximum(w_, 0.01), 0)
        c, k = np.where(k > 0.5, c, got * (w_ > 0.01)), np.maximum((k > 0.5), (w_ > 0.01)).astype(np.float32)
    if punch != 1:
        soft = np.asarray(Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(38)), np.float32) / 255
        c = np.clip(soft + (c - soft) * punch, 0, 1)
    p = M.patch(px, px, 1, 1, "#808080", **mat)
    p.c = np.asarray(Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8)).resize((px, px), Image.Resampling.LANCZOS), np.float32) / 255
    g = lambda q: np.stack([q[:, 1], q[:, 2], q[:, 0]], 1)  # its front is +x, up z
    P = g(V[:, :3])
    size = height / (P[:, 1].max() - P[:, 1].min())
    P = (P - [0, P[:, 1].min(), 0]) * size
    if marks:
        where, hit = np.zeros((px, px, 3), np.float32), np.zeros((px, px), bool)
        for t in F:
            q = np.stack([V[t, 6], 1 - V[t, 7]], 1) * px
            lo, hi = np.maximum(np.floor(q.min(0)).astype(int) - 1, 0), np.minimum(np.ceil(q.max(0)).astype(int) + 2, px)
            X, Y = np.meshgrid(np.arange(lo[0], hi[0]) + 0.5, np.arange(lo[1], hi[1]) + 0.5)
            d = (q[1, 1] - q[2, 1]) * (q[0, 0] - q[2, 0]) + (q[2, 0] - q[1, 0]) * (q[0, 1] - q[2, 1])
            if abs(d) < 1e-9:
                continue
            a = ((q[1, 1] - q[2, 1]) * (X - q[2, 0]) + (q[2, 0] - q[1, 0]) * (Y - q[2, 1])) / d
            b = ((q[2, 1] - q[0, 1]) * (X - q[2, 0]) + (q[0, 0] - q[2, 0]) * (Y - q[2, 1])) / d
            k_ = (a > -0.15) & (b > -0.15) & (a + b < 1.15)
            sl = np.s_[lo[1] : hi[1], lo[0] : hi[0]]
            where[sl][k_] = (a[..., None] * P[t[0]] + b[..., None] * P[t[1]] + (1 - a - b)[..., None] * P[t[2]])[k_]
            hit[sl] |= k_
        p.c = np.where(hit[..., None], marks(where, p.c), p.c).astype(np.float32)
    M.mesh(P, g(V[:, 3:6]), np.stack([V[:, 6], 1 - V[:, 7]], 1), F, p, fr)


def wing_words(M, s, ink, z=(-1.90, -2.15), half=0.9, y=0.31, edge=None, px=92):
    """Lettering on the big rear wing as a decal of its own: the sheet would print it on the deck under the wing too. Its
    ground is the sheet's own colour there."""
    im = Image.open(os.path.join(ROOT, "public", "models", "cars", "special", f"{M.skin}.webp")).convert("RGB")
    box = json.load(open(os.path.join(ROOT, "runs", "liveries", "ortho", "boxes.json")))["vortex"]
    (x0, y0, z0), (x1, y1, z1) = box
    k = im.width / (z1 - z0 + x1 - x0 + 0.24)
    at = lambda x, z_: im.getpixel((round((0.08 + z_ - z0) * k), round((2 * (y1 - y0) + 0.24 + x1 - x) * k)))
    c = np.median([at(x, sum(z) / 2) for x in np.linspace(-0.7, 0.7, 15)], 0) / 255
    dec = M.patch(900, 125, half * 2, z[0] - z[1], "#808080", 0.42, coat=0.9)
    dec.c[:] = c
    a = text(900, 125, s, px, font="BarlowSemiCondensed-ExtraBoldItalic.ttf", wide=800)
    if edge:
        g = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13)), np.float32) / 255
        dec.lay(g, edge)
    dec.lay(a, ink)
    gx, gz = np.meshgrid(np.linspace(half, -half, 13), np.linspace(z[0], z[1], 4))
    gy = np.array([[max(top(M, x, q), y) + 0.004 for x, q in zip(a_, b_)] for a_, b_ in zip(gx, gz)])
    M.grid(np.stack([gx, gy, gz], -1), dec, core=np.array([0, -5.0, -2]))


def zapra():
    M = Model("vortex", 1024)
    wing_words(M, "ZAPRA", "#f6f6f2")
    M.finish()


def drifter():
    M = Model("vortex2", 1024)
    wing_words(M, "SIDEWAYS", "#ffffff", edge="#101012")
    # the sunstrip: marker pen on pink vinyl, its ends held with race tape
    p, stick = vinyl(M, "front", 0.21, "#ee4f9e")
    u, v = p.grid()
    s, W, H = "SEND IT", p.w, p.h
    ink = text(W, H, s, H * 0.60, font="PermanentMarker-Regular.ttf", at=(0.5, 0.47), wide=W * 0.52)
    p.lay(ink, "#141016", rough=0.4)
    for a, b, y, t in ((0.12, 0.215, 0.40, 0.05), (0.125, 0.20, 0.60, -0.04), (0.785, 0.88, 0.42, -0.05), (0.80, 0.872, 0.62, 0.05)):
        d = np.abs(v - y - t * np.sin((u - a) / (b - a) * 3)) - 0.045
        p.lay((1 - step(-0.02, 0.02, d)) * step(a, a + 0.008, u) * (1 - step(b - 0.03, b, u)), "#141016")
    n = noise(H, W, 14, 77)
    for a, k in ((0.075, 0.25), (0.925, -0.25)):
        p.lay((np.abs(u - a - k * (v - 0.5) * H / W) < 0.019).astype(np.float32) * (0.86 + 0.14 * n), "#e6e6e0", rough=0.6, coat=0.1, lift=0.0004)
    stick()
    M.finish()


def words_on(p, w, h, s, size, at=(0.5, 0.5), ink=K, lift=0.0, **k):
    p.lay(text(p.w, p.h, s, size, at=at, **k), ink, lift=lift)


def trainer():
    M = Model("vortex3", 1024)
    lace = M.patch(420, 40, 1.2, 0.07, "#f6f5f0", 0.75)
    u, v = lace.grid()
    weave = np.abs(np.sin((u * 60 + v * 3) * math.pi)) * np.abs(np.sin((u * 60 - v * 3) * math.pi))
    lace.c *= (0.86 + 0.14 * weave)[..., None]
    lace.lay((np.abs(v - 0.5) < 0.09).astype(np.float32), "#ff5a48")
    lace.z = 0.0016 * weave
    ring, tipm = plain(M, "#ff5a48", 0.3, 0.3, 0.8, seed=61), plain(M, "#dfe3e8", 0.25, 0.8, 0.5, seed=62)
    zs = [0.75 + 0.164 * i for i in range(6)]
    holes = {}
    for i, z in enumerate(zs):
        for s in (1, -1):
            x = s * 0.35
            y = top(M, x, z)
            holes[i, s] = np.array([x, y + 0.012, z])
            M.lathe([(0.018, 0.0), (0.030, 0.0), (0.034, 0.007), (0.028, 0.014), (0.018, 0.010)], 14, ring, frame((x, y, z), (0.12 * s, 1, 0)), crease=180)
    mid = lambda z: top(M, 0, z)
    for i in range(5):
        for s in (1, -1):
            a, b = holes[i, s], holes[i + 1, -s]
            t = np.linspace(0, 1, 11)[:, None]
            p = a + (b - a) * t
            arch = np.sin(t[:, 0] * math.pi)
            base = np.array([max(top(M, q[0], q[2]), mid(q[2]) * 0.0 + top(M, q[0], q[2])) for q in p])
            p[:, 1] = np.maximum(p[:, 1], base + 0.014) + 0.026 * arch + (0.012 if s > 0 else 0.0) * arch
            M.ribbon(p, (0, 0, 1), 0.026, lace, thick=0.009, crown=0.004)
    a, b = holes[5, 1], holes[5, -1]
    p = a + (b - a) * np.linspace(0, 1, 9)[:, None]
    p[:, 1] = np.array([top(M, q[0], q[2]) for q in p]) + 0.02
    M.ribbon(p, (0, 0, 1), 0.026, lace, thick=0.009, crown=0.004)
    # the bow, flopped over the top of the tongue
    k = np.array([0, top(M, 0, 0.63) + 0.055, 0.62])
    for s in (1, -1):
        h = holes[0, s]
        M.ribbon(smooth([h, (h + k) / 2 + [0, 0.03, 0], k], 5), (0, 0, 1), 0.026, lace, thick=0.009)
        loop = smooth([k, k + [s * 0.14, 0.085, 0.02], k + [s * 0.33, 0.085, 0.10], k + [s * 0.44, 0.0, 0.17], k + [s * 0.36, -0.035, 0.19], k + [s * 0.17, 0.0, 0.09], k], 6)
        M.ribbon(loop, np.stack([-0.25 * s * np.ones(len(loop)), np.linspace(0.75, 0.75, len(loop)), np.ones(len(loop))], 1), 0.032, lace, thick=0.009, crown=0.004)
        tail = [k, k + [s * 0.10, 0.02, 0.10], k + [s * 0.20, -0.02, 0.24], k + [s * 0.24, -0.045, 0.40]]
        for q in tail[2:]:
            q[1] = top(M, q[0], q[2]) + 0.045
        c = smooth(tail, 6)
        M.ribbon(c, (1, 0, 0.3 * s), 0.026, lace, thick=0.009, crown=0.004)
        M.tube([c[-1], c[-1] + norm(c[-1] - c[-2]) * 0.05], 0.013, 8, tipm)
    M.ellipsoid((0.055, 0.036, 0.045), 12, 8, lace, frame(k))
    wing_words(M, "FRESH KICKS", "#ffffff")
    # the shop's tag, still on the wing
    card = M.patch(200, 130, 0.26, 0.17, "#f4ead2", 0.7)
    words_on(card, 0, 0, "SIZE 49", 40, at=(0.55, 0.36), ink="#1d3fd0")
    words_on(card, 0, 0, "FINAL SALE", 26, at=(0.55, 0.72), ink="#e0301e")
    u, v = card.grid()
    card.lay((np.hypot((u - 0.09) * 0.26, (v - 0.5) * 0.17) < 0.009).astype(np.float32), "#38302a")
    w = np.array([1.085, 0.30, -2.02])
    fr = frame(w + [0.012, -0.20, 0.02], (0.0, 0, 1), (1, 0.05, 0))
    M.rbox((0.17, 0.26, 0.006), 0.0028, card, frame(w + [0.014, -0.18, 0.0], (0, 1, 0), (1, 0, 0)), faces=None)
    M.tube(smooth([w, w + [0.022, -0.02, 0.0], w + [0.016, -0.055, 0]], 4), 0.003, 5, lace)
    M.finish()


def wrestler():
    M = Model("brawler3", 1024)
    gold = plain(M, "#f0b428", 0.22, 0.95, 0.3, px=128, wear=0.12, seed=71)
    # the championship belt, thrown over the boot: a strap, a great cast plate, two side plates each way
    strap = M.patch(700, 120, 2.0, 0.34, "#17131a", 0.55, coat=0.35)
    u, v = strap.grid()
    n = noise(120, 700, 14, 72)
    strap.c *= (0.9 + 0.25 * n[..., None])
    strap.z = 0.0012 * n
    st = (np.abs(np.abs(v - 0.5) - 0.42) < 0.018) & ((u * 90) % 1 < 0.6)
    strap.lay(st.astype(np.float32), "#e9b93c", rough=0.4, lift=0.001)
    z0 = -2.11  # (the flat of the boot lid)
    xs = np.array([-0.79, -0.6, -0.3, 0, 0.3, 0.6, 0.79])
    path = []
    for x in xs:
        y = top(M, float(np.clip(x, -0.9, 0.9)), z0) + 0.0105
        path.append([x, y, z0])
    M.ribbon(smooth(path, 3), (0, 0, 1), 0.155, strap, thick=0.02)

    def plate_(at, a, b, art, up=(0, 1, 0.16), thick=0.03):
        """A cast oval plate with a rolled rim, its face painted and embossed."""
        fr = frame(at, up, (0, 0, -1))
        R, o = fr
        th = np.linspace(0, TAU, 49)
        rim = lambda k, y: np.stack([a * k * np.sin(th), np.full_like(th, y), b * k * np.cos(th)], -1)
        M.grid(np.stack([rim(1.0, 0), rim(1.02, thick * 0.4), rim(1.02, thick * 0.8), rim(0.985, thick * 1.12), rim(0.94, thick * 1.1), rim(0.92, thick * 0.8)]), gold, fr, wrap=True, core=np.array([0, thick * 0.3, 0]))
        t = np.linspace(1, 0, 6)[:, None]
        P = np.stack([a * 0.925 * t * np.sin(th), thick * (0.8 + 0.5 * (1 - t**2)) * np.ones_like(th), b * 0.925 * t * np.cos(th)], -1)
        M.grid(P, art, fr, core=np.array([0, -1.0, 0]), uv=np.stack([0.5 + t * np.sin(th) / 2, 0.5 + t * np.cos(th) / 2], -1))

    big = M.patch(620, 380, 0.80, 0.46, "#eeb02a", 0.24, metal=0.95, coat=0.3)
    u, v = big.grid()
    n = noise(380, 620, 18, 74)
    big.c *= (0.88 + 0.22 * n[..., None])
    ring = np.hypot((u - 0.5) * 2, (v - 0.5) * 2)
    big.lay(step(0.80, 0.82, ring) * (1 - step(0.90, 0.92, ring)), "#c01060", rough=0.2, metal=0.2, coat=1.0)
    for i in range(28):
        t = i / 28 * TAU
        big.lay((np.hypot((u - 0.5 - 0.43 * math.sin(t)) * 0.80, (v - 0.5 - 0.43 * math.cos(t)) * 0.46) < 0.0085).astype(np.float32), "#dff6ff", rough=0.05, metal=0.1, coat=1.0, lift=0.004)
    star = np.zeros((380, 620), np.float32)
    im = Image.new("L", (620, 380))
    ImageDraw.Draw(im).polygon([(310 + (120 if i % 2 == 0 else 50) * math.sin(i * math.pi / 5), 118 - (86 if i % 2 == 0 else 36) * math.cos(i * math.pi / 5)) for i in range(10)], fill=255)
    big.lay(np.asarray(im, np.float32) / 255, "#0e8c96", rough=0.2, metal=0.3, coat=1.0, lift=0.005)
    for s, size, y in (("WORLD CHAMPION", 38, 0.60), ("EL KABOOM", 66, 0.76)):
        big.lay(text(620, 380, s, size, at=(0.5, y), wide=430), "#3a1206", rough=0.4, metal=0.2, lift=0.004)
    b_up = (0, 1, 0)
    plate_((0, top(M, 0, z0) + 0.018, z0), 0.40, 0.21, big, up=b_up, thick=0.034)
    small = M.patch(200, 220, 0.24, 0.27, "#eeb02a", 0.24, metal=0.95, coat=0.3).wear(0.1, 75, 14)
    u, v = small.grid()
    ring = np.hypot((u - 0.5) * 2, (v - 0.5) * 2)
    small.lay(step(0.76, 0.79, ring) * (1 - step(0.88, 0.91, ring)), "#0e8c96", rough=0.2, metal=0.2, coat=1.0)
    small.lay(text(200, 220, "49", 92), "#3a1206", rough=0.4, metal=0.2, lift=0.004)
    for x in (-0.56, 0.56):
        plate_((x, top(M, x, z0) + 0.018, z0), 0.115, 0.13, small, up=(0, 1, 0), thick=0.024)
    for i in range(4):
        for s in (1, -1):
            x = s * 0.73
            M.bolt((x, top(M, x, z0) + 0.019, z0 - 0.09 + i * 0.06), (0, 1, 0), 0.012, gold)
    M.finish()


def toaster():
    M = Model("pip3", 1024)
    CH = chrome(M)
    # two slices, sprung out of the painted slots
    def bread(seed):
        p = M.patch(330, 170, 0.94, 0.46, "#ffd486", 0.85)
        u, v = p.grid()
        n, f = noise(170, 330, 44, seed), noise(170, 330, 5, seed + 1)
        e = np.minimum(np.minimum(u, 1 - u) * 0.94, np.minimum(v, 1 - v) * 0.46)
        brown = np.clip(0.75 - e / 0.15 + 0.9 * (n - 0.45), 0, 1)
        p.lay(brown * 0.8, "#b8661e")
        p.lay(np.clip(brown - 0.62, 0, 1) * 1.6, "#6e3410")
        p.lay(step(0.63, 0.72, f) * 0.45, "#c88a40", lift=-0.004)
        p.z += 0.003 * f
        return p

    crust = M.patch(240, 60, 1.0, 0.12, "#b4681f", 0.65, coat=0.15)
    n = noise(60, 240, 30, 83)
    crust.c = np.clip(crust.c * (0.75 + 0.5 * n[..., None]), 0, 1)
    crust.z = 0.003 * n
    coil = M.patch(300, 40, 0.98, 0.13, "#2a0a02", 0.6)
    u, v = coil.grid()
    wire = np.abs(v - 0.5 - 0.30 * np.sign(np.sin(u * 15 * TAU)) * 0.9) < 0.10
    wire |= (np.abs(np.sin(u * 15 * TAU)) < 0.16)
    g_ = blur(wire.astype(np.float32), 1.2)
    coil.c = np.clip(np.stack([0.22 + g_, 0.05 + 0.75 * g_, 0.02 + 0.35 * g_], -1), 0, 1)
    slot = np.array([-0.74, 0.47])
    half = 0.43  # a slice's half length
    for s, seed, lift, lean in ((1, 80, 0.0, 0.035), (-1, 90, 0.05, -0.03)):
        x, z = s * slot[1], slot[0]
        y = top(M, x, z)
        # the slot: a pressed chrome frame round a glowing bed
        for dx in (-0.088, 0.088):
            M.rbox((0.028, 0.034, 1.06), 0.012, CH, frame((x + dx, y + 0.008, z)))
        for dz in (-0.525, 0.525):
            M.rbox((0.20, 0.034, 0.03), 0.012, CH, frame((x, y + 0.008, z + dz)))
        M.rbox((0.155, 0.012, 1.02), 0.004, coil, frame((x, y + 0.012, z)), faces={"+y": coil}, to="lens", color="#ff5a14", beat=2)
        M.pool((x, y + 0.03, z), (0.19, 0, 0), (0, 0, 0.62), "#ff5a14", 2)
        # the slice: its outline, two lobes on top
        t = np.linspace(0, 1, 15)
        lobe = lambda q: 0.30 + 0.085 * np.sqrt(np.clip(1 - ((np.abs(q) - 0.5) / 0.52) ** 2, 0, 1))
        q = np.linspace(-1, 1, 25)
        topl = np.stack([q * half * (1 + 0.05 * np.clip(1 - np.abs(np.abs(q) - 0.9) / 0.2, 0, 1)), lobe(q)], 1)
        out = np.concatenate([[[-half * 0.96, -0.02]], topl, [[half * 0.96, -0.02]]])
        shut = np.concatenate([out, out[:1]])
        fr = frame((x, y + 0.02 + lift, z), (lean, 1, 0), (0, 0, 1))
        T = 0.052
        art = bread(seed)
        for sd in (1, -1):
            rows = []
            for k, ins in ((1.0, 0.0), (0.93, 0.010), (0.0, 0.012)):
                c = np.array([0, 0.15])
                pt = c + (shut - c) * k
                rows.append(np.stack([np.full(len(pt), sd * (T - 0.010 + ins)), pt[:, 1], pt[:, 0]], -1))
            P = np.stack(rows)
            uv = np.stack([0.5 + (P[..., 2] / half / 2.12) * (-1 if sd > 0 else 1), 1 - (P[..., 1] + 0.03) / 0.44], -1)
            M.grid(P, art, fr, N=np.tile(np.array([sd * 1.0, 0, 0]), P.shape[:2] + (1,)), uv=np.clip(uv, 0, 1))
        w = np.linspace(-1, 1, 5)
        P = np.stack([np.stack([np.full(len(out), a * (T - 0.010)), out[:, 1] + 0.012 * (1 - a * a), out[:, 0] * (1 + 0.012 * (1 - a * a))], -1) for a in w])
        M.grid(P, crust, fr, core=np.array([0, 0.1, 0]))
    # the browning dial and the lever, standing out of the flanks where they are painted
    dial = M.patch(180, 180, 0.24, 0.24, "#f4e8cc", 0.35, coat=0.9)
    u, v = dial.grid()
    rr, an = np.hypot(u - 0.5, v - 0.5), np.arctan2(u - 0.5, 0.5 - v)
    dial.lay(((np.abs(((an / TAU * 24) % 1) - 0.5) > 0.42) & (rr > 0.36) & (rr < 0.45)).astype(np.float32), "#3a2a20")
    dial.lay(((np.abs(rr - 0.30) < 0.012)).astype(np.float32), "#c81c1c")
    red, dark = plain(M, "#d41f1c", 0.25, coat=1.0, seed=86), black(M)
    for s in (1, -1):
        h = cast(M, (s * 3, -0.288, 0.343), (-s, 0, 0))
        c = np.array([h[0], -0.288, 0.343])
        fr = frame(c, (s, 0, 0), (0, 1, 0))
        M.lathe(round_corners([(0.128, -0.01), (0.128, 0.014), (0.118, 0.022), (0.110, 0.018)], 0.004), 28, CH, fr, crease=60)
        M.disc(0.112, 0.004, 28, dial, frame(c + [s * 0.017, 0, 0], (0, 1, 0), (s, 0, 0)), rows=1)
        M.lathe(round_corners([(0.052, 0.012), (0.050, 0.045), (0.040, 0.054), (0.0, 0.056)], 0.006), 20, CH, fr, crease=60)
        M.rbox((0.018, 0.10, 0.012), 0.004, red, frame(c + [s * 0.075, 0.012, 0.0], norm(np.array([0, 0.75, 0.65])), (s, 0, 0)))
        h = cast(M, (s * 3, 0.13, -1.50), (-s, 0, 0))
        if h is not None:
            c = np.array([h[0], 0.13, -1.50])
            M.rbox((0.04, 0.02, 0.05), 0.006, CH, frame(c + [s * 0.012, 0.02, 0]))
            M.rbox((0.055, 0.045, 0.13), 0.02, red, frame(c + [s * 0.055, 0.02, 0]), n=2)
    M.finish()


def leaves(M, P, N, patch, n, size, r, flat=0.35):
    """Leaves scattered on points with normals: a folded diamond each."""
    pick = r.choice(len(P), n, replace=len(P) < n)
    V, NN, UV, F = [], [], [], []
    if FAR:
        pick, size = pick[: n // 4], size * 1.75
    for i in pick:
        out = norm(N[i] + r.normal(size=3) * flat)
        t = norm(np.cross(out, r.normal(size=3)))
        b = np.cross(out, t)
        L, W = size * r.uniform(0.8, 1.25), size * r.uniform(0.42, 0.55)
        c = P[i] + out * size * 0.2
        lean = out * L * 0.35
        k = len(V)
        V += [c - t * L * 0.5, c + b * W - out * W * 0.15, c + t * L * 0.6 + lean * 0.4, c - b * W - out * W * 0.15, c + out * W * 0.25]
        NN += [norm(out - t * 0.4), norm(out + b * 0.6), norm(out + t * 0.4), norm(out - b * 0.6), out]
        g = r.integers(0, 4) / 4
        UV += [[g + 0.125, 1], [g + 0.02, 0.5], [g + 0.125, 0], [g + 0.23, 0.5], [g + 0.125, 0.5]]
        F += [[k + 4, k, k + 1], [k + 4, k + 1, k + 2], [k + 4, k + 2, k + 3], [k + 4, k + 3, k]]
    M.mesh(np.array(V), np.array(NN), np.array(UV), np.array(F), patch)


def hedge():
    M = Model("interceptor3", 1024)
    r = np.random.default_rng(3)
    leaf_ = M.patch(256, 96, 0.4, 0.15, "#4f9a2a", 0.55, coat=0.35)
    u, v = leaf_.grid()
    for i, c in enumerate(("#3f8a24", "#5dab30", "#2e7320", "#86c43c")):
        leaf_.lay(((u >= i / 4) & (u < (i + 1) / 4)).astype(np.float32), c)
    q = (u * 4) % 1 - 0.5
    leaf_.lay((np.abs(q) < 0.05).astype(np.float32) * 0.6, "#b8dc78")
    leaf_.lay((np.abs(np.sin((v * 9 + np.abs(q) * 5) * math.pi)) < 0.14).astype(np.float32) * 0.35, "#a6d264")
    under = plain(M, "#3f7d28", 0.85, wear=0.55, seed=101)
    # a clipped hedge across the roof, where a light bar would be ... two blue eyes in it
    c, half = np.array([0, 0.60, -0.455]), np.array([0.74, 0.085, 0.125])
    M.rbox(tuple(half * 1.86), 0.06, under, frame(c), n=2)
    a = r.uniform(-1, 1, (2400, 3))
    ax = r.choice(3, 2400, p=[0.10, 0.45, 0.45])
    a[np.arange(2400), ax] = np.sign(a[np.arange(2400), ax])
    a = a[a[:, 1] > -0.7]
    n = np.sign(a) * (np.abs(a) ** 6)
    # (kept clear of the weapon's ring in the middle, and trimmed level there)
    keep = ~((np.abs(a[:, 0] * half[0]) < 0.36) & (a[:, 1] > 0.98))
    a, n = a[keep], norm(n[keep])
    leaves(M, c + a * half, n, leaf_, 700, 0.052, r)
    for s in (1, -1):  # a topiary ball at either end
        b = np.array([s * 0.62, 0.755, -0.455])
        M.ellipsoid((0.095, 0.095, 0.095), 12, 8, under, frame(b))
        d = norm(r.normal(size=(500, 3)))
        leaves(M, b + d * 0.10, d, leaf_, 130, 0.045, r)
        x = np.array([s * 0.47, 0.622, -0.330])
        for dz in (1, -1):
            e = x * [1, 1, 0] + [0, 0, -0.455 + dz * 0.128]
            strobe(M, e, 0.12, 0.05, BLUE, 0 if s > 0 else 1, back=dz < 0)
    # flowers
    pet = M.patch(96, 96, 0.08, 0.08, "#ffffff", 0.6, coat=0.2)
    u, v = pet.grid()
    pet.lay((np.hypot(u - 0.5, v - 0.5) < 0.17).astype(np.float32), "#ffc21c", lift=0.004)
    pet.lay((np.abs(np.sin(np.arctan2(u - 0.5, v - 0.5) * 4)) < 0.16).astype(np.float32) * (np.hypot(u - 0.5, v - 0.5) > 0.17) * 0.5, "#b8c4c0")
    th = np.linspace(0, TAU, 25)
    for x, y, z, up in ((0.22, 0.655, -0.325, (0, 0.6, 1)), (-0.30, 0.60, -0.32, (0, 0.3, 1)), (0.66, 0.838, -0.40, (0.4, 0.8, 0.5)), (-0.635, 0.84, -0.52, (-0.15, 0.85, -0.6)), (0.33, 0.66, -0.585, (0, 0.5, -1)), (-0.18, 0.62, -0.59, (0, 0.2, -1))):
        fr = frame((x, y, z), up, (0.3, 0.2, 1))
        rad = 0.034 * (0.78 + 0.22 * np.abs(np.cos(th * 4)))
        t = np.array([0.0, 0.5, 1.0])[:, None]
        P = np.stack([rad * t * np.sin(th), 0.012 + 0.008 * t**2 * np.ones_like(th), rad * t * np.cos(th)], -1)
        for sg in (1, -1):
            M.grid(P, pet, fr, N=np.tile(np.array([0, sg * 1.0, 0]), P.shape[:2] + (1,)), uv=np.stack([0.5 + 0.5 * t * np.sin(th), 0.5 + 0.5 * t * np.cos(th)], -1))
    x, z = -0.50, -1.76
    scan(M, "gnome", 0.60, 4200, 440, frame((x, top(M, x, z) - 0.008, z), (0, 1, 0), (-0.25, 0, -1)), rough=0.5, coat=0.28)
    M.finish()


def sofa():
    M = Model("stomper3", 1024)
    r = np.random.default_rng(8)

    def cloth(seed, base, w=220, h=220, roses=True):
        p = M.patch(w, h, 0.5, 0.5 * h / w, base, 0.88)
        u, v = p.grid()
        q = np.random.default_rng(seed)
        if roses:
            for _ in range(17):
                x, y, R = q.uniform(0, 1), q.uniform(0, 1), q.uniform(0.05, 0.085)
                for i in range(3):
                    an = q.uniform(0, TAU)
                    p.lay((np.hypot((u - x - 0.075 * math.cos(an)) / 0.05, (v - y - 0.075 * math.sin(an)) / 0.028) < 1).astype(np.float32), "#6f9a58")
                for k_, c in ((1.0, "#d8677a"), (0.74, "#ea93a0"), (0.46, "#c84860"), (0.22, "#f3c0c6")):
                    wob = 1 + 0.10 * np.sin(np.arctan2(v - y, u - x) * 5 + k_ * 9)
                    p.lay((np.hypot(u - x, v - y) < R * k_ * wob).astype(np.float32), c)
        wv = np.abs(np.sin(u * 90 * math.pi)) * np.abs(np.sin(v * 90 * math.pi))
        p.c *= (0.93 + 0.07 * wv)[..., None]
        p.z = 0.0007 * wv
        return p

    chintz, rose = cloth(121, "#f4ead2"), plain(M, "#c4586a", 0.85, seed=122)
    ging = M.patch(160, 160, 0.5, 0.5, "#fbf3df", 0.88)
    u, v = ging.grid()
    ging.lay((((u * 8) % 1 < 0.5) * 0.5 + ((v * 8) % 1 < 0.5) * 0.5).astype(np.float32), "#efb52e")
    wood = M.patch(160, 60, 0.4, 0.15, "#6b3a1c", 0.35, coat=0.8)
    wood.c = np.clip(wood.c * (0.75 + 0.5 * noise(60, 160, 8, 124)[..., None]), 0, 1)
    # cushions against the cab
    def cushion(c, y, z, size, art, turn):
        fr = frame(c, y, z)
        a, b, t = size
        g_ = np.linspace(-1, 1, 13)
        X, Y = np.meshgrid(g_, g_)
        puff = (np.clip(1 - np.abs(X) ** 2.6, 0, 1) * np.clip(1 - np.abs(Y) ** 2.6, 0, 1)) ** 0.42
        pinch = 1 - 0.085 * (1 - X**2) * 0 - 0.10 * (np.abs(X) ** 2 * (1 - np.abs(Y) ** 2) + np.abs(Y) ** 2 * (1 - np.abs(X) ** 2)) * 0.8
        dip = 1 - 0.42 * np.exp(-(X**2 + Y**2) / 0.05)
        for s in (1, -1):
            P = np.stack([a * X * pinch, b * Y * pinch, s * t * puff * dip], -1)
            N = np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))
            N = norm(N) * np.sign(N[6, 4, 2]) * s if abs(N[6, 4, 2]) > 0 else norm(N)
            N = np.where((N[..., 2:] * s) < 0, -N, N)
            M.grid(P, art, fr, N=N, uv=np.stack([(X * s + 1) / 2, (1 - Y) / 2], -1))
            M.ellipsoid((0.018, 0.018, 0.010), 10, 6, rose, (fr[0], fr[1] + fr[0] @ np.array([0, 0, s * (t * 0.58 + 0.004)])))
        e = np.concatenate([np.stack([g_, -np.ones(13)], 1), np.stack([np.ones(13), g_], 1)[1:], np.stack([-g_, np.ones(13)], 1)[1:], np.stack([-np.ones(13), -g_], 1)[1:]])
        k_ = 1 - 0.08 * (np.abs(e[:, 0]) ** 2 * (1 - np.abs(e[:, 1]) ** 2) + np.abs(e[:, 1]) ** 2 * (1 - np.abs(e[:, 0]) ** 2))
        M.tube(np.stack([a * e[:, 0] * k_, b * e[:, 1] * k_, 0 * k_], -1), 0.011, 6, rose, fr, up=(0, 0, 1), caps=False)

    cushion((0.27, 0.60, -1.045), (0.10, 1, 0.30), (0, -0.30, -1), (0.235, 0.225, 0.085), chintz, 0)
    cushion((-0.24, 0.585, -1.05), (-0.16, 1, 0.32), (0.1, -0.32, -1), (0.215, 0.205, 0.08), ging, 0)

    # the cat, asleep in the middle of it
    def tabby(P, c):
        a = np.arctan2(P[..., 0], P[..., 2])
        w_ = a * 8.5 + 1.1 * np.sin(P[..., 1] * 26 + a * 2) + 0.7 * np.sin(a * 3)
        band = step(0.15, 0.62, np.sin(w_)) * step(0.02, 0.07, P[..., 1])
        away = step(0.10, 0.145, np.hypot(P[..., 0] + 0.12, P[..., 2] - 0.12))  # (its face keeps its own)
        ginger = step(0.12, 0.35, c[..., 0] - c[..., 2])
        k_ = (0.72 * band * away * ginger)[..., None]
        return c * (1 - k_) + rgb("#9c3f0c") * k_

    scan(M, "cat", 0.27, 6500, 512, frame((0.17, 0.374, -1.585), (0, 1, 0), (0.30, 0, -1)), punch=1.5, marks=tabby, rough=1.0, coat=0.0)

    # the standard lamp
    brass = plain(M, "#d8a740", 0.24, 0.95, 0.3, wear=0.12, seed=51, px=96)
    b = np.array([-0.66, top(M, -0.66, -1.62), -1.62])
    M.lathe(round_corners([(0.11, 0.0), (0.11, 0.014), (0.07, 0.034), (0.026, 0.044), (0.018, 0.09), (0.028, 0.11), (0.014, 0.135), (0.012, 0.33), (0.024, 0.345), (0.024, 0.36), (0.011, 0.375), (0.010, 0.62)], 0.006), 18, brass, frame(b), crease=180)
    shade = M.patch(420, 130, 1.1, 0.30, "#f6d9b0", 0.8)
    u, v = shade.grid()
    pl = np.abs(np.sin(u * 30 * math.pi))
    shade.c *= ((0.66 + 0.34 * pl) * (0.72 + 0.42 * np.exp(-(((v - 0.52) / 0.34) ** 2))))[..., None]
    shade.lay(((v < 0.06) | (v > 0.94)).astype(np.float32), "#c4586a")
    t = np.linspace(0, 1, 7)
    prof = [(0.205 - 0.115 * q**0.62, 0.50 + 0.225 * q) for q in t]
    M.lathe(prof, 32, shade, frame(b), crease=180, to="lens", color="#ffc890", beat=2)
    ins = [(x - 0.004, y) for x, y in prof][::-1]
    M.lathe(ins, 32, shade, frame(b), crease=180, to="lens", color="#ffd8a8", beat=2)
    M.lathe([(0.209, 0.492), (0.212, 0.500), (0.206, 0.508)], 32, rose, frame(b), crease=180)
    M.lathe([(0.092, 0.722), (0.095, 0.728), (0.088, 0.734)], 24, rose, frame(b), crease=180)
    if not FAR:
        for i in range(36):
            q = i / 36 * TAU
            p = b + [0.207 * math.sin(q), 0.492, 0.207 * math.cos(q)]
            M.lathe([(0.0, -0.05), (0.0065, -0.046), (0.0035, -0.012), (0.005, -0.004), (0.0, 0.004)], 5, rose, frame(p), crease=180)
    M.lathe([(0.010, 0.62), (0.016, 0.735), (0.012, 0.752), (0.0, 0.772)], 10, brass, frame(b), crease=180)
    M.lamp(b + [0, 0.60, 0], 0.5, "#ffb870", 2)
    M.pool(b + [0, 0.012, 0], (0.5, 0, 0), (0, 0, 0.5), "#ffb870", 2)

    # her knitting: a ball of wool, two needles, the strand running off
    wool = M.patch(200, 200, 0.45, 0.45, "#5a7fc4", 0.9)
    u, v = wool.grid()
    w_ = np.abs(np.sin((u * 14 + v * 9) * math.pi)) * (np.sin(u * TAU * 2 + 1) > 0) + np.abs(np.sin((u * 5 - v * 17) * math.pi)) * (np.sin(u * TAU * 2 + 1) <= 0)
    wool.c *= (0.62 + 0.46 * w_)[..., None]
    wool.z = 0.007 * w_
    y = np.array([0.68, top(M, 0.68, -1.72) + 0.098, -1.72])
    M.ellipsoid((0.10, 0.098, 0.10), 20, 14, wool, frame(y, (0.3, 1, 0.2)))
    for d in ((0.5, 0.75, 0.35), (-0.25, 0.8, 0.62)):
        d = norm(np.array(d))
        M.tube([y - d * 0.06, y + d * 0.30], 0.0085, 8, plain(M, "#c8bca4", 0.35, coat=0.6, seed=138))
        M.ellipsoid((0.018, 0.018, 0.018), 8, 6, rose, frame(y + d * 0.305))
    gy = lambda x, z: top(M, x, z) + 0.007
    M.tube(smooth([(x, gy(x, z), z) for x, z in ((0.62, -1.76), (0.56, -1.87), (0.44, -1.93), (0.30, -1.945), (0.12, -1.93), (-0.04, -1.95), (-0.2, -1.90))], 5), 0.006, 6, wool)
    M.finish()


def carpet():
    M = Model("glider3", 512)
    brass = plain(M, "#e0aa3c", 0.2, 1.0, 0.2, px=128, wear=0.12, seed=141)
    dark = plain(M, "#8a6420", 0.4, 1.0, wear=0.2, seed=142)
    # the lamp on the bonnet
    z0 = 1.42
    y0 = top(M, 0, z0)
    c = np.array([0, y0, z0])
    slope = norm(np.array([0, 1, (top(M, 0, z0 - 0.2) - top(M, 0, z0 + 0.2)) / 0.4]))
    fr = frame(c, slope, (0, 0, 1))
    body = M.patch(400, 150, 0.9, 0.3, "#e0aa3c", 0.2, metal=1.0, coat=0.2).wear(0.12, 143, 20)
    u, v = body.grid()
    orn = (np.abs(np.sin(u * 12 * math.pi)) > 0.93) | (np.abs(v - 0.46 - 0.07 * np.sin(u * 24 * math.pi)) < 0.02) | (np.abs(v - 0.70) < 0.014) | (np.abs(v - 0.24) < 0.014)
    body.lay(orn.astype(np.float32), "#7a5010", rough=0.45, lift=-0.0025)
    for i in range(12):
        body.lay((np.hypot(((u * 12) % 1 - 0.5) / 12 * 0.9, (v - 0.46) * 0.3) < 0.010).astype(np.float32), "#c01838", rough=0.08, metal=0.1, coat=1.0, lift=0.003)
        break
    squash = lambda P: P * np.array([0.78, 1, 1.25])
    prof = round_corners([(0.085, 0.0), (0.085, 0.012), (0.045, 0.03), (0.034, 0.05), (0.09, 0.066), (0.142, 0.10), (0.148, 0.125), (0.12, 0.16), (0.07, 0.184), (0.052, 0.19)], 0.018, 3)
    n0 = len(M.parts["solid"])
    M.lathe(prof, 32, body, None, crease=180)
    M.lathe(round_corners([(0.056, 0.188), (0.060, 0.196), (0.042, 0.216), (0.016, 0.232), (0.010, 0.244), (0.018, 0.256), (0.012, 0.272), (0.0, 0.282)], 0.005), 18, brass, None, crease=180)
    k = np.array([0.80, 1, 1.22])
    for j in range(n0, len(M.parts["solid"])):
        P, N, *rest = M.parts["solid"][j]
        M.parts["solid"][j] = ((P * k) @ fr[0].T + fr[1], norm(N / k) @ fr[0].T, *rest)
    sp = smooth([(0, 0.105, 0.13), (0, 0.10, 0.22), (0, 0.125, 0.30), (0, 0.185, 0.36), (0, 0.215, 0.415)], 5)
    M.tube(sp, np.interp(np.linspace(0, 1, len(sp)), [0, 0.35, 0.8, 0.92, 1], [0.066, 0.040, 0.021, 0.026, 0.030]), 14, brass, fr, up=(1, 0, 0))
    hd = smooth([(0, 0.16, -0.12), (0, 0.215, -0.20), (0, 0.205, -0.30), (0, 0.135, -0.335), (0, 0.085, -0.27), (0, 0.10, -0.20), (0, 0.125, -0.165)], 5)
    M.tube(hd, 0.0135, 10, brass, fr, up=(1, 0, 0))
    M.ellipsoid((0.02, 0.02, 0.02), 10, 6, brass, (fr[0], fr[1] + fr[0] @ np.array([0, 0.222, -0.225])))
    # who lives in it: a curl of glowing smoke out of the spout, blown back
    smoke = M.patch(220, 90, 0.8, 0.3, "#ffffff", 0.4)
    u, v = smoke.grid()
    sw = 0.5 + 0.5 * np.sin((u * 5 + v * 2 + 0.5 * noise(90, 220, 24, 145)) * TAU)
    smoke.c = np.repeat((0.35 + 0.62 * sw * (0.35 + 0.65 * u))[..., None], 3, 2)
    base = fr[1] + fr[0] @ np.array([0, 0.225, 0.42])
    for w_, col, sc in ((1, "#30e0d0", 1.0), (-1, "#9a60ff", 0.62)):
        q = np.linspace(0.2, 3.1 * math.pi, 26)
        rise = smooth([(0, 0, 0), (0.03 * w_, 0.07 * sc, -0.02), (-0.035 * w_, 0.15 * sc, -0.05), (0.02 * w_, 0.22 * sc, -0.10)], 6)
        rr = 0.075 * sc * (1 - q / (3.6 * math.pi))
        curl = rise[-1] + np.stack([0.02 * w_ * np.cos(q), rr * np.sin(q) + 0.03 * sc, -0.06 * sc + rr * np.cos(q)], -1)
        p = base + np.concatenate([rise, curl])
        t = np.linspace(0, 1, len(p))
        M.tube(p, sc * (0.010 + 0.022 * np.sin(np.clip(t * 1.05, 0, 1) * math.pi) ** 0.7), 10, smoke, up=(1, 0, 0), to="lens", color=col, beat=2)
    M.lamp(base + [0, 0.16, -0.14], 0.42, "#30c8d8", 2)
    M.pool(fr[1] + [0, 0.012, 0.1], (0.42, 0, 0), (0, -0.05, 0.42), "#30c8d8", 2)
    # a gold tassel at every corner of the four corner rugs
    cord = M.patch(120, 60, 0.12, 0.06, "#f0c04a", 0.6, metal=0.25)
    u, v = cord.grid()
    st = np.abs(np.sin((u * 14 + v * 2) * math.pi))
    cord.c *= (0.6 + 0.45 * st)[..., None]
    cord.z = 0.003 * st
    for s in (1, -1):
        for z in (2.0, 0.92, -0.92, -1.98):
            h = cast(M, (s * 3, -0.19, z), (-s, 0, 0))
            if h is None:
                continue
            p = np.array([h[0] + s * 0.012, -0.165, z])
            M.ellipsoid((0.024, 0.024, 0.024), 12, 8, cord, frame(p))
            M.lathe([(0.0, -0.165), (0.032, -0.160), (0.030, -0.10), (0.021, -0.045), (0.024, -0.036), (0.022, -0.026), (0.012, -0.018)], 14, cord, frame(p, (s * -0.10, 1, 0)), crease=180)
    M.finish()


def longship():
    M = Model("sandstorm3", 1024)
    iron = plain(M, "#4a4e54", 0.42, 0.85, wear=0.25, seed=154)
    # the figurehead, let into the nose
    scan(M, "dragon", 0.96, 5200, 480, frame((0, -0.36, 1.63), (0, 1, 0.02), (0, -0.02, 1)), rough=0.52, coat=0.35)
    # the shields along her sides
    def shield(kind):
        p = M.patch(210, 210, 0.42, 0.42, "#efe2c4", 0.55, coat=0.35)
        u, v = p.grid()
        x, y_ = u - 0.5, v - 0.5
        rr, an = np.hypot(x, y_), np.arctan2(y_, x)
        if kind == 0:
            p.lay(((x * y_) > 0).astype(np.float32), "#b8241c")
        elif kind == 1:
            p.lay((np.sin(an * 4 + rr * 16) > 0).astype(np.float32), "#1f4f9c")
        else:
            p.lay((np.sin(an * 4) > 0).astype(np.float32), "#e8b030"), p.lay((np.sin(an * 4) <= 0).astype(np.float32), "#22201e")
        pl = np.abs(((u * 7) % 1) - 0.5) > 0.47
        p.lay(pl.astype(np.float32) * 0.55, "#3a2414", lift=-0.002)
        n = noise(210, 210, 16, 160 + kind)
        p.c = np.clip(p.c * (0.82 + 0.3 * n[..., None]), 0, 1)
        p.lay(step(0.70, 0.76, noise(210, 210, 7, 170 + kind)) * step(0.30, 0.46, rr), "#a87848", rough=0.8, coat=0)
        return p

    arts = [shield(i) for i in range(3)]
    for s in (1, -1):
        for i, z in enumerate((0.60, 0.30, 0.0, -0.30, -0.60)):
            hits = [cast(M, (s * 3, y, z), (-s, 0, 0)) for y in (-0.42, -0.33, -0.25)]
            x = max(abs(h[0]) for h in hits if h is not None) + 0.020 + 0.012 * (i % 2)
            c = np.array([s * x, -0.325, z])
            face = norm(np.array([s, 0.13, 0.10]))
            fr = frame(c, (0, 1, 0), face)
            fr = (np.stack([np.cross(norm(np.cross(face, np.cross([0, 1, 0], face))), face), norm(np.cross(face, np.cross([0, 1, 0], face))), face], 1), c)
            M.disc(0.172, 0.030, 24, arts[(i + (s < 0)) % 3], fr, rows=3)
            ring = frame(c, face, (0, 1, 0))
            M.lathe([(0.168, -0.012), (0.182, -0.010), (0.184, 0.004), (0.176, 0.012), (0.166, 0.008)], 24, iron, ring, crease=180)
            M.lathe(round_corners([(0.054, 0.024), (0.052, 0.034), (0.040, 0.038), (0.034, 0.056), (0.016, 0.070), (0.0, 0.072)], 0.006), 14, iron, ring, crease=180)
            for q in range(6):
                t = q / 6 * TAU
                M.bolt(c + ring[0] @ np.array([0.150 * math.sin(t), 0.008, 0.150 * math.cos(t)]), face, 0.008, iron)
    M.finish()


def armoured():
    M = Model("freighter3", 512)
    steel = plain(M, "#8f979e", 0.42, 0.85, 0.15, px=128, wear=0.14, seed=181)
    grey, bl, ch = plain(M, "#a9b2b8", 0.45, 0.1, 0.5, px=96, wear=0.08, seed=182), black(M), chrome(M)
    green = plain(M, "#12402a", 0.42, 0.1, 0.5, seed=183)
    # a steel grille over the windscreen: a frame on standoffs, upright bars
    a, b = cast(M, (0, 0.10, 5), (0, 0, -1)), cast(M, (0, 0.86, 5), (0, 0, -1))
    d = norm(b - a)
    out = norm(np.array([0, d[2] * -1, d[1]]))
    out = out if out[2] > 0 else -out
    lo, hi = a + out * 0.045, b + out * 0.045
    L = np.linalg.norm(hi - lo)
    fr = lambda p: frame(p, d, out)
    for p in (lo, hi):
        M.rbox((1.62, 0.036, 0.022), 0.007, steel, fr(p))
    M.rbox((1.62, 0.022, 0.018), 0.006, steel, fr((lo + hi) / 2))
    for x in np.linspace(-0.80, 0.80, 13):
        M.tube([lo + [x, 0, 0], hi + [x, 0, 0]], 0.0085, 8, steel, up=(1, 0, 0), caps=False)
    for x in (-0.80, 0.80):
        for p in (lo, hi, (lo + hi) / 2):
            q = p + np.array([x, 0, 0])
            M.tube([q, q - out * 0.05], 0.013, 8, steel, up=(1, 0, 0))
            M.bolt(q + out * 0.010, out, 0.012, ch)
    # the ram bar: heavy box section on two uprights, tow eyes
    z = max(cast(M, (x, -0.45, 5), (0, 0, -1))[2] for x in (0, 0.4, 0.8)) + 0.05
    M.rbox((1.94, 0.15, 0.085), 0.018, bl, frame((0, -0.46, z)), n=2)
    M.rbox((1.50, 0.022, 0.020), 0.006, steel, frame((0, -0.46, z + 0.045)))
    M.rbox((1.50, 0.075, 0.05), 0.014, bl, frame((0, -0.245, z + 0.012)))
    for x in (-0.60, 0.60):
        M.rbox((0.075, 0.42, 0.06), 0.012, bl, frame((x, -0.36, z + 0.030)))
        for y in (-0.52, -0.40, -0.245):
            M.bolt((x, y, z + 0.060), (0, 0, 1), 0.014, steel)
        M.tube([np.array([x * 0.55, -0.52, z + 0.045]) + 0.034 * np.array([math.cos(q), math.sin(q) - 0.4, 0.0]) for q in np.linspace(-0.4, math.pi + 0.4, 10)], 0.010, 8, steel, up=(0, 0, 1))
    # amber beacons at the front corners of the roof, a white one amidships at the back
    dome = M.patch(120, 80, 0.36, 0.12, "#ffffff", 0.08, coat=1.0)
    u, v = dome.grid()
    rib = np.abs(np.sin(v * 9 * math.pi))
    dome.c = np.repeat(np.clip((0.38 + 0.62 * np.exp(-(((v - 0.6) / 0.28) ** 2))) * (0.75 + 0.25 * rib), 0, 1)[..., None], 3, 2)
    dome.z = 0.002 * rib
    for x, z_, col, bt in ((0.70, 0.98, AMBER, 0), (-0.70, 0.98, AMBER, 1), (0.70, -2.24, AMBER, 1), (-0.70, -2.24, AMBER, 0)):
        p = np.array([x, top(M, x, z_), z_])
        M.lathe(round_corners([(0.085, -0.004), (0.085, 0.016), (0.074, 0.026), (0.070, 0.044), (0.060, 0.048)], 0.005), 20, bl, frame(p), crease=60)
        M.lathe([(0.062, 0.044), (0.062, 0.098), (0.054, 0.120), (0.034, 0.134), (0.0, 0.140)], 20, dome, frame(p), crease=180, to="lens", color=col, beat=bt)
        # a cage over each
        for q in (0, math.pi / 2):
            e = np.array([math.cos(q), 0, math.sin(q)])
            M.tube(smooth([p + e * 0.078 + [0, 0.02, 0], p + e * 0.078 + [0, 0.10, 0], p + e * 0.045 + [0, 0.15, 0], p + [0, 0.158, 0], p - e * 0.045 + [0, 0.15, 0], p - e * 0.078 + [0, 0.10, 0], p - e * 0.078 + [0, 0.02, 0]], 3), 0.0045, 6, steel, up=np.cross(e, [0, 1, 0]))
        M.lamp(p + [0, 0.08, 0], 0.32, col, bt)
        M.pool(p + [0, 0.006, 0], (0.36, 0, 0), (0, 0, 0.36), col, bt)
    # the vault's handwheel over the door's seam, its lock box, bars that run to the frame
    rz = min(cast(M, (x, 0.80, -5), (0, 0, 1))[2] for x in (0, 0.12, -0.12))
    c = np.array([0, 0.775, rz])
    back = frame(c, (0, 0, -1), (0, 1, 0))
    M.rbox((0.34, 0.27, 0.045), 0.012, steel, frame(c + [0, 0, -0.018], (0, 1, 0), (0, 0, -1)), n=2)
    for sx in (1, -1):
        for sy in (1, -1):
            M.bolt(c + [sx * 0.145, sy * 0.11, -0.042], (0, 0, -1), 0.013, ch)
    M.lathe(round_corners([(0.050, 0.04), (0.048, 0.062), (0.030, 0.068), (0.026, 0.095), (0.036, 0.100), (0.034, 0.116), (0.0, 0.122)], 0.004), 20, ch, back, crease=60)
    th = np.linspace(0, TAU, 33)
    M.tube(c + np.stack([0.105 * np.cos(th), 0.105 * np.sin(th), np.full_like(th, -0.098)], -1), 0.0125, 10, ch, up=(0, 0, 1), caps=False)
    for i in range(5):
        t = i / 5 * TAU + 0.3
        e = np.array([math.cos(t), math.sin(t), 0])
        M.tube([c + e * 0.022 + [0, 0, -0.100], c + e * 0.140 + [0, 0, -0.098]], 0.009, 8, ch, up=(0, 0, 1))
        M.ellipsoid((0.016, 0.016, 0.016), 10, 6, bl, frame(c + e * 0.146 + [0, 0, -0.098]))
    for s in (1, -1):
        M.tube([c + [s * 0.17, 0, -0.028], c + [s * 0.80, 0, -0.028]], 0.019, 12, steel, up=(0, 0, 1))
        for x in (0.36, 0.60, 0.80):
            M.rbox((0.055, 0.075, 0.05), 0.010, steel, frame(c + [s * x, 0, -0.024]))
        # strap hinges on the door's outer edges
        for y in (0.675, -0.385):
            h = cast(M, (s * 0.80, y, -5), (0, 0, 1))
            if h is None:
                continue
            p = np.array([s * 0.80, y, h[2]])
            M.rbox((0.30, 0.070, 0.022), 0.007, steel, frame(p + [-s * 0.07, 0, -0.012]))
            M.lathe(round_corners([(0.0, -0.062), (0.026, -0.062), (0.026, 0.062), (0.0, 0.062)], 0.005), 14, steel, frame(p + [s * 0.085, 0, -0.022]), crease=50)
            for k_ in (0, 1, 2):
                M.bolt(p + [-s * (0.02 + 0.075 * k_), 0, -0.023], (0, 0, -1), 0.012, ch)
    # two whips on the roof
    for x, h in ((0.52, 0.52), (-0.52, 0.40)):
        q = np.array([x, top(M, x, -1.95), -1.95])
        M.lathe(round_corners([(0.032, -0.004), (0.032, 0.012), (0.014, 0.022), (0.011, 0.055), (0.0, 0.056)], 0.003), 12, bl, frame(q), crease=60)
        M.tube([q + [0, 0.05, 0], q + [0, h * 0.6, -0.05], q + [0, h, -0.13]], [0.006, 0.0045, 0.003], 6, bl, up=(1, 0, 0))
    M.finish()


def band():
    M = Model("inferno3", 1024)
    brass = plain(M, "#e6b040", 0.16, 1.0, 0.3, px=128, wear=0.10, seed=191)
    ch, iron = chrome(M), black(M)
    # the bass drum on the rear deck, its skin to whoever is behind
    R, W_ = 0.335, 0.27
    zc = -1.80
    y = top(M, 0, zc) + R + 0.045
    c = np.array([0, y, zc])
    fr = frame(c, (0, 0.10, -1), (0, 1, 0))
    shell = M.patch(520, 90, TAU * R, W_, "#8c1424", 0.28, coat=1.0)
    u, v = shell.grid()
    dia = np.abs(((u * 16) % 1) - 0.5) + np.abs(v - 0.5) * 0.95
    shell.lay(1 - step(0.46, 0.47, dia), "#f4ead2"), shell.lay(1 - step(0.27, 0.28, dia), "#e0a830", rough=0.3, metal=0.6)
    M.lathe([(R * 0.985, -W_ / 2), (R * 0.985, W_ / 2)], 40, shell, fr)
    hoop = plain(M, "#f4ead2", 0.35, coat=0.9, wear=0.06, seed=192)
    for s in (1, -1):
        M.lathe(round_corners([(R * 0.985, s * W_ / 2 - 0.024), (R * 1.045, s * W_ / 2 - 0.022), (R * 1.045, s * W_ / 2 + 0.022), (R * 0.985, s * W_ / 2 + 0.024)], 0.008), 40, hoop, fr, crease=180)
    for i in range(10):
        t = (i + 0.5) / 10 * TAU
        e = np.array([math.sin(t), 0, math.cos(t)])
        at = lambda k, h: fr[1] + fr[0] @ (e * R * k + np.array([0, h, 0]))
        M.tube([at(1.075, -W_ / 2 - 0.03), at(1.075, W_ / 2 + 0.03)], 0.0055, 6, ch, up=fr[0] @ e)
        M.rbox((0.026, 0.055, 0.030), 0.008, brass, (np.stack([np.cross(fr[0][:, 1], fr[0] @ e), fr[0][:, 1], fr[0] @ e], 1), at(1.03, 0)))
        for s in (1, -1):
            M.rbox((0.022, 0.030, 0.034), 0.007, brass, (np.stack([np.cross(fr[0][:, 1], fr[0] @ e), fr[0][:, 1], fr[0] @ e], 1), at(1.06, s * W_ / 2)))
    skin = M.patch(420, 420, 0.66, 0.66, "#f6eedc", 0.5, coat=0.35)
    u, v = skin.grid()
    rr = np.hypot(u - 0.5, v - 0.5)
    n = noise(420, 420, 60, 193)
    skin.c = np.clip(skin.c * (0.92 + 0.12 * n[..., None]), 0, 1)
    skin.lay(np.exp(-((rr / 0.13) ** 2)) * 0.35, "#a08a68")
    skin.lay((np.abs(rr - 0.455) < 0.007).astype(np.float32) + (np.abs(rr - 0.435) < 0.003).astype(np.float32), "#8c1424")
    for s_, size, y_, w_, ink in (("THE ONE-MAN", 44, 0.31, 250, "#8c1424"), ("BAND", 104, 0.50, 300, "#8c1424"), ("LIVE EVERY NIGHT", 26, 0.68, 240, "#1c1a1c")):
        skin.lay(text(420, 420, s_, size, at=(0.5, y_), wide=w_), ink)
    M.disc(R * 0.985, 0.006, 40, skin, frame(c + fr[0][:, 1] * (W_ / 2 + 0.004), (0, 1, 0), fr[0][:, 1]), rows=2)
    M.disc(R * 0.985, 0.006, 40, hoop, frame(c - fr[0][:, 1] * (W_ / 2 + 0.004), (0, 1, 0), -fr[0][:, 1]), rows=1)
    for s in (1, -1):  # its feet
        M.tube(smooth([c + [s * R * 0.80, -R * 0.62, 0.02], c + [s * (R * 0.98), -R * 0.98, 0.02], c + [s * (R * 1.08), -R - 0.036, 0.02]], 4), 0.011, 8, ch, up=(0, 0, 1))
        M.ellipsoid((0.022, 0.014, 0.022), 10, 6, iron, frame(c + [s * R * 1.08, -R - 0.034, 0.02]))
    for i in range(14):  # bulbs round the hoop
        t = i / 14 * TAU
        e = np.array([math.sin(t), 0, math.cos(t)])
        p = fr[1] + fr[0] @ (e * R * 1.015 + np.array([0, W_ / 2 + 0.022, 0]))
        bulb(M, p, fr[0][:, 1], 0.0135, glow_dome(M), chrome(M), WARM, 3 + (i % 2) / 2, 0.11)
    # a pair of cymbals on a spring over it
    cym = M.patch(260, 60, 1.0, 0.18, "#e8bc50", 0.2, metal=1.0, coat=0.2)
    u, v = cym.grid()
    cym.c *= (0.86 + 0.16 * np.abs(np.sin(v * 26 * math.pi)))[..., None]
    cym.z = 0.0008 * np.abs(np.sin(v * 26 * math.pi))
    b = c + np.array([0, R + 0.02, 0.0])
    M.tube([b, b + [0, 0.13, 0]], 0.010, 8, ch, up=(0, 0, 1))
    if not FAR:
        q = np.linspace(0, 6 * TAU, 72)
        M.tube(b + np.stack([0.020 * np.cos(q), 0.03 + 0.055 * q / q[-1], 0.020 * np.sin(q)], -1), 0.0035, 5, ch, up=(0, 1, 0))
    for y0, tilt, sg in ((0.092, 0.06, 1), (0.128, -0.16, -1)):
        cf = frame(b + [0, y0, 0], (tilt, 1, 0.05))
        for f in (1, -1):
            M.lathe([(0.20, 0.0 + f * 0.0015), (0.16, sg * 0.010 + f * 0.0015), (0.06, sg * 0.026 + f * 0.0015), (0.045, sg * 0.040 + f * 0.0015), (0.022, sg * 0.050 + f * 0.0015), (0.0, sg * 0.052 + f * 0.0015)], 30, cym, cf, crease=180)
    M.ellipsoid((0.018, 0.016, 0.018), 10, 6, ch, frame(b + [0, 0.150, 0]))
    # three brass horns over the grille, longest in the middle
    for x, L, rb, yy in ((0.0, 0.50, 0.125, 0.10), (0.25, 0.40, 0.100, 0.035), (-0.25, 0.40, 0.100, 0.035)):
        z1 = 2.02 + (L - 0.40) * 0.6
        o = np.array([x, yy, z1])
        ax = norm(np.array([x * 0.25, 0.10, 1]))
        hf = frame(o, ax, (0, 1, 0))
        t = np.linspace(0, 1, 14)
        rad = 0.017 + (rb - 0.017) * (t**5 * 0.75 + t**14 * 0.25)
        M.lathe([(float(a), float(L * (b_ - 1))) for a, b_ in zip(rad, t)] + [(rb * 1.03, 0.006), (rb * 1.0, 0.013), (rb * 0.94, 0.006)], 30, brass, hf, crease=180)
        M.lathe([(float(a) * 0.95, float(L * (b_ - 1))) for a, b_ in list(zip(rad, t))[4:]][::-1], 30, plain(M, "#9a6c1c", 0.35, 1.0, seed=195), hf, crease=180)
        back_ = o - ax * L
        M.ellipsoid((0.030, 0.030, 0.034), 12, 8, brass, frame(back_))
        M.tube([back_ + ax * 0.10, np.array([x, top(M, x, float(back_[2] + 0.10)) if x == 0 else -0.16, back_[2] + 0.10])], 0.010, 8, iron, up=(1, 0, 0))
        M.lathe([(0.024, L * 0 - L * 0.45), (0.034, -L * 0.45 + 0.008), (0.024, -L * 0.45 + 0.016)], 16, ch, hf, crease=180)
    M.rbox((0.64, 0.020, 0.09), 0.007, iron, frame((0, -0.155, 1.72)))
    M.finish()


def vampire():
    M = Model("monarch3", 512)
    silver = plain(M, "#cfd3da", 0.24, 0.95, 0.3, px=128, wear=0.18, seed=201)
    wax = plain(M, "#f0e8d6", 0.45, coat=0.5, wear=0.06, seed=202)
    flame = M.patch(60, 100, 0.06, 0.1, "#ffffff", 0.3)
    u, v = flame.grid()
    flame.c = np.stack([np.ones_like(v), 0.30 + 0.68 * np.exp(-(((v - 0.62) / 0.30) ** 2)), 0.05 + 0.62 * np.exp(-(((v - 0.68) / 0.18) ** 2))], -1)
    # a candelabrum on each rear quarter
    for s in (1, -1):
        b = np.array([s * 0.66, top(M, s * 0.66, -1.95), -1.95])
        M.lathe(round_corners([(0.105, -0.004), (0.105, 0.012), (0.075, 0.026), (0.034, 0.040), (0.020, 0.070), (0.032, 0.092), (0.016, 0.115), (0.013, 0.20), (0.027, 0.218), (0.013, 0.236), (0.013, 0.30), (0.0, 0.302)], 0.005), 20, silver, frame(b), crease=180)
        tips = [np.array([0, 0.335, 0])]
        for k in range(4):
            a = k / 4 * TAU + math.pi / 4
            e = np.array([math.cos(a), 0, math.sin(a)])
            arm = smooth([b + [0, 0.222, 0], b + e * 0.055 + [0, 0.185, 0], b + e * 0.115 + [0, 0.20, 0], b + e * 0.135 + [0, 0.262, 0]], 5)
            M.tube(arm, np.linspace(0.011, 0.0085, len(arm)), 8, silver, up=(0.1, 0, 1))
            curl = smooth([b + e * 0.075 + [0, 0.187, 0], b + e * 0.085 + [0, 0.155, 0], b + e * 0.062 + [0, 0.146, 0], b + e * 0.058 + [0, 0.166, 0]], 4)
            M.tube(curl, 0.0052, 6, silver, up=(0.1, 0, 1))
            tips.append(e * 0.135 + [0, 0.262, 0])
        for i, t in enumerate(tips):
            p = b + t
            h = (0.115, 0.095, 0.075, 0.105, 0.085)[i]
            M.lathe(round_corners([(0.010, -0.006), (0.030, 0.0), (0.035, 0.010), (0.028, 0.012), (0.018, 0.008)], 0.003), 14, silver, frame(p), crease=180)
            M.lathe([(0.0165, 0.004), (0.0165, h - 0.012), (0.0180, h - 0.004), (0.0135, h), (0.0, h - 0.004)], 12, wax, frame(p), crease=60)
            for q, dl in ((0.6 + i, 0.045), (3.3 + i, 0.030)):
                d = np.array([math.cos(q), 0, math.sin(q)])
                M.ellipsoid((0.0055, dl / 2, 0.0055), 6, 5, wax, frame(p + d * 0.0165 + [0, h - 0.008 - dl / 2, 0]))
            f = p + [0, h + 0.002, 0]
            M.lathe([(0.0, 0.0), (0.0085, 0.010), (0.0125, 0.024), (0.0095, 0.042), (0.0040, 0.060), (0.0, 0.074)], 10, flame, frame(f, (0.0, 1, -0.10)), crease=180, to="lens", color="#ffd8a0", beat=3 + ((i * 0.37 + (0.5 if s < 0 else 0)) % 1))
            M.lamp(f + [0, 0.03, 0], 0.20, "#ff9a3a", 3 + ((i * 0.37 + (0.5 if s < 0 else 0)) % 1))
        M.pool(b + [0, 0.010, 0], (0.42, 0, 0), (0, 0, 0.42), "#ff9a3a", 2)
    # the mascot: a silver bat on the bonnet's edge, wings up
    n0 = np.array([0, top(M, 0, 2.38), 2.38])
    M.lathe(round_corners([(0.055, -0.004), (0.055, 0.010), (0.030, 0.024), (0.016, 0.034), (0.013, 0.06), (0.0, 0.062)], 0.004), 16, silver, frame(n0), crease=180)
    bf = frame(n0 + [0, 0.100, 0], (0, 1, -0.45), (0, 0.45, 1))
    M.ellipsoid((0.026, 0.048, 0.026), 12, 8, silver, bf)
    hd = bf[1] + bf[0] @ np.array([0, 0.058, 0.010])
    M.ellipsoid((0.024, 0.021, 0.025), 12, 8, silver, (bf[0], hd))
    for s in (1, -1):
        M.lathe([(0.012, 0.0), (0.008, 0.016), (0.0, 0.034)], 6, silver, frame(hd + bf[0] @ np.array([s * 0.014, 0.014, 0]), bf[0] @ np.array([s * 0.35, 1, 0])), crease=180)
        # a wing: a scalloped sheet between its fingers
        g_ = np.linspace(0, 1, 17)
        up_ = np.stack([0.020 + 0.235 * g_, 0.030 + 0.085 * np.sin(g_ * 2.0) - 0.028 * g_, -0.03 * g_], -1)
        sc = np.abs(np.sin(g_ * 3 * math.pi))
        lo_ = np.stack([0.018 + 0.225 * g_, -0.040 + 0.085 * g_**1.6 + 0.026 * sc, -0.05 * g_], -1)
        P = np.stack([lo_ + (up_ - lo_) * k for k in np.linspace(0, 1, 5)])
        P[..., 0] *= s
        P[..., 2] += 0.010 * np.sin(g_ * 3 * TAU / 2)[None] * np.sin(np.linspace(0, 1, 5) * math.pi)[:, None]
        N = norm(np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0)))
        N *= np.sign(N[2, 8, 2])
        for f in (1, -1):
            M.grid(P + N * 0.0022 * f, silver, bf, N=N * f)
        M.tube(up_ * [s, 1, 1], np.linspace(0.0065, 0.003, 17), 6, silver, bf, up=(0, 0, 1))
        for q in (5, 11):
            M.tube(np.stack([P[4, q], P[2, q] + [0, 0, 0.004], P[0, q]]), 0.0032, 5, silver, bf, up=(0, 0, 1))
    eyes = flutes(M, 0.05, 1, 700)
    for s in (1, -1):
        M.disc(0.0055, 0.003, 8, eyes, (bf[0], hd + bf[0] @ np.array([s * 0.010, 0.006, 0.0225])), rows=2, to="lens", color=RED, beat=2)
    # his teeth, over the grille's own
    ivory = plain(M, "#fbf6ea", 0.22, coat=1.0, wear=0.04, seed=205)
    for s in (1, -1):
        for x, L, r_ in ((0.46, 0.24, 0.044), (0.33, 0.13, 0.030)):
            h = cast(M, (s * x, -0.18, 5), (0, 0, -1))
            p = np.array([s * x, -0.155, h[2] + 0.012])
            t = np.linspace(0, 1, 9)
            zs = []
            for q in t:
                g_ = cast(M, (s * x, -0.155 - L * q, 5), (0, 0, -1))
                zs.append(max(g_[2] + 0.012 if g_ is not None else 0, *zs[-1:], p[2]))
            path = np.stack([np.full(9, s * x), -0.155 - L * t, np.array(zs)], -1)
            M.tube(path, r_ * (1 - t**1.7) ** 0.75 + 0.0015, 14, ivory, up=(0, 0, 1))
            M.lathe([(r_ * 1.0, -0.004), (r_ * 1.16, 0.004), (r_ * 1.10, 0.020), (0.0, 0.026)], 14, plain(M, "#a01424", 0.25, coat=1.0, seed=206), frame(p), crease=180)
    M.finish()


def banana():
    M = Model("apex3", 1024)
    peel = M.patch(360, 220, 0.7, 0.35, "#ffd21c", 0.42, coat=0.55)
    u, v = peel.grid()
    n = noise(220, 360, 30, 211)
    peel.c = np.clip(peel.c * (0.94 + 0.10 * n[..., None]), 0, 1)
    ridge = np.abs(np.sin(v * 3 * math.pi))
    peel.lay((1 - step(0.0, 0.10, ridge)) * 0.35, "#c89410")
    peel.lay(step(0.72, 0.78, noise(220, 360, 6, 212)) * 0.8, "#7a4a14", rough=0.6)
    peel.lay(step(0.70, 0.84, noise(220, 360, 34, 213)) * 0.5, "#a06a1a")
    peel.lay(step(0.90, 1.0, u) * 0.9, "#6a4a18", rough=0.7)
    inside = M.patch(360, 220, 0.7, 0.35, "#fbf0c8", 0.75)
    u, v = inside.grid()
    st = np.abs(np.sin((v * 13 + 0.35 * noise(220, 360, 40, 214) + 0.2 * np.sin(u * 6)) * math.pi))
    inside.c = np.clip(inside.c * (0.86 + 0.15 * st[..., None]), 0, 1)
    inside.lay((1 - step(0.0, 0.14, st)) * 0.55, "#e2c67c", lift=0.002)
    inside.lay((np.abs(v - 0.5) > 0.44).astype(np.float32) * 0.8, "#ffd84a")
    inside.lay(step(0.92, 1.0, u) * 0.8, "#9a7434")
    # four strips of skin, let go from round the cockpit and curling away
    def strip_(points, half, side, thick=0.034):
        path = smooth(points, 7)
        t = norm(np.gradient(path, axis=0))
        sd = np.broadcast_to(np.asarray(side, float), path.shape)
        sd = norm(sd - t * (sd * t).sum(-1, keepdims=True))
        up = np.cross(t, sd)
        if up[len(up) // 3, 1] < 0:
            up = -up
        s = np.linspace(0, 1, len(path))
        w_ = half * np.interp(s, [0, 0.25, 0.7, 0.93, 1], [1.0, 1.0, 0.74, 0.34, 0.05])
        q = np.linspace(-1, 1, 9)
        cup = 0.30 * (q**2)
        uv = np.stack(np.meshgrid((q + 1) / 2, s), -1)[..., ::-1]
        for f, art in ((1, inside), (-1, peel)):
            # (the inside faces up where the strip lies back)
            P = path[:, None] + (w_[:, None] * q)[..., None] * sd[:, None] + (w_[:, None] * cup)[..., None] * up[:, None] + up[:, None] * f * thick / 2 * (1 - 0.6 * np.abs(q))[None, :, None]
            N = norm(np.cross(np.gradient(P, axis=0), np.gradient(P, axis=1)))
            N *= np.sign((N * up[:, None]).sum(-1, keepdims=True)) * f
            M.grid(P, art, N=N, uv=uv)
        for e in (0, -1):
            P0 = path + (w_ * q[e])[:, None] * sd + (w_ * cup[e])[:, None] * up
            E = np.stack([P0 - up * thick * 0.25, P0 + up * thick * 0.25], 1)
            M.grid(E, inside, N=np.repeat((sd * q[e])[:, None], 2, 1), uv=np.stack([np.repeat(s[:, None], 2, 1), np.full((len(s), 2), 0.97)], -1))

    y_ = lambda x, z: top(M, x, z)
    for s in (1, -1):
        strip_([(s * 0.20, -0.36, 0.40), (s * 0.31, -0.23, 0.21), (s * 0.46, -0.20, -0.03), (s * 0.62, -0.24, -0.26), (s * 0.74, -0.35, -0.42), (s * 0.80, -0.47, -0.47), (s * 0.77, -0.53, -0.40)], 0.17, (1.1, 0, 0.56 * s))
        strip_([(s * 0.06, -0.12, -0.14), (s * 0.17, 0.00, -0.32), (s * 0.30, 0.03, -0.56), (s * 0.44, -0.04, -0.82), (s * 0.55, -0.17, -1.02), (s * 0.60, -0.32, -1.10), (s * 0.56, -0.38, -1.04)], 0.145, (1.0, -0.25 * s, 0.5 * s))

    # the stalk, on the nose
    stalk = M.patch(120, 60, 0.3, 0.14, "#9aa42c", 0.6, coat=0.25)
    u, v = stalk.grid()
    stalk.lay(step(0.55, 0.9, u), "#6a4420"), stalk.lay(step(0.93, 0.96, u), "#2e1e10")
    stalk.c *= (0.88 + 0.16 * np.abs(np.sin(v * 5 * math.pi)))[..., None]
    n_ = np.array([0, top(M, 0, 1.86) - 0.035, 1.86])
    sp = smooth([n_, n_ + [0, 0.045, 0.14], n_ + [0.0, 0.115, 0.245], n_ + [0.012, 0.215, 0.300]], 5)
    pent = 1 + 0.10 * np.cos(np.arange(15) / 15 * TAU * 5)
    # (its length runs along the picture)
    th = np.linspace(0, TAU, 16)
    M.tube(sp, np.interp(np.linspace(0, 1, len(sp)), [0, 0.3, 0.8, 0.95, 1], [0.062, 0.036, 0.026, 0.032, 0.030]), 15, stalk, up=(1, 0, 0), section=pent, uv=np.stack(np.meshgrid(th / TAU, np.linspace(0, 1, len(sp))), -1)[..., ::-1], caps=False)
    M.ellipsoid((0.030, 0.008, 0.030), 12, 5, plain(M, "#33200f", 0.8, seed=217), frame(sp[-1], norm(sp[-1] - sp[-2])))
    M.finish()


def disco():
    M = Model("cabbie3", 1024)
    CH, bl = chrome(M), black(M)
    # the ball, turning on its stand on the boot lid
    b = np.array([0, top(M, 0, -1.95), -1.95])
    c = b + [0, 0.315, 0]
    M.lathe(round_corners([(0.13, -0.006), (0.13, 0.014), (0.10, 0.028), (0.030, 0.040), (0.020, 0.060), (0.020, 0.110), (0.0, 0.112)], 0.006), 26, CH, frame(b), crease=180)
    for s in (1, -1):
        M.tube(smooth([b + [s * 0.02, 0.055, 0], b + [s * 0.15, 0.075, 0], b + [s * 0.238, 0.19, 0], b + [s * 0.247, 0.315, 0]], 6), 0.011, 10, CH, up=(0, 0, 1))
        M.lathe(round_corners([(0.020, -0.012), (0.026, 0.0), (0.020, 0.016), (0.0, 0.018)], 0.004), 12, CH, frame(b + [s * 0.247, 0.315, 0], (s, 0, 0), (0, 1, 0)), crease=180)
        M.tube([b + [s * 0.247, 0.315, 0], b + [s * 0.19, 0.315, 0]], 0.007, 6, CH, up=(0, 0, 1))
    tile = M.patch(256, 256, 0.5, 0.5, "#e6ebf2", 0.10, metal=0.30, coat=1.0)
    r = np.random.default_rng(221)
    for j in range(8):
        for i in range(8):
            col = np.array([[0.95, 0.97, 1.0], [0.66, 0.82, 1.0], [1.0, 0.70, 0.90], [0.80, 0.72, 1.0], [0.46, 0.52, 0.64]])[r.integers(0, 5)]
            tile.c[j * 32 : j * 32 + 32, i * 32 : i * 32 + 32] = col * r.uniform(0.82, 1.0)
    R = 0.195
    M.turning(c, (1, 0, 0), 0.10)
    rows = 9 if FAR else 16
    V, NN, UV, F = [], [], [], []
    for j in range(rows):  # flat mirrors, each with its own tilt
        p0, p1 = -math.pi / 2 + math.pi * j / rows, -math.pi / 2 + math.pi * (j + 1) / rows
        n = max(4, round(2 * rows * math.cos((p0 + p1) / 2)))
        for i in range(n):
            a0, a1 = TAU * i / n, TAU * (i + 1) / n
            g_ = 0.06
            a0, a1, q0, q1 = a0 + (a1 - a0) * g_, a1 - (a1 - a0) * g_, p0 + (p1 - p0) * g_, p1 - (p1 - p0) * g_
            pt = lambda a, p: c + R * np.array([math.sin(p), math.cos(p) * math.cos(a), math.cos(p) * math.sin(a)])
            k = len(V)
            V += [pt(a0, q0), pt(a1, q0), pt(a1, q1), pt(a0, q1)]
            m_ = norm(pt((a0 + a1) / 2, (q0 + q1) / 2) - c + r.normal(size=3) * 0.012)
            NN += [m_] * 4
            x, y = r.integers(0, 8) / 8, r.integers(0, 8) / 8
            UV += [[x + 0.02, y + 0.02], [x + 0.105, y + 0.02], [x + 0.105, y + 0.105], [x + 0.02, y + 0.105]]
            F += [[k, k + 1, k + 2], [k, k + 2, k + 3]]
    M.mesh(np.array(V), np.array(NN), np.array(UV), np.array(F), tile)
    M.ellipsoid((R * 0.985,) * 3, 24, 16, plain(M, "#22242c", 0.5, 0.4, seed=222), frame(c, (1, 0, 0)))
    M.turning(None)
    # party lights: four little cans on a rail across the back of the roof, and what they throw about
    y = top(M, 0, -1.12)
    M.tube([(-0.62, y + 0.075, -1.16), (0.62, y + 0.075, -1.16)], 0.012, 8, CH, up=(0, 0, 1))
    for x in (-0.60, -0.2, 0.2, 0.60):
        M.rbox((0.026, 0.085, 0.026), 0.006, CH, frame((x, top(M, x, -1.16) + 0.036, -1.16)))
    lens_ = flutes(M, 0.10, 6)
    COL = ["#ff2a9a", "#28d0ff", "#ffc81e", "#8c4cff"]
    for i, x in enumerate((-0.48, -0.16, 0.16, 0.48)):
        ax = norm(np.array([-x * 0.55, -0.10, -1.0]))
        o = np.array([x, y + 0.125, -1.15])
        cf = frame(o, ax, (0, 1, 0))
        M.lathe(round_corners([(0.0, -0.075), (0.030, -0.075), (0.045, -0.055), (0.048, 0.040), (0.054, 0.045), (0.054, 0.058), (0.046, 0.056), (0.044, 0.030)], 0.004), 18, bl, cf, crease=60)
        M.disc(0.045, 0.008, 18, lens_, frame(o + ax * 0.040, (0, 1, 0), ax), rows=2, to="lens", color=COL[i], beat=3 + i / 4)
        for s in (1, -1):
            M.tube(smooth([o + [s * 0.052, 0, 0], o + [s * 0.056, -0.035, 0], o + [s * 0.012, -0.052, -0.005]], 4), 0.0055, 6, CH, up=(0, 0, 1))
        M.lamp(o + ax * 0.07, 0.24, COL[i], 3 + i / 4)
        M.pool((x * 0.9, top(M, float(x * 0.9), -1.85) + 0.012, -1.86), (0.26, 0, 0), (0, 0, 0.24), COL[(i + 1) % 4], 3 + ((i + 2) % 4) / 4)
        M.pool((x * 1.25, top(M, float(x * 1.25), -0.86) + 0.012, -0.85), (0.20, 0, 0), (0, 0, 0.20), COL[(i + 2) % 4], 3 + i / 4)
    M.finish()


# ── the hot potato (a match rule's, not a skin's: src/view/fx/bomb.ts) ──

BOMB_R, BOMB_Y, BOMB_LEAN = 0.33, 0.385, math.radians(24)


def around(p, s, size, lat, turns, font="BigShouldersDisplay.woff2"):
    """A word round a ball's map (0..1 across and down), wide enough there to read true at its latitude."""
    out = np.zeros((p.h, p.w), np.float32)
    cap = round(size / p.mh * p.h)
    w = text(p.w // 2, cap * 2, s, cap, font)
    xs = np.where(w.max(0) > 0.1)[0]
    w = w[:, xs[0] : xs[-1] + 1]
    wide = round(w.shape[1] / math.cos(math.radians(lat)))
    w = np.asarray(Image.fromarray((w * 255).astype(np.uint8)).resize((wide, w.shape[0]), Image.Resampling.LANCZOS), np.float32) / 255
    y = round((0.5 - lat / 180) * p.h - w.shape[0] / 2)
    for t in turns:
        x = (round(t * p.w - wide / 2) + np.arange(wide)) % p.w
        out[y : y + w.shape[0], x] = np.maximum(out[y : y + w.shape[0], x], w)
    return out


def bomb_shell(M):
    """Cast iron, pitted, scorched, stencilled. The coat's channel holds where it cracks and glows (1 the crack's floor)."""
    p = M.patch(1880, 940, TAU * BOMB_R, math.pi * BOMB_R, "#4b4c50", 0.60, 0.62)
    u, v = p.grid()
    lat = (0.5 - v) * math.pi
    q = np.stack([np.cos(lat) * np.sin(u * TAU), np.sin(lat), np.cos(lat) * np.cos(u * TAU)], -1)
    # everything on the ball itself, so there is no seam and nothing is drawn out at the poles
    def field(n, seed):
        r = np.random.default_rng(seed)
        out = np.zeros(u.shape, np.float32)
        for _ in range(26):
            d = norm(r.normal(size=3)) * n * r.uniform(0.6, 1.5)
            out += np.sin(q @ d + r.uniform(0, TAU)).astype(np.float32)
        return np.clip(out / 26**0.5 * 0.28 + 0.5, 0, 1)
    big, mid, fine = field(4, 1), field(13, 2), field(48, 3)
    grain = noise(p.h, p.w, 5, 31, 2)
    # the sand mould's skin: lumps, pits, a rough grain
    p.z += 0.0032 * (big - 0.5) + 0.0024 * (mid - 0.5) + 0.0012 * (fine - 0.5) + 0.0011 * (grain - 0.5)
    pits = step(0.70, 0.84, fine) * step(0.42, 0.62, mid)
    p.z -= pits * 0.0022
    p.c *= (0.72 + 0.34 * mid + 0.30 * (grain - 0.5) + 0.2 * (fine - 0.5))[..., None]
    p.r = np.clip(p.r + 0.20 * (0.5 - mid) + 0.18 * (grain - 0.5), 0.34, 0.92)
    p.lay(pits, "#1c1a1a", 0.9, 0.3)
    rust = step(0.55, 0.78, big * 0.6 + fine * 0.4) * step(0.35, 0.7, grain + 0.15)
    p.lay(rust * 0.7, "#6b3418", 0.92, 0.12)
    p.lay(step(0.60, 0.72, mid) * step(0.5, 0.7, fine) * 0.6, "#8d9097", 0.36, 0.85)  # rubbed bright on the high spots
    # the cracks: borders between random plates, broken off here and there
    r = np.random.default_rng(77)
    i = np.arange(34) + 0.5
    t = i * 2.399963
    c = norm(np.stack([np.sqrt(1 - (1 - i / 17) ** 2) * np.cos(t), 1 - i / 17, np.sqrt(1 - (1 - i / 17) ** 2) * np.sin(t)], 1) + r.normal(size=(34, 3)) * 0.13)
    w = norm(q + 0.13 * np.stack([field(9, 4), field(9, 5), field(9, 6)], -1) - 0.065 + 0.028 * (np.stack([fine, field(40, 7), field(40, 8)], -1) - 0.5) * 2)
    d = np.sort((w.reshape(-1, 3) @ c.T).astype(np.float32), 1)[:, ::-1][:, :2].reshape(u.shape + (2,))
    edge = np.arccos(np.clip(d[..., 1], -1, 1)) - np.arccos(np.clip(d[..., 0], -1, 1))
    ink = around(p, "HOT POTATO", 0.100, 25, (0.5, 0.0))
    ink = np.maximum(ink, around(p, "DO NOT HOLD", 0.060, -21, (0.5, 0.0)))
    # (hairlines through the words: they have to be read)
    wide = (0.018 + 0.048 * step(0.42, 0.75, big)) * (1 - 0.6 * step(0.05, 0.3, blur(ink, 14)))
    crack = (1 - step(wide * 0.35, wide, edge)) * step(0.30, 0.44, field(5, 9))
    p.lay(crack, "#0d0b0b", 0.95, 0.0)
    p.z -= crack * 0.0075
    lip = (1 - step(wide, wide * 2.6, edge)) * (1 - crack)
    p.lay(lip * 0.5, "#241d1b", 0.85, 0.25)
    # the stencil: chalky yellow, to the back and to the front, scuffed
    near_ = step(0.24, 0.40, grain * 0.5 + fine * 0.5)
    p.lay(ink * near_ * (1 - crack) * 0.94, "#f2c02c", 0.72, 0.0, lift=0.0004)
    # soot round the collar
    p.lay((1 - step(0.05, 0.24, v)) * 0.75, "#121112", 0.9, 0.2)
    p.k = np.clip(np.maximum(crack, 0.52 * np.exp(-edge / 0.085) + 0.30 * mid) * (1 - 0.62 * ink * (1 - crack)), 0, 1).astype(np.float32)
    return p


def bomb():
    M = Model("bomb", 2048)
    shell = bomb_shell(M)
    steel = M.patch(256, 256, 0.3, 0.3, "#6d7076", 0.42, 0.85).wear(0.16, 41, 60)
    steel.lay(step(0.56, 0.72, noise(256, 256, 34, 42)) * 0.65, "#4a2a18", 0.9, 0.15)
    link = M.patch(128, 128, 0.1, 0.1, "#8b8f96", 0.34, 0.9).wear(0.16, 43, 26)
    dark = M.patch(128, 128, 0.2, 0.2, "#24262b", 0.55, 0.45).wear(0.12, 44, 30)
    brass = M.patch(256, 128, 0.6, 0.2, "#b8862f", 0.30, 0.95).wear(0.14, 45, 30)
    brass.lay(step(0.55, 0.75, noise(128, 256, 28, 46)) * 0.6, "#4c3a1c", 0.7, 0.6)
    pad = plain(M, "#121214", 0.9, seed=47)
    haz = M.patch(512, 80, 0.56, 0.0875, "#efb51c", 0.5, 0.05)
    hu, hv = haz.grid()
    haz.lay(step(0.48, 0.52, np.abs(((hu * 6.4 + hv) % 1) * 2 - 1)), "#141416", 0.55)
    haz.lay(step(0.60, 0.70, noise(80, 512, 18, 48)), "#7a7d82", 0.4, 0.8)

    # the cradle: two runners on rubber, striped cross plates, a saddle ring on four gusseted arms
    for s in (1, -1):
        M.rbox((0.07, 0.022, 0.60), 0.008, pad, frame((s * 0.27, 0.011, 0)))
        M.rbox((0.062, 0.042, 0.62), 0.008, steel, frame((s * 0.27, 0.043, 0)), n=2)
        M.rbox((0.60, 0.082, 0.026), 0.007, steel, frame((0, 0.063, s * 0.30)), n=2, faces={"+z": haz, "-z": haz})
        for x in (-0.27, 0.27):
            M.bolt((x, 0.064, s * 0.20), (0, 1, 0), 0.014, link)
    th = np.linspace(0, TAU, 33)
    M.tube(np.stack([0.225 * np.sin(th), np.full(33, 0.128), 0.225 * np.cos(th)], 1), 0.021, 10, steel, up=(0, 1, 0), caps=False)
    for sx in (1, -1):
        for sz in (1, -1):
            M.tube(smooth([(sx * 0.27, 0.055, sz * 0.25), (sx * 0.235, 0.085, sz * 0.215), (sx * 0.160, 0.126, sz * 0.158)], 5), 0.019, 8, steel)
            # an eye at each corner for the chain
            e = np.stack([np.full(17, sx * 0.302), 0.082 + 0.026 * np.sin(np.linspace(0, TAU, 17)), sz * 0.262 + 0.026 * np.cos(np.linspace(0, TAU, 17))], 1)
            M.tube(e, 0.0085, 6, link, up=(1, 0, 0), caps=False)

    # the bomb, about its own middle; leaned back so the fuse and the stencil face whoever drives behind it
    M.turning((0, BOMB_Y, 0))
    ax = np.array([0, math.cos(BOMB_LEAN), -math.sin(BOMB_LEAN)])
    fr = frame((0, BOMB_Y, 0), ax)
    M.ellipsoid((BOMB_R,) * 3, 30 if FAR else 72, 18 if FAR else 44, shell, fr)
    # the riveted band over the casting's seam
    M.lathe(round_corners([(BOMB_R - 0.006, -0.027), (BOMB_R + 0.010, -0.027), (BOMB_R + 0.010, 0.027), (BOMB_R - 0.006, 0.027)], 0.004), 64, steel, fr, crease=40)
    R3, o = fr
    for i in range(22):
        a = TAU * i / 22
        n = R3 @ np.array([math.sin(a), 0, math.cos(a)])
        M.lathe([(0.0125, 0), (0.0115, 0.0055), (0.007, 0.0095), (0, 0.0105)], 10, link, frame(o + n * (BOMB_R + 0.009), n, ax), crease=180)
    # brass collar with a bolted flange
    cf = frame(o + ax * (BOMB_R - 0.012), ax)
    M.lathe(round_corners([(0.112, -0.004), (0.112, 0.016), (0.078, 0.020), (0.072, 0.034), (0.070, 0.070), (0.078, 0.074), (0.078, 0.088), (0.056, 0.090), (0.046, 0.070), (0.0, 0.068)], 0.003), 36, brass, cf, crease=40)
    for i in range(6):
        a = TAU * (i + 0.5) / 6
        M.bolt(cf[1] + cf[0] @ np.array([0.094 * math.sin(a), 0.016, 0.094 * math.cos(a)]), ax, 0.0115, link)
    # two chains over its shoulders to the eyes, link by link
    for s in (1, -1):
        pts = []
        lim = 1.12
        side = math.asin(0.80)
        for t in np.linspace(-lim, lim, 60):
            d_ = np.array([s * math.sin(side) * (0.72 + 0.28 * abs(math.sin(t))), math.cos(side) * math.cos(t), math.cos(side) * math.sin(t)])
            pts.append(o + norm(d_) * (BOMB_R + 0.021))
        ends = [np.array([s * 0.302, 0.104, z * 0.262]) for z in (-1, 1)]
        path = np.concatenate([np.linspace(ends[0], pts[0], 12, endpoint=False), pts, np.linspace(pts[-1], ends[1], 13)[1:]])
        cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        n = round(cum[-1] / 0.052)
        for i in range(n):
            at = (i + 0.5) / n * cum[-1]
            pt = np.array([np.interp(at, cum, path[:, k]) for k in range(3)])
            t = norm(np.array([np.interp(at + 0.01, cum, path[:, k]) - np.interp(at - 0.01, cum, path[:, k]) for k in range(3)]))
            out = pt - o
            out = norm(out - t * out.dot(t))
            b_ = np.cross(t, out)
            flat = norm(out + b_ * (1 if i % 2 else -1))
            a = np.linspace(0, TAU, 9 if FAR else 13)
            loop = pt + np.outer(np.cos(a) * 0.036, t) + np.outer(np.sin(a) * 0.0205, flat)
            M.tube(loop, 0.0085, 6, link, up=np.cross(t, flat), caps=False)
    M.turning(None)
    M.finish()


# ── the fourths ──


def idol():
    M = Model("interceptor4", 1024)
    shell = plain(M, "#fbf4fa", 0.25, coat=1.0, wear=0.03, seed=301)
    # stage lights in place of the patrol bar, and the mascot on the parcel shelf
    cruiser_bar(M, (("#ff4fb0", 3.0), ("#48e0ff", 3.25)), (("#b070ff", 3.5), ("#ffd24a", 3.75)), solid_base=shell, top=shell)
    z = -1.55
    scan(M, "comet", 0.36, 4200, 300, frame((0.0, top(M, 0, z) - 0.006, z), (0, 1, 0.05), (0.15, 0, -1)), rough=0.95)
    # sunstrips front and rear, in her pastels
    for view, share, s, font, cap, y in (("front", 0.26, "COMET COCO", "Fredoka-Variable.ttf", 0.36, 0.665), ("rear", 0.20, "コメット★ココ", "DelaGothicOne-sub.ttf", 0.44, 0.47)):
        p, stick = vinyl(M, view, share, "#f3a6d2")
        u, v = p.grid()
        W, H = p.w, p.h
        p.lay(step(0.05, 0.95, np.abs(u - 0.5) * 2), "#a996ee")
        p.lay(step(0.915, 0.93, v), "#fff2fa")
        ink = text(W, H, s, H * cap, font=font, weight=700, at=(0.5, y), wide=W * 0.62)
        half = np.flatnonzero(ink.max(0) > 0.5)
        p.lay(np.roll(thick(ink, 5), 3, 0), "#5a22a0")
        p.lay(thick(ink, 4), "#5a22a0")
        p.lay(ink, "#fffafd")
        for k in (-1, 1):
            x0 = W / 2 + k * ((half[-1] - half[0]) / 2 + H * 0.34)
            for dx, dy, q, col in ((0, 0.0, 0.21, "#ffe07a"), (0.36, -0.13, 0.10, "#fffafd"), (0.62, 0.05, 0.14, "#8fe6ff")):
                a = star(p, x0 + k * dx * H, (y + dy) * H, q * H, 0.2 * k, 0.55)
                p.lay(thick(a, 3), "#5a22a0")
                p.lay(a, col)
        stick()
    M.finish()


def bandit():
    M = Model("cabbie4", 1024)
    alu, CH, bl = plain(M, "#dfe3e8", 0.26, 0.8, 0.45, px=128, wear=0.1, seed=311), chrome(M), black(M)
    vio = plain(M, "#5a1ca0", 0.25, coat=1.0, seed=312)
    # the sunstrip; its words leave the middle to the weapon's cowl
    p, stick = vinyl(M, "front", 0.21, "#4a1a86")
    u, v = p.grid()
    W, H = p.w, p.h
    p.lay(step(0.86, 0.875, v), "#b4ee20")
    race = dict(font="BarlowSemiCondensed-ExtraBoldItalic.ttf", wide=W * 0.29)
    ink = np.maximum(text(W, H, "POWERED", H * 0.52, at=(0.265, 0.45), **race), text(W, H, "BY HOPE", H * 0.52, at=(0.735, 0.45), **race))
    p.lay(np.roll(thick(ink, 2), (4, 4), (0, 1)), "#14062a")
    p.lay(ink, "#c8ff3a")
    p.lay(star(p, W / 2, H * 0.46, H * 0.27, 0.15), "#c8ff3a")
    for k in (-1, 1):  # speed lines out to the pillars
        for y, a in ((0.29, 0.405), (0.45, 0.395), (0.61, 0.385)):
            d = (u - 0.5) * k
            p.lay(step(a, a + 0.004, d - (0.45 - y) * 0.02 * k) * (np.abs(v - y) < 0.045), "#c8ff3a")
    stick()
    # the wing: a real aerofoil far too big for the boot, on tall drilled legs
    c0 = np.array([0, 0.56, -2.02])
    t = np.linspace(0, 1, 9)
    th = 0.030 * np.sin(np.pi * t**0.6) + 0.003
    cam_ = 0.030 * np.sin(np.pi * t)
    sec = np.concatenate([np.stack([cam_ + th, 0.17 - 0.34 * t], 1), np.stack([cam_ - th, 0.17 - 0.34 * t], 1)[::-1][1:]])
    sec = np.concatenate([sec, sec[:1]])
    xs = np.linspace(-0.97, 0.97, 9)
    P = np.stack([np.stack([np.full(len(sec), x), c0[1] + sec[:, 0], c0[2] + sec[:, 1]], -1) for x in xs])
    M.grid(P, alu, wrap=True, core=P.mean(1, keepdims=True))
    decal = M.patch(620, 90, 1.5, 0.22, "#8ee010", 0.3, coat=1.0)
    words_on(decal, 0, 0, "WHY WALK", 60, ink="#2a0a52", font="BarlowSemiCondensed-ExtraBoldItalic.ttf", wide=540)
    for s in (1, -1):
        M.rbox((0.018, 0.30, 0.44), 0.006, vio, frame(c0 + [s * 0.98, 0.0, 0]))
        x = s * 0.46
        b = np.array([x, top(M, x, -1.92), -1.92])
        M.rbox((0.12, 0.016, 0.16), 0.005, alu, frame(b + [0, 0.006, 0]))
        a_, e = b + [0, 0.01, 0.02], np.array([x, c0[1] + 0.0, c0[2] + 0.01])
        up = norm(e - a_)
        fr = frame((a_ + e) / 2, up, (0, 0, 1))
        M.rbox((0.014, np.linalg.norm(e - a_), 0.11), 0.005, alu, fr)
        for k in (-0.32, -0.11, 0.10, 0.31):
            for q in (1, -1):
                M.disc(0.026, 0.002, 12, bl, frame(fr[1] + up * k * np.linalg.norm(e - a_) + [q * 0.0075, 0, 0], (0, 1, 0), (q, 0, 0)), rows=1)
        for q in (1, -1):
            M.bolt(b + [0.04 * q, 0.014, 0.05], (0, 1, 0), 0.010, CH)
    # its writing faces whoever has been overtaken
    M.rbox((1.5, 0.17, 0.010), 0.004, vio, frame(c0 + [0, 0.105, -0.155], (0, 1, -0.55), (0, 0.55, -1)), faces={"+z": decal})
    # a scoop on the roof that scoops nothing
    y = top(M, 0, -1.12)
    M.ellipsoid((0.23, 0.13, 0.30), 20, 10, vio, frame((0, y - 0.01, -1.14)))
    M.rbox((0.38, 0.12, 0.10), 0.035, vio, frame((0, y + 0.055, -0.90)), n=2)
    M.rbox((0.31, 0.070, 0.012), 0.005, bl, frame((0, y + 0.055, -0.849)))
    # the exhaust: a biscuit tin
    tip = M.patch(260, 90, 0.7, 0.3, "#c8ccd4", 0.18, metal=1.0, coat=0.3)
    u, v = tip.grid()
    for a0, a1, col in ((0.0, 0.10, "#3a56d8"), (0.10, 0.20, "#a040c0"), (0.20, 0.32, "#e09a30")):
        tip.lay(step(a0 - 0.05, a0, v) * (1 - step(a1, a1 + 0.05, v)) * 0.75, col)
    f = frame((-0.40, -0.53, -2.22), (0, 0.04, -1), (0, 1, 0))
    M.lathe(round_corners([(0.055, -0.1), (0.060, 0.02), (0.125, 0.07), (0.128, 0.34), (0.140, 0.35), (0.140, 0.375), (0.120, 0.372), (0.112, 0.20)], 0.006), 26, tip, f, crease=60)
    M.disc(0.113, 0.001, 20, bl, frame(f[1] + f[0][:, 1] * 0.22, (0, 1, 0), f[0][:, 1]), rows=1)
    # a tachometer as big as a clock, in the driver's way, with a light for the moment it hardly ever reaches
    dial = M.patch(200, 200, 0.22, 0.22, "#101216", 0.3, coat=1.0)
    u, v = dial.grid()
    rr, an = np.hypot(u - 0.5, v - 0.5), np.degrees(np.arctan2(u - 0.5, 0.5 - v))
    on = np.abs(an) < 130
    dial.lay((on & (rr > 0.36) & (rr < 0.45) & (np.abs(((an / 26) % 1) - 0.5) > 0.42)).astype(np.float32), "#f4f4f0")
    dial.lay((on & (an > 78) & (rr > 0.38) & (rr < 0.45)).astype(np.float32), "#ff2418")
    dial.lay(((np.abs((u - 0.5) * math.cos(1.75) + (v - 0.5) * math.sin(1.75)) < 0.012) & ((u - 0.5) * math.sin(1.75) - (v - 0.5) * math.cos(1.75) > -0.06) & (rr < 0.40)).astype(np.float32), "#ff5a18")
    dial.lay((rr < 0.05).astype(np.float32), "#d8d8d8")
    p = np.array([0.40, top(M, 0.40, 0.92) + 0.13, 0.90])
    ax = norm(np.array([0.05, 0.25, -1]))
    ax = norm(np.array([-0.15, 0.32, 1.0]))
    cf = frame(p, ax, (0, 1, 0))
    M.lathe(round_corners([(0.0, -0.07), (0.07, -0.07), (0.098, -0.035), (0.104, 0.03), (0.110, 0.034), (0.110, 0.05), (0.098, 0.05)], 0.006), 26, CH, cf, crease=60)
    M.disc(0.099, 0.004, 26, dial, frame(p + ax * 0.044, (0, 1, 0), ax), rows=1)
    M.tube([p - [0, 0.08, 0.02], [0.40, top(M, 0.40, 0.90) - 0.01, 0.88]], 0.018, 10, CH, up=(1, 0, 0))
    M.lathe([(0.022, 0.0), (0.022, 0.02), (0.012, 0.034), (0.0, 0.036)], 12, flutes(M, 0.05, 3), frame(p + [0.0, 0.105, 0.0]), crease=180, to="lens", color=RED, beat=0)
    M.lamp(p + [0, 0.13, 0], 0.16, RED, 0)
    # a tow strap, for the usual ending
    strap = M.patch(160, 40, 0.4, 0.06, "#e81c24", 0.8)
    u, v = strap.grid()
    strap.lay((np.abs(np.abs(v - 0.5) - 0.38) < 0.05).astype(np.float32), "#ffffff")
    b = np.array([0.30, -0.40, 2.44])
    M.ribbon(smooth([b + [0, 0.0, 0], b + [0, 0.02, 0.07], b + [0, -0.10, 0.11], b + [0, -0.24, 0.06], b + [0, -0.18, 0.02], b + [0, -0.03, 0.0]], 5), (1, 0, 0), 0.028, strap, thick=0.007)
    M.bolt(b + [0, 0, 0.012], (0, 0, 1), 0.018, CH)
    # tubes along the sills and under both bumpers: trim that shines, and nothing on the road
    tube_ = M.patch(60, 16, 0.6, 0.06, "#ffffff", 0.2, coat=1.0)
    tube_.c *= 0.9
    for s in (1, -1):
        M.tube([(s * 0.985, -0.665, 0.90), (s * 0.985, -0.665, -0.90)], 0.013, 8, tube_, up=(0, 1, 0), to="lens", color="#ff28b8", beat=2)
        for z in (0.88, 0.3, -0.3, -0.88):
            M.rbox((0.03, 0.036, 0.022), 0.005, bl, frame((s * 0.975, -0.665, z)))
            M.lamp((s * 0.99, -0.665, z * 0.8), 0.2, "#ff28b8", 2)
    M.finish()


def plank(M, w, h, card, lines, seed):
    """A home-made sign: ply or cardboard, its lines (text, size in px at 520 a metre, ink, font)."""
    W_, H_ = round(w * 520), round(h * 520)
    p = M.patch(W_, H_, w, h, "#b98a54" if card else "#d8b27c", 0.85)
    u, v = p.grid()
    if card:
        fl = np.abs(np.sin(u * w * 160 * math.pi))
        p.c *= (0.93 + 0.07 * fl)[..., None]
        p.lay((np.abs(v - 0.52 - 0.01 * np.sin(u * 9)) < 0.006).astype(np.float32) * 0.6, "#7a5630")
    else:
        g = np.asarray(Image.fromarray(np.random.default_rng(seed).random((26, 5)).astype(np.float32)).resize((W_, H_), Image.Resampling.BICUBIC))
        p.c = np.clip(p.c * (0.72 + 0.45 * g[..., None]), 0, 1)
        for x, y in ((0.24, 0.3), (0.8, 0.72)):
            d = np.hypot((u - x) * w, (v - y) * h)
            p.lay(np.exp(-((d / 0.012) ** 2)), "#6a3c18")
    p.wear(0.08, seed, 30)
    y = 0.0
    tot = sum(q[1] for q in lines) * 1.42
    y = (H_ - tot) / 2
    for i, (s, size, ink, font) in enumerate(lines):
        words_on(p, 0, 0, s, size, at=(0.5 + 0.012 * math.sin(i * 5), (y + size * 0.71) / H_), ink=ink, font=font, wide=W_ * 0.9, turn=1.4 * math.sin(i * 7 + seed))
        y += size * 1.42
    return p


def crank():
    M = Model("pip4", 1024)
    MK, BR, TH = "PermanentMarker-Regular.ttf", "CaveatBrush-Regular.ttf", "CoveredByYourGrace.ttf"
    wire, ply, brown = plain(M, "#8a8f94", 0.4, 0.9, seed=321), plain(M, "#a87c48", 0.85, wear=0.2, seed=322), plain(M, "#9a7040", 0.9, wear=0.15, seed=323)
    A = plank(M, 0.50, 0.40, False, [("KRONODYNE", 38, "#1c3f9c", BR), ("BEYOND WHOSE TIME??", 26, "#c81e1c", BR), ("MINE IS MISSING.", 25, "#18181a", MK), ("TUES 3:00-3:20", 28, "#18181a", MK), ("REWARD: A SANDWICH", 24, "#1c3f9c", TH)], 5)
    B = plank(M, 0.48, 0.36, True, [("THE PADS ARE", 32, "#18181a", MK), ("NOT PAINTED ON.", 30, "#18181a", MK), ("THEY ARE", 28, "#c81e1c", BR), ("LOOKING UP", 40, "#c81e1c", BR)], 6)
    F_ = plank(M, 0.48, 0.36, True, [("SLOW DOWN", 36, "#18181a", MK), ("AND BE", 28, "#18181a", MK), ("SUSPICIOUS", 40, "#c81e1c", BR)], 7)
    G_ = plank(M, 0.50, 0.40, False, [("HONK", 60, "#c81e1c", BR), ("ONLY IF YOU", 32, "#18181a", MK), ("MEAN IT", 44, "#1c3f9c", BR)], 8)
    for s, back, front, w, h, stuff, tilt in ((1, A, G_, 0.50, 0.40, ply, 0.05), (-1, B, F_, 0.48, 0.36, brown, -0.07)):
        x, z = s * 0.45, -1.36
        y = top(M, x, z)
        up = np.array([tilt, 1, 0.10])
        fr = frame((x, y + 0.05 + h / 2, z), up, (0.10 * s, 0, 1))
        M.rbox((w, h, 0.016), 0.003, stuff, fr, faces={"-z": back, "+z": front})
        R, o = fr
        for q in (1, -1):  # a stake each side, wired to a hole in the roof
            M.rbox((0.026, h + 0.06, 0.02), 0.004, ply, (R, o + R @ np.array([q * w * 0.36, -0.03, 0.019])))
            b = o + R @ np.array([q * w * 0.36, h * 0.25, 0.03])
            e = np.array([x + q * w * 0.30, top(M, x + q * w * 0.30, z + 0.20) - 0.004, z + 0.20])
            M.tube(smooth([b, (b + e) / 2 + [0, -0.015, 0], e], 4), 0.0042, 5, wire, up=(1, 0, 0))
            for k in (0.25, 0.25 - 0.05):
                M.tube([o + R @ np.array([q * w * 0.36 + 0.022 * math.cos(t), h * k + 0.004 * t, 0.012 + 0.024 * math.sin(t)]) for t in np.linspace(0, TAU, 9)], 0.0038, 5, wire, up=(0, 1, 0.1), caps=False)
    # on the front bumper
    C_ = plank(M, 0.62, 0.15, True, [("I SAW WHAT YOU DID (NICE)", 32, "#18181a", MK)], 9)
    zf = max(cast(M, (x, -0.47, 5), (0, 0, -1))[2] for x in (-0.25, 0, 0.25)) + 0.014
    M.rbox((0.62, 0.15, 0.014), 0.003, brown, frame((0.02, -0.49, zf), (0.03, 1, 0)), faces={"+z": C_})
    # the lookout
    x, z = -0.46, -0.28
    scan(M, "pigeon", 0.33, 3600, 330, frame((x, top(M, x, z) - 0.004, z), (0, 1, 0), (0.35, 0, -1)), rough=0.7, coat=0.1)
    # the aerial: a coat hanger
    x, z = 0.74, 0.62
    b = np.array([x, top(M, x, z) - 0.01, z])
    o = b + [0, 0.30, 0]
    M.tube(smooth([b, b + [0.01, 0.15, 0], o], 4), 0.0045, 6, wire, up=(1, 0, 0))
    M.tube([o + [0, y_, z_] for y_, z_ in ((0, 0), (0.0, 0.19), (0.012, 0.205), (0.10, 0.02), (0.105, 0.0), (0.10, -0.02), (0.012, -0.205), (0.0, -0.19), (0, 0))], 0.0045, 6, wire, up=(1, 0, 0))
    M.tube([o + [0, 0.105, 0], o + [0, 0.135, 0]] + [o + [0, 0.165 + 0.03 * math.sin(q), 0.03 * math.cos(q)] for q in np.linspace(-1.5, 2.6, 8)], 0.0045, 6, wire, up=(1, 0, 0))
    foil = plain(M, "#d8dce2", 0.25, 0.85, 0.3, wear=0.35, seed=325)
    r = np.random.default_rng(4)
    M.ellipsoid((0.034, 0.030, 0.034), 9, 6, foil, frame(o + [0, 0.0, 0.0]), shape=lambda P: P * (1 + 0.16 * np.sin(P[..., :1] * 190 + P[..., 1:2] * 160 + P[..., 2:] * 140)))
    M.finish()


def barn():
    M = Model("brawler4", 512)
    x, z = 0.44, -1.98
    scan(M, "hen", 0.38, 6500, 480, frame((x, top(M, x, z) - 0.006, z), (0, 1, 0), (0.25, 0, -1)), rough=0.9)
    M.finish()


def beach():
    M = Model("stomper4", 1024)
    CH, rub = chrome(M), plain(M, "#1c1e22", 0.85, seed=331)
    red, white = plain(M, "#ee3a20", 0.3, coat=1.0, seed=332), plain(M, "#f8f6f0", 0.3, coat=1.0, seed=333)
    # the rescue board, across the deck on two padded bunks
    b = M.patch(860, 250, 2.05, 0.56, "#fbf6e8", 0.2, coat=1.0)
    u, v = b.grid()
    b.lay((np.abs(v - 0.5) < 0.012).astype(np.float32), "#8a5a2c")
    for c, w_, col in ((0.5, 0.0, ""), (0.20, 0.05, "#ee4a2a"), (0.80, 0.05, "#1460ac")):
        if col:
            b.lay((np.abs(v - c) < w_).astype(np.float32), col)
    b.lay(((u < 0.16) | (u > 0.90)).astype(np.float32), "#ffcc10")
    b.lay(text(860, 250, "BEACH PATROL", 58, at=(0.53, 0.5), wide=470), "#ee4a2a")
    ang = math.radians(8)
    ax = np.array([math.cos(ang), 0, math.sin(ang)])
    side = np.array([-math.sin(ang), 0, math.cos(ang)])
    o = np.array([0.0, 0.52, -1.42])
    t = np.linspace(-1, 1, 25)
    half = 0.27 * np.clip(1 - np.abs(t) ** 2.6, 0, 1) ** 0.55 * (1 - 0.10 * t) + 0.002
    lift = 0.10 * np.clip(t, 0, 1) ** 3
    q = np.linspace(0, TAU, 21)
    P = o + (t * 1.02)[:, None, None] * ax + (half[:, None] * np.sign(np.cos(q)) * np.abs(np.cos(q)) ** 0.8)[..., None] * side + (lift[:, None] + 0.030 * np.sin(q) * np.clip(half[:, None] / 0.12, 0, 1))[..., None] * np.array([0, 1.0, 0])
    uv = np.stack([np.repeat(((t + 1) / 2)[:, None], 21, 1), 0.5 - 0.5 * np.cos(q) * (half[:, None] / 0.28)], -1)
    M.grid(P, b, wrap=True, core=P.mean(1, keepdims=True), uv=uv)
    for s in (0.5, -0.5):
        p = o + ax * s * 1.05
        M.rbox((0.12, 0.14, 0.50), 0.03, rub, frame((p[0], 0.435, p[2]), (0, 1, 0), side), n=2)
        band_ = M.patch(200, 30, 0.6, 0.05, "#1460ac", 0.8)
        arc = [p + side * a_ + [0, y_, 0] for a_, y_ in ((0.31, -0.13), (0.285, 0.0), (0.23, 0.036), (0.0, 0.042), (-0.23, 0.036), (-0.285, 0.0), (-0.31, -0.13))]
        M.ribbon(smooth(arc, 4), ax, 0.024, band_, thick=0.006)
    for k, x in ((0.0, -0.86), (0.10, -0.74), (-0.10, -0.74)):  # its fins, up in the air
        f = o + ax * x + side * k + [0, 0.02, 0]
        tt = np.linspace(0, 1, 6)
        A_ = np.stack([f + ax * (0.075 - 0.02 * h) + [0, 0.13 * h, 0] - ax * 0.10 * h**1.5 for h in tt])
        B_ = np.stack([f - ax * 0.075 * (1 - h) - ax * 0.12 * h**1.2 + [0, 0.13 * h, 0] for h in tt])
        for sg in (1, -1):
            M.grid(np.stack([A_ + side * 0.004 * sg, B_ + side * 0.004 * sg], 1), red, N=np.tile(side * sg, (6, 2, 1)))
    # a life ring hung on the back of the cab, a rescue can on the deck
    ring = M.patch(240, 60, 1.2, 0.3, "#ee3a20", 0.35, coat=0.9)
    u, v = ring.grid()
    ring.lay((np.abs(((u * 4) % 1) - 0.5) < 0.14).astype(np.float32), "#f8f6f0")
    c = np.array([0.0, 0.60, -0.93])
    R_ = frame(c, (0, 1, 0.18), (0, 0, -1))
    a_ = np.linspace(0, TAU, 33)
    M.tube(c + (np.stack([0.185 * np.cos(a_), 0.185 * np.sin(a_), 0 * a_], -1)) @ R_[0].T, 0.052, 14, ring, up=(0, 0, 1), caps=False, uv=np.stack(np.meshgrid(np.linspace(0, 1, 15), np.linspace(0, 1, 33)), -1)[..., ::-1])
    rope = plain(M, "#e8dcb8", 0.9, seed=335)
    for i in range(4):
        q_ = np.linspace(i, i + 1, 7) / 4 * TAU + math.pi / 4
        rr = 0.243 + 0.022 * np.sin((q_ - q_[0]) / (q_[-1] - q_[0]) * math.pi)
        M.tube(c + np.stack([rr * np.cos(q_), rr * np.sin(q_), 0 * q_], -1) @ R_[0].T, 0.007, 6, rope, up=(0, 0, 1))
    d = norm(np.array([1, 0, -0.12]))
    e = np.array([-0.32, 0.455, -1.93])
    M.lathe(round_corners([(0.0, -0.30), (0.03, -0.29), (0.072, -0.22), (0.078, 0.0), (0.072, 0.22), (0.03, 0.29), (0.0, 0.30)], 0.02, 3), 18, red, frame(e, d, (0, 1, 0)), crease=180)
    for s in (1, -1):
        M.tube(smooth([e + d * 0.12 + np.array([0, 0.06, s * 0.05]), e + d * 0.09 + np.array([0, 0.105, s * 0.075]), e - d * 0.09 + np.array([0, 0.105, s * 0.075]), e - d * 0.12 + np.array([0, 0.06, s * 0.05])], 4), 0.010, 8, white, up=(0, 1, 0))
    M.finish()


def dig():
    M = Model("sandstorm4", 1024)
    z = 1.30
    y = top(M, 0, z)
    wood = plain(M, "#7a5226", 0.8, wear=0.25, seed=341)
    M.rbox((0.36, 0.035, 0.44), 0.010, wood, frame((0, y + 0.012, z), (0, 1, 0.20)))
    scan(M, "skull", 0.37, 5200, 480, frame((0, y + 0.015, z + 0.02), (0, 1, 0.14), (0, -0.14, 1)), punch=1.2, rough=0.8, coat=0.05)
    M.finish()


def wizard():
    M = Model("freighter4", 512)
    brass = plain(M, "#d8a740", 0.22, 0.95, 0.3, px=96, wear=0.15, seed=351)
    b = np.array([0, top(M, 0, -1.95), -1.95])
    M.lathe(round_corners([(0.20, -0.006), (0.20, 0.02), (0.15, 0.04), (0.12, 0.09), (0.145, 0.115), (0.13, 0.13), (0.0, 0.132)], 0.008), 26, brass, frame(b), crease=180)
    ball = M.patch(260, 130, 1.2, 0.6, "#ffffff", 0.05, coat=1.0)
    n1, n2 = noise(130, 260, 46, 352), noise(130, 260, 20, 353)
    u, v = ball.grid()
    sw = np.clip(0.18 + 0.95 * np.abs(np.sin((u * 2 + v * 1.5 + n1 * 1.4) * TAU)) ** 5 + 0.35 * n2, 0, 1)
    edge = np.clip(np.minimum(u, 1 - u) / 0.06, 0, 1)
    sw = sw * edge + sw[:, :1] * (1 - edge)
    ball.c = np.stack([sw * 0.85, sw * 0.62 + 0.12, 0.55 + 0.45 * sw], -1)
    c = b + [0, 0.29, 0]
    M.ellipsoid((0.17, 0.17, 0.17), 26, 16, ball, frame(c, (0.2, 1, 0.1)), to="lens", color="#a860ff", beat=2)
    M.lamp(c, 0.62, "#a050ff", 2)
    M.pool(b + [0, 0.008, 0], (0.6, 0, 0), (0, 0, 0.42), "#a050ff", 2)
    for i in range(4):  # a dragon's claw holds it
        t = i / 4 * TAU + math.pi / 4
        e = np.array([math.cos(t), 0, math.sin(t)])
        p = smooth([b + e * 0.10 + [0, 0.10, 0], b + e * 0.175 + [0, 0.17, 0], b + e * 0.19 + [0, 0.28, 0], b + e * 0.145 + [0, 0.40, 0]], 5)
        M.tube(p, np.interp(np.linspace(0, 1, 16), [0, 0.5, 0.75, 1], [0.022, 0.017, 0.014, 0.003]), 9, brass, up=np.cross(e, [0, 1, 0]))
        for k in (5, 9):
            M.ellipsoid((0.021, 0.015, 0.021), 9, 6, brass, frame(p[k], norm(p[k + 1] - p[k - 1])))
    M.finish()


def goose():
    M = Model("inferno4", 512)
    # a propeller on the nose; it pulls about as well as you would think
    blade = M.patch(260, 60, 0.36, 0.09, "#24262a", 0.35, metal=0.3, coat=0.6)
    u, v = blade.grid()
    blade.lay(step(0.80, 0.81, u), "#f0b81c", metal=0.0)
    blade.lay(step(0.60, 0.70, noise(60, 260, 12, 361)) * step(0.7, 0.95, 1 - np.abs(v - 0.5) * 0 - np.minimum(v, 1 - v) * 4) * 0.7, "#a8acb0", metal=0.9)
    spin = plain(M, "#d8281c", 0.22, coat=1.0, wear=0.05, seed=362)
    CH = chrome(M)
    c = np.array([0, -0.33, 2.30])
    M.lathe([(0.055, -0.13), (0.055, 0.0)], 16, CH, frame(c, (0, 0, 1), (0, 1, 0)))
    M.turning(c, (0, 0, 1), 0.7)
    M.lathe(round_corners([(0.0, -0.03), (0.088, -0.03), (0.092, 0.03), (0.075, 0.10), (0.04, 0.155), (0.0, 0.172)], 0.02, 3), 22, spin, frame(c, (0, 0, 1), (0, 1, 0)), crease=60)
    s = np.linspace(0.05, 0.37, 12)
    for i in range(3):
        a = i / 3 * TAU + math.pi / 2
        out, tan = np.array([math.cos(a), math.sin(a), 0]), np.array([-math.sin(a), math.cos(a), 0])
        k = (s - s[0]) / (s[-1] - s[0])
        w_ = 0.026 + 0.026 * np.sin(np.clip(k * 1.15, 0, 1) * math.pi) ** 0.8 * (1 - 0.25 * k)
        w_[-1] *= 0.35
        tw = 0.95 - 0.62 * k
        ch = np.cos(tw)[:, None] * tan + np.sin(tw)[:, None] * np.array([0, 0, 1.0])
        q = np.linspace(0, TAU, 13)
        nrm_ = np.cross(np.tile(out, (12, 1)), ch)
        P = c + s[:, None, None] * out + (w_[:, None] * np.cos(q))[..., None] * ch[:, None] + (0.008 * (1 - 0.5 * k)[:, None] * np.sin(q))[..., None] * nrm_[:, None]
        uv = np.stack([np.repeat(k[:, None], 13, 1), np.tile(0.5 + 0.5 * np.cos(q), (12, 1))], -1)
        M.grid(P, blade, wrap=True, core=(c + s[:, None] * out)[:, None], uv=uv)
    M.turning(None)
    M.finish()


def wedding():
    M = Model("monarch4", 512)
    sat = M.patch(180, 50, 0.6, 0.12, "#f6a8bc", 0.32, coat=0.45)
    u, v = sat.grid()
    sat.c *= (0.90 + 0.10 * np.abs(np.sin(v * 3 * math.pi)))[..., None]
    sat.lay((np.abs(np.abs(v - 0.5) - 0.44) < 0.03).astype(np.float32), "#ffffff")
    # the bow on the bonnet's lip
    z = 2.34
    k = np.array([0, top(M, 0, z) + 0.045, z])
    for s in (1, -1):
        for L, h, dz in ((0.34, 0.085, 0.0), (0.24, 0.13, -0.05)):
            M.ribbon(smooth([k, k + [s * L * 0.45, h, dz + 0.03], k + [s * L, h * 0.75, dz + 0.02], k + [s * L * 1.04, 0.02, dz], k + [s * L * 0.55, -0.005, dz - 0.01], k], 6), (0, 0.25, 1), 0.058, sat, thick=0.006, crown=0.012)
        t = [k, k + [s * 0.10, 0.0, 0.05], k + [s * 0.24, 0.0, 0.10], k + [s * 0.36, 0.0, 0.10]]
        for q in t[1:]:
            q[1] = top(M, float(q[0]), float(min(q[2], 2.46))) + 0.014
        M.ribbon(smooth(t, 5), (0.35 * s, 0, 1), 0.05, sat, thick=0.006)
    M.ellipsoid((0.045, 0.036, 0.055), 14, 8, sat, frame(k + [0, 0.012, 0]))
    # tin cans on strings from the bumper
    tin = M.patch(150, 60, 0.3, 0.12, "#c8ccd0", 0.28, metal=0.9, coat=0.2)
    u, v = tin.grid()
    tin.z = 0.0016 * np.abs(np.sin(v * 9 * math.pi)) * (np.abs(v - 0.5) < 0.36)
    tin.wear(0.15, 371, 14)
    lab = [plain(M, c, 0.6, wear=0.15, seed=372 + i) for i, c in enumerate(("#d8342a", "#2c7a4a", "#e8b030"))]
    inside, cord = black(M), plain(M, "#e8dcc0", 0.9, seed=376)
    for i, (x, L, a) in enumerate(((-0.62, 0.17, 0.5), (-0.38, 0.26, -0.3), (-0.12, 0.19, 0.2), (0.14, 0.28, -0.5), (0.40, 0.18, 0.35), (0.63, 0.25, -0.2))):
        o = np.array([x, -0.60, -2.67])
        e = o + [0.05 * a, -L, -0.05 - 0.03 * (i % 2)]
        M.tube(smooth([o, o + [0, -0.03, -0.03], e], 4), 0.0045, 5, cord, up=(1, 0, 0))
        ax = norm(np.array([a, -1.0, -0.35 + 0.3 * (i % 3)]))
        fr = frame(e, ax, (0, 0, 1))
        r_, H = 0.040 + 0.006 * (i % 2), 0.105
        M.lathe(round_corners([(0.0, 0.004), (r_ - 0.005, 0.004), (r_, 0.0), (r_, H), (r_ - 0.004, H + 0.002), (r_ - 0.007, H - 0.004)], 0.002), 18, tin, fr, crease=50)
        M.lathe([(r_ + 0.0012, 0.018), (r_ + 0.0012, H - 0.018)], 18, lab[i % 3], fr)
        M.lathe([(r_ - 0.007, H - 0.004), (r_ - 0.007, 0.012), (0.0, 0.010)], 14, inside, fr, crease=50)
    M.finish()


def boxes():
    M = Model("apex4", 512)
    # a paper pinwheel on a straw, where the engine's air ought to come from
    straw = M.patch(40, 160, 0.06, 0.4, "#ffffff", 0.5, coat=0.5)
    u, v = straw.grid()
    straw.lay((((u + v * 5) % 1) < 0.5).astype(np.float32), "#e0301e")
    z = -1.38
    b = np.array([0, top(M, 0, z) - 0.01, z])
    c = b + [0, 0.33, 0]
    M.tube([b, c + [0, 0.02, 0]], 0.0095, 9, straw, up=(1, 0, 0), caps=False, uv=np.stack(np.meshgrid(np.linspace(0, 1, 10), [1, 0]), -1))
    tape = plain(M, "#c89a5c", 0.35, coat=0.8, seed=381)
    M.rbox((0.10, 0.012, 0.09), 0.004, tape, frame(b + [0, 0.012, 0]))
    cols = [plain(M, q, 0.6, coat=0.2, wear=0.05, seed=382 + i) for i, q in enumerate(("#e0301e", "#ffd21c", "#1c78d8", "#2fae4a"))]
    pin = chrome(M)
    f = c + np.array([0, 0, -0.045])
    M.tube([c + [0, 0, 0.012], f + [0, 0, -0.03]], 0.005, 6, pin, up=(1, 0, 0))
    M.turning(f, (0, 0, 1), 0.9)
    R = 0.155
    for i in range(4):
        a = i / 4 * TAU
        rot = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
        s, t = np.meshgrid(np.linspace(0, 1, 7), np.linspace(0, 1, 7))
        # one quarter of a square of paper, its far corner bent to the middle
        A_, B_ = np.array([R, 0, 0]), np.array([R * 0.98, R * 0.98, 0])
        P = (s[..., None] * (A_ + (B_ - A_) * t[..., None]))
        curl = (s * t) ** 1.6
        P = P * (1 - 0.86 * curl)[..., None]
        P[..., 2] = -0.055 * np.sin(np.clip(s * t, 0, 1) * math.pi) - 0.012 * curl
        P = P @ rot.T
        N = np.cross(np.gradient(P, axis=1), np.gradient(P, axis=0))
        N = norm(np.where(np.linalg.norm(N, axis=-1, keepdims=True) < 1e-9, [0, 0, -1.0], N))
        for sg, col in ((1, cols[i]), (-1, cols[(i + 1) % 4])):
            M.grid(P + f + N * 0.0012 * sg, col, N=N * sg)
    M.ellipsoid((0.016, 0.016, 0.012), 10, 6, pin, frame(f + [0, 0, -0.022]))
    M.turning(None)
    M.finish()


def getaway():
    M = Model("vortex4", 512)
    # two sacks of HOLDFAST's money on the haunches, roped down in a hurry
    cloth = M.patch(300, 200, 1.1, 0.5, "#cbb488", 0.9)
    u, v = cloth.grid()
    wv = np.abs(np.sin(u * 95 * math.pi)) * np.abs(np.sin(v * 60 * math.pi))
    n = noise(200, 300, 30, 401)
    cloth.c = np.clip(cloth.c * (0.74 + 0.16 * wv + 0.28 * n)[..., None], 0, 1)
    cloth.z = 0.0012 * wv + 0.006 * n
    for x in (0.25, 0.75):
        cloth.lay(text(300, 200, "HOLDFAST", 24, at=(x, 0.44), wide=108) * (0.5 + 0.5 * step(0.3, 0.5, n)), "#12402a")
        cloth.lay(text(300, 200, "NOT FOR SPENDING", 12, at=(x, 0.60), wide=104) * 0.85, "#12402a")
    cloth.lay(step(0.70, 0.76, noise(200, 300, 24, 402)), "#d81848")
    rope = plain(M, "#b89a60", 0.9, wear=0.2, seed=403)
    note = M.patch(120, 60, 0.15, 0.075, "#c4e4b8", 0.7)
    u, v = note.grid()
    e = np.minimum(np.minimum(u, 1 - u) * 2, np.minimum(v, 1 - v))
    note.lay(((e > 0.08) & (e < 0.13)).astype(np.float32), "#2f7a4a")
    rr, an = np.hypot((u - 0.5) * 2, v - 0.5), np.arctan2(v - 0.5, (u - 0.5) * 2)
    note.lay((rr < 0.26 + 0.035 * np.sign(np.sin(an * 9))).astype(np.float32), "#2f7a4a"), note.lay((rr < 0.11).astype(np.float32), "#c4e4b8")
    for s, z, turn, k in ((1, -1.40, 0.5, 1.0), (-1, -1.44, -0.4, 0.92)):
        x = s * 0.50
        y = top(M, x, z)
        up = norm(np.array([-s * 0.20, 1, 0.16]))
        fr = frame((x, y - 0.012, z), up, (math.sin(turn), 0, -math.cos(turn)))

        def slump(P, k=k):
            Q = P.copy()
            a = np.arctan2(P[..., 0], P[..., 2])
            h = P[..., 1]
            Q[..., 1] = np.where(h < 0, h * 0.72, h)
            fold = 1 + 0.045 * np.sin(a * 7 + 1.2) * np.clip(h / 0.15 + 0.2, 0, 1) + 0.03 * np.sin(a * 3 + 2)
            Q[..., 0] *= fold * 1.12
            Q[..., 2] *= fold
            return Q * k + [0, 0.115 * k, 0]

        M.ellipsoid((0.165, 0.165, 0.150), 26, 16, cloth, fr, shape=slump)
        R, o = fr
        neck = o + R[:, 1] * 0.262 * k
        M.lathe([(0.075, -0.03), (0.036, 0.012), (0.034, 0.03), (0.062, 0.085), (0.080, 0.105), (0.070, 0.108), (0.030, 0.05), (0.0, 0.045)], 18, cloth, frame(neck, up, R[:, 2]), crease=180)
        q = np.linspace(0, TAU, 17)
        for h in (0.012, 0.026):
            M.tube(neck + np.stack([0.040 * np.cos(q), 0 * q + h, 0.040 * np.sin(q)], -1) @ R.T, 0.0085, 6, rope, up=up, caps=False)
        for a_, b_ in ((0.03, 0.02), (-0.03, 0.05)):  # what sticks out of the top
            p = neck + R @ np.array([a_, 0.09, b_ - 0.03])
            M.ribbon(smooth([p, p + R @ np.array([a_ * 0.4, 0.05, 0.01]), p + R @ np.array([a_ * 1.6, 0.10, 0.045])], 4), R[:, 0] + 0.4 * R[:, 2], 0.036, note, thick=0.002)
        arc = [o + R @ np.array(p_) for p_ in ((0.215, -0.01, 0.0), (0.196, 0.10, 0.012), (0.125, 0.232 * k, 0.014), (0.0, 0.262 * k - 0.035, 0.075), (-0.125, 0.232 * k, 0.014), (-0.196, 0.10, 0.012), (-0.215, -0.01, 0.0))]
        M.tube(smooth(arc, 5), 0.0095, 7, rope, up=(0, 0, 1))
    # loose change
    r = np.random.default_rng(49)
    for x, z in ((0.30, 1.35), (-0.42, 1.62), (0.52, 0.95), (-0.18, 0.92), (0.22, -0.92), (-0.30, -0.86), (0.60, -2.02), (-0.35, -2.06), (0.1, -1.98)):
        t = r.uniform(0, TAU)
        d, sd = np.array([math.cos(t), 0, math.sin(t)]), np.array([-math.sin(t), 0, math.cos(t)])
        pts = []
        for i, q in enumerate(np.linspace(-1, 1, 6)):
            p = np.array([x, 0, z]) + d * q * 0.075
            p[1] = max(top(M, p[0], p[2]), top(M, x, z) - 0.02) + 0.006 + 0.030 * max(0, q) ** 2 * r.uniform(0.5, 1.4)
            pts.append(p)
        M.ribbon(np.array(pts), sd, 0.037, note, thick=0.002)
    M.finish()


SKINS = dict(bomb=bomb, vortex=zapra, vortex2=drifter, interceptor0=cruiser, hauler0=pickup, interceptor=police, interceptor2=excop, freighter=ambulance, freighter2=icecream, hauler=recovery, hauler2=canadiana,
             cabbie2=learner, stomper2=school, inferno2=engine, vortex3=trainer, brawler3=wrestler, pip3=toaster, interceptor3=hedge, stomper3=sofa, glider3=carpet,
             sandstorm3=longship, freighter3=armoured, inferno3=band, monarch3=vampire, apex3=banana, cabbie3=disco,
             vortex4=getaway, interceptor4=idol, cabbie4=bandit, pip4=crank, brawler4=barn, stomper4=beach, sandstorm4=dig, freighter4=wizard, inferno4=goose,
             monarch4=wedding, apex4=boxes)

if __name__ == "__main__":
    for name in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) or SKINS:
        for FAR in (False, True):
            rng = np.random.default_rng(49)
            SKINS[name]()
