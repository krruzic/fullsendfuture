"""Greybox of Melee's parked jet (src/sim/arenas/props.ts `jet`, docs/arenas.md "Melee"), at the game's size: a
30 m twin-engine fighter on its gear, the low wings' tops flat at 2.85 m (driven on: the invis spot is on the south
wing), rendered for the Nano Banana concept (tools/jetgen.ts).

blender -b --python tools/blender/jet_greybox.py -- <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward (the nose at +z), origin on the ground under the middle.
The prop in the arena has its nose at -z (jet_build.py turns it).
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402

B = gb.B
Y = 3.4  # fuselage axis height
WING_TOP = 2.85
WING_BOT = 2.5
# wing planform (kit x, z): root at the fuselage side, tip 15 m out; z forward
WING = [(1.9, 6.0), (15.0, -3.8), (15.0, -6.8), (1.9, -6.2)]


def mesh_obj(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([B(*v) for v in verts], [], faces)
    me.validate()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return o


def slab(k, part, zone, pts, y0, y1, xz=True):
    """A prism: the polygon pts (x, z) between heights y0 and y1 (xz) or the polygon (z, y) between x y0..y1."""
    n = len(pts)
    if xz:
        vs = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]
    else:
        vs = [(y0, y, z) for z, y in pts] + [(y1, y, z) for z, y in pts]
    faces = [list(range(n)), list(range(2 * n - 1, n - 1, -1))]
    faces += [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    return k._add(mesh_obj(part, vs, faces), part, zone)


def lathe(k, part, zone, prof, c, seg=24, sy=1.0):
    """A body of revolution along z: prof (z, r) at centre c (x, y); sy squashes it vertically."""
    vs, faces = [], []
    for z, r in prof:
        for s in range(seg):
            a = 2 * math.pi * s / seg
            vs.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a) * sy, z))
    for i in range(len(prof) - 1):
        for s in range(seg):
            a, b = i * seg + s, i * seg + (s + 1) % seg
            faces.append([a, b, b + seg, a + seg])
    for end, i in ((0, 0), (1, len(prof) - 1)):
        ring = list(range(i * seg, i * seg + seg))
        faces.append(ring[::-1] if end == 0 else ring)
    o = mesh_obj(part, vs, faces)
    return k._add(o, part, zone)


def jet(k):
    # fuselage (30 m), the nose cone to the twin-engine tail
    lathe(k, "body", "metal", [(15, 0.0), (13.6, 0.9), (11, 1.7), (7, 2.1), (-7, 2.1), (-11, 1.75), (-14, 1.45),
                               (-14.9, 1.35)], (0, Y), sy=0.92)
    # canopy
    lathe(k, "body", "glow", [(12.6, 0.0), (12.0, 0.6), (10.6, 0.85), (9.0, 0.6), (8.4, 0.0)], (0, Y + 1.45),
          seg=16, sy=0.8)
    # intakes beside the cockpit
    for sx in (-1, 1):
        k.box("body", "metal", (sx * 2.05, Y - 0.35, 4.5), (1.3, 1.9, 5.5), bevel=0.15)
        k.box("body", "dark", (sx * 2.05, Y - 0.35, 7.3), (1.0, 1.5, 0.12), bevel=0.0)
    # low wings, flat tops
    for sx in (-1, 1):
        slab(k, "wing", "metal", [(sx * x, z) for x, z in WING], WING_BOT, WING_TOP)
        # tailplanes
        slab(k, "tail", "metal", [(sx * 0.9, -10.6), (sx * 6.2, -13.6), (sx * 6.2, -14.8), (sx * 0.9, -14.4)],
             Y + 0.05, Y + 0.3)
        # twin nozzles
        k.cyl("body", "dark", (sx * 0.75, Y - 0.1, -15.2), 0.72, 1.2, r2=0.62, verts=16)
    # the fin
    slab(k, "tail", "metal", [(-9.4, Y + 1.4), (-14.9, Y + 1.4), (-15.0, Y + 6.4), (-12.6, Y + 6.4)], -0.17, 0.17,
         xz=False)
    # gear: nose leg + wheel, main legs + wheels (the belly at 1.3 m)
    k.cyl("gear", "dark", (0, 1.2, 11.2), 0.14, 1.9, axis="y", verts=10)
    k.cyl("gear", "dark", (0, 0.4, 11.2), 0.4, 0.3, axis="x", verts=16)
    for sx in (-1, 1):
        k.cyl("gear", "dark", (sx * 2.6, 1.6, -1.5), 0.16, 2.0, axis="y", verts=10)
        k.cyl("gear", "dark", (sx * 2.6, 0.48, -1.5), 0.48, 0.42, axis="x", verts=18)
        # missile rails / pylons under the wing
        k.box("wing", "metal", (sx * 8.5, WING_BOT - 0.3, 0.0), (0.25, 0.6, 3.0), bevel=0.0)
        k.cyl("wing", "paint", (sx * 8.5, WING_BOT - 0.75, 0.3), 0.18, 3.6, verts=12)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    out = argv[0]
    os.makedirs(out, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = gb.Kit("jet")
    jet(k)
    mn, mx = gb.bounds(k.objs)
    print("JET bounds", tuple(round(v, 2) for v in mn), tuple(round(v, 2) for v in mx))
    gb.render(k, out, size=1024)
    # a top view too (the planform)
    scene = bpy.context.scene
    cam = scene.camera
    mid = (mn + mx) / 2
    cam.location = mid + Vector((0, 0, 30))
    cam.rotation_euler = (0, 0, 0)
    cam.data.type = "ORTHO"
    scene.render.filepath = os.path.join(out, "grey_top.png")
    bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "jet_greybox.blend"))


if __name__ == "__main__":
    main()
