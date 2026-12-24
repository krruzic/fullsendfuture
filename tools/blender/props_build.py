"""Turn the shared props' Tripo meshes (assets/env/props/<prop>/tripo.glb; tools/props.ts) into arena set pieces:
src/sim/arenas/models/props.ts and public/models/arena/props.webp (one 4096 x 2048 atlas, a rectangle per prop;
props_lo.webp is the same at half size for phones).

blender -b --python tools/blender/props_build.py -- [--preview <dir>]; then
magick /tmp/opencode/props_atlas.png -quality 88 public/models/arena/props.webp, the same with -resize 50% to
props_lo.webp, and npx prettier --write src/sim/arenas/models/props.ts. The steps are hirise_build.py's (fit per axis
to the greybox's box, decimate, new UVs, the Tripo colour baked, box-projected lightmap charts); `--profile` prints
each prop's size by height (what its collision in src/sim/arenas/props.ts is fitted to).
"""
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import car_build as cb  # noqa: E402
import hirise_build as hb  # noqa: E402
import hirise_greybox as hg  # noqa: E402
import jet_build as jb  # noqa: E402
import props_greybox as pg  # noqa: E402

ROOT = hb.ROOT
OUT_TS = os.path.join(ROOT, "src", "sim", "arenas", "models", "props.ts")
AW, AH = 4096, 2048
# prop: drawn triangles, collision triangles, atlas rect (x, y, w, h px from the top left)
PROPS = {
    "container": (700, 40, (0, 0, 2048, 1024)),
    "wreck": (1200, 110, (2048, 0, 1024, 512)),
    "wreck2": (1300, 150, (2048, 512, 1024, 512)),
    "covered": (700, 110, (3072, 0, 1024, 512)),
    "tyres": (500, 60, (3072, 512, 512, 512)),
    "barrier": (260, 40, (3584, 512, 512, 512)),
    "planter": (2200, 60, (0, 1024, 1024, 1024)),
    "fountain": (2400, 300, (1024, 1024, 1024, 1024)),
}
hg.PROPS.update(pg.PROPS)
# cars: collision as convex hulls of slabs of the model: (y0, y1, z0, z1) in the prop frame (y up, front at +z):
# the body, the cabin above it, and the estate's propped bonnet on its own
HULLS = {
    "wreck": ((-1, 0.8, -9, 9), (0.76, 9, -9, 9)),
    "wreck2": ((-1, 0.88, -9, 9), (0.84, 9, -9, 0.42), (0.84, 9, 0.38, 9)),
    "covered": ((-1, 0.96, -9, 9), (0.92, 9, -9, 9)),
}


