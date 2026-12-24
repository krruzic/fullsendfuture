"""Greyboxes of Downtown's generated props (docs/decisions.md "Polish: Downtown"), at the game's size, rendered for
the Nano Banana concepts (tools/dtprops.ts): Union Square's statue and the square's trees.

blender -b --python tools/blender/downtown_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def statue(k):
    """The statue (src/sim/arenas/props.ts statue(10): its collision stays): a 5 m stepped base, a 3.6 m square
    plinth 3 m tall with a cornice, a striding figure to 9.3 m with one arm raised holding a wheel."""
    k.box("body", "dark", (0, 0.3, 0), (5, 0.6, 5), bevel=0.08)
    k.box("body", "metal", (0, 2.1, 0), (3.6, 3.0, 3.6), bevel=0.06)
    k.box("body", "dark", (0, 2.1, 1.82), (2.2, 1.4, 0.06), bevel=0.02)
    k.box("body", "metal", (0, 3.8, 0), (4.0, 0.4, 4.0), bevel=0.08)
    # the figure: legs apart, coat, head, a raised arm with a steering wheel, the other holding a helmet at the hip
    for sx, sz in ((-0.38, 0.25), (0.38, -0.25)):
        k.box("body", "paint", (sx, 5.1, sz), (0.5, 2.2, 0.55), bevel=0.1)
    k.box("body", "paint", (0, 7.0, 0), (1.5, 1.9, 0.85), bevel=0.2)
    k.ball("body", "paint", (0, 8.45, 0.05), 0.42)
    k.box("body", "paint", (0.95, 8.3, 0.1), (0.4, 2.4, 0.4), bevel=0.1, rot=(0, 0, -0.38))
    k.torus("body", "paint", (1.45, 9.5, 0.1), 0.55, 0.09, axis="z")
    k.box("body", "paint", (-0.95, 6.9, 0.2), (0.4, 2.0, 0.4), bevel=0.1, rot=(0.2, 0, 0.2))
    k.ball("body", "paint", (-1.15, 5.9, 0.45), 0.36)


def tree(k):
    """A street tree for the square's planters: 6 m, a trunk forking at 2.4 m, a broad crown."""
    k.cyl("body", "dark", (0, 1.3, 0), 0.26, 2.6, axis="y", verts=10)
    k.cyl("body", "dark", (0.45, 3.0, 0.1), 0.14, 1.6, axis="y", verts=8, rot=(0, -0.5, 0))
    k.cyl("body", "dark", (-0.4, 3.0, -0.2), 0.14, 1.6, axis="y", verts=8, rot=(0, 0.5, 0))
    k.ball("body", "paint", (0, 4.5, 0), 1.9, s=(1.0, 0.8, 1.0))
    k.ball("body", "paint", (1.0, 3.9, 0.5), 1.2)
    k.ball("body", "paint", (-1.0, 4.0, -0.5), 1.25)
    k.ball("body", "paint", (0.2, 5.3, -0.3), 1.2, s=(1.0, 0.75, 1.0))


PROPS = {"statue": statue, "tree": tree}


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
