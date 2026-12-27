"""Greybox roof weapons and power-up icons (docs/weapons.md): blocky named parts in flat zone colours, rendered as a
row of 4 views per item (3/4 front, left side, front, back) for the Nano Banana concept sheets.

blender -b --python tools/blender/weapon_greybox.py -- <out_dir> [item ...]
Writes <out_dir>/<id>/grey_<view>.png. Item frame (the game's): x left, y up, z forward, origin = the bottom centre of
the mount (it sits on the car's roof); Blender gets (x, -z, y). Each primitive belongs to a named part (base, spin,
drum, dish, missile_0..2, gate, coils, ram, tubes, ...) and zone: paint (team colour, red in the sheets),
glow (emissive, magenta in the sheets), metal, dark, chrome. Muzzles are named points.
"""
import math
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

COLORS = {
    "paint": (0.85, 0.03, 0.03),
    "glow": (1.0, 0.0, 1.0),
    "metal": (0.42, 0.43, 0.45),
    "dark": (0.07, 0.07, 0.08),
    "chrome": (0.78, 0.8, 0.83),
    "white": (0.9, 0.9, 0.9),
    "hazard": (1.0, 0.75, 0.0),
}

WEAPONS = ["pea", "ram", "gatling", "grenade", "missile", "sonic", "mine", "plasma", "rocket"]
POWERS = ["repair", "shield", "invis"]
# landmine: the dropped mine on the ground (src/view/fx/mines.ts), not a roof weapon
WORLD = ["landmine"]
ITEMS = WEAPONS + POWERS + WORLD
# greybox / concept only (alternatives that never reach the game's model set)
CONCEPT_ONLY = ["pea2", "rocket2", "rocket3", "repair2", "repair3", "mine2", "mine3"]


def B(x, y, z):
    return Vector((x, -z, y))


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*COLORS[name], 1)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*COLORS[name], 1)
    bsdf.inputs["Roughness"].default_value = 0.45
    return m


AXIS = {"x": Euler((0, math.pi / 2, 0)), "y": Euler((0, 0, 0)), "z": Euler((math.pi / 2, 0, 0))}


def rot_tilt(k, c):
    """A point of the tilted build in the item's frame."""
    k.point("_", c)
    return k.points.pop("_")


class Kit:
    """Primitives tagged with a part and zone; parts keep a pivot (game coords) for animation."""

    def __init__(self, item):
        self.item = item
        self.objs = []
        self.pivots = {}
        self.points = {}
        self.tilt = None

    def _add(self, o, part, zone, bevel=0.0):
        o.data.materials.clear()
        o.data.materials.append(mat(zone))
        o["part"] = part
        o["zone"] = zone
        o.name = f"{part}.{zone}"
        if bevel:
            b = o.modifiers.new("bev", "BEVEL")
            b.width = bevel
            b.segments = 2
            b.limit_method = "ANGLE"
        if self.tilt is not None:
            piv, ang = self.tilt
            m = Matrix.Translation(B(*piv)) @ Matrix.Rotation(ang, 4, "X") @ Matrix.Translation(-B(*piv))
            o.matrix_world = m @ o.matrix_world
        self.objs.append(o)
        return o

    def box(self, part, zone, c, s, bevel=0.02, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=B(*c))
        o = bpy.context.active_object
        o.scale = (s[0], s[2], s[1])
        o.rotation_euler = (rot[0], -rot[2], rot[1])
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        return self._add(o, part, zone, bevel)

    def cyl(self, part, zone, c, r, length, axis="z", verts=16, r2=None, bevel=0.0, rot=None):
        if r2 is None:
            bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=length, location=B(*c))
        else:
            bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=length, location=B(*c))
        o = bpy.context.active_object
        e = AXIS[axis].copy()
        if axis == "z" and r2 is not None:
            e = Euler((-math.pi / 2, 0, 0))
        o.rotation_euler = e
        if rot:
            o.rotation_euler.rotate(Euler(rot))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        return self._add(o, part, zone, bevel)

    def torus(self, part, zone, c, R, r, axis="z", seg=20):
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=8,
                                         location=B(*c))
        o = bpy.context.active_object
        o.rotation_euler = {"x": Euler((0, math.pi / 2, 0)), "y": Euler((0, 0, 0)), "z": Euler((math.pi / 2, 0, 0))}[axis]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        return self._add(o, part, zone)

    def ball(self, part, zone, c, r, s=(1, 1, 1), seg=16):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=r, location=B(*c))
        o = bpy.context.active_object
        o.scale = (s[0], s[2], s[1])
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        return self._add(o, part, zone)

    def point(self, name, c):
        p = Vector(c)
        if self.tilt is not None:
            piv, ang = self.tilt
            q = Vector(B(*c)) - B(*piv)
            q.rotate(Matrix.Rotation(ang, 3, "X"))
            q = q + B(*piv)
            p = Vector((q.x, q.z, -q.y))
        self.points[name] = tuple(round(v, 4) for v in p)

    def pivot(self, part, c, axis=(0, 0, 1)):
        self.pivots[part] = {"at": tuple(c), "axis": tuple(axis)}

    def mount(self, w=0.8, l=0.9, z=0.0):
        """The common roof mount: a painted pad and a dark turret ring."""
        self.box("base", "paint", (0, 0.06, z), (w, 0.12, l), bevel=0.04)
        self.box("base", "dark", (0, 0.015, z), (w * 0.9, 0.03, l * 0.9), bevel=0.0)
        self.cyl("base", "dark", (0, 0.16, z), 0.24, 0.1, axis="y", verts=20)
        self.torus("base", "glow", (0, 0.125, z), 0.36 if w > 0.7 else 0.28, 0.018, axis="y", seg=24)


