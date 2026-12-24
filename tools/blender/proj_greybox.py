"""Greybox projectiles (docs/weapons.md "Projectiles"): the rounds that fly, in the weapon greybox kit's zones (paint =
the weapon's colour in the game, red in the sheets; glow = emissive, magenta), rendered 4 views each for the Nano
Banana concept sheet (tools/projgen.ts).

blender -b --python tools/blender/proj_greybox.py -- <out_dir> [item ...]
Item frame (the game's): x left, y up, z forward (the nose), origin = the centre. Named points: tip, nozzle, light.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402

gb.COLORS["brass"] = (0.78, 0.55, 0.16)
ITEMS = ["grenade", "rocket", "missile", "casing"]


def fins(k, part, zone, z, r, span, length, n=4, thick=0.014, phase=math.pi / 4):
    for a in range(n):
        ang = a * 2 * math.pi / n + phase
        c = (math.cos(ang) * (r + span / 2), math.sin(ang) * (r + span / 2), z)
        k.box(part, zone, c, (span, thick, length), bevel=0.0, rot=(0, 0, ang))


def grenade(k):
    """A ribbed canister: painted body, dark ribs, rounded metal nose, a fuse cap with the blinking light."""
    k.cyl("body", "paint", (0, 0, 0), 0.16, 0.42, verts=20)
    for z in (-0.13, -0.045, 0.045, 0.13):
        k.torus("body", "dark", (0, 0, z), 0.162, 0.018, seg=20)
    k.ball("body", "metal", (0, 0, 0.21), 0.158, s=(1, 1, 0.55), seg=20)
    k.cyl("body", "dark", (0, 0, -0.235), 0.165, 0.05, verts=20)
    k.cyl("body", "metal", (0, 0, -0.28), 0.085, 0.06, verts=14)
    k.ball("body", "glow", (0, 0, -0.315), 0.045, seg=12)
    k.point("light", (0, 0, -0.33))
    k.point("tip", (0, 0, 0.3))


def rocket(k):
    """The RPG round from the launcher (src/view/weapons.ts `warhead`): a bulbous painted warhead with a chrome
    ogive, a glowing band, a thin motor tube, a flared nozzle and four flip-out tail fins."""
    k.ball("body", "paint", (0, 0, 0.3), 0.17, s=(1, 1, 1.35), seg=20)
    k.cyl("body", "chrome", (0, 0, 0.58), 0.0, 0.24, r2=0.125, verts=16)
    k.torus("body", "glow", (0, 0, 0.2), 0.165, 0.02, seg=18)
    k.cyl("body", "dark", (0, 0, 0.05), 0.065, 0.16, verts=12)
    k.cyl("body", "metal", (0, 0, -0.2), 0.07, 0.5, verts=12)
    k.torus("body", "dark", (0, 0, -0.1), 0.072, 0.012, seg=12)
    k.cyl("body", "dark", (0, 0, -0.49), 0.07, 0.08, r2=0.095, verts=12)
    fins(k, "body", "dark", -0.38, 0.07, 0.13, 0.18)
    k.point("tip", (0, 0, 0.7))
    k.point("nozzle", (0, 0, -0.54))


def missile(k):
    """A sleek guided missile: long white body, a painted band, canards, swept tail fins, a glowing seeker dome."""
    k.cyl("body", "white", (0, 0, -0.05), 0.1, 1.1, verts=16)
    k.cyl("body", "white", (0, 0, 0.6), 0.06, 0.2, r2=0.1, verts=16)
    k.ball("body", "glow", (0, 0, 0.7), 0.062, s=(1, 1, 0.8), seg=14)
    k.cyl("body", "paint", (0, 0, 0.3), 0.103, 0.1, verts=16)
    k.cyl("body", "paint", (0, 0, -0.42), 0.103, 0.06, verts=16)
    fins(k, "body", "dark", 0.4, 0.1, 0.07, 0.1)
    fins(k, "body", "dark", -0.5, 0.1, 0.16, 0.24)
    k.cyl("body", "dark", (0, 0, -0.64), 0.085, 0.08, r2=0.095, verts=14)
    k.cyl("body", "glow", (0, 0, -0.685), 0.06, 0.01, verts=14)
    k.point("tip", (0, 0, 0.75))
    k.point("nozzle", (0, 0, -0.7))


def casing(k):
    """A spent gatling shell casing: brass, a rim and a primer at the back, open at the front."""
    k.cyl("body", "brass", (0, 0, 0.0), 0.04, 0.16, verts=14)
    k.cyl("body", "brass", (0, 0, 0.1), 0.034, 0.04, r2=0.04, verts=14)
    k.torus("body", "brass", (0, 0, -0.078), 0.04, 0.008, seg=14)
    k.cyl("body", "dark", (0, 0, -0.082), 0.014, 0.004, verts=10)
    k.cyl("body", "dark", (0, 0, 0.121), 0.03, 0.004, verts=12)
    k.point("tip", (0, 0, 0.12))


BUILDERS = {"grenade": grenade, "rocket": rocket, "missile": missile, "casing": casing}


def build(item):
    import bpy

    bpy.ops.wm.read_factory_settings(use_empty=True)
    k = gb.Kit(item)
    BUILDERS[item](k)
    return k


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    outdir = argv[0]
    for item in argv[1:] or ITEMS:
        out = os.path.join(outdir, item)
        os.makedirs(out, exist_ok=True)
        k = build(item)
        gb.render(k, out)
        print("built", item, len(k.objs), "prims")


if __name__ == "__main__":
    main()