def hull_col(hi, name, slabs, target):
    import bmesh

    parts = []
    for y0, y1, z0, z1 in slabs:
        bm = bmesh.new()
        for v in hi.data.vertices:
            if y0 <= v.co.z <= y1 and z0 <= -v.co.y <= z1:
                bm.verts.new(v.co)
        r = bmesh.ops.convex_hull(bm, input=bm.verts)
        junk = list({e for e in r["geom_interior"] + r["geom_unused"] if isinstance(e, bmesh.types.BMVert)})
        bmesh.ops.delete(bm, geom=junk, context="VERTS")
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        parts.append(jb.decimated(o, name + "_h", target // len(slabs), holes=False))
        bpy.data.objects.remove(o)
    cb.select(*parts)
    bpy.ops.object.join()
    return bpy.context.view_layer.objects.active


def profile(o, name):
    """The mesh's extent per 0.1 m of height (Blender z up): x and y half-widths and the largest radius."""
    v = np.array([p.co for p in o.data.vertices])
    print(f"PROFILE {name}: box {v.min(0).round(3)} {v.max(0).round(3)}")
    for z0 in np.arange(0, v[:, 2].max(), 0.1):
        s = v[(v[:, 2] >= z0) & (v[:, 2] < z0 + 0.1)]
        if len(s):
            r = np.hypot(s[:, 0], s[:, 1])
            print(
                f"  y {z0:4.1f}: x {s[:, 0].min():6.2f}..{s[:, 0].max():5.2f}  z {-s[:, 1].max():6.2f}..{-s[:, 1].min():5.2f}"
                f"  r {r.min():5.2f}..{r.max():5.2f}"
            )


def build(name, atlas, preview, prof):
    tris, ncol, rect = PROPS[name]
    x, y, w, h = rect
    tex = max(w, h)
    hb.SRC = os.path.join(ROOT, "assets", "env", "props")
    hb.TEX = tex
    mn, mx, _ = hb.greybox(name)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hi = hb.import_hi(name, mn, mx, 0)
    if prof:
        profile(hi, name)
    t0 = cb.tris_of(hi)
    lo = jb.decimated(hi, name, tris)
    col = hull_col(hi, name + "_col", HULLS[name], ncol) if name in HULLS else jb.decimated(hi, name + "_col", ncol)
    jb.shade(lo)
    cb.unwrap(lo)
    img = jb.bake(hi, lo, tex)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(tex, tex, 4)
    c = np.clip(px[:, :, :3], 0, 1)
    px[:, :, :3] = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    px[:, :, :3] = cb.push_pull(px[:, :, :3], px[:, :, 3] > 0.5)
    px[:, :, 3] = 1.0
    me = lo.data
    uv0 = np.zeros(len(me.loops) * 2)
    me.uv_layers["UVMap"].data.foreach_get("uv", uv0)
    uv0 = uv0.reshape(-1, 2)
    small = px.reshape(h, tex // h, w, tex // w, 4).mean((1, 3))
    r0 = AH - (y + h)
    atlas[r0:r0 + h, x:x + w] = small
    lm, island = hb.box_unwrap(lo)
    # hb.arrays maps uvs into a rect given in quarters of the atlas
    quad = (x * 4 / AW, y * 4 / AH, w * 4 / AW, h * 4 / AH)
    body, nv, nt, nc = hb.arrays(lo, col, uv0, lm, island, quad)
    body = body.replace('tex: "hirise"', 'tex: "props"')
    print(f"PROP {name}: tris {t0} -> {nt} drawn ({nv} verts), {nc} collision")
    if preview:
        os.makedirs(preview, exist_ok=True)
        bpy.data.objects.remove(hi)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(preview, f"{name}.blend"))
    return body


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None
    atlas = np.zeros((AH, AW, 4), dtype=np.float32)
    atlas[:, :, :3] = 0.4
    atlas[:, :, 3] = 1
    out = (
        "// Generated by tools/blender/props_build.py (the props every arena shares: wrecks, tyres, containers,\n"
        "// barriers...): don't edit. Little-endian base64: pos int16 mm, nrm int8 /127, uv uint16 /65535 (the atlas),\n"
        "// lm int16 /500 m (lightmap chart coordinates), isl uint16 (chart per triangle), idx uint16; col: the\n"
        "// collision mesh.\n"
        'import type { MeshModel } from "../../arena.ts";\n'
    )
    for name in PROPS:
        if not os.path.exists(os.path.join(ROOT, "assets", "env", "props", name, "tripo.glb")):
            print(f"PROP {name}: no tripo.glb, skipped")
            continue
        body = build(name, atlas, preview, "--profile" in argv)
        out += f"\nexport const {name.upper()}: MeshModel = {{\n{body}}};\n"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    img = bpy.data.images.new("atlas", AW, AH, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels[:] = atlas.ravel()
    png = os.path.join("/tmp/opencode", "props_atlas.png")
    img.filepath_raw = png
    img.file_format = "PNG"
    img.save()
    with open(OUT_TS, "w") as f:
        f.write(out)
    print(f"PROP wrote {OUT_TS} ({os.path.getsize(OUT_TS) // 1024} KB) and {png}")


if __name__ == "__main__":
    main()
