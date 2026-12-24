"""Greyboxes of the Dungeon's generated props (docs/arenas.md "Dungeon"), at the game's size, rendered for the Nano
Banana concepts (tools/dunprops.ts): the guardian statue that carries a light, the wheel chandelier and the caged
lantern.

blender -b --python tools/blender/dungeon_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def guardian(k):
    """A robed stone guardian, 3.7 m, holding a glowing crystal up over its head with both hands."""
    k.box("body", "metal", (0, 0.12, 0), (1.7, 0.24, 1.7), bevel=0.04)
    k.cyl("body", "metal", (0, 1.1, 0), 0.72, 1.8, axis="y", verts=12, r2=0.42)
    k.box("body", "metal", (0, 2.2, 0), (1.25, 0.6, 0.62), bevel=0.12)
    k.ball("body", "metal", (0, 2.72, 0.04), 0.3, s=(1, 1.15, 1.05))
    k.box("body", "dark", (0, 2.7, 0.3), (0.3, 0.34, 0.08), bevel=0.02)
    for sx in (-1, 1):
        k.box("body", "metal", (sx * 0.5, 2.78, 0.05), (0.26, 1.0, 0.3), bevel=0.06, rot=(0, 0, sx * 0.32))
        k.box("body", "metal", (sx * 0.3, 0.75, 0.42), (0.22, 1.2, 0.1), bevel=0.02)
    k.box("body", "metal", (0, 3.22, 0.05), (0.62, 0.14, 0.62), bevel=0.03)
    k.cyl("body", "glow", (0, 3.5, 0.05), 0.24, 0.5, axis="y", verts=6, r2=0.06)
    k.cyl("body", "glow", (0.16, 3.42, 0.1), 0.12, 0.3, axis="y", verts=6, r2=0.03)
    k.cyl("body", "glow", (-0.15, 3.4, -0.02), 0.11, 0.26, axis="y", verts=6, r2=0.03)


def chandelier(k):
    """An iron wheel chandelier, 3.2 m across: rim, spokes, a hub, eight glowing crystals, three rods to a top ring."""
    k.torus("body", "metal", (0, 0.35, 0), 1.5, 0.1, axis="y", seg=24)
    k.cyl("body", "metal", (0, 0.35, 0), 0.26, 0.3, axis="y", verts=10)
    k.cyl("body", "metal", (0, 0.08, 0), 0.14, 0.3, axis="y", verts=8, r2=0.02)
    for i in range(4):
        a = i * math.pi / 4
        k.box("body", "metal", (0, 0.35, 0), (3.0, 0.08, 0.1), bevel=0.0, rot=(0, a, 0))
    for i in range(8):
        a = (i + 0.5) * math.pi / 4
        x, z = math.sin(a) * 1.5, math.cos(a) * 1.5
        k.cyl("body", "dark", (x, 0.5, z), 0.17, 0.1, axis="y", verts=8)
        k.cyl("body", "glow", (x, 0.82, z), 0.13, 0.55, axis="y", verts=6, r2=0.03)
    for i in range(3):
        a = i * math.pi * 2 / 3
        x, z = math.sin(a) * 1.5, math.cos(a) * 1.5
        e = Vector((-x, z, 2.15)).to_track_quat("Z", "Y").to_euler()
        k.cyl("body", "metal", (x / 2, 1.42, z / 2), 0.05, 2.62, axis="y", verts=6, rot=tuple(e))
    k.torus("body", "metal", (0, 2.5, 0), 0.18, 0.05, axis="x", seg=12)


def lantern(k):
    """A caged iron lantern, 0.6 x 1.3 x 0.6 m: a hexagonal cage with a glowing core, a cap, a ring on top."""
    k.cyl("body", "metal", (0, 0.2, 0), 0.3, 0.1, axis="y", verts=6)
    k.cyl("body", "metal", (0, 0.08, 0), 0.16, 0.16, axis="y", verts=6, r2=0.03)
    k.cyl("body", "glow", (0, 0.57, 0), 0.2, 0.62, axis="y", verts=6)
    for i in range(6):
        a = i * math.pi / 3
        k.box("body", "metal", (math.sin(a) * 0.27, 0.57, math.cos(a) * 0.27), (0.05, 0.66, 0.05), bevel=0.0, rot=(0, a, 0))
    k.cyl("body", "metal", (0, 0.57, 0), 0.29, 0.05, axis="y", verts=6)
    k.cyl("body", "metal", (0, 1.0, 0), 0.36, 0.24, axis="y", verts=6, r2=0.1)
    k.cyl("body", "metal", (0, 1.14, 0), 0.07, 0.1, axis="y", verts=6)
    k.torus("body", "metal", (0, 1.26, 0), 0.09, 0.03, axis="x", seg=10)


PROPS = {"guardian": guardian, "chandelier": chandelier, "lantern": lantern}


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
