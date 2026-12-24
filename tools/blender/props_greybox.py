"""Greyboxes of the props shared by every arena (docs/handoff/polish-props.md), at the size of their collision
(src/sim/arenas/props.ts), rendered for the Nano Banana concepts (tools/props.ts).

blender -b --python tools/blender/props_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def prism(k, part, zone, prof, z0, z1):
    """A closed (x, y) profile extruded from z0 to z1."""
    bm = bmesh.new()
    a = [bm.verts.new(gb.B(x, y, z0)) for x, y in prof]
    b = [bm.verts.new(gb.B(x, y, z1)) for x, y in prof]
    n = len(prof)
    bm.faces.new(a)
    bm.faces.new(b[::-1])
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(part)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(part, me)
    bpy.context.scene.collection.objects.link(o)
    return k._add(o, part, zone)


def _wreck(k, cabin, cabin_h, body_h=0.6):
    """A burnt-out car shell on its rims: 4.4 x 1.9 m, the body from 0.14 m up."""
    L, W, clear = 4.4, 1.9, 0.14
    k.box("body", "metal", (0, clear + body_h / 2, 0), (W, body_h, L), bevel=0.12)
    z0, z1 = cabin
    y = clear + body_h
    # the cabin as a frame: pillars and a roof, the glass gone
    k.box("body", "metal", (0, y + cabin_h - 0.04, (z0 + z1) / 2), (W * 0.84, 0.08, (z1 - z0) * 0.8), bevel=0.03)
    for sx in (-1, 1):
        for z, lean in ((z0, 0.22), ((z0 + z1) / 2, 0), (z1, -0.3)):
            k.box("body", "metal", (sx * W * 0.41, y + cabin_h / 2, z + lean * 0.5), (0.08, cabin_h, 0.1), bevel=0.0,
                  rot=(lean * 0.9, 0, 0))
        for sz in (-1, 1):
            k.cyl("wheel", "dark", (sx * (W / 2 - 0.12), 0.27, sz * L * 0.31), 0.27, 0.22, axis="x", verts=16)
    k.box("body", "dark", (0, y + cabin_h * 0.4, (z0 + z1) / 2), (W * 0.78, cabin_h * 0.7, (z1 - z0) * 0.86), bevel=0.0)
    k.box("body", "dark", (0, clear + body_h * 0.6, L / 2), (W * 0.6, 0.2, 0.06), bevel=0.0)


def wreck(k):
    """A burnt-out saloon: 4.4 x 1.9 x 1.3 m."""
    _wreck(k, (-1.35, 0.75), 0.56)


def wreck2(k):
    """A burnt-out estate / hatchback, the bonnet up: 4.4 x 1.9 x 1.4 m."""
    _wreck(k, (-2.0, 0.55), 0.62, body_h=0.64)
    k.box("body", "metal", (0, 1.05, 1.15), (1.5, 0.05, 1.1), bevel=0.0, rot=(-0.55, 0, 0))


def tyres(k):
    """A stack of four big tyres: 2.2 m across, 1.28 m tall."""
    for i, (dx, dz) in enumerate(((0, 0), (0.03, -0.02), (-0.03, 0.02), (0.02, 0.03))):
        k.torus("tyre", "dark", (dx, 0.16 + i * 0.32, dz), 0.9, 0.16, axis="y", seg=28)
        k.cyl("tyre", "dark", (dx, 0.16 + i * 0.32, dz), 1.04, 0.28, axis="y", verts=28)
    k.cyl("tyre", "metal", (0, 1.2, 0), 0.6, 0.18, axis="y", verts=20)


def container(k):
    """A 12 m shipping container, doors at +z: 2.45 x 2.6 x 12 m."""
    w, h, L = 2.45, 2.6, 12.0
    k.box("box", "white", (0, h / 2, 0), (w - 0.08, h - 0.1, L - 0.06), bevel=0.0)
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.box("frame", "metal", (sx * (w / 2 - 0.08), h / 2, sz * (L / 2 - 0.08)), (0.16, h, 0.16), bevel=0.0)
        for y in (0.08, h - 0.08):
            k.box("frame", "metal", (sx * (w / 2 - 0.06), y, 0), (0.12, 0.16, L), bevel=0.0)
        # corrugation
        for i in range(38):
            z = -L / 2 + 0.4 + i * 0.3
            k.box("box", "white", (sx * (w / 2 - 0.03), h / 2, z), (0.06, h - 0.4, 0.15), bevel=0.0)
    for sz in (-1, 1):
        for y in (0.08, h - 0.08):
            k.box("frame", "metal", (0, y, sz * (L / 2 - 0.06)), (w, 0.16, 0.12), bevel=0.0)
    # doors: two leaves, four locking bars with handles
    k.box("door", "white", (0, h / 2, L / 2 - 0.02), (0.04, h - 0.34, 0.06), bevel=0.0)
    for x in (-0.85, -0.35, 0.35, 0.85):
        k.cyl("door", "chrome", (x, h / 2, L / 2 + 0.01), 0.025, h - 0.3, axis="y", verts=8)
        k.box("door", "chrome", (x + 0.1, 1.0, L / 2 + 0.02), (0.28, 0.05, 0.04), bevel=0.0)
    k.box("door", "hazard", (0.6, 1.9, L / 2 + 0.005), (0.7, 0.4, 0.03), bevel=0.0)


JERSEY = [(-0.3, 0), (0.3, 0), (0.3, 0.08), (0.18, 0.3), (0.08, 0.8), (-0.08, 0.8), (-0.18, 0.3), (-0.3, 0.08)]


def barrier(k):
    """A precast concrete road barrier (the kit's jersey profile): 0.6 x 0.8 x 3 m."""
    prism(k, "barrier", "white", JERSEY, -1.5, 1.5)
    for z in (-0.8, 0.8):
        k.box("barrier", "dark", (0, 0.05, z), (0.64, 0.1, 0.3), bevel=0.0)
    for sx in (-1, 1):
        k.box("barrier", "hazard", (sx * 0.13, 0.55, 0), (0.03, 0.12, 0.2), bevel=0.0)


def planter(k):
    """A raised planter of a corporate plaza: a 7 x 3 x 1 m trough, low planting to 1.4 m."""
    k.box("trough", "white", (0, 0.5, 0), (3.0, 1.0, 7.0), bevel=0.2)
    k.box("soil", "dark", (0, 1.0, 0), (2.5, 0.06, 6.5), bevel=0.0)
    for i in range(6):
        z = -2.75 + i * 1.1
        for sx, r in ((-0.6, 0.44), (0.6, 0.4)):
            k.ball("plant", "metal", (sx + (0.1 if i % 2 else -0.1), 1.05, z), r, s=(1, 0.8, 1), seg=12)


def fountain(k):
    """A round stone plaza fountain: basin 10.8 m across with a 0.9 m rim, two bowls on a stem to 3.8 m."""
    r = 5.0
    k.cyl("basin", "white", (0, 0.15, 0), r + 0.4, 0.3, axis="y", verts=40)
    k.torus("basin", "white", (0, 0.45, 0), r - 0.1, 0.5, axis="y", seg=40)
    k.cyl("water", "glow", (0, 0.5, 0), r - 0.5, 0.1, axis="y", verts=40)
    k.cyl("stem", "white", (0, 0.5, 0), r * 0.3, 1.0, axis="y", verts=24)
    k.cyl("stem", "white", (0, 1.6, 0), r * 0.12, 1.2, axis="y", verts=16)
    k.cyl("bowl", "white", (0, 2.3, 0), r * 0.2, 0.4, axis="y", verts=32, r2=r * 0.46)
    k.cyl("water", "glow", (0, 2.5, 0), r * 0.4, 0.04, axis="y", verts=32)
    k.cyl("stem", "white", (0, 3.0, 0), r * 0.08, 1.0, axis="y", verts=12)
    k.cyl("bowl", "white", (0, 3.6, 0), r * 0.08, 0.3, axis="y", verts=24, r2=r * 0.2)
    k.ball("bowl", "white", (0, 3.74, 0), 0.2, s=(1, 0.6, 1), seg=12)


def covered(k):
    """A parked saloon under a fitted dust cover: 4.5 x 2.0 x 1.48 m."""
    k.box("cover", "white", (0, 0.55, 0), (2.0, 0.86, 4.5), bevel=0.28)
    k.box("cover", "white", (0, 1.2, -0.3), (1.7, 0.56, 2.3), bevel=0.24)
    k.box("cover", "white", (0, 1.0, 0.95), (1.66, 0.3, 0.8), bevel=0.14, rot=(0.5, 0, 0))
    k.box("cover", "white", (0, 1.0, -1.6), (1.66, 0.3, 0.7), bevel=0.14, rot=(-0.6, 0, 0))
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.cyl("wheel", "dark", (sx * 0.85, 0.3, sz * 1.4), 0.3, 0.2, axis="x", verts=14)


PROPS = {
    "wreck": wreck,
    "wreck2": wreck2,
    "tyres": tyres,
    "container": container,
    "barrier": barrier,
    "planter": planter,
    "fountain": fountain,
    "covered": covered,
}


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    name, out = argv[0], argv[1]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = gb.Kit(name)
    PROPS[name](k)
    mn, mx = gb.bounds(k.objs)
    print("PROP", name, "bounds", tuple(round(v, 2) for v in mn), tuple(round(v, 2) for v in mx))
    gb.render(k, out, size=1024)


if __name__ == "__main__":
    main()
