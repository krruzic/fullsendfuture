#!/usr/bin/env python3
# Draws what tools/arenaheat.ts measured: a row of maps per arena (where they drive; where they fight and wreck; where they
# stall and back up, and floor nobody used; flights), seen from above with north up, and the table of numbers.
#   python3 tools/arenaheat.py <out.png> <arena> [arena ...] [--dir=runs/tundra4/heat]
import json, sys
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection

args = [a for a in sys.argv[1:] if not a.startswith("--")]
D = next((a[6:] for a in sys.argv if a.startswith("--dir=")), "runs/tundra4/heat")
out, names = args[0], args[1:]
TITLE = {"tundra": "TUNDRA (now)", "stadium": "STADIUM", "downtown": "DOWNTOWN", "station": "STATION",
         "tundra4a": "A  THE LODGE", "tundra4b": "B  THE DOUBLE PIPE", "tundra4c": "C  THE BOILER", "tundra4d": "D  THE SPILLWAY"}
data = [json.load(open(f"{D}/{n}.json")) for n in names]

plt.rcParams.update({"font.family": "sans-serif", "font.size": 12, "text.color": "#e8eef6", "axes.facecolor": "#10141c",
                     "figure.facecolor": "#0a0d13", "savefig.facecolor": "#0a0d13"})
cols = ["where they drive", "where they get hit (glow) and wreck (x)", "floor nobody used (red), stalls (yellow), reversing (blue)", "flights over 0.6 s"]
fig, ax = plt.subplots(len(names), 4, figsize=(24, 5.3 * len(names)), squeeze=False)
for r, (n, d) in enumerate(zip(names, data)):
    F = np.array(d["floor"])
    h, N, C = d["half"], d["n"], d["cell"]
    lim = max(np.abs(F[:, 0]).max(), np.abs(F[:, 2]).max() * 1.35) + 6
    grid = lambda k: np.array(d[k]).reshape(N, N)
    def blur(g):
        k = np.array([1, 2, 1]) / 4
        for a in (0, 1):
            g = np.apply_along_axis(lambda v: np.convolve(v, k, "same"), a, g)
        return g
    for c in range(4):
        a = ax[r][c]
        o = np.argsort(F[:, 1])
        y = (F[o, 1] - F[:, 1].min()) / max(4, np.ptp(F[:, 1]))
        a.scatter(-F[o, 0], F[o, 2], c=plt.cm.gray(0.14 + 0.34 * y), s=9, marker="s", linewidths=0)
        ice = F[F[:, 3] == 1]
        if len(ice) and c != 2:
            a.scatter(-ice[:, 0], ice[:, 2], c="#1d6f8c", s=9, marker="s", linewidths=0)
        ext = (h - N * C, h, -h, -h + N * C)
        # (x runs west: the picture is flipped)
        im = lambda g, cm, lo: a.imshow(np.ma.masked_less(g[:, ::-1], lo), extent=(-(-h + N * C), h, -h, -h + N * C), origin="lower", cmap=cm, alpha=0.85, interpolation="bilinear", vmin=0, vmax=np.percentile(g[g > lo], 97) if (g > lo).any() else 1, zorder=3)
        if c == 0:
            im(blur(grid("drive")), "inferno", 0.25)
        elif c == 1:
            im(blur(grid("hurt")), "inferno", 3)
            W = np.array(d["wrecks"])
            if len(W):
                a.scatter(-W[:, 0], W[:, 2], c="#7ff3ff", marker="x", s=34, zorder=5)
        elif c == 2:
            u = F[F[:, 4] == 0]
            a.scatter(-u[:, 0], u[:, 2], c="#a02626", s=9, marker="s", linewidths=0, zorder=3)
            S, B = np.array(d["stalls"]), np.array(d["backs"])
            if len(S):
                a.scatter(-S[:, 0], S[:, 2], c="#ffd23c", s=8 + S[:, 3] * 14, alpha=0.6, zorder=4, linewidths=0)
            if len(B):
                a.scatter(-B[:, 0], B[:, 2], c="#56a8ff", s=26, marker="v", zorder=5, linewidths=0)
        else:
            L = np.array(d["flights"])
            if len(L):
                seg = [[(-f[0], f[2]), (-f[3], f[5])] for f in L]
                a.add_collection(LineCollection(seg, colors=["#ff7a3c" if f[7] else "#8fb4d8" for f in L], linewidths=1.3, zorder=4))
                a.scatter(-L[:, 3], L[:, 5], c=["#ff7a3c" if f[7] else "#8fb4d8" for f in L], s=16, zorder=5)
        for w in d["weapons"]:
            a.scatter(-w["p"][0], w["p"][2], facecolors="none", edgecolors="#ffffff", s=40, zorder=6, linewidths=1)
        for p in d["powerSpots"]:
            a.scatter(-p[0], p[2], facecolors="none", edgecolors="#6dff8a", s=40, marker="D", zorder=6, linewidths=1)
        a.set_xlim(-lim, lim); a.set_ylim(-lim / 1.3, lim / 1.3); a.set_aspect("equal"); a.set_xticks([]); a.set_yticks([])
        a.set_title((TITLE.get(n, n) + ": " if c == 0 else "") + cols[c] + (" (orange: a fight within 4 s)" if c == 3 else ""), fontsize=12.5, color="#e8eef6")
plt.tight_layout()
plt.savefig(out, dpi=75)

ROWS = [("floor, m2", "floorM2", "{:,.0f}", 1), ("of it ice", "iceFloor", "{:.0f}%", 100), ("time on ice", "iceTime", "{:.0f}%", 100),
        ("floor nobody used", "unusedFloor", "{:.0f}%", 100), ("time 3 m or more up", "high", "{:.0f}%", 100), ("mean speed, m/s", "speed", "{:.1f}", 1),
        ("stalled, s a minute", "stuckPerMin", "{:.1f}", 1), ("times reversing a minute", "backsPerMin", "{:.1f}", 1),
        ("flights a minute", "flightsPerMin", "{:.1f}", 1), ("time in the air", "airShare", "{:.0f}%", 100),
        ("flights that lead to a fight", "fightAfterFlight", "{:.0f}%", 100), ("(any moment that does)", "fightAnyTime", "{:.0f}%", 100),
        ("an enemy in sight", "seen", "{:.0f}%", 100), ("an enemy near and in sight", "near", "{:.0f}%", 100),
        ("kills a minute", "killsPerMin", "{:.2f}", 1), ("pickups a minute", "picksPerMin", "{:.1f}", 1)]
print("| per car | " + " | ".join(TITLE.get(n, n) for n in names) + " |\n|" + " --- |" * (len(names) + 1))
for label, k, f, m in ROWS:
    print(f"| {label} | " + " | ".join(f.format(d["sum"][k] * m) for d in data) + " |")
