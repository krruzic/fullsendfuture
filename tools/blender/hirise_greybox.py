"""Greyboxes of HIRISE's generated props (docs/arenas.md "HIRISE"), at the game's size, rendered for the Nano Banana
concepts (tools/hiprops.ts): the ticket booth, the pay station and the car lift's cage.

blender -b --python tools/blender/hirise_greybox.py -- <prop> <out_dir>
Kit frame (the weapon greybox's): x left, y up, z forward, origin on the ground under the middle.
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
import weapon_greybox as gb  # noqa: E402


def booth(k):
    """A parking attendant's booth: 2.2 x 3.2 m cabin on a kerb island, windows all round, a flat roof with a sign."""
    k.box("body", "dark", (0, 0.14, 0), (2.6, 0.28, 4.6), bevel=0.06)
    k.box("body", "metal", (0, 1.45, 0), (2.1, 2.35, 3.1), bevel=0.05)
    k.box("body", "glow", (0, 1.75, 1.56), (1.6, 0.95, 0.06), bevel=0.0)
    k.box("body", "glow", (0, 1.75, -1.56), (1.6, 0.95, 0.06), bevel=0.0)
    for sx in (-1, 1):
        k.box("body", "glow", (sx * 1.06, 1.75, 0.35), (0.06, 0.95, 1.9), bevel=0.0)
        k.box("body", "dark", (sx * 1.06, 1.25, -1.05), (0.06, 2.0, 0.8), bevel=0.0)
        k.box("body", "paint", (sx * 1.12, 1.2, 0.35), (0.25, 0.08, 1.2), bevel=0.02)
    k.box("body", "paint", (0, 2.72, 0), (2.7, 0.2, 3.8), bevel=0.05)
    k.box("body", "glow", (0, 3.05, 0), (1.9, 0.45, 0.5), bevel=0.03)
    for sz in (-1, 1):
        k.cyl("body", "paint", (0, 0.75, sz * 2.05), 0.16, 0.95, axis="y", verts=12)


def paystation(k):
    """A pay-on-foot machine: 0.9 x 0.6 x 1.9 m cabinet on a plinth, screen, slot panel, a lit header."""
    k.box("body", "dark", (0, 0.08, 0), (1.15, 0.16, 0.85), bevel=0.03)
    k.box("body", "metal", (0, 1.0, 0), (0.9, 1.7, 0.6), bevel=0.04)
    k.box("body", "glow", (0, 1.38, 0.31), (0.55, 0.42, 0.04), bevel=0.0)
    k.box("body", "dark", (0, 0.92, 0.31), (0.62, 0.34, 0.05), bevel=0.01)
    k.box("body", "paint", (0.2, 0.58, 0.31), (0.3, 0.14, 0.06), bevel=0.01)
    k.box("body", "glow", (0, 2.0, 0), (1.0, 0.3, 0.66), bevel=0.03)


def liftcage(k):
    """The car lift's cage: a 10 x 10 m steel deck, corner posts, an overhead frame with lamp bars; open north and
    south (z), low kerb rails east and west (x)."""
    k.box("deck", "metal", (0, -0.2, 0), (10, 0.4, 10), bevel=0.03)
    for sz in (-1, 1):
        k.box("deck", "paint", (0, 0.01, sz * 4.6), (9.4, 0.03, 0.6), bevel=0.0)
    for sx in (-1, 1):
        k.box("frame", "paint", (sx * 4.8, 0.35, 0), (0.3, 0.7, 9.2), bevel=0.03)
        k.box("frame", "metal", (sx * 4.8, 1.0, 0), (0.12, 0.12, 9.2), bevel=0.0)
        for sz in (-1, 1):
            k.box("frame", "metal", (sx * 4.75, 1.9, sz * 4.75), (0.42, 3.8, 0.42), bevel=0.04)
        k.box("frame", "metal", (sx * 4.75, 3.95, 0), (0.42, 0.42, 9.9), bevel=0.04)
    for sz in (-1, 1):
        k.box("frame", "metal", (0, 3.95, sz * 4.75), (9.9, 0.42, 0.42), bevel=0.04)
        k.box("frame", "glow", (0, 3.7, sz * 4.75), (8.6, 0.12, 0.3), bevel=0.0)
    k.box("frame", "metal", (0, 3.95, 0), (9.9, 0.3, 0.3), bevel=0.02)
    for sx in (-1, 1):
        k.box("frame", "glow", (sx * 4.75, 3.7, 0), (0.3, 0.12, 8.6), bevel=0.0)


def _car(k, length, width, body_h, cabin, cabin_h, clear=0.22, wheel=0.33):
    """A parked car: body, cabin (z0, z1 along the body), wheels, lamps."""
    k.box("body", "paint", (0, clear + body_h / 2, 0), (width, body_h, length), bevel=0.12)
    z0, z1 = cabin
    k.box("body", "paint", (0, clear + body_h + cabin_h / 2, (z0 + z1) / 2), (width * 0.86, cabin_h, z1 - z0), bevel=0.16)
    k.box("body", "dark", (0, clear + body_h + cabin_h * 0.5, z1 + 0.02), (width * 0.74, cabin_h * 0.62, 0.06), bevel=0.0)
    k.box("body", "dark", (0, clear + body_h + cabin_h * 0.5, z0 - 0.02), (width * 0.74, cabin_h * 0.62, 0.06), bevel=0.0)
    for sx in (-1, 1):
        k.box("body", "dark", (sx * width * 0.435, clear + body_h + cabin_h * 0.52, (z0 + z1) / 2), (0.05, cabin_h * 0.58, (z1 - z0) * 0.8), bevel=0.0)
        for sz in (-1, 1):
            k.cyl("wheel", "dark", (sx * (width / 2 - 0.1), wheel, sz * length * 0.31), wheel, 0.24, axis="x", verts=18)
        k.box("body", "glow", (sx * width * 0.33, clear + body_h * 0.62, length / 2), (0.36, 0.16, 0.06), bevel=0.0)
        k.box("body", "hazard", (sx * width * 0.33, clear + body_h * 0.66, -length / 2), (0.4, 0.14, 0.06), bevel=0.0)


def sedan(k):
    """A parked saloon: 4.5 x 1.85 x 1.42 m."""
    _car(k, 4.5, 1.85, 0.62, (-1.25, 0.75), 0.58)


def van(k):
    """A parked compact SUV / people carrier: 4.4 x 1.9 x 1.7 m."""
    _car(k, 4.4, 1.9, 0.74, (-2.0, 0.7), 0.74, clear=0.26, wheel=0.36)


PROPS = {"booth": booth, "paystation": paystation, "liftcage": liftcage, "sedan": sedan, "van": van}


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