def pea(k):
    """A stubby blaster (procedural): a round receiver on a turret hub, its energy cell glowing out of the back and a
    top slot, two side cells in clamps, a short barrel with cooling rings and a glowing muzzle bell (`barrel`
    recoils)."""
    k.mount(0.6, 0.68)
    y = 0.32
    k.box("base", "dark", (0, 0.23, -0.04), (0.12, 0.1, 0.2), bevel=0.02)
    # a round receiver tapering at both ends; its energy cell glows out of the back and through a slot on top
    k.cyl("base", "paint", (0, y, -0.04), 0.13, 0.36, verts=20)
    k.cyl("base", "paint", (0, y, -0.27), 0.13, 0.1, r2=0.085, verts=20)
    k.cyl("base", "paint", (0, y, 0.18), 0.085, 0.08, r2=0.13, verts=20)
    k.cyl("base", "glow", (0, y, -0.32), 0.065, 0.012, verts=16)
    k.torus("base", "dark", (0, y, -0.32), 0.075, 0.014, seg=16)
    k.box("base", "dark", (0, y + 0.115, -0.06), (0.1, 0.05, 0.3), bevel=0.01)
    k.box("base", "glow", (0, y + 0.141, -0.06), (0.05, 0.01, 0.24), bevel=0.0)
    k.box("base", "dark", (0, y + 0.15, 0.12), (0.03, 0.06, 0.1), bevel=0.005)
    for z in (-0.17, 0.09):
        k.torus("base", "dark", (0, y, z), 0.13, 0.014, seg=20)
    # side cells in clamps
    for sx in (0.15, -0.15):
        k.cyl("base", "glow", (sx, y - 0.03, -0.04), 0.038, 0.22, verts=12)
        for z in (-0.12, 0.04):
            k.cyl("base", "metal", (sx, y - 0.03, z), 0.045, 0.03, verts=12)
    k.cyl("barrel", "dark", (0, y, 0.29), 0.085, 0.1, verts=14)
    k.cyl("barrel", "chrome", (0, y, 0.42), 0.048, 0.22, verts=12)
    for z in (0.37, 0.44):
        k.torus("barrel", "metal", (0, y, z), 0.056, 0.014, seg=14)
    k.cyl("barrel", "metal", (0, y, 0.56), 0.1, 0.1, r2=0.065, verts=16)
    k.cyl("barrel", "dark", (0, y, 0.625), 0.105, 0.03, verts=16)
    k.torus("barrel", "glow", (0, y, 0.64), 0.08, 0.019, seg=16)
    k.cyl("barrel", "glow", (0, y, 0.63), 0.05, 0.01, verts=12)
    k.pivot("barrel", (0, y, 0.24))
    k.point("muzzle", (0, y, 0.68))


