#!/usr/bin/env python3
# Car look numbers from tools/carlook.ts shots (runs/carlook/<tag>/): for every car sample, its painted pixels (the
# code-colour masks, eroded off the edges) measured in OKLab against the paint's swatch: lightness, chroma kept
# (median / p90 over the swatch's), hue shift, highlight share (L > 0.9), range (p95 - p5 L: flat vs glossy).
# Usage: python3 tools/carlook.py <tag> [<before-tag>]  -> runs/carlook/<tag>/report.{json,md} (+ deltas); with a
# before tag also the before / after sheets runs/carlook/sheet-{cars,results,title,game}.jpg (before left / top).
import json
import sys

import numpy as np
from PIL import Image

PALETTE = {
    "red": "#d81818", "orange": "#ff6a10", "yellow": "#ffc820", "lime": "#8fe020", "green": "#10a040",
    "teal": "#10b0a0", "cyan": "#20c8ff", "blue": "#1848e0", "navy": "#16226a", "purple": "#7a30d0",
    "magenta": "#e02890", "pink": "#ff80b0", "white": "#f0f0f0", "silver": "#a8aeb8", "gunmetal": "#3a3e46",
    "black": "#141416",
}
CODES = {"z1": ((1, 0, 1), (0, 1, 0)), "z2": ((1, 1, 0), (0, 0, 1)), "z3": ((0, 0, 1), (1, 1, 0)), "liv": ((0, 1, 1), (1, 0, 0))}


def oklab(srgb):
    c = np.asarray(srgb, dtype=np.float64)
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
    m2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
    lms = np.cbrt(lin @ m1.T)
    return lms @ m2.T


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def erode(m, n=2):
    for _ in range(n):
        e = m.copy()
        e[1:, :] &= m[:-1, :]
        e[:-1, :] &= m[1:, :]
        e[:, 1:] &= m[:, :-1]
        e[:, :-1] &= m[:, 1:]
        m = e
    return m


def mask_of(a, b, code):
    ca, cb = code
    m = np.ones(a.shape[:2], bool)
    for k in range(3):
        m &= (a[..., k] > 0.45) if ca[k] else (a[..., k] < 0.25)
        m &= (b[..., k] > 0.45) if cb[k] else (b[..., k] < 0.25)
    return erode(m)


def measure(pix, swatch):
    lab = oklab(pix)
    L = lab[:, 0]
    C = np.hypot(lab[:, 1], lab[:, 2])
    s = oklab(hexrgb(PALETTE[swatch]))
    sC = float(np.hypot(s[1], s[2]))
    out = {
        "n": int(len(L)),
        "L50": float(np.median(L)), "swL": float(s[0]),
        "C50": float(np.median(C)), "C90": float(np.percentile(C, 90)), "swC": sC,
        "hi": float((L > 0.9).mean()), "range": float(np.percentile(L, 95) - np.percentile(L, 5)),
        "L95": float(np.percentile(L, 95)),
    }
    if sC > 0.05:
        out["keep50"] = out["C50"] / sC
        out["keep90"] = out["C90"] / sC
        h = np.arctan2(lab[:, 2], lab[:, 1])
        sh = np.arctan2(s[2], s[1])
        d = np.angle(np.exp(1j * (h - sh)))
        w = C / max(1e-6, C.sum())
        out["dhue"] = float(np.degrees((d * w).sum()))
    return out


def run(tag):
    d = f"runs/carlook/{tag}"
    samples = json.load(open(f"{d}/samples.json"))
    imgs = {}

    def img(p):
        if p not in imgs:
            imgs[p] = np.asarray(Image.open(p).convert("RGB"), dtype=np.float64) / 255
        return imgs[p]

    rows = []
    for s in samples:
        n, a, b = img(f"{d}/{s['shot']}.png"), img(f"{d}/{s['mask']}.A.png"), img(f"{d}/{s['mask']}.B.png")
        x, y, w, h = [int(round(v)) for v in s["rect"]]
        x0, y0 = max(0, x), max(0, y)
        crop = (slice(y0, y + h), slice(x0, x + w))
        r = {"where": s["where"], "car": s["car"], "paint": s["paint"]}
        for z, zone in (("z1", s["zones"][0]), ("z2", s["zones"][1]), ("liv", s["zones"][1])):
            m = mask_of(a[crop], b[crop], CODES[z])
            if m.sum() > 40:
                r[z] = measure(n[crop][m], zone)
        rows.append(r)
    return rows


