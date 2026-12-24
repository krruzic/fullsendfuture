"""FULL SEND FUTURE's logo and marks, rebuilt as vector from the chosen Nano Banana 3 direction (runs/brand/, the
owner's brief in docs/style.md "Brand"): the letters are the game's own fonts (Big Shoulders Display 900, Archivo
900 expanded) turned into paths, so the SVGs need no fonts and stay sharp at any size.

  python3 tools/brand.py   -> public/ui2/logo.svg, public/ui2/mark.svg, public/favicon.svg, site/img/logo.svg,
                              site/img/mark.svg; proofs in runs/brand/ (site:shots --only=art makes the PNG icons)
Needs fontTools (+ brotli for woff2); rsvg-convert for the proofs.
"""
import math
import os
import subprocess

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = os.path.join(os.path.dirname(__file__), "..")
INK, PAPER, SIG = "#0a0b0f", "#f2efe8", "#ff5b14"
SLANT = math.tan(math.radians(11))


def font(name, **axes):
    f = TTFont(os.path.join(ROOT, "assets/fonts", name))
    return instancer.instantiateVariableFont(f, axes)


BS = font("BigShouldersDisplay.woff2", wght=900)
AR = font("Archivo.woff2", wght=900, wdth=125)


def text(f, s, x, base, cap, track=0.0, slant=SLANT):
    """Path data for s with its caps `cap` tall, baseline at `base`, slanted forward; returns (d, right edge)."""
    upm = f["head"].unitsPerEm
    capu = f["OS/2"].sCapHeight or upm * 0.7
    k = cap / capu
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f["hmtx"]
    out = []
    for ch in s:
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        # x' = x + k*gx + slant*k*gy ; y' = base - k*gy
        gs[g].draw(TransformPen(pen, (k, 0, slant * k, -k, x, base)))
        out.append(pen.getCommands())
        x += hmtx[g][0] * k + track * cap
    return " ".join(out), x - track * cap


def poly(pts):
    return "M" + " L".join(f"{x:.2f} {y:.2f}" for x, y in pts) + " Z"


def sk(x, y, base):
    """Slant a point about the baseline `base` like the letters."""
    return (x + SLANT * (base - y), y)


