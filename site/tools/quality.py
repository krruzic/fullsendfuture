#!/usr/bin/env python3
"""Old vs new clips at 100%: a frame of each clip as a 2x screen shows it (hero 2120 px wide, the beats 1760: their
size on the 1920 page at device pixel ratio 2, the old ones upscaled by the same lanczos the browser roughly does),
side by side, plus 100% crops of the HUD corner and of the darkest band (banding, blocking).
Usage: python3 site/tools/quality.py [old_dir=runs/site/quality/old] [out=runs/site/quality]
Old clips: copies of site/img/*.mp4 from before (the H.264 ones); new: site/img/<clip>.av1.mp4 and <clip>.mp4."""
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw

OLD = Path(sys.argv[1] if len(sys.argv) > 1 else "runs/site/quality/old")
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "runs/site/quality")
IMG = Path(__file__).resolve().parent.parent / "img"
CLIPS = {"hero": 2120, "wings": 1760, "weapons": 1760, "rules": 1760, "couch": 1760}
OUT.mkdir(parents=True, exist_ok=True)


def frame(clip: Path, t: float, w: int) -> Image.Image:
    png = OUT / f"_{clip.name}.png"
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-ss", str(t), "-i", str(clip), "-frames:v", "1",
         "-vf", f"scale={w}:-2:flags=lanczos", str(png)],
        check=True,
    )
    im = Image.open(png).convert("RGB")
    png.unlink()
    return im


def darkest(im: Image.Image, cw: int, ch: int) -> tuple[int, int]:
    g = im.convert("L").resize((im.width // 16, im.height // 16))
    best, at = 1e9, (0, 0)
    for y in range(0, g.height - ch // 16, 2):
        for x in range(0, g.width - cw // 16, 2):
            m = sum(g.crop((x, y, x + cw // 16, y + ch // 16)).get_flattened_data())
            if m < best:
                best, at = m, (x * 16, y * 16)
    return at


def pair(a: Image.Image, b: Image.Image, label: str, path: Path) -> None:
    out = Image.new("RGB", (a.width + b.width + 12, max(a.height, b.height) + 30), "#0a0b0f")
    out.paste(a, (0, 30))
    out.paste(b, (a.width + 12, 30))
    d = ImageDraw.Draw(out)
    d.text((8, 8), f"OLD  {label}", fill="#ff5b14")
    d.text((a.width + 20, 8), f"NEW  {label}", fill="#ff5b14")
    out.save(path)


for name, w in CLIPS.items():
    old, new = OLD / f"{name}.mp4", IMG / f"{name}.av1.mp4"
    if not old.exists() or not new.exists():
        continue
    a, b = frame(old, 1.5, w), frame(new, 1.5, w)
    h = min(a.height, b.height)
    a, b = a.crop((0, 0, w, h)), b.crop((0, 0, w, h))
    pair(a.resize((w // 2, h // 2)), b.resize((w // 2, h // 2)), f"{name} (half size)", OUT / f"{name}-frame.png")
    cw, ch = 640, 360
    hud = (0, h - ch, cw, h)
    pair(a.crop(hud), b.crop(hud), f"{name} HUD corner, 100%", OUT / f"{name}-hud.png")
    x, y = darkest(b, cw, ch)
    pair(a.crop((x, y, x + cw, y + ch)), b.crop((x, y, x + cw, y + ch)), f"{name} darkest area, 100%", OUT / f"{name}-dark.png")
    print(f"{OUT}/{name}-frame.png, -hud.png, -dark.png")
