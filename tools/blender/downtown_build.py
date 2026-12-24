"""Downtown's Tripo props (assets/env/downtown/<prop>/tripo.glb; tools/dtprops.ts) as arena set pieces:
src/sim/arenas/models/downtown.ts and public/models/arena/downtown.webp. HIRISE's build (hirise_build.py: weld, fit
to the greybox, decimate, rebake the colour, lightmap charts) pointed at Downtown's props and greyboxes.

blender -b --python tools/blender/downtown_build.py -- [--preview <dir>]; then
magick /tmp/opencode/hirise_atlas.png -quality 88 -define webp:alpha-quality=100 public/models/arena/downtown.webp
and npx prettier --write src/sim/arenas/models/downtown.ts
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import downtown_greybox as dg  # noqa: E402
import hirise_build as hb  # noqa: E402

hb.hg = dg
hb.SRC = os.path.join(hb.ROOT, "assets", "env", "downtown")
hb.OUT_TS = os.path.join(hb.ROOT, "src", "sim", "arenas", "models", "downtown.ts")
# prop: drawn triangles, collision triangles, its rectangle in the atlas (512 px cells), extra turn
hb.PROPS = {"statue": (3600, 200, (0, 0, 2, 2), 0), "tree": (1800, 60, (2, 0, 2, 2), 0)}

if __name__ == "__main__":
    hb.main()
    s = open(hb.OUT_TS).read()
    s = s.replace('tex: "hirise"', 'tex: "downtown"')
    s = s.replace(
        "tools/blender/hirise_build.py (HIRISE's Tripo props, docs/arenas.md \"HIRISE\")",
        "tools/blender/downtown_build.py (Downtown's Tripo props: the statue, the square's trees)",
    )
    open(hb.OUT_TS, "w").write(s)