def logo(on_dark=True):
    """The wordmark: FULL SEND (paper, a speed cut through it), FUTURE on a signal tab with a forward chevron."""
    top_cap, gap, tab_h, L = 200, 24, 100, 70
    base1 = 24 + top_cap
    da, ra = text(BS, "FULL", L, base1, top_cap, track=0.035)
    db, r1 = text(BS, "SEND", ra + top_cap * 0.12, base1, top_cap, track=0.035)
    t0, t1 = base1 + gap, base1 + gap + tab_h
    tab_l, tab_r = L - 12, r1 - 6
    point = tab_h * 0.40
    mid = (t0 + t1) / 2
    tab = poly([sk(tab_l, t0, t1), sk(tab_r, t0, t1), sk(tab_r + point, mid, t1), sk(tab_r, t1, t1), sk(tab_l, t1, t1)])
    cw, cx = tab_h * 0.28, tab_r + point + 16
    chev = poly([sk(cx, t0, t1), sk(cx + cw, t0, t1), sk(cx + cw + point, mid, t1), sk(cx + cw, t1, t1), sk(cx, t1, t1), sk(cx + point, mid, t1)])
    # FUTURE fills the tab: tracking solved for the width between the tab's left end and its point
    fcap = tab_h * 0.66
    fbase = mid + fcap / 2
    room = (tab_r - tab_l) - 2 * 40
    _, w0 = text(AR, "FUTURE", 0, fbase, fcap)
    track = (room - w0) / (5 * fcap)
    fx = tab_l + 40 + SLANT * (t1 - fbase) - SLANT * fcap / 2
    dF, _ = text(AR, "FUTURE", fx, fbase, fcap, track=track)
    # the speed cut: a thin band rising left to right through FULL SEND, with a tapered spike out past each end
    a = math.tan(math.radians(-5.5))
    y = lambda x: base1 - top_cap * 0.36 + (x - L) * a
    band = 6
    x0, x1 = L - 60, r1 + SLANT * top_cap + 60
    cut = poly([(x0 - 40, y(x0 - 40) - band), (x1 + 40, y(x1 + 40) - band), (x1 + 40, y(x1 + 40) + band), (x0 - 40, y(x0 - 40) + band)])
    sl0 = L + SLANT * (base1 - y(L)) - 4
    sp_l = poly([(sl0 - 70, y(sl0 - 70) + band + 1), (sl0 + 6, y(sl0 + 6) + band + 1), (sl0 + 6, y(sl0 + 6) + band + 15)])
    sr0 = r1 + SLANT * (base1 - y(r1)) - 30
    sp_r = poly([(sr0, y(sr0) - band - 15), (sr0, y(sr0) - band - 1), (sr0 + 100, y(sr0 + 100) - band - 1)])
    W = int(cx + cw + point + 24)
    H = int(t1 + 16)
    top = PAPER if on_dark else INK
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
<defs><mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}"><rect width="{W}" height="{H}" fill="#fff"/><path d="{cut}" fill="#000"/></mask></defs>
<g fill="{top}"><path mask="url(#cut)" d="{da} {db}"/><path d="{sp_l}"/><path d="{sp_r}"/></g>
<path fill="{SIG}" d="{tab}"/><path fill="{SIG}" d="{chev}"/><path fill="{INK}" d="{dF}"/>
</svg>
"""


def mark(bg=SIG, fg=INK, pad=0.0):
    """The compact mark: FSF on a forward-skewed signal plate (square viewBox; pad leaves room round it)."""
    S, m = 256, pad * 256
    inner = S - 2 * m
    _, w1 = text(BS, "FSF", 0, 0, 1, track=0.04)
    cap = min(inner * 0.62, inner * 0.80 / (w1 + SLANT))
    w = w1 * cap + SLANT * cap
    x = (S - w) / 2
    base = S / 2 + cap / 2
    d, _ = text(BS, "FSF", x, base, cap, track=0.04)
    k = inner * 0.13
    plate = poly([(m + k, m), (S - m, m), (S - m - k, S - m), (m, S - m)])
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {S} {S}" width="{S}" height="{S}">
<path fill="{bg}" d="{plate}"/><path fill="{fg}" d="{d}"/>
</svg>
"""


def write(path, s):
    p = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        f.write(s)
    return p


def png(svg, out, w):
    subprocess.run(["rsvg-convert", "-w", str(w), "-o", out, svg], check=True)


if __name__ == "__main__":
    lg = logo()
    write("public/ui2/logo.svg", lg)
    write("site/img/logo.svg", lg)
    mk = mark()
    write("public/ui2/mark.svg", mk)
    write("public/favicon.svg", mk)
    write("site/img/mark.svg", mk)
    # proofs: the logo at 1600 / 300 px, in ink on an accent, and the mark at 256 / 32 / 16
    run = os.path.join(ROOT, "runs/brand")
    os.makedirs(run, exist_ok=True)
    write("runs/brand/logo-ink.svg", logo(on_dark=False))
    png(os.path.join(ROOT, "public/ui2/logo.svg"), f"{run}/logo-1600.png", 1600)
    png(os.path.join(ROOT, "public/ui2/logo.svg"), f"{run}/logo-300.png", 300)
    png(f"{run}/logo-ink.svg", f"{run}/logo-ink-800.png", 800)
    for s in (256, 32, 16):
        png(os.path.join(ROOT, "public/ui2/mark.svg"), f"{run}/mark-{s}.png", s)
    print("public/ui2/logo.svg, mark.svg, public/favicon.svg, site/img/logo.svg, mark.svg written")
