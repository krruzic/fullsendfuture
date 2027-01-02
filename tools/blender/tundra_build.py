"""Turn Tundra's Tripo props (assets/env/tundra/<prop>/tripo.glb; tools/tundraprops.ts) into arena set pieces:
src/sim/arenas/models/tundra.ts and public/models/arena/tundra.webp (one 2048 atlas, a 1024 quadrant per prop;
alpha < 1 = glowing: the snowcat's work lights).

blender -b --python tools/blender/tundra_build.py -- [--preview <dir>]; then magick /tmp/opencode/tundra_atlas.png
-quality 88 -define webp:alpha-quality=100 public/models/arena/tundra.webp and npx prettier --write
src/sim/arenas/models/tundra.ts. The steps are roadkill_build.py's.
"""
import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import car_build as cb  # noqa: E402
import hirise_build as hb  # noqa: E402
import hirise_greybox as hg  # noqa: E402
import jet_build as jb  # noqa: E402
import tundra_greybox as rg  # noqa: E402

ROOT = hb.ROOT
OUT_TS = os.path.join(ROOT, "src", "sim", "arenas", "models", "tundra.ts")
ATLAS = 2048
# prop: source dir, drawn triangles, collision triangles, bake size, atlas rect (x, y, w, h px from the top left),
# glow threshold (None: nothing glows)
PROPS = {
    "snowcat": ("tundra", 4000, 200, 2048, (0, 0, 1024, 1024), 0.55),
    "sledge": ("tundra", 3800, 160, 2048, (1024, 0, 1024, 1024), None),
    "fueltank": ("tundra", 4600, 180, 2048, (0, 1024, 1024, 1024), None),
    "gondola": ("tundra", 1800, 90, 2048, (1024, 1024, 1024, 1024), 0.5),
}
hg.PROPS.update(rg.PROPS)
# collision: convex hulls of the model's vertices inside each box (prop frame: x right, y up, z forward; lo, hi)
BIG = 99
HULLS = {
    "gondola": [((-BIG, -1, -BIG), (BIG, 2.5, BIG)), ((-BIG, 2.4, -BIG), (BIG, BIG, BIG))],
    "snowcat": [
        ((-BIG, -1, -BIG), (BIG, 1.32, 2.35)),
        ((-BIG, -1, 2.25), (BIG, BIG, BIG)),
        ((-BIG, 1.25, -0.6), (BIG, BIG, 2.35)),
        ((-BIG, 1.25, -BIG), (BIG, BIG, -0.6)),
    ],
    "sledge": [
        ((-BIG, -1, -BIG), (BIG, 0.74, 2.5)),
        ((-BIG, -1, 2.4), (BIG, BIG, BIG)),
        ((-BIG, 0.68, -0.8), (BIG, BIG, 2.5)),
        ((-BIG, 0.68, -BIG), (BIG, BIG, -0.8)),
    ],
    "fueltank": [
        ((-BIG, -1, -BIG), (-0.5, 0.3, BIG)),
        ((0.5, -1, -BIG), (BIG, 0.3, BIG)),
        ((-BIG, 0.26, -2.5), (BIG, BIG, 2.5)),
        ((-BIG, 0.26, 2.4), (BIG, BIG, BIG)),
        ((-BIG, 0.26, -BIG), (BIG, BIG, -2.4)),
    ],
}


def hulls_col(hi, name, target):
    parts = []
    for lo_, hi_ in HULLS[name]:
        bm = bmesh.new()
        for v in hi.data.vertices:
            p = hb.to_prop(v.co)
            if all(lo_[i] <= p[i] <= hi_[i] for i in range(3)):
                bm.verts.new(v.co)
        if len(bm.verts) < 4:
            bm.free()
            continue
        r = bmesh.ops.convex_hull(bm, input=bm.verts)
        junk = list({e for e in r["geom_interior"] + r["geom_unused"] if isinstance(e, bmesh.types.BMVert)})
        bmesh.ops.delete(bm, geom=junk, context="VERTS")
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        parts.append(jb.decimated(o, name + "_h", target // len(HULLS[name]), holes=False))
        bpy.data.objects.remove(o)
    cb.select(*parts)
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def build(name, atlas, preview):
    src, tris, ncol, tex, rect, glow_t = PROPS[name]
    hb.SRC = os.path.join(ROOT, "assets", "env", src)
    hb.TEX = tex
    mn, mx, glow = hb.greybox(name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = hb.import_hi(name, mn, mx, 0)
    t0 = cb.tris_of(hi)
    lo = jb.decimated(hi, name, tris)
    col = hulls_col(hi, name, ncol)
    jb.shade(lo)
    cb.unwrap(lo)
    img = jb.bake(hi, lo, tex)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(tex, tex, 4)
    c = np.clip(px[:, :, :3], 0, 1)
    px[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    px[:, :, :3] = cb.push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    me = lo.data
    uv0 = np.zeros(len(me.loops) * 2)
    me.uv_layers["UVMap"].data.foreach_get("uv", uv0)
    uv0 = uv0.reshape(-1, 2)
    m = hb.glow_mask(lo, uv0, glow, px, glow_t) if glow_t is not None else np.zeros((tex, tex), dtype=bool)
    px[:, :, 3] = np.where(m, 0.0, 1.0)
    x, y, w, h = rect
    small = px.reshape(h, tex // h, w, tex // w, 4).mean((1, 3))
    r0 = ATLAS - (y + h)
    atlas[r0:r0 + h, x:x + w] = small
    lm, island = hb.box_unwrap(lo)
    # hb.arrays maps uvs into a rect given in quarters of the atlas
    quad = (x * 4 / ATLAS, y * 4 / ATLAS, w * 4 / ATLAS, h * 4 / ATLAS)
    body, nv, nt, nc = hb.arrays(lo, col, uv0, lm, island, quad)
    body = body.replace('tex: "hirise"', 'tex: "tundra"')
    print(f"PROP {name}: tris {t0} -> {nt} drawn ({nv} verts), {nc} collision; glow texels {int(m.sum())}")
    if preview:
        os.makedirs(preview, exist_ok=True)
        bpy.data.objects.remove(hi)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(preview, f"{name}.blend"))
    return body


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    atlas = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32)
    atlas[:, :, :3] = 0.4
    atlas[:, :, 3] = 1
    out = (
        "// Generated by tools/blender/tundra_build.py (Tundra's Tripo props: snowcat, cargo sledge, fuel tank):\n"
        "// don't edit. Little-endian base64: pos int16 mm, nrm int8 /127, uv uint16 /65535 (the atlas), lm int16 /500 m\n"
        "// (lightmap chart coordinates), isl uint16 (chart per triangle), idx uint16; col: the collision mesh.\n"
        'import type { MeshModel } from "../../arena.ts";\n'
    )
    for name, p in PROPS.items():
        if not os.path.exists(os.path.join(ROOT, "assets", "env", p[0], name, "tripo.glb")):
            print(f"PROP {name}: no tripo.glb, skipped")
            continue
        body = build(name, atlas, preview)
        out += f"\nexport const {name.upper()}: MeshModel = {{\n{body}}};\n"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    img = bpy.data.images.new("atlas", ATLAS, ATLAS, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels[:] = atlas.ravel()
    png = os.path.join("/tmp/opencode", "tundra_atlas.png")
    img.filepath_raw = png
    img.file_format = "PNG"
    img.save()
    with open(OUT_TS, "w") as f:
        f.write(out)
    print(f"PROP wrote {OUT_TS} ({os.path.getsize(OUT_TS) // 1024} KB) and {png}")


if __name__ == "__main__":
    main()