def ram(k):
    """Front-mounted (not on the roof): a plough plate with hazard stripes on the nose. Origin = where it meets the
    car's nose, the plate faces +z; brackets stay on the car, the plate and rods (`ram`) punch forward."""
    for sx in (0.45, -0.45):
        k.box("base", "paint", (sx, 0, -0.07), (0.18, 0.18, 0.14), bevel=0.02)
        k.cyl("ram", "chrome", (sx, 0, 0.06), 0.05, 0.32)
        k.box("ram", "metal", (sx, 0, 0.17), (0.22, 0.3, 0.06), bevel=0.01)
    k.box("ram", "dark", (0, 0, 0.22), (1.2, 0.62, 0.07), bevel=0.015)
    k.box("ram", "hazard", (0, 0, 0.262), (1.18, 0.56, 0.016), bevel=0.0)
    for sx in (1, -1):
        th = sx * 0.45
        c = (sx * (0.6 + 0.21 * math.cos(0.45)), 0, 0.22 - 0.21 * math.sin(0.45))
        k.box("ram", "dark", c, (0.44, 0.62, 0.07), bevel=0.015, rot=(0, th, 0))
        n = (math.sin(th) * 0.042, 0, math.cos(th) * 0.042)
        k.box("ram", "hazard", (c[0] + n[0], 0, c[2] + n[2]), (0.4, 0.56, 0.016), bevel=0.0, rot=(0, th, 0))
    for y in (0.335, -0.335):
        k.box("ram", "metal", (0, y, 0.23), (1.26, 0.07, 0.13), bevel=0.02)
    for sx in (0.52, -0.52):
        k.cyl("ram", "glow", (sx, 0.385, 0.25), 0.045, 0.04, axis="y", verts=10)
    k.pivot("ram", (0, 0, 0))
    k.point("muzzle", (0, 0, 0.3))


def gatling(k):
    k.mount(0.8, 0.9)
    k.box("base", "metal", (0, 0.42, -0.08), (0.5, 0.4, 0.62), bevel=0.04)
    k.box("base", "paint", (0, 0.64, -0.1), (0.42, 0.06, 0.5), bevel=0.02)
    k.box("base", "paint", (0.38, 0.38, -0.12), (0.22, 0.3, 0.46), bevel=0.03)
    k.box("base", "dark", (0.25, 0.46, 0.05), (0.12, 0.08, 0.2), bevel=0.0)
    k.box("base", "glow", (0.495, 0.38, -0.12), (0.012, 0.05, 0.34), bevel=0.0)
    k.cyl("spin", "dark", (0, 0.42, 0.29), 0.2, 0.14, verts=18)
    for i in range(6):
        a = i * math.pi / 3
        k.cyl("spin", "chrome", (math.cos(a) * 0.12, 0.42 + math.sin(a) * 0.12, 0.78), 0.045, 0.9, verts=8)
    k.cyl("spin", "metal", (0, 0.42, 0.95), 0.19, 0.07, verts=18)
    k.cyl("spin", "dark", (0, 0.42, 0.75), 0.06, 0.8, verts=8)
    k.torus("spin", "glow", (0, 0.42, 1.24), 0.12, 0.018, seg=18)
    k.pivot("spin", (0, 0.42, 0.29))
    k.point("muzzle", (0, 0.42, 1.27))


