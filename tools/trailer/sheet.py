"""Stills on one sheet, each with its label (after a |, the line said over it): sheet.py <out.jpg> <columns> <width> <file=label>..."""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

out, cols, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
cells = [a.split("=", 1) for a in sys.argv[4:]]
font = ImageFont.truetype(os.path.join(os.path.dirname(__file__), "../../assets/fonts/BarlowSemiCondensed-Bold.ttf"), 17)
ims = []
for f, label in cells:
    im = Image.open(f).convert("RGB")
    im = im.resize((w, round(w * im.height / im.width)), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    label, _, line = label.partition("|")
    tw = d.textlength(label, font=font)
    if line:
        lw = d.textlength(line, font=font)
        d.rectangle((0, im.height - 50, lw + 14, im.height - 25), fill=(255, 91, 20))
        d.text((7, im.height - 49), line, font=font, fill=(10, 11, 15))
    d.rectangle((0, im.height - 24, tw + 14, im.height), fill=(10, 11, 15))
    d.text((7, im.height - 23), label, font=font, fill=(242, 239, 232))
    ims.append(im)
h, g = ims[0].height, 4
sheet = Image.new("RGB", (cols * (w + g) + g, -(-len(ims) // cols) * (h + g) + g), (10, 11, 15))
for i, im in enumerate(ims):
    sheet.paste(im, (g + i % cols * (w + g), g + i // cols * (h + g)))
sheet.save(out, quality=88)
