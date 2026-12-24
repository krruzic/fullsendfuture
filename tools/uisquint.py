"""TV-distance squint test for the menu screenshots: every runs/ui/<size>/NN-*.png at 25% (box filter) in one sheet,
runs/ui/<size>/squint.png; every label should still read. Usage: python3 tools/uisquint.py [1080|4k] [outdir: ui]"""
import glob
import sys

from PIL import Image

size = sys.argv[1] if len(sys.argv) > 1 else "1080"
out = sys.argv[2] if len(sys.argv) > 2 else "ui"
fs = sorted(glob.glob(f"runs/{out}/{size}/[0-9][0-9]-*.png"))
ims = [Image.open(f).convert("RGB") for f in fs]
w, h = ims[0].width // 4, ims[0].height // 4
sheet = Image.new("RGB", (w * 3, h * ((len(ims) + 2) // 3)))
for i, im in enumerate(ims):
    sheet.paste(im.resize((w, h), Image.Resampling.BOX), ((i % 3) * w, (i // 3) * h))
sheet.save(f"runs/{out}/{size}/squint.png")
print(f"runs/{out}/{size}/squint.png")