def grenade(k):
    k.mount(0.86, 0.9)
    k.tilt = ((0, 0.45, 0), math.radians(-8))
    for sx in (0.36, -0.36):
        k.box("base", "paint", (sx, 0.42, -0.02), (0.07, 0.44, 0.64), bevel=0.025)
    k.cyl("drum", "metal", (0, 0.5, -0.05), 0.32, 0.52, verts=24, bevel=0.02)
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 6
        k.cyl("drum", "glow", (math.cos(a) * 0.2, 0.5 + math.sin(a) * 0.2, -0.32), 0.07, 0.04, verts=10)
    for z in (-0.18, 0.08):
        k.torus("drum", "dark", (0, 0.5, z), 0.325, 0.025, seg=24)
    k.cyl("drum", "dark", (0, 0.5, -0.33), 0.08, 0.03, verts=10)
    k.cyl("base", "dark", (0, 0.5, 0.28), 0.16, 0.16, verts=16)
    k.cyl("barrel", "metal", (0, 0.5, 0.5), 0.13, 0.36, verts=16)
    k.box("barrel", "dark", (0, 0.5, 0.72), (0.34, 0.2, 0.12), bevel=0.02)
    k.torus("barrel", "glow", (0, 0.5, 0.79), 0.1, 0.022, seg=16)
    k.pivot("drum", (0, 0.5, -0.05))
    k.pivot("barrel", (0, 0.5, 0.3))
    k.point("muzzle", (0, 0.5, 0.82))
    k.tilt = None


def missile(k):
    k.mount(0.9, 1.0)
    k.box("base", "dark", (0, 0.26, 0), (0.86, 0.08, 0.96), bevel=0.02)
    for sx in (0.44, -0.44):
        k.box("base", "paint", (sx, 0.34, -0.02), (0.07, 0.2, 1.0), bevel=0.025)
    k.box("base", "paint", (0, 0.36, -0.48), (0.88, 0.26, 0.07), bevel=0.025)
    for sx in (0.145, -0.145):
        k.box("base", "metal", (sx, 0.34, 0), (0.035, 0.14, 0.9), bevel=0.0)
    for i, x in enumerate((0.29, 0.0, -0.29)):
        p = f"missile_{i}"
        y = 0.43
        k.cyl(p, "white", (x, y, 0.0), 0.1, 0.78, verts=12)
        k.cyl(p, "chrome", (x, y, 0.5), 0.1, 0.22, r2=0.02, verts=12)
        k.torus(p, "glow", (x, y, 0.38), 0.1, 0.02, seg=12)
        for a in range(4):
            ang = a * math.pi / 2 + math.pi / 4
            k.box(p, "dark", (x + math.cos(ang) * 0.12, y + math.sin(ang) * 0.12, -0.32), (0.03, 0.03, 0.16),
                  bevel=0.0, rot=(0, 0, ang))
        k.pivot(p, (x, y, 0.0))
        k.point(f"muzzle_{i}", (x, y, 0.62))
    k.point("muzzle", (0, 0.43, 0.62))


def sonic(k):
    k.mount(0.8, 0.86)
    k.cyl("base", "dark", (0, 0.3, 0), 0.12, 0.28, axis="y", verts=12)
    k.box("base", "paint", (0, 0.28, -0.22), (0.3, 0.2, 0.22), bevel=0.03)
    k.tilt = ((0, 0.48, 0), math.radians(25))
    k.cyl("dish", "metal", (0, 0.56, 0.0), 0.2, 0.2, axis="y", r2=0.56, verts=28)
    k.cyl("dish", "dark", (0, 0.66, 0.0), 0.5, 0.012, axis="y", verts=28)
    k.torus("dish", "glow", (0, 0.665, 0.0), 0.53, 0.03, axis="y", seg=28)
    k.torus("dish", "glow", (0, 0.668, 0.0), 0.32, 0.02, axis="y", seg=24)
    k.cyl("dish", "chrome", (0, 0.82, 0.0), 0.035, 0.34, axis="y", verts=8)
    k.ball("dish", "glow", (0, 0.98, 0.0), 0.1, seg=12)
    k.pivot("dish", (0, 0.56, 0.0), axis=(0, 1, 0))
    k.point("muzzle", (0, 0.98, 0.0))
    k.tilt = None


