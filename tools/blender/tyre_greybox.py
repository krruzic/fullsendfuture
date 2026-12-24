"""Greybox of the tyre texture sheet (docs/cars.md, Tyres): six flat strips seen from straight above, the guide for the
Nano Banana 3 edit (tools/tyres.py). Top to bottom: stock radials, all-terrain, off-road, slicks, pro slicks (lime
stripes), the sidewall (raised HYPERGRIP lettering and ribs). Each strip is a tread unrolled: x = round the tyre,
y = across the tread (sidewall: y = from the bead up to the shoulder).

blender -b --python tools/blender/tyre_greybox.py -- <out.png>  (committed as assets/tyres/grey.jpg)
"""
import math
import sys

import bpy

W, BAND, GAP = 15.0, 1.2, 0.25
COLORS = {"rubber": (0.06, 0.06, 0.065), "raised": (0.16, 0.16, 0.17), "lime": (0.45, 0.85, 0.1), "letters": (0.5, 0.5, 0.52)}


def mat(name):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*COLORS[name], 1)
    return m


def box(x, y, z, sx, sy, sz, m, rot=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    o = bpy.context.active_object
    o.scale = (sx, sy, sz)
    o.rotation_euler = (0, 0, rot)
    o.data.materials.append(mat(m))
    return o


def band(i):
    """Centre y of band i (0 = top) and a base plate."""
    y = (2.5 - i) * (BAND + GAP)
    box(0, y, -0.05, W, BAND, 0.1, "rubber")
    return y


def stock(y):
    # five ribs between four grooves; the shoulder ribs cut into blocks, sipes across the middle ribs
    edges = [-0.6, -0.36, -0.13, 0.13, 0.36, 0.6]
    for k in range(5):
        a, b = edges[k] + 0.035, edges[k + 1] - 0.035
        if k in (0, 4):
            n = 40
            for j in range(n):
                x = -W / 2 + (j + 0.5) * W / n
                box(x, y + (a + b) / 2, 0.02, W / n - 0.07, b - a, 0.04, "raised")
        else:
            box(0, y + (a + b) / 2, 0.02, W, b - a, 0.04, "raised")
            for j in range(60):
                x = -W / 2 + (j + 0.5) * W / 60
                box(x, y + (a + b) / 2, 0.05, 0.02, (b - a) * 0.9, 0.02, "rubber", rot=0.5)


def allterrain(y):
    n = 22
    for j in range(n):
        x = -W / 2 + (j + 0.5) * W / n
        off = 0.12 if j % 2 else -0.12
        box(x, y + 0.36 + off * 0.3, 0.03, 0.5, 0.42, 0.06, "raised")
        box(x + W / n / 2, y - 0.36 - off * 0.3, 0.03, 0.5, 0.42, 0.06, "raised")
        box(x + W / n / 4, y + off * 0.4, 0.03, 0.34, 0.26, 0.06, "raised", rot=0.3 if j % 2 else -0.3)


def offroad(y):
    n = 14
    for j in range(n):
        x = -W / 2 + (j + 0.5) * W / n
        box(x, y + 0.33, 0.05, 0.55, 0.5, 0.1, "raised", rot=0.25)
        box(x + W / n / 2, y - 0.33, 0.05, 0.55, 0.5, 0.1, "raised", rot=-0.25)
        box(x + W / n / 4, y, 0.05, 0.3, 0.22, 0.1, "raised")


def slick(y, stripes=False):
    box(0, y, 0.0, W, BAND - 0.08, 0.02, "raised")
    if stripes:
        for s in (1, -1):
            box(0, y + s * 0.47, 0.02, W, 0.08, 0.02, "lime")


def sidewall(y):
    box(0, y, 0.0, W, BAND - 0.1, 0.02, "rubber")
    for s in (1, -1):
        box(0, y + s * 0.5, 0.02, W, 0.05, 0.03, "raised")
    for j in range(120):
        x = -W / 2 + (j + 0.5) * W / 120
        if abs(((x + W / 2) % (W / 2)) - W / 4) > 2.6:
            box(x, y + 0.3, 0.02, 0.03, 0.18, 0.02, "raised")
    for cx in (-W / 4, W / 4):
        bpy.ops.object.text_add(location=(cx, y - 0.22, 0.03))
        t = bpy.context.active_object
        t.data.body = "HYPERGRIP"
        t.data.align_x = "CENTER"
        t.data.size = 0.62
        t.data.extrude = 0.02
        t.data.materials.append(mat("letters"))


def main():
    out = sys.argv[sys.argv.index("--") + 1]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stock(band(0))
    allterrain(band(1))
    offroad(band(2))
    slick(band(3))
    slick(band(4), stripes=True)
    sidewall(band(5))
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sh = sc.display.shading
    sh.light = "STUDIO"
    sh.color_type = "MATERIAL"
    sh.show_cavity = True
    sh.background_type = "VIEWPORT"
    sh.background_color = (1, 1, 1)
    sc.render.resolution_x, sc.render.resolution_y = 2048, 1152
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = (0, 0, 20)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 16
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)


main()
