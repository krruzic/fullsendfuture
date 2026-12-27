"""The strip and the numbers of tools/headsweep.ts: headsweep.py <folder of frames> <strip.jpg>"""
import glob
import sys

import numpy as np
from PIL import Image, ImageFilter

frames = sorted(glob.glob(sys.argv[1] + "/*.png"))
ims = [Image.open(f).convert("RGB") for f in frames]
# the floor ahead of the car: soft copies, so texture and snow do not count
soft = np.stack([np.asarray(i.convert("L").filter(ImageFilter.GaussianBlur(5)), dtype=np.float32) for i in ims])
h, w = soft.shape[1:]
zone = soft[:, int(h * 0.36) : int(h * 0.62), int(w * 0.12) : int(w * 0.88)]
# (what never changes, walls and markings, is taken away: only the moving light is left)
light = zone - np.percentile(zone, 20, axis=0)
flip = np.abs(np.diff(zone, axis=0))
turn = np.abs(light[:, :, 12:] - light[:, :, :-12])
print(f"flip {np.percentile(flip, 99.9):.1f}, worst step {flip.mean(axis=(1, 2)).max():.2f} (mean {flip.mean():.2f}); edge {np.percentile(turn, 99.9):.1f}")
pick = [ims[round(k * (len(ims) - 1) / 8)] for k in range(9)]
W = Image.new("RGB", (640 * 3, 360 * 3))
for k, i in enumerate(pick):
    W.paste(i.resize((640, 360), Image.LANCZOS), ((k % 3) * 640, (k // 3) * 360))
W.save(sys.argv[2], quality=88)