MINE_TILT = 22  # degrees the dropper's mines lean back (src/view/weapons.ts MINE_TILT)


def mine(k):
    """The mine dropper on the rear bumper (not the roof): a hazard-striped back plate leaning over the tail, an open
    magazine between two side walls and a claw gate at its foot (`gate` swings down to let one go). It carries no
    mines itself: the game hangs the dropped mine's own model on the seats (0 = the next one, facing back, 1 and 2
    shingled above it). Origin = the plate's back where the two arms leave it for the bumper, +z into the car."""
    for sx in (0.3, -0.3):
        k.box("base", "dark", (sx, -0.06, 0.27), (0.12, 0.14, 0.66), bevel=0.02)
    k.tilt = ((0, 0, 0), math.radians(MINE_TILT))
    k.box("base", "hazard", (0, 0.13, -0.045), (1.2, 0.5, 0.03), bevel=0.0)
    k.box("base", "dark", (0, 0.13, -0.015), (1.26, 0.56, 0.035), bevel=0.01)
    for y in (0.4, -0.14):
        k.box("base", "metal", (0, y, -0.035), (1.3, 0.055, 0.075), bevel=0.012)
    for sx in (0.625, -0.625):
        k.box("base", "metal", (sx, 0.13, -0.035), (0.055, 0.56, 0.075), bevel=0.012)
    # the magazine: side walls with an inner guide lip, a floor behind the next mine
    for sx in (0.375, -0.375):
        k.box("base", "metal", (sx, -0.03, -0.19), (0.05, 0.76, 0.3), bevel=0.015)
        k.box("base", "dark", (sx, -0.06, -0.37), (0.07, 0.46, 0.06), bevel=0.012)
        k.cyl("base", "chrome", (sx * 1.13, -0.14, -0.26), 0.03, 0.34, axis="y", verts=10)
        k.cyl("base", "dark", (sx * 1.13, 0.0, -0.26), 0.042, 0.2, axis="y", verts=10)
    k.box("base", "dark", (0, -0.2, -0.14), (0.72, 0.26, 0.2), bevel=0.015)
    # the gate: a shaft across the foot, two claws hooked over the next mine's lower edge
    k.cyl("gate", "chrome", (0, -0.37, -0.27), 0.03, 0.86, axis="x", verts=12)
    for sx in (0.17, -0.17):
        k.box("gate", "metal", (sx, -0.37, -0.36), (0.09, 0.07, 0.2), bevel=0.012)
        k.box("gate", "metal", (sx, -0.3, -0.45), (0.09, 0.2, 0.045), bevel=0.012)
    k.pivot("gate", rot_tilt(k, (0, -0.37, -0.27)), axis=(1, 0, 0))
    for i, (y, z) in enumerate(((0.0, -0.29), (0.14, -0.175), (0.28, -0.06))):
        k.point(f"seat_{i}", (0, y, z))
    k.point("muzzle", (0, 0.0, -0.365))
    k.tilt = None


mine2 = mine3 = mine


def plasma(k):
    k.mount(0.8, 0.9)
    k.box("base", "metal", (0, 0.42, -0.2), (0.52, 0.42, 0.52), bevel=0.04)
    k.box("base", "paint", (0, 0.66, -0.2), (0.44, 0.06, 0.44), bevel=0.02)
    for sx in (0.3, -0.3):
        k.cyl("base", "glow", (sx, 0.42, -0.2), 0.09, 0.4, verts=12)
        k.cyl("base", "dark", (sx * 1.03, 0.42, -0.2), 0.095, 0.08, axis="z", verts=12)
    k.cyl("base", "chrome", (0, 0.44, 0.45), 0.075, 1.0, verts=12)
    k.cyl("coils", "glow", (0, 0.44, 0.45), 0.1, 0.7, verts=12)
    for i in range(5):
        k.torus("coils", "metal", (0, 0.44, 0.17 + i * 0.14), 0.16, 0.045, seg=16)
    k.cyl("barrel", "dark", (0, 0.44, 0.98), 0.15, 0.16, r2=0.1, verts=14)
    k.torus("barrel", "glow", (0, 0.44, 1.06), 0.1, 0.025, seg=14)
    k.pivot("coils", (0, 0.44, 0.45))
    k.point("muzzle", (0, 0.44, 1.1))


