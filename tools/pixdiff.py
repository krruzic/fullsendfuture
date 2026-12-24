"""Image diff for tools/pixdiff.ts: pixdiff.py <dirA> <dirB> <out> <tol> <allow> <name.png ...>.
Per picture: largest channel difference, pixels over the tolerance, mean difference, with the pixels within 1 px of
either side's <name>.mask.png (pixels not stable from frame to frame) left out; exit 1 when any picture has more than
<allow> pixels over <tol>. A failing picture gets <out>/<name>.jpg: A | B | difference x16."""
import os
import sys
import numpy as np
from PIL import Image, ImageFilter

da, db, out, tol, allow = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
bad = 0
exact = 0
print(f"{'picture':28} {'max':>4} {'px>' + str(tol):>9} {'%':>8} {'mean':>8} {'masked':>7}")
for name in sys.argv[6:]:
    a = np.asarray(Image.open(f"{da}/{name}").convert("RGB"), dtype=np.int16)
    b = np.asarray(Image.open(f"{db}/{name}").convert("RGB"), dtype=np.int16)
    if a.shape != b.shape:
        print(f"{name:28} SIZE {a.shape} vs {b.shape}  FAIL")
        bad += 1
        continue
    keep = np.ones(a.shape[:2], dtype=bool)
    for d in (da, db):
        m = f"{d}/{name[:-4]}.mask.png"
        if os.path.exists(m):
            im = Image.open(m).convert("L")
            if im.size == (a.shape[1], a.shape[0]):
                keep &= np.asarray(im.filter(ImageFilter.MaxFilter(3))) == 0
    d = np.abs(a - b).max(axis=2) * keep
    mx = int(d.max())
    over = int((d > tol).sum())
    masked = int((~keep).sum())
    if mx == 0:
        exact += 1
    fail = over > allow
    verdict = "FAIL" if fail else "ok" if mx else "identical"
    print(f"{name:28} {mx:4d} {over:9d} {100 * over / d.size:8.4f} {d.mean():8.5f} {masked:7d}  {verdict}")
    if fail:
        bad += 1
        amp = np.clip(np.abs(a - b) * keep[:, :, None] * 16, 0, 255).astype(np.uint8)
        sheet = np.concatenate([a.astype(np.uint8), b.astype(np.uint8), amp], axis=1)
        Image.fromarray(sheet).resize((sheet.shape[1] // 2, sheet.shape[0] // 2), Image.LANCZOS).save(
            f"{out}/{name[:-4]}.jpg", quality=88
        )
n = len(sys.argv) - 6
print(
    f"{n} pictures: {exact} identical, {n - exact - bad} within tolerance, {bad} FAIL"
    + (f" (sheets in {out})" if bad else "")
)
sys.exit(1 if bad else 0)
