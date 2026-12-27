"""The special skins' solid extras (docs/cars.md "Special liveries"): the ice-cream cone and its bulbs, the giant pencil,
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


def frame(at=(0, 0, 0), y=(0, 1, 0), z=(0, 0, 1)):
    """A frame standing at `at` with its own up along y, facing z: (3x3 with x, y, z as columns, origin)."""
    y = norm(np.array(y, float))
    z = np.array(z, float)
    z = norm(z - y * z.dot(y))
    return np.stack([np.cross(y, z), y, z], 1), np.array(at, float)


class Model:
    def __init__(self, skin, size):
        self.skin, self.atlas = skin, Atlas(size)
        self.parts = {"solid": [], "lens": []}
        self.lamps, self.pools, self.memo = [], [], {}

    def patch(self, *a, **k):
        return self.atlas.add(Patch(*a, **k))

    def mesh(self, P, N, UV, F, patch, fr=None, to="solid", color=None, beat=0.0):
        """Points, normals, patch uvs and triangles into the model (in a frame)."""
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

    def bolt(self, at, up, r, patch):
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
        car = self.skin.rstrip("02")
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "public", "models", "cars", f"{car}.glb"))
        vs, ts = [], []
        for o in bpy.data.objects:
            if o.type == "MESH":
                o.data.calc_loop_triangles()
                b = len(vs)
                vs += [tuple(o.matrix_world @ v.co) for v in o.data.vertices]
                ts += [[b + i for i in t.vertices] for t in o.data.loop_triangles]
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.atlas.pack()
        solid, lens = self.merged("solid"), self.merged("lens")
        flip = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)  # game to Blender
        for m in (solid, lens):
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
        P, N = flip(solid[0]), flip(solid[1])
        ao = np.empty(len(P), np.float32)
        for j in range(len(P)):
            n = N[j]
            t = norm(np.cross(n, [0.0, 0, 1] if abs(n[2]) < 0.9 else [1.0, 0, 0]))
            d = fan[:, :1] * t + fan[:, 1:2] * np.cross(n, t) + fan[:, 2:] * n
            o = Vector(P[j] + n * 0.004)
            hit = 0.0
            for q in d:
                h = tree.ray_cast(o, Vector(q), 0.6)
                if h[0]:
                    hit += 1 - 0.5 * (h[3] / 0.6)
            ao[j] = 1 - hit / k
        solid[4] = np.repeat(np.clip(0.18 + 0.95 * ao, 0, 1)[:, None], 3, 1)
        tris = 0
        for name, m in (("solid", solid), ("lens", lens)):
            if not m:
                continue
            p, nn, uv, f, c, beat = m
            tris += len(f)
            me = bpy.data.meshes.new(name)
            me.from_pydata([tuple(v) for v in flip(p)], [], [tuple(int(i) for i in t) for t in f])
            loops = np.empty(len(me.loops), np.int64)
            me.loops.foreach_get("vertex_index", loops)
            me.uv_layers.new(name="UVMap").data.foreach_set("uv", np.stack([uv[loops, 0], 1 - uv[loops, 1]], 1).ravel())
            if name == "lens":
                b = beat[loops] / 8
                me.uv_layers.new(name="Beat").data.foreach_set("uv", np.stack([b, 1 - b * 0], 1).ravel())
            col = me.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
            col.data.foreach_set("color", np.concatenate([c, np.ones((len(c), 1))], 1).astype(np.float32).ravel())
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
            me.normals_split_custom_set_from_vertices([tuple(v) for v in flip(nn)])
            o = bpy.data.objects.new(name, me)
            bpy.context.scene.collection.objects.link(o)
            if name == "solid":
                o["rig"] = json.dumps(dict(lamps=self.lamps, pools=self.pools))
        os.makedirs(OUT, exist_ok=True)
        f = os.path.join(OUT, f"{self.skin}.glb")
        bpy.ops.export_scene.gltf(filepath=f, export_format="GLB", export_materials="NONE", export_extras=True,
                                  export_vertex_color="ACTIVE", export_active_vertex_color_when_no_material=True,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                                  export_draco_position_quantization=14, export_draco_texcoord_quantization=12,
                                  export_draco_normal_quantization=10, export_draco_color_quantization=10)
        px = self.atlas.write(self.skin)
        used = sum(s[1] for s in self.atlas.shelves) / self.atlas.s
        print(f"== {self.skin}: {tris} triangles, {len(self.lamps)} lamps, glb {os.path.getsize(f) // 1024} kB, "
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


SKINS = dict(interceptor0=cruiser, hauler0=pickup, interceptor=police, interceptor2=excop, freighter=ambulance, freighter2=icecream, hauler=recovery, hauler2=canadiana,
             cabbie2=learner, stomper2=school, inferno2=engine)

if __name__ == "__main__":
    for name in (sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []) or SKINS:
        SKINS[name]()