ROCKET_TILT = 12  # degrees the RPG tube points up (src/view/weapons.ts slides the warhead along it)


def rocket(k):
    """An RPG-style launcher (Rush 2049's is a big tube on a post): a long tube on a yoke, a flared muzzle with the
    warhead poking out (`warhead` hides after a shot and slides back in), a rear exhaust venturi, grips, a sight with a
    small lens, two spare rockets clamped along the left side. Glow only on the sight lens and a small ember deep in
    the venturi (no rings: they bloomed into halos)."""
    k.mount(0.72, 0.8)
    k.cyl("base", "dark", (0, 0.25, 0), 0.1, 0.24, axis="y", verts=12)
    for sx in (0.17, -0.17):
        k.box("base", "paint", (sx, 0.43, 0), (0.06, 0.26, 0.24), bevel=0.02)
        k.cyl("base", "metal", (sx * 1.25, 0.5, 0), 0.06, 0.03, axis="x", verts=12)
    k.cyl("base", "chrome", (0, 0.5, 0), 0.05, 0.42, axis="x", verts=10)
    k.tilt = ((0, 0.5, 0), math.radians(-ROCKET_TILT))
    y = 0.62
    k.cyl("tube", "paint", (0, y, 0.02), 0.13, 1.2, verts=18)
    k.box("tube", "metal", (0, y + 0.125, 0.02), (0.12, 0.03, 0.9), bevel=0.01)
    # cones along z: r is the front radius, r2 the back one
    k.cyl("tube", "metal", (0, y, -0.67), 0.13, 0.16, r2=0.21, verts=18)
    k.cyl("tube", "dark", (0, y, -0.745), 0.18, 0.01, verts=18)
    k.cyl("tube", "glow", (0, y, -0.7), 0.06, 0.01, verts=12)
    k.cyl("tube", "metal", (0, y, 0.68), 0.18, 0.12, r2=0.13, verts=18)
    k.cyl("tube", "dark", (0, y, 0.745), 0.16, 0.01, verts=18)
    for z in (-0.4, -0.05, 0.38):
        k.torus("tube", "dark", (0, y, z), 0.135, 0.022, seg=18)
    for z, a in ((0.2, 0.25), (-0.12, -0.1)):
        k.box("tube", "dark", (0, y - 0.21, z), (0.07, 0.22, 0.08), bevel=0.015, rot=(a, 0, 0))
    k.box("tube", "dark", (-0.15, y + 0.12, 0.12), (0.07, 0.1, 0.26), bevel=0.015)
    k.cyl("tube", "glow", (-0.15, y + 0.12, 0.255), 0.028, 0.01, verts=10)
    # two spare rockets in clamps along the left side
    for dy in (0.06, -0.06):
        k.cyl("tube", "white", (0.2, y + dy, -0.05), 0.05, 0.7, verts=10)
        k.cyl("tube", "chrome", (0.2, y + dy, 0.35), 0.0, 0.12, r2=0.05, verts=10)
    for z in (-0.25, 0.15):
        k.box("tube", "dark", (0.17, y, z), (0.1, 0.2, 0.04), bevel=0.008)
    k.cyl("warhead", "dark", (0, y, 0.8), 0.06, 0.16, verts=10)
    k.ball("warhead", "metal", (0, y, 1.0), 0.17, s=(1, 1, 1.35), seg=16)
    k.torus("warhead", "dark", (0, y, 0.93), 0.165, 0.02, seg=16)
    k.cyl("warhead", "chrome", (0, y, 1.27), 0.0, 0.22, r2=0.13, verts=14)
    k.pivot("warhead", (0, y, 0.8))
    k.pivot("tube", (0, 0.5, 0))
    k.point("muzzle", (0, y, 1.4))
    k.tilt = None