def summary(rows):
    out = {}
    for r in rows:
        for z, tag in (("z1", ""), ("liv", " livery")):
            if z in r:
                out.setdefault((r["where"], r["paint"] + tag), []).append(r[z])
    res = {}
    for (w, p), ms in sorted(out.items()):
        g = lambda f: float(np.mean([m[f] for m in ms if f in m])) if any(f in m for m in ms) else None
        res[f"{w}/{p}"] = {f: g(f) for f in ("L50", "swL", "C50", "swC", "keep50", "keep90", "dhue", "hi", "range", "L95")}
        res[f"{w}/{p}"]["n"] = len(ms)
    return res


def table(res, before=None):
    lines = ["| where / paint | n | L50 (swatch) | chroma kept p50 / p90 | hue shift | highlights | L range |",
             "| --- | --- | --- | --- | --- | --- | --- |"]
    f = lambda v, fmt="{:.2f}": "-" if v is None else fmt.format(v)
    for k, v in res.items():
        b = before.get(k) if before else None
        delta = lambda key, fmt="{:+.2f}": "" if not b or b.get(key) is None or v.get(key) is None else f" ({fmt.format(v[key] - b[key])})"
        lines.append(
            f"| {k} | {v['n']} | {f(v['L50'])}{delta('L50')} ({f(v['swL'])}) | {f(v['keep50'])}{delta('keep50')} / "
            f"{f(v['keep90'])}{delta('keep90')} | {f(v['dhue'], '{:+.0f}')} | {f(v['hi'], '{:.1%}')}{delta('hi', '{:+.1%}')} | "
            f"{f(v['range'])}{delta('range')} |"
        )
    return "\n".join(lines)


def sheets(after, before):
    """Before / after contact sheets of the same shots."""
    import os

    d = "runs/carlook"
    have = lambda t, n: os.path.exists(f"{d}/{t}/{n}.png")
    groups = {
        # car select: the car band of a few shots (four cars each), before over after
        "cars": ([f"cars-{k:02d}" for k in (0, 3, 6, 9, 13, 17, 21, 24)], (60, 140, 1860, 470), 1),
        "results": ([n[:-4] for n in sorted(os.listdir(f"{d}/{after}")) if n.startswith("results-") and n.count(".") == 1],
                    (0, 0, 1010, 1024), 2),
        "title": ([f"title-{a}-0" for a in ("stadium", "melee", "roadkill")], (0, 0, 1920, 1080), 3),
        "game": ([f"game-{a}-{m}" for a in ("stadium", "melee", "roadkill") for m in (0, 1)], (0, 0, 1920, 1080), 2),
    }
    for g, (names, box, cols) in groups.items():
        names = [n for n in names if have(after, n) and have(before, n)]
        if not names:
            continue
        w, h = box[2] - box[0], box[3] - box[1]
        sc = min(1.0, 1800 / (w * cols * (1 if g == "cars" else 2)))
        tw, th = int(w * sc), int(h * sc)
        pair = (tw, th * 2 + 6) if g == "cars" else (tw * 2 + 6, th)
        rows = (len(names) + cols - 1) // cols
        img = Image.new("RGB", (pair[0] * cols + 10 * (cols - 1), pair[1] * rows + 10 * (rows - 1)), (0, 0, 0))
        for i, n in enumerate(names):
            x, y = (i % cols) * (pair[0] + 10), (i // cols) * (pair[1] + 10)
            b = Image.open(f"{d}/{before}/{n}.png").convert("RGB").crop(box).resize((tw, th), Image.LANCZOS)
            a = Image.open(f"{d}/{after}/{n}.png").convert("RGB").crop(box).resize((tw, th), Image.LANCZOS)
            img.paste(b, (x, y))
            img.paste(a, (x, y + th + 6) if g == "cars" else (x + tw + 6, y))
        img.save(f"{d}/sheet-{g}.jpg", quality=88)
        print(f"{d}/sheet-{g}.jpg")


if __name__ == "__main__":
    tag = sys.argv[1]
    rows = run(tag)
    res = summary(rows)
    before = None
    if len(sys.argv) > 2:
        before = summary(run(sys.argv[2]))
    json.dump({"rows": rows, "summary": res}, open(f"runs/carlook/{tag}/report.json", "w"), indent=1)
    t = table(res, before)
    open(f"runs/carlook/{tag}/report.md", "w").write(t + "\n")
    print(t)
    if len(sys.argv) > 2:
        sheets(tag, sys.argv[2])
