"""Greyboxes of Road Kill's generated props (docs/handoff/polish-roadkill.md), at the size of their collision in the
arena (src/sim/arenas/props.ts tankerTruck, the gas station's pump islands in battle.ts), rendered for the Nano Banana
concepts (tools/rkprops.ts).

blender -b --python tools/blender/roadkill_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def tanker(k):
    """A fuel tanker: a cab-over tractor (cab at +z) and a 12.8 m round tank on one chassis, 17 x 2.6 x 3.6 m."""
    k.box("chassis", "dark", (0, 0.9, 0), (2.2, 0.4, 17), bevel=0.04)
    k.box("cab", "paint", (0, 2.25, 6.6), (2.5, 2.3, 3.2), bevel=0.25)
    k.box("cab", "dark", (0, 2.75, 8.2), (2.1, 0.85, 0.06), bevel=0.0)
    k.box("cab", "dark", (0, 1.75, 8.2), (1.5, 0.7, 0.06), bevel=0.0)
    k.box("cab", "metal", (0, 1.2, 8.15), (2.5, 0.4, 0.2), bevel=0.04)
    for sx in (-1, 1):
        k.box("cab", "dark", (sx * 1.25, 2.75, 7.0), (0.06, 0.8, 1.4), bevel=0.0)
        k.box("cab", "glow", (sx * 0.95, 1.6, 8.2), (0.36, 0.3, 0.06), bevel=0.0)
        k.cyl("cab", "chrome", (sx * 1.0, 2.6, 4.82), 0.09, 1.9, axis="y", verts=10)
        k.box("tank", "metal", (sx * 1.0, 1.45, -2.5), (0.5, 0.7, 2.6), bevel=0.04)
        k.box("tank", "hazard", (sx * 0.8, 1.25, -8.42), (0.5, 0.2, 0.06), bevel=0.0)
        for z in (-7, -5.6, 1.5, 6.6):
            k.cyl("wheel", "dark", (sx * 1.1, 0.5, z), 0.5, 0.36, axis="x", verts=18)
    k.cyl("tank", "white", (0, 2.3, -2), 1.3, 12.0, axis="z", verts=24)
    for sz in (-1, 1):
        k.ball("tank", "white", (0, 2.3, -2 + sz * 6.0), 1.3, s=(1, 1, 0.3), seg=24)
    for i in range(3):
        k.cyl("tank", "metal", (0, 3.58, -6 + i * 4), 0.35, 0.16, axis="y", verts=14)
    k.box("tank", "metal", (0, 3.62, -2), (0.6, 0.05, 11), bevel=0.0)
    k.box("tank", "paint", (0, 2.3, -2), (2.64, 0.5, 11.6), bevel=0.0)
    k.box("chassis", "metal", (0, 0.95, -8.4), (2.5, 0.35, 0.18), bevel=0.03)


def pump(k):
    """A fuel pump island: a 1.2 x 3 m kerb with two dispensers back to back along it, 1.8 m tall."""
    k.box("island", "white", (0, 0.09, 0), (1.2, 0.18, 3.0), bevel=0.05)
    for sz in (-1, 1):
        z = sz * 0.62
        k.box("pump", "paint", (0, 0.95, z), (0.62, 1.5, 0.85), bevel=0.04)
        k.box("pump", "glow", (0, 1.72, z), (0.72, 0.16, 0.95), bevel=0.02)
        for sx in (-1, 1):
            k.box("pump", "glow", (sx * 0.32, 1.35, z), (0.03, 0.34, 0.55), bevel=0.0)
            k.box("pump", "dark", (sx * 0.33, 0.8, z), (0.06, 0.55, 0.3), bevel=0.01)
        k.cyl("island", "hazard", (0, 0.55, sz * 1.36), 0.09, 0.75, axis="y", verts=10)
    k.box("island", "dark", (0, 0.5, 0), (0.42, 0.66, 0.3), bevel=0.03)


PROPS = {"tanker": tanker, "pump": pump}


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