def repair(k):
    k.box("icon", "paint", (0, 0, 0), (0.18, 0.9, 0.12), bevel=0.03)
    k.torus("icon", "paint", (0, 0.58, 0), 0.22, 0.08, axis="z", seg=20)
    k.box("icon", "dark", (0, 0.72, 0), (0.18, 0.28, 0.2), bevel=0.0)
    k.torus("icon", "paint", (0, -0.55, 0), 0.15, 0.065, axis="z", seg=16)
    k.box("icon", "glow", (0, 0, 0.065), (0.08, 0.6, 0.02), bevel=0.0)
    k.box("icon", "white", (0, 0, 0), (1.0, 0.24, 0.1), bevel=0.03, rot=(0, 0, math.pi / 2))


def shield(k):
    right = [(0.5, 0.5)] + [(0.5 * math.cos(t * math.pi / 2) ** 0.6, 0.5 - 1.1 * t ** 1.3) for t in (0.2, 0.4, 0.6, 0.8, 1.0)]
    outline = right + [(-x, y) for x, y in reversed(right[:-1])]
    for zone, sc, dz, th in (("paint", 1.0, 0, 0.14), ("glow", 0.84, 0.075, 0.02), ("white", 0.62, 0.09, 0.03)):
        n = len(outline)
        cy = -0.05
        vs = []
        for z in (-th / 2 + dz, th / 2 + dz):
            vs += [B(x * sc, (y - cy) * sc + cy, z) for x, y in outline] + [B(0, cy, z)]
        m = n + 1
        faces = [(n, (i + 1) % n, i) for i in range(n)] + [(m + n, m + i, m + (i + 1) % n) for i in range(n)]
        faces += [(i, (i + 1) % n, m + (i + 1) % n, m + i) for i in range(n)]
        me = bpy.data.meshes.new("sh")
        me.from_pydata([tuple(v) for v in vs], [], faces)
        me.update()
        me.normals_split_custom_set(None) if False else None
        o = bpy.data.objects.new("sh", me)
        bpy.context.collection.objects.link(o)
        k._add(o, "icon", zone, 0.02 if zone == "paint" else 0)


def invis(k):
    k.ball("icon", "white", (0, 0, 0), 0.5, s=(1, 0.5, 0.25), seg=24)
    rim = k.torus("icon", "paint", (0, 0, 0), 0.5, 0.06, axis="z", seg=28)
    rim.data.transform(Matrix.Diagonal((1, 1, 0.52, 1)))
    k.cyl("icon", "glow", (0, 0, 0.1), 0.2, 0.06, verts=20)
    k.cyl("icon", "dark", (0, 0, 0.13), 0.1, 0.04, verts=16)
    for sx in (1, -1):
        k.box("icon", "paint", (sx * 0.2, 0.36, 0), (0.05, 0.16, 0.06), bevel=0.0, rot=(0, 0, sx * 0.5))


