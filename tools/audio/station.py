#!/usr/bin/env python3
"""Builds assets/station (the Station's trains, doors and public address, docs/audio.md "The Station") from the takes in
runs/gen/audio/{station,pa} (tools/audio/station.json) and its two beds into assets/amb; touches nothing else there.
  python3 tools/audio/station.py"""
import glob, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from ambience import BED_LUFS, GEN, PEAK, ROOT, SR, eq, lufs, seam  # noqa: E402
from analyze import load  # noqa: E402
from build import encode, limit, max_momentary, trim  # noqa: E402

RAW, PA, OUT = (os.path.join(ROOT, p) for p in ("runs/gen/audio/station", "runs/gen/audio/pa", "assets/station"))
os.makedirs(OUT, exist_ok=True)
for f in os.listdir(OUT):
    os.remove(os.path.join(OUT, f))
raw = lambda n, mono=True: load(os.path.join(RAW, n + ".mp3"), SR, mono=mono).astype(np.float64)
for n, to in (("hall.0", "station_hall.0"), ("under.0", "station_under.0")):
    a = eq(seam(raw(n, False), 1.5))
    a *= 10 ** ((BED_LUFS - lufs(a)) / 20)
    encode(limit(a, PEAK).reshape(-1), os.path.join(ROOT, "assets/amb", to + ".ogg"), SR, 2, 3)
for n in ("roll.0", "brake.0", "idle.0", "wind.0"):
    a = raw(n)
    # (the steadiest stretch: takes swell in and die away)
    w = int(min(len(a) / SR - 0.2, 6) * SR)
    e = lambda i: np.std([np.sqrt(np.mean(a[i + k:i + k + SR // 4] ** 2)) for k in range(0, w - SR // 4, SR // 4)]) / np.sqrt(np.mean(a[i:i + w] ** 2) + 1e-9)
    i = min(range(0, max(1, len(a) - w), SR // 10), key=e)
    a = seam(a[i:i + w], 0.6)
    F = np.fft.rfftfreq(len(a), 1 / SR)
    if n == "roll.0":
        # weight under it, and the rail joints: two axles, then two more, going round with the loop
        a = np.fft.irfft(np.fft.rfft(a) * (1 + 2.2 / (1 + (F / 95) ** 4)), len(a))
        a /= np.sqrt(np.mean(a ** 2))
        rng = np.random.default_rng(5)
        beat = len(a) / round(len(a) / SR / 1.05)
        for b in range(round(len(a) / beat)):
            for o, g in ((0, 1), (0.13, 0.85), (0.42, 0.9), (0.55, 0.75)):
                k = np.arange(int(0.2 * SR)) / SR
                hit = (np.sin(2 * np.pi * 62 * k) * np.exp(-k * 26) * 2.6 + np.sin(2 * np.pi * 410 * k) * np.exp(-k * 60) * 0.9 + rng.standard_normal(len(k)) * np.exp(-k * 130) * 0.8) * g * (0.85 + 0.3 * rng.random())
                at = (int(b * beat + o * SR) + np.arange(len(k))) % len(a)
                a[at] += hit * 1.5
    if n == "brake.0":
        a = np.fft.irfft(np.fft.rfft(a) * (1 - 0.6 * np.exp(-(np.log2(np.maximum(F, 1) / 3400) / 0.6) ** 2)) / np.sqrt(1 + (F / 7500) ** 4), len(a))
    a *= 10 ** ((-20 - lufs(a)) / 20)
    encode(limit(a, 0.8), os.path.join(OUT, n.split(".")[0] + ".ogg"), SR, 1, 4)
for p in sorted(glob.glob(RAW + "/*.mp3")):
    n = os.path.basename(p)[:-4]
    if n.split(".")[0] in ("hall", "under", "roll", "brake", "idle", "wind"):
        continue
    a = trim(raw(n))
    fo = min(len(a) // 3, int(0.5 * SR))
    a[-fo:] *= np.linspace(1, 0, fo)
    a *= 10 ** ((-14 - max_momentary(a)) / 20)
    encode(limit(a, 0.8), os.path.join(OUT, n.replace(".", "") + ".ogg"), SR, 1, 4)
# the announcements: dry and even (the horns and the room are put on in the game: src/app/audio/station.ts)
for p in sorted(glob.glob(PA + "/*.mp3")):
    n = os.path.basename(p)[:-4]
    if n.startswith("audition"):
        continue
    a = trim(load(p, SR).astype(np.float64))
    a *= 10 ** ((-17 - lufs(a)) / 20)
    encode(limit(a, 0.7), os.path.join(OUT, f"pa_{n}.ogg"), SR, 1, 3)
# the chime: four notes, struck and left to ring
k = np.arange(int(2.6 * SR)) / SR
a = np.zeros(len(k))
for i, f in enumerate((523.25, 659.26, 783.99, 587.33)):
    t = np.maximum(0, k - 0.36 * i)
    a += sum(g * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, g, d in ((1, 1, 2.2), (2, 0.35, 3.4), (3.01, 0.14, 6), (5.4, 0.05, 14))) * np.minimum(1, t / 0.004) * (t > 0)
a *= np.minimum(1, (k[-1] - k) / 0.4)
a *= 10 ** ((-18 - max_momentary(a)) / 20)
encode(limit(a, 0.7), os.path.join(OUT, "chime.ogg"), SR, 1, 4)
# the bell that a train is due, when nothing is said: two notes, lower, short
k = np.arange(int(1.5 * SR)) / SR
a = np.zeros(len(k))
for i, f in enumerate((440.0, 349.23, 440.0, 349.23)):
    t = np.maximum(0, k - 0.24 * i)
    a += sum(g * np.sin(2 * np.pi * f * r * t) * np.exp(-t * d) for r, g, d in ((1, 1, 7), (2.76, 0.4, 14), (5.4, 0.12, 25))) * np.minimum(1, t / 0.003) * (t > 0)
a *= np.minimum(1, (k[-1] - k) / 0.2) * 10 ** ((-18 - max_momentary(a)) / 20)
encode(limit(a, 0.7), os.path.join(OUT, "bell.ogg"), SR, 1, 4)
fs = os.listdir(OUT)
print(len(fs), "files", round(sum(os.path.getsize(os.path.join(OUT, f)) for f in fs) / 1e6, 2), "MB")
