#!/usr/bin/env python3
"""The Lodge's avalanche (assets/slide), made from numbers: the siren on the north masts, the crack as the slab lets go, the rumble
of the run (a loop), the wall of it going by, and the muffled settling. No recordings.   python3 tools/audio/slide.py"""
import os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from build import SR, encode, limit, max_momentary  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), "../../assets/slide")
os.makedirs(OUT, exist_ok=True)
R = np.random.default_rng(78)
T = lambda s: np.arange(int(s * SR)) / SR


def shaped(s, f):
    """Noise of s seconds with the spectrum f(Hz); it loops."""
    n = int(s * SR)
    F = np.fft.rfftfreq(n, 1 / SR)
    a = np.fft.irfft(f(np.maximum(F, 1)) * np.exp(2j * np.pi * R.random(len(F))), n)
    return a / np.sqrt(np.mean(a**2))


def slow(s, hz, lo=0.0):
    """A wandering level 0..1 that loops."""
    a = shaped(s, lambda f: (f < hz) * 1.0)
    return lo + (1 - lo) * np.clip(0.5 + 0.28 * a, 0, 1)


def out(name, a, level=-14):
    a = a * 10 ** ((level - max_momentary(a)) / 20)
    encode(limit(a, 0.8), os.path.join(OUT, name + ".ogg"), SR, 1, 3)
    print(name, round(len(a) / SR, 1), "s", os.path.getsize(os.path.join(OUT, name + ".ogg")) // 1024, "KB")


# the siren: a motor horn that winds up and runs down, twice round its rotor's ports
t = T(4.8)
up = np.clip(np.minimum(t / 1.7, (4.8 - t) / 2.6), 0, 1) ** 0.6
ph = 2 * np.pi * np.cumsum(170 + 290 * up) / SR
tone = sum(np.sin(ph * k) / k**1.1 * (1 if k % 2 else 0.5) for k in range(1, 9)) + 0.45 * sum(np.sin(ph * 1.2 * k + 1) / k for k in range(1, 7))
siren = np.tanh(tone * 0.9) * (0.25 + 0.75 * up) * np.minimum(1, np.minimum(t / 0.05, (4.8 - t) / 0.3))
for d, g in ((0.31, 0.35), (0.57, 0.22), (0.93, 0.13)):  # off the mountain
    siren += g * np.roll(siren, int(d * SR))
out("siren", siren, -16)
# the crack: a dry split, a thud you feel, its echoes, grains running after it
t = T(3.2)
crack = R.standard_normal(len(t)) * np.exp(-t * 60) * 2.2
crack += np.sin(2 * np.pi * (34 * t + 9 * (1 - np.exp(-t * 7)))) * np.exp(-t * 3.2) * 3.2
for d, g in ((0.09, 0.7), (0.23, 0.45), (0.52, 0.3), (0.95, 0.2)):
    k = int(d * SR)
    crack[k:] += g * (R.standard_normal(len(t) - k) * np.exp(-t[: len(t) - k] * 22))
crack += shaped(3.2, lambda f: f**-0.9 * (f > 60) / (1 + (f / 1800) ** 4)) * 0.5 * np.clip(t / 0.6, 0, 1) * np.exp(-t * 1.1)
out("crack", crack * np.minimum(1, (3.2 - t) / 0.4), -12)
# the run: weight under 90 Hz, rubble over it, air on top
L = 6.0
rumble = shaped(L, lambda f: f**-0.4 * (f > 24) / (1 + (f / 85) ** 5)) * slow(L, 5, 0.5) * 1.6
rumble += shaped(L, lambda f: f**-0.7 * (f > 90) / (1 + (f / 900) ** 3)) * slow(L, 9, 0.3)
rumble += shaped(L, lambda f: (f > 1500) / (1 + (f / 5000) ** 3)) * slow(L, 3, 0.4) * 0.16
for _ in range(70):
    k, n = R.integers(0, int(L * SR)), int(0.12 * SR)
    hit = np.sin(2 * np.pi * R.uniform(45, 130) * T(0.12)) * np.exp(-T(0.12) * 34) * R.uniform(0.6, 2.2)
    rumble[(k + np.arange(n)) % len(rumble)] += hit
out("rumble", rumble, -14)
# it goes by: swells in, breaks, drags its tail over you
t = T(4.5)
env = np.where(t < 1.1, (t / 1.1) ** 2.2, np.exp(-(t - 1.1) * 1.1))
wall = (shaped(4.5, lambda f: f**-0.55 * (f > 40) / (1 + (f / 2600) ** 2)) + 0.8 * np.sin(2 * np.pi * 41 * t + 2 * np.sin(2 * np.pi * 3.1 * t))) * env
out("wall", wall * np.minimum(1, (4.5 - t) / 0.5), -11)
# it settles: everything muffled, creaks, lumps rolling off
t = T(4.0)
settle = shaped(4.0, lambda f: f**-0.8 * (f > 70) / (1 + (f / 420) ** 4)) * np.exp(-t * 1.3)
for _ in range(26):
    k, n = int(R.uniform(0.1, 3.5) ** 1.1 * SR * 0.9), int(0.16 * SR)
    if k + n < len(settle):
        q = T(0.16)[:n]
        settle[k : k + n] += R.uniform(0.3, 1.3) * np.sin(2 * np.pi * R.uniform(60, 210) * q * (1 - q)) * np.exp(-q * 26) * np.exp(-k / SR * 0.5)
out("settle", settle * np.minimum(1, (4 - t) / 0.8), -17)