def landmine(k):
    """The dropped land mine: a squat puck with a domed top, a red (team colour) ring round the shoulder, a glowing
    lamp on the dome, trigger prongs, bolts round the rim and six spikes out of the side wall (`spikes`, they pop out
    when it lands). Origin = the bottom centre, sitting on the ground."""
    k.cyl("base", "dark", (0, 0.05, 0), 0.62, 0.1, axis="y", verts=32, bevel=0.02)
    k.cyl("base", "hazard", (0, 0.065, 0), 0.635, 0.05, axis="y", verts=32)
    k.cyl("base", "metal", (0, 0.12, 0), 0.6, 0.04, axis="y", r2=0.5, verts=32)
    k.ball("base", "metal", (0, 0.13, 0), 0.47, s=(1, 0.36, 1), seg=24)
    k.torus("base", "paint", (0, 0.145, 0), 0.5, 0.03, axis="y", seg=32)
    k.cyl("base", "dark", (0, 0.3, 0), 0.11, 0.05, axis="y", verts=16)
    k.ball("base", "glow", (0, 0.32, 0), 0.075, seg=12)
    for i in range(3):
        a = i * 2 * math.pi / 3 + 0.5
        k.cyl("base", "chrome", (math.cos(a) * 0.25, 0.28, math.sin(a) * 0.25), 0.025, 0.08, axis="y", verts=8)
    for i in range(8):
        a = i * math.pi / 4
        k.box("base", "chrome", (math.cos(a) * 0.56, 0.14, math.sin(a) * 0.56), (0.05, 0.03, 0.05), bevel=0.0)
    for i in range(6):
        a = i * math.pi / 3 + math.pi / 6
        o = k.cyl("spikes", "chrome", (0, 0.06, 0), 0.075, 0.4, axis="x", r2=0.0, verts=8)
        o.data.transform(Matrix.Translation((0.62, 0, 0)))
        o.data.transform(Matrix.Rotation(a, 4, "Z"))
    k.pivot("spikes", (0, 0, 0), axis=(0, 1, 0))


def pea2(k):
    """Alternative pea shooter (concept only): a twin-barrel blaster with an energy cell on top."""
    k.mount(0.6, 0.68)
    y = 0.3
    k.box("base", "paint", (0, y, -0.05), (0.34, 0.18, 0.44), bevel=0.05)
    k.cyl("base", "glow", (0, y + 0.12, -0.08), 0.055, 0.28, verts=14)
    for sx in (0.08, -0.08):
        k.cyl("barrel", "chrome", (sx, y, 0.33), 0.04, 0.34, verts=12)
        k.cyl("barrel", "dark", (sx, y, 0.52), 0.06, 0.06, verts=12)
        k.torus("barrel", "glow", (sx, y, 0.555), 0.045, 0.012, seg=12)
    k.pivot("barrel", (0, y, 0.17))
    k.point("muzzle", (0, y, 0.58))


def rocket2(k):
    """The RPG again, for a second take on the concept sheet (concept only)."""
    rocket(k)


rocket3 = rocket2
repair2 = repair3 = repair

BUILDERS = {n: globals()[n] for n in ITEMS + CONCEPT_ONLY}


def build(item):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = Kit(item)
    BUILDERS[item](k)
    return k


def bounds(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        for v in me.vertices:
            w = o.matrix_world @ v.co
            mn = Vector(map(min, mn, w))
            mx = Vector(map(max, mx, w))
        ev.to_mesh_clear()
    return mn, mx


def render(k, out, size=1024):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_object_outline = True
    sh.show_specular_highlight = True
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (1, 1, 1)
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = scene.render.resolution_y = size
    mn, mx = bounds(k.objs)
    mid = (mn + mx) / 2
    ext = max((mx - mn).x, (mx - mn).y, (mx - mn).z)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    d = 20
    # the mine dropper is looked at from behind
    q34 = Vector((0.75, 1.0 if k.item.startswith("mine") else -1.0, 0.6))
    views = {
        "q34": (mid + q34.normalized() * d, False),
        "side": (mid + Vector((d, 0, 0)), True),
        "front": (mid + Vector((0, -d, 0)), True),
        "back": (mid + Vector((0, d, 0)), True),
    }
    paths = []
    for name, (pos, ortho) in views.items():
        cam.location = pos
        cam.rotation_euler = (mid - pos).to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "ORTHO" if ortho else "PERSP"
        cam.data.ortho_scale = ext * 1.35
        cam.data.lens = 50
        cam.data.clip_end = 100
        if not ortho:
            cam.data.lens = 36 * d / (ext * 1.5)
        p = os.path.join(out, f"grey_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    return paths


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    outdir = argv[0]
    for item in argv[1:] or ITEMS + CONCEPT_ONLY:
        out = os.path.join(outdir, item)
        os.makedirs(out, exist_ok=True)
        k = build(item)
        render(k, out)
        print("built", item, len(k.objs), "parts", sorted({o["part"] for o in k.objs}))


if __name__ == "__main__":
    main()
