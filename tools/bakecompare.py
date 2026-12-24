"""A/B of two lightmap bakes (RGBM PNGs from pnpm bake): python3 tools/bakecompare.py <ref.png> <test.png> [out.jpg]

Decodes both to linear light (rgb * a * 8) and prints, over the texels either bake lit: mean luminance of each, the
mean absolute difference and its 95th / 99th percentile (linear and as a share of the reference mean), the same split
into chart borders (within 2 texels of an unlit texel: where a denoiser would smear a seam) and chart interiors, and
each image's grain (mean |texel - 3x3 mean|). With out.jpg: reference | test | 8x difference, display-mapped.
"""
import sys
import numpy as np
from PIL import Image

RANGE = 8.0


def load(p):
    a = np.asarray(Image.open(p).convert("RGBA"), dtype=np.float32) / 255
    return a[..., :3] * a[..., 3:4] * RANGE


def lum(a):
    return a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def box(a, r=1):
    out = np.zeros_like(a)
    n = 0
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out += np.roll(np.roll(a, dy, 0), dx, 1)
            n += 1
    return out / n


def stats(ref_p, test_p, out=None):
    R, T = load(ref_p), load(test_p)
    if R.shape != T.shape:
        raise SystemExit(f"sizes differ: {R.shape} vs {T.shape}")
    lr, lt = lum(R), lum(T)
    lit = (lr > 0) | (lt > 0)
    both = (lr > 0) & (lt > 0)
    unlit = (~both).astype(np.float32)
    border = both & (box(unlit, 2) > 0)
    inner = both & ~border
    d = np.abs(lr - lt)
    mean_r = float(lr[lit].mean())

    def row(m):
        if not m.any():
            return dict(n=0)
        x = d[m]
        return dict(
            n=int(m.sum()),
            mad=float(x.mean()),
            mad_pct=float(x.mean() / mean_r * 100),
            p95_pct=float(np.percentile(x, 95) / mean_r * 100),
            p99_pct=float(np.percentile(x, 99) / mean_r * 100),
            bias_pct=float((lt[m].mean() - lr[m].mean()) / mean_r * 100),
        )

    grain = lambda l: float(np.abs(l - box(l))[inner].mean() / mean_r * 100)
    res = dict(
        mean_ref=mean_r,
        mean_test=float(lt[lit].mean()),
        coverage_diff=int((lr > 0).sum()) - int((lt > 0).sum()),
        all=row(both),
        border=row(border),
        inner=row(inner),
        grain_ref_pct=grain(lr),
        grain_test_pct=grain(lt),
    )
    if out:
        tm = lambda a: np.clip((a / (1 + a)) ** (1 / 2.2), 0, 1)
        diff = np.clip(np.abs(R - T) * 8, 0, 1) ** (1 / 2.2)
        sheet = np.concatenate([tm(R), tm(T), diff], axis=1)
        im = Image.fromarray((sheet * 255).astype(np.uint8))
        im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(out, quality=88)
    return res


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    r = stats(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    f = lambda x: f"{x:.2f}"
    print(f"mean luminance ref {r['mean_ref']:.4f} test {r['mean_test']:.4f}  lit texels differ by {r['coverage_diff']}")
    for k in ("all", "inner", "border"):
        s = r[k]
        if s["n"]:
            print(
                f"{k:7s} {s['n']:8d} texels: mean |diff| {f(s['mad_pct'])}% of mean (p95 {f(s['p95_pct'])}%, p99 {f(s['p99_pct'])}%), bias {f(s['bias_pct'])}%"
            )
    print(f"grain: ref {f(r['grain_ref_pct'])}%  test {f(r['grain_test_pct'])}%")
