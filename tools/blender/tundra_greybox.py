"""Greyboxes of Tundra's generated props (docs/handoff/quality2-tundra.md), at the size of their collision in the
arena (src/sim/arenas/tundraYard.ts), rendered for the Nano Banana concepts (tools/tundraprops.ts).

blender -b --python tools/blender/tundra_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def snowcat(k):
    """A tracked snowcat: two track pods, a cab forward (+z), a cargo deck behind, a blade in front; 3 x 3 x 6.6 m."""
    for sx in (-1, 1):
        k.box("track", "dark", (sx * 1.1, 0.55, -0.2), (0.75, 1.1, 5.6), bevel=0.3)
        for z in (-2.4, -1.2, 0, 1.2, 2.0):
            k.cyl("track", "metal", (sx * 1.5, 0.5, z), 0.34, 0.06, axis="x", verts=14)
        k.box("body", "paint", (sx * 1.1, 1.18, -0.2), (0.85, 0.12, 5.2), bevel=0.03)
        k.box("cab", "dark", (sx * 1.06, 2.25, 0.9), (0.06, 0.8, 1.5), bevel=0.0)
        k.box("cab", "glow", (sx * 0.7, 3.02, 2.0), (0.34, 0.2, 0.12), bevel=0.02)
        k.box("blade", "metal", (sx * 0.7, 0.8, 2.75), (0.14, 0.2, 0.9), bevel=0.02)
    k.box("body", "paint", (0, 1.2, -0.2), (1.6, 0.6, 5.2), bevel=0.05)
    k.box("cab", "paint", (0, 2.15, 0.9), (2.1, 1.5, 2.3), bevel=0.2)
    k.box("cab", "dark", (0, 2.3, 2.06), (1.8, 0.85, 0.06), bevel=0.0)
    k.box("cab", "dark", (0, 2.3, -0.26), (1.5, 0.7, 0.06), bevel=0.0)
    k.box("cab", "white", (0, 2.95, 0.9), (2.2, 0.12, 2.4), bevel=0.04)
    k.cyl("cab", "hazard", (0, 3.12, 0.3), 0.12, 0.2, axis="y", verts=10)
    k.box("deck", "metal", (0, 1.56, -1.9), (2.1, 0.1, 2.2), bevel=0.02)
    k.box("deck", "white", (-0.3, 2.0, -1.9), (1.1, 0.8, 1.4), bevel=0.03)
    k.cyl("deck", "paint", (0.65, 2.05, -2.3), 0.3, 0.9, axis="y", verts=14)
    k.box("blade", "hazard", (0, 0.7, 3.25), (3.0, 1.0, 0.16), bevel=0.04)


def sledge(k):
    """A cargo sledge: steel runners, a timber deck, crates under a cargo net, four fuel drums, a tow bar; 2.3 x 1.9 x 5.8 m."""
    for sx in (-1, 1):
        k.box("runner", "metal", (sx * 0.95, 0.12, 0), (0.16, 0.24, 5.0), bevel=0.05)
        k.box("runner", "metal", (sx * 0.95, 0.3, 2.6), (0.16, 0.2, 0.5), bevel=0.05, rot=(-0.6, 0, 0))
        for z in (-1.8, 0, 1.8):
            k.box("runner", "metal", (sx * 0.95, 0.4, z), (0.1, 0.34, 0.1), bevel=0.0)
        k.box("tow", "metal", (sx * 0.45, 0.4, 2.9), (0.06, 0.06, 1.3), bevel=0.0, rot=(0, -sx * 0.32, 0))
    k.box("deck", "white", (0, 0.62, 0), (2.2, 0.12, 4.8), bevel=0.02)
    k.box("cargo", "white", (0, 1.2, 0.7), (1.9, 1.04, 2.4), bevel=0.06)
    k.box("cargo", "hazard", (0, 1.24, 0.7), (1.96, 0.1, 2.46), bevel=0.0)
    k.box("cargo", "white", (-0.3, 1.82, 0.5), (1.1, 0.24, 1.5), bevel=0.05)
    for sx in (-1, 1):
        for z in (-1.3, -2.0):
            k.cyl("drum", "paint", (sx * 0.55, 1.13, z), 0.31, 0.9, axis="y", verts=16)


def fueltank(k):
    """A fuel tank on a skid: a horizontal round tank on two steel skids, a hazard band, a filler dome, a pump box and
    a ladder at one end; 2.5 x 2.8 x 6 m."""
    for sx in (-1, 1):
        k.box("skid", "metal", (sx * 0.85, 0.12, 0), (0.2, 0.24, 6.0), bevel=0.06)
    for z in (-1.8, 1.8):
        k.box("skid", "metal", (0, 0.5, z), (2.1, 0.55, 0.3), bevel=0.03)
    k.cyl("tank", "white", (0, 1.7, 0), 1.2, 4.6, axis="z", verts=24)
    for sz in (-1, 1):
        k.ball("tank", "white", (0, 1.7, sz * 2.3), 1.2, s=(1, 1, 0.3), seg=24)
    k.box("tank", "paint", (0, 1.7, 0), (2.44, 0.5, 4.4), bevel=0.0)
    k.cyl("tank", "metal", (0, 2.95, 0.6), 0.34, 0.2, axis="y", verts=14)
    k.box("tank", "metal", (0, 2.92, -0.4), (0.5, 0.05, 3.0), bevel=0.0)
    k.box("pump", "hazard", (0, 0.75, -2.72), (1.3, 1.0, 0.5), bevel=0.04)
    k.box("pump", "dark", (0.2, 0.8, -2.98), (0.5, 0.4, 0.04), bevel=0.0)
    k.box("ladder", "metal", (-0.85, 1.5, 2.72), (0.06, 2.9, 0.06), bevel=0.0)
    k.box("ladder", "metal", (-0.35, 1.5, 2.72), (0.06, 2.9, 0.06), bevel=0.0)


def gondola(k):
    """A six-seat gondola cabin on its hanger: 2 x 4.6 x 3 m, the grip at the top."""
    k.box("cab", "paint", (0, 0.62, 0), (1.9, 1.0, 2.9), bevel=0.3)
    k.box("cab", "glow", (0, 1.5, 0), (1.96, 0.8, 2.96), bevel=0.3)
    k.box("cab", "paint", (0, 2.1, 0), (1.9, 0.46, 2.9), bevel=0.2)
    k.box("cab", "white", (0, 2.36, 0), (1.7, 0.16, 2.6), bevel=0.06)
    k.box("cab", "dark", (0, 0.12, 0), (1.5, 0.24, 2.5), bevel=0.08)
    for z in (-0.5, 0.5):
        for sx in (-1, 1):
            k.box("cab", "paint", (sx * 0.95, 1.5, z), (0.1, 0.9, 0.1), bevel=0.0)
    for z in (-0.3, 0, 0.3):
        k.box("rack", "metal", (1.06, 1.2, z), (0.06, 1.7, 0.08), bevel=0.0)
    k.box("arm", "metal", (0, 2.9, 0), (0.14, 1.1, 0.14), bevel=0.03)
    k.box("arm", "metal", (-0.3, 3.5, 0), (0.7, 0.14, 0.14), bevel=0.03)
    k.box("arm", "metal", (-0.6, 3.95, 0), (0.14, 1.0, 0.14), bevel=0.03)
    k.box("grip", "metal", (-0.3, 4.42, 0), (0.7, 0.2, 0.5), bevel=0.04)


PROPS = {"gondola": gondola, "snowcat": snowcat, "sledge": sledge, "fueltank": fueltank}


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
