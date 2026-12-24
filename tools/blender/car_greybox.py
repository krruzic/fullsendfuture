"""Blocky greybox car bodies (no wheels, open wheel wells) painted in the 3 paint-zone colours, rendered as a 2x2
reference sheet for Nano Banana: 3/4 front, left side, front, back.

blender -b --python tools/blender/car_greybox.py -- <out_dir> [car_id ...]
Writes <out_dir>/<id>/grey.png (+ grey.glb). Coordinates below are the game's body frame (x left, y up, z forward,
origin = centre of mass); Blender gets (x, -z, y), so the nose points -Y like Blender's front view.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CARS = {c["id"]: c for c in json.load(open(os.path.join(ROOT, "data", "cars.json")))["cars"]}
TUNING = json.load(open(os.path.join(ROOT, "data", "tuning.json")))

COLORS = {
    "z1": (0.85, 0.03, 0.03),
    "z2": (0.04, 0.7, 0.08),
    "z3": (0.05, 0.15, 0.85),
    "glass": (0.03, 0.04, 0.06),
    "metal": (0.42, 0.43, 0.45),
    "dark": (0.06, 0.06, 0.07),
    "chrome": (0.75, 0.77, 0.8),
    "light": (1.0, 0.95, 0.6),
    "glow": (0.3, 0.95, 1.0),
}


def geometry(car):
    """Wheel centres at rest and the ground, from the physics numbers (shared with src/view/carModels.ts)."""
    t = dict(TUNING["car"])
    t.update(car["tune"])
    g = TUNING["sim"]["gravity"]
    comp = g / (2 * math.pi * t["springHz"]) ** 2
    yc = t["wheelY"] - t["suspRest"] + comp
    rf = t["wheelRadius"]
    rr = rf * t.get("rearWheelScale", 1.0)
    return dict(t=t, yc=yc, rf=rf, rr=rr, ground=yc - max(rf, rr), wx=t["wheelX"], zf=t["wheelFront"], zb=t["wheelBack"])


def mat(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*COLORS[name], 1)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*COLORS[name], 1)
    bsdf.inputs["Roughness"].default_value = 0.5
    return m


def B(x, y, z):
    return (x, -z, y)


class Kit:
    def __init__(self, car):
        self.car = car
        self.geo = geometry(car)
        self.objs = []
        self.cut = []

    def slab(self, y0, y1, bot, top, zone, cut=True, mirror=0.0):
        """A loft from a bottom rectangle (hx, z0, z1) at y0 to a top one at y1 (y relative to the body floor).
        mirror: x offset of the centre (a pair is made at +-mirror)."""
        yb = self.yb
        for sx in ([1, -1] if mirror else [0]):
            cx = sx * mirror
            vs = []
            for (hx, z0, z1), y in ((bot, y0), (top, y1)):
                for x, z in ((-hx, z0), (hx, z0), (hx, z1), (-hx, z1)):
                    vs.append(B(cx + x, yb + y, z))
            faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            me = bpy.data.meshes.new("slab")
            me.from_pydata(vs, [], faces)
            me.update()
            o = bpy.data.objects.new(zone, me)
            bpy.context.collection.objects.link(o)
            o.data.materials.append(mat(zone))
            bev = o.modifiers.new("bev", "BEVEL")
            bev.width = 0.025
            bev.segments = 2
            bev.limit_method = "ANGLE"
            self.objs.append(o)
            if cut:
                self.cut.append(o)

    def box(self, c, s, zone, cut=False, mirror=False):
        x, y, z = c
        hx, hy, hz = s[0] / 2, s[1] / 2, s[2] / 2
        if mirror:
            self.slab(y - hy, y + hy, (hx, z - hz, z + hz), (hx, z - hz, z + hz), zone, cut, mirror=x)
        else:
            self.slab_at(x, y - hy, y + hy, (hx, z - hz, z + hz), (hx, z - hz, z + hz), zone, cut)

    def slab_at(self, cx, y0, y1, bot, top, zone, cut):
        n = len(self.objs)
        self.slab(y0, y1, bot, top, zone, cut)
        for o in self.objs[n:]:
            o.location.x += cx

    def cyl(self, c, r, depth, axis, zone, mirror=False, verts=20):
        for sx in [1, -1] if mirror else [1]:
            x, y, z = c
            bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=B(sx * x, self.yb + y, z))
            o = bpy.context.active_object
            if axis == "x":
                o.rotation_euler = (0, math.pi / 2, 0)
            elif axis == "z":
                o.rotation_euler = (math.pi / 2, 0, 0)
            o.data.materials.append(mat(zone))
            o.name = zone
            self.objs.append(o)

    def arches(self, pad=0.07, inset=0.3, rear_pad=None):
        """Wheel wells: cut a cylinder at each wheel out of every cuttable body part."""
        G = self.geo
        for z, r in ((G["zf"], G["rf"]), (G["zb"], G["rr"])):
            for sx in (1, -1):
                depth = 1.2
                x = sx * (G["wx"] - inset + depth / 2)
                bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r + pad, depth=depth, location=B(x, G["yc"], z))
                cutter = bpy.context.active_object
                cutter.rotation_euler = (0, math.pi / 2, 0)
                cutter.data.materials.append(mat("dark"))
                bpy.context.view_layer.update()
                for o in self.cut:
                    mod = o.modifiers.new("arch", "BOOLEAN")
                    mod.operation = "DIFFERENCE"
                    mod.solver = "EXACT"
                    mod.object = cutter
                    mod.material_mode = "TRANSFER"
                cutter.hide_render = True
                cutter.hide_viewport = True
                self.cutters = getattr(self, "cutters", []) + [cutter]


# ── the 13 bodies ──
# Each builder gets a Kit whose y = 0 is the body floor; L, W are the body box. Zones: z1 main paint, z2 secondary,
# z3 trim; glass, metal, dark, chrome, light, glow are fixed materials.


def vortex(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.42, (hw - 0.04, -hl, hl - 0.05), (hw, -hl + 0.05, hl - 0.15), "z1")
    k.slab(0.42, 0.6, (hw - 0.08, 0.3, hl - 0.15), (hw - 0.2, 0.6, hl - 0.6), "z1")
    k.slab(0.6, 0.62, (0.28, 0.6, hl - 0.6), (0.24, 0.65, hl - 0.65), "z2", cut=False)
    k.slab(0.42, H - 0.02, (hw - 0.18, -1.3, 0.5), (0.58, -0.75, -0.05), "glass", cut=False)
    k.slab(0.42, 0.7, (hw - 0.08, -hl + 0.05, -1.2), (hw - 0.22, -hl + 0.15, -1.2), "z1")
    k.cyl((hw - 0.12, 0.52, -0.95), 0.2, 1.0, "z", "metal", mirror=True)
    k.cyl((hw - 0.12, 0.52, -0.43), 0.15, 0.04, "z", "glow", mirror=True)
    for x in (0.55, -0.55):
        k.box((x, 0.85, -hl + 0.35), (0.06, 0.32, 0.18), "metal")
    k.slab(1.0, 1.08, (hw - 0.05, -hl + 0.02, -hl + 0.55), (hw - 0.05, -hl + 0.05, -hl + 0.5), "z2", cut=False)
    k.box((hw - 0.04, 0.9, -hl + 0.3), (0.05, 0.36, 0.6), "z2", mirror=True)
    k.slab(0, 0.1, (hw + 0.01, -1.0, 1.0), (hw + 0.01, -1.0, 1.0), "z3", cut=False)
    k.box((0, 0.06, hl - 0.02), (W - 0.2, 0.08, 0.2), "z3")
    k.box((0.62, 0.36, hl - 0.13), (0.42, 0.08, 0.08), "light", mirror=True)
    k.box((0, 0.48, -hl + 0.02), (W - 0.4, 0.07, 0.06), "light")
    k.arches()


def brawler(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.6, (hw - 0.02, -hl, hl), (hw, -hl, hl - 0.06), "z1")
    k.slab(0.6, H, (hw - 0.12, -1.25, 0.25), (hw - 0.3, -0.95, -0.2), "glass", cut=False)
    k.slab(H - 0.02, H + 0.02, (hw - 0.3, -0.95, -0.2), (hw - 0.3, -0.95, -0.2), "z2", cut=False)
    k.slab(0.6, 0.64, (0.45, 0.3, hl - 0.2), (0.45, 0.3, hl - 0.2), "z2", cut=False)
    k.box((0, 0.8, 0.9), (0.5, 0.36, 0.7), "chrome")
    k.box((0, 1.0, 0.95), (0.6, 0.12, 0.45), "metal")
    k.box((hw - 0.15, 0.85, -hl + 0.4), (0.06, 0.5, 0.8), "z1", mirror=True)
    k.box((0, 0.66, -hl + 0.15), (W - 0.3, 0.06, 0.3), "z2")
    k.box((0, 0.3, hl + 0.04), (W - 0.1, 0.16, 0.1), "chrome")
    k.box((0, 0.15, -hl - 0.02), (W - 0.1, 0.12, 0.08), "chrome")
    k.box((0.7, 0.45, hl - 0.03), (0.3, 0.12, 0.08), "light", mirror=True)
    k.box((0.65, 0.45, -hl + 0.01), (0.45, 0.1, 0.06), "light", mirror=True)
    k.cyl((0.45, 0.12, -hl - 0.05), 0.07, 0.3, "z", "chrome", mirror=True)
    k.slab(0, 0.12, (hw + 0.01, -1.0, 1.1), (hw + 0.01, -1.0, 1.1), "z3", cut=False)
    k.arches(rear_pad=0.06)


def pip(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.62, (hw - 0.02, -hl, hl), (hw, -hl + 0.02, hl - 0.1), "z1")
    k.slab(0.62, H - 0.08, (hw - 0.06, -hl + 0.05, 0.75), (hw - 0.16, -hl + 0.1, -0.05), "glass", cut=False)
    k.slab(H - 0.1, H, (hw - 0.16, -hl + 0.1, -0.05), (hw - 0.2, -hl + 0.15, -0.1), "z2", cut=False)
    k.cyl((0, H + 0.12, -0.6), 0.17, 1.1, "z", "z2")
    k.cyl((0, H + 0.12, -1.17), 0.12, 0.04, "z", "glow")
    k.box((0, H + 0.04, -0.6), (0.18, 0.1, 0.5), "metal")
    k.box((0.55, 0.45, hl - 0.01), (0.28, 0.14, 0.06), "light", mirror=True)
    k.box((0.62, 0.5, -hl + 0.01), (0.2, 0.2, 0.06), "light", mirror=True)
    k.box((0, 0.12, hl + 0.03), (W - 0.1, 0.18, 0.1), "z3")
    k.box((0, 0.12, -hl - 0.03), (W - 0.1, 0.18, 0.1), "z3")
    k.slab(0.1, 0.22, (hw + 0.02, -0.7, 0.7), (hw + 0.02, -0.7, 0.7), "z3", cut=False)
    k.arches()


def interceptor(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.6, (hw - 0.02, -hl, hl), (hw, -hl + 0.05, hl - 0.05), "z1")
    k.slab(0.6, H - 0.03, (hw - 0.1, -1.4, 0.55), (hw - 0.25, -0.95, -0.05), "glass", cut=False)
    k.slab(H - 0.05, H, (hw - 0.25, -0.95, -0.05), (hw - 0.25, -0.95, -0.05), "z2", cut=False)
    k.slab(0.08, 0.58, (hw + 0.01, -1.3, 0.6), (hw + 0.01, -1.3, 0.6), "z2", cut=False)
    k.box((0, H + 0.08, -0.5), (1.1, 0.12, 0.25), "glow")
    k.box((0, H + 0.02, -0.5), (1.2, 0.04, 0.3), "dark")
    k.slab(0.62, 0.72, (hw - 0.1, -hl + 0.05, -hl + 0.4), (hw - 0.1, -hl + 0.02, -hl + 0.35), "z2", cut=False)
    for x in (0.4, -0.4):
        k.box((x, 0.32, hl + 0.12), (0.08, 0.5, 0.08), "dark")
    k.box((0, 0.42, hl + 0.16), (1.2, 0.1, 0.08), "dark")
    k.box((0, 0.22, hl + 0.16), (1.2, 0.1, 0.08), "dark")
    k.box((0.65, 0.45, hl - 0.01), (0.4, 0.1, 0.06), "light", mirror=True)
    k.box((0.65, 0.48, -hl + 0.02), (0.45, 0.1, 0.06), "light", mirror=True)
    k.slab(0, 0.08, (hw + 0.02, -hl + 0.1, hl - 0.1), (hw + 0.02, -hl + 0.1, hl - 0.1), "z3", cut=False)
    k.arches()


def hauler(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.75, (hw - 0.02, 0.2, hl), (hw, 0.2, hl - 0.1), "z1")
    k.slab(0, 0.75, (hw - 0.02, -hl, 0.2), (hw, -hl, 0.2), "z2")
    k.slab(0.75, H, (hw - 0.04, -0.75, 0.8), (hw - 0.15, -0.65, 0.35), "glass", cut=False)
    k.slab(H - 0.05, H + 0.02, (hw - 0.15, -0.68, 0.38), (hw - 0.17, -0.65, 0.35), "z1", cut=False)
    k.box((0, 0.68, -1.4), (W - 0.3, 0.18, 1.5), "dark", cut=False)
    k.box((0, 1.0, -1.35), (0.7, 0.5, 1.0), "chrome")
    k.cyl((0.42, 1.05, -1.35), 0.2, 0.6, "z", "metal", mirror=True)
    k.cyl((0.42, 1.05, -1.0), 0.16, 0.04, "z", "glow", mirror=True)
    for x in (0.25, -0.25):
        k.cyl((x, 1.45, -1.7), 0.06, 0.5, "y", "chrome")
    k.box((0, H + 0.08, 0.2), (1.3, 0.08, 0.15), "light")
    k.box((0, 0.35, hl + 0.1), (W - 0.2, 0.4, 0.12), "z3")
    k.box((0.7, 0.55, hl - 0.04), (0.35, 0.14, 0.06), "light", mirror=True)
    k.box((hw - 0.1, 0.5, -hl + 0.01), (0.15, 0.3, 0.06), "light", mirror=True)
    k.slab(0, 0.1, (hw + 0.02, -0.9, 0.9), (hw + 0.02, -0.9, 0.9), "z3", cut=False)
    k.arches()


def stomper(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.box((0, 0.1, 0), (0.9, 0.25, L - 0.6), "dark")
    k.box((0, 0.1, 0), (1.9, 0.12, 0.2), "metal")
    bw = hw - 0.3
    k.slab(0.25, 0.85, (bw, -hl + 0.2, hl - 0.1), (bw, -hl + 0.2, hl - 0.2), "z1", cut=False)
    k.slab(0.85, H, (bw - 0.05, -0.75, 0.6), (bw - 0.18, -0.6, 0.2), "glass", cut=False)
    k.slab(H - 0.05, H + 0.02, (bw - 0.18, -0.62, 0.22), (bw - 0.2, -0.6, 0.2), "z1", cut=False)
    for x in (0.65, -0.65):
        k.box((x, H + 0.1, -0.2), (0.08, 0.2, 0.9), "z2")
    k.box((0, H + 0.2, -0.2), (1.4, 0.06, 0.08), "z2")
    k.box((0, H + 0.2, 0.2), (1.4, 0.06, 0.08), "light")
    for z in (L / 2 - 0.85, -L / 2 + 0.85):
        k.slab(0.8, 0.92, (hw, z - 0.75, z + 0.75), (hw - 0.05, z - 0.65, z + 0.65), "z3", cut=False)
    k.box((0, 0.85, -1.5), (1.0, 0.18, 1.0), "z2")
    k.box((0, 1.05, 1.5), (0.6, 0.25, 0.6), "chrome")
    k.box((0, 0.5, hl - 0.02), (W - 0.6, 0.3, 0.15), "chrome")
    k.box((0.55, 0.7, hl - 0.1), (0.3, 0.12, 0.06), "light", mirror=True)
    k.box((0.65, 0.7, -hl + 0.2), (0.2, 0.2, 0.06), "light", mirror=True)


def glider(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0.1, 0.55, (0.62, -hl + 0.1, hl - 0.1), (0.55, -hl + 0.2, hl - 0.7), "z1", cut=False)
    k.slab(0.55, H, (0.5, -1.2, 0.6), (0.35, -0.8, 0.0), "glass", cut=False)
    G = k.geo
    for z, r in ((G["zf"], G["rf"]), (G["zb"], G["rr"])):
        k.slab(0.05, 0.62, (0.28, z - r - 0.35, z + r + 0.35), (0.25, z - r - 0.2, z + r + 0.15), "z2", cut=False, mirror=hw - 0.27)
    k.slab(0.25, 0.4, (hw - 0.45, -0.8, 0.8), (hw - 0.45, -0.7, 0.6), "z1", cut=False)
    for x in (0.55, -0.55):
        k.slab(0.55, 1.05, (0.03, -hl + 0.1, -hl + 0.9), (0.03, -hl + 0.1, -hl + 0.4), "z2", cut=False)
        k.objs[-1].location.x += x
    k.slab(0.85, 0.9, (0.7, -hl + 0.1, -hl + 0.45), (0.7, -hl + 0.1, -hl + 0.42), "z3", cut=False)
    k.cyl((0, 0.35, -hl), 0.18, 0.2, "z", "glow")
    k.box((0, 0.3, hl - 0.08), (0.9, 0.05, 0.06), "light")
    for z in (G["zf"], G["zb"]):
        k.box((hw - 0.01, 0.35, z), (0.02, 0.05, 0.9), "glow", mirror=True)
    k.arches(pad=0.05, inset=0.18)


def sandstorm(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.45, (0.6, -1.2, 1.3), (0.7, -1.3, 1.6), "z1", cut=False)
    k.slab(0.2, 0.42, (0.45, 1.3, hl), (0.45, 1.6, hl - 0.05), "z1", cut=False)
    k.box((0, 0.5, -1.35), (0.9, 0.55, 0.9), "metal")
    k.cyl((0, 0.85, -1.75), 0.38, 0.12, "z", "dark")
    k.cyl((0, 0.85, -1.82), 0.3, 0.03, "z", "glow")
    r = 0.04
    for x in (0.62, -0.62):
        k.box((x, 0.95, 0.55), (0.07, 1.0, 0.07), "z2")
        k.box((x, 0.95, -0.85), (0.07, 1.0, 0.07), "z2")
        k.box((x, H, -0.15), (0.07, 0.07, 1.4), "z2")
        k.box((x, 0.75, 1.0), (0.07, 0.07, 0.9), "z2")
    k.box((0, H, 0.55), (1.3, 0.07, 0.07), "z2")
    k.box((0, H, -0.85), (1.3, 0.07, 0.07), "z2")
    k.box((0, H + 0.04, -0.15), (1.0, 0.04, 1.2), "dark")
    k.box((0, 0.6, -0.1), (0.7, 0.5, 0.5), "dark")
    G = k.geo
    for z in (G["zf"], G["zb"]):
        k.box((G["wx"] - 0.35, 0.3, z), (0.5, 0.06, 0.08), "metal", mirror=True)
    k.box((0.3, H + 0.08, 0.55), (0.25, 0.12, 0.06), "light", mirror=True)
    k.box((0, 0.3, hl + 0.02), (0.9, 0.1, 0.06), "z3")


def freighter(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, H - 0.05, (hw - 0.02, -hl, 1.1), (hw - 0.06, -hl + 0.05, 0.9), "z1")
    k.slab(0, 0.65, (hw - 0.02, 1.1, hl), (hw - 0.04, 1.1, hl - 0.08), "z1")
    k.slab(0.65, H - 0.05, (hw - 0.04, 1.1, hl - 0.1), (hw - 0.08, 0.9, 1.15), "glass", cut=False)
    k.slab(0.25, H - 0.35, (hw + 0.01, -1.9, 0.7), (hw + 0.01, -1.9, 0.7), "z2", cut=False)
    k.slab(H - 0.05, H + 0.03, (hw - 0.1, -hl + 0.1, 0.85), (hw - 0.12, -hl + 0.15, 0.8), "z3", cut=False)
    k.cyl((0, 0.85, -hl - 0.15), 0.42, 0.4, "z", "metal")
    k.cyl((0, 0.85, -hl - 0.36), 0.3, 0.04, "z", "glow")
    k.box((0, 0.3, hl + 0.06), (W - 0.1, 0.25, 0.1), "z3")
    k.box((0.65, 0.48, hl - 0.01), (0.35, 0.12, 0.06), "light", mirror=True)
    k.box((hw - 0.1, 0.9, -hl + 0.01), (0.12, 0.6, 0.06), "light", mirror=True)
    k.arches()


def inferno(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.55, (0.55, -0.4, hl), (0.5, -0.4, hl - 0.05), "z1", cut=False)
    k.slab(0, 0.7, (hw - 0.05, -hl, -0.4), (hw - 0.05, -hl + 0.1, -0.4), "z1")
    k.slab(0.7, H, (hw - 0.15, -1.1, -0.4), (hw - 0.25, -1.0, -0.6), "glass", cut=False)
    k.slab(H - 0.05, H + 0.02, (hw - 0.25, -1.02, -0.58), (hw - 0.25, -1.0, -0.6), "z1", cut=False)
    k.box((0, 0.75, 0.9), (0.6, 0.45, 1.0), "chrome")
    k.box((0, 1.05, 0.85), (0.4, 0.25, 0.4), "metal")
    for i in range(4):
        z = 0.55 + i * 0.22
        k.cyl((0.36, 0.95, z), 0.05, 0.4, "y", "chrome", mirror=True, verts=10)
    G = k.geo
    k.slab(0.25, 0.42, (0.2, G["zf"] - 0.45, G["zf"] + 0.4), (0.2, G["zf"] - 0.35, G["zf"] + 0.3), "z2", cut=False, mirror=G["wx"])
    k.box((0, 0.5, hl + 0.02), (0.8, 0.4, 0.08), "chrome")
    k.cyl((0.6, 0.6, hl - 0.1), 0.12, 0.08, "z", "light", mirror=True)
    k.box((0.6, 0.45, -hl + 0.02), (0.3, 0.1, 0.06), "light", mirror=True)
    k.cyl((0.45, 0.1, -hl - 0.1), 0.08, 0.4, "z", "chrome", mirror=True)
    k.slab(0, 0.1, (hw + 0.01, -1.0, -0.4), (hw + 0.01, -1.0, -0.4), "z3", cut=False)
    k.arches(pad=0.06)


def monarch(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.62, (hw - 0.02, -hl, hl), (hw, -hl + 0.1, hl - 0.05), "z1")
    k.slab(0.62, H - 0.02, (hw - 0.12, -1.5, 0.5), (hw - 0.28, -1.1, 0.0), "glass", cut=False)
    k.slab(H - 0.04, H, (hw - 0.28, -1.1, 0.0), (hw - 0.28, -1.1, 0.0), "z2", cut=False)
    k.box((hw - 0.15, 0.9, -hl + 0.5), (0.06, 0.6, 1.0), "z2", mirror=True)
    k.cyl((0, 0.75, -hl + 0.3), 0.22, 0.8, "z", "chrome")
    k.cyl((0, 0.75, -hl - 0.11), 0.16, 0.03, "z", "glow")
    k.box((0, 0.3, hl + 0.04), (W - 0.1, 0.25, 0.1), "chrome")
    for x in [i * 0.12 - 0.66 for i in range(12)]:
        k.box((x, 0.32, hl + 0.1), (0.04, 0.18, 0.04), "chrome")
    k.box((0, 0.12, -hl - 0.02), (W - 0.1, 0.12, 0.08), "chrome")
    k.slab(0.62, 0.64, (0.3, 0.6, hl - 0.2), (0.3, 0.6, hl - 0.2), "z3", cut=False)
    k.slab(0.35, 0.42, (hw + 0.01, -2.0, 1.8), (hw + 0.01, -2.0, 1.8), "chrome", cut=False)
    k.box((0.75, 0.45, hl - 0.01), (0.3, 0.12, 0.06), "light", mirror=True)
    k.box((hw - 0.15, 0.6, -hl + 0.02), (0.08, 0.35, 0.06), "light", mirror=True)
    k.arches(pad=0.05)


def apex(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0.08, 0.45, (0.38, -hl + 0.3, 1.2), (0.32, -hl + 0.3, 1.1), "z1", cut=False)
    k.slab(0.1, 0.35, (0.18, 1.2, hl - 0.15), (0.12, 1.2, hl - 0.2), "z1", cut=False)
    k.slab(0.1, 0.45, (0.25, -1.2, 0.4), (0.22, -1.1, 0.35), "z1", cut=False, mirror=0.5)
    k.slab(0.45, 0.85, (0.2, -1.4, -0.4), (0.12, -1.5, -0.9), "z1", cut=False)
    k.cyl((0, 0.82, -0.45), 0.1, 0.25, "z", "dark")
    k.box((0, 0.52, 0.1), (0.4, 0.2, 0.5), "dark")
    k.box((0, 0.08, hl - 0.1), (1.5, 0.04, 0.4), "z2")
    k.box((0.75, 0.18, hl - 0.1), (0.04, 0.24, 0.45), "z2", mirror=True)
    k.box((0, 0.95, -hl + 0.15), (1.2, 0.05, 0.35), "z2")
    k.box((0, 0.8, -hl + 0.15), (1.2, 0.04, 0.25), "z2")
    k.box((0.6, 0.75, -hl + 0.15), (0.04, 0.5, 0.45), "z2", mirror=True)
    k.box((0, 0.6, -hl + 0.25), (0.08, 0.4, 0.08), "metal")
    G = k.geo
    for z in (G["zf"], G["zb"]):
        k.box((G["wx"] / 2, 0.32, z), (G["wx"] - 0.2, 0.04, 0.06), "dark", mirror=True)
    k.box((0, 0.3, -hl + 0.3), (0.12, 0.06, 0.04), "light")
    k.slab(0.42, 0.46, (0.25, -0.5, 0.4), (0.25, -0.5, 0.4), "z3", cut=False, mirror=0.5)


def cabbie(k, L, W, H):
    hl, hw = L / 2, W / 2
    k.slab(0, 0.65, (hw - 0.02, -hl, hl), (hw, -hl + 0.02, hl - 0.03), "z1")
    k.slab(0.65, H - 0.04, (hw - 0.06, -1.6, 0.75), (hw - 0.14, -1.5, 0.3), "glass", cut=False)
    k.slab(H - 0.06, H, (hw - 0.14, -1.5, 0.3), (hw - 0.14, -1.5, 0.3), "z1", cut=False)
    k.slab(0.42, 0.56, (hw + 0.01, -hl + 0.1, hl - 0.1), (hw + 0.01, -hl + 0.1, hl - 0.1), "z2", cut=False)
    k.slab(H, H + 0.28, (0.45, -0.75, -0.35), (0.4, -0.72, -0.38), "z2", cut=False)
    k.box((0, H + 0.14, -0.55), (0.92, 0.2, 0.32), "light")
    for x in (0.45, -0.45):
        k.box((x, 0.35, hl + 0.14), (0.1, 0.55, 0.1), "metal")
    k.box((0, 0.5, hl + 0.2), (1.3, 0.1, 0.1), "metal")
    k.box((0, 0.22, hl + 0.2), (1.3, 0.1, 0.1), "metal")
    k.box((0.65, 0.5, hl - 0.01), (0.35, 0.16, 0.06), "light", mirror=True)
    k.box((0.7, 0.55, -hl + 0.01), (0.3, 0.2, 0.06), "light", mirror=True)
    k.box((0, 0.15, -hl - 0.03), (W - 0.1, 0.18, 0.1), "z3")
    k.slab(0, 0.12, (hw + 0.02, -1.2, 1.2), (hw + 0.02, -1.2, 1.2), "z3", cut=False)
    k.arches()


BUILDERS = {f.__name__: f for f in (vortex, brawler, pip, interceptor, hauler, stomper, glider, sandstorm, freighter,
                                    inferno, monarch, apex, cabbie)}
CLEARANCE = {"stomper": 0.55, "sandstorm": 0.32, "apex": 0.06, "inferno": 0.16, "glider": 0.12}


def build(cid):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    car = CARS[cid]
    k = Kit(car)
    L, W, H = car["body"]
    k.yb = k.geo["ground"] + CLEARANCE.get(cid, 0.2)
    BUILDERS[cid](k, L, W, H)
    return k


def render(k, out):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    sh = scene.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_cavity = True
    sh.cavity_type = "BOTH"
    sh.show_object_outline = True
    sh.show_specular_highlight = True
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (1, 1, 1)
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = 800
    scene.render.resolution_y = 800
    L, W, H = k.car["body"]
    mid = Vector(B(0, k.yb + H / 2, 0))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    views = {
        "q34": (B(L * 0.95, k.yb + H / 2 + L * 0.55, L * 1.25), False, 0),
        "side": (B(12, k.yb + H / 2, 0), True, L * 1.1),
        "front": (B(0, k.yb + H / 2, 12), True, max(W, H) * 1.45),
        "back": (B(0, k.yb + H / 2, -12), True, max(W, H) * 1.45),
    }
    paths = []
    for name, (pos, ortho, osc) in views.items():
        cam.location = pos
        d = mid - Vector(pos)
        cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
        cam.data.type = "ORTHO" if ortho else "PERSP"
        cam.data.ortho_scale = osc or 6.0
        cam.data.lens = 40
        p = os.path.join(out, f"grey_{name}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        paths.append(p)
    return paths


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    outdir = argv[0]
    ids = argv[1:] or list(BUILDERS)
    for cid in ids:
        out = os.path.join(outdir, cid)
        os.makedirs(out, exist_ok=True)
        k = build(cid)
        render(k, out)
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, "grey.glb"), export_apply=True)
        print("built", cid)


if __name__ == "__main__":
    main()
