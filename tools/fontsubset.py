"""The TTF fonts as the browser gets them: WOFF2, cut to Latin (assets/fonts/web/). The TTFs in assets/fonts stay the
masters: the python tools draw with them. Everything else about a font is kept (layout features, hinting, metrics, all
axes), so text sets the same. Fails when the game's own texts use a character the full font has and the cut one lacks.
Usage: python3 tools/fontsubset.py   (needs fonttools and brotli; run again after a font changes)"""
import glob
import json
import os

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "assets/fonts")
OUT = os.path.join(SRC, "web")
# Latin (basic, 1, extended A), combining marks (browsers compose the letters a font lacks from them), general
# punctuation, currency, trade mark, arrows, minus and friends
KEEP = [(0x20, 0x7E), (0xA0, 0x17F), (0x300, 0x36F), (0x2010, 0x2044), (0x20A0, 0x20BF), (0x2122, 0x2122)]
KEEP += [(0x2190, 0x2199), (0x2212, 0x221E), (0x2248, 0x2265)]

used = set()
for pat in ("src/**/*.ts", "src/**/*.css", "data/*.json", "index.html"):
    for f in glob.glob(os.path.join(ROOT, pat), recursive=True):
        if "/arenas/models/" not in f:
            used |= set(open(f, encoding="utf8").read())
keep = {c for a, b in KEEP for c in range(a, b + 1)}
os.makedirs(OUT, exist_ok=True)
for path in sorted(glob.glob(os.path.join(SRC, "*.ttf"))):
    font = TTFont(path)
    lost = sorted(c for c in used if ord(c) in font.getBestCmap() and ord(c) not in keep)
    if lost:
        raise SystemExit(f"{os.path.basename(path)}: the game's texts use {json.dumps(lost, ensure_ascii=False)}, which the cut drops")
    o = subset.Options()
    o.flavor = "woff2"
    o.layout_features = ["*"]
    o.name_IDs = ["*"]
    o.name_languages = ["*"]
    o.notdef_outline = True
    o.glyph_names = False
    o.drop_tables = ["DSIG"]
    s = subset.Subsetter(o)
    s.populate(unicodes=keep)
    s.subset(font)
    to = os.path.join(OUT, os.path.basename(path)[:-4] + ".woff2")
    subset.save_font(font, to, o)
    print(f"{os.path.relpath(to, ROOT)}: {os.path.getsize(path)} -> {os.path.getsize(to)}")
