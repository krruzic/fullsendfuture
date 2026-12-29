"""A film's sound from its plan (render.ts writes it): the score, the game's own effects where the takes' logs say things
happened (slowed with the picture), its engines (engines.ts), and what a cut needs made here from nothing but noise and
sines: whooshes, risers, hits, a bad line, a crowd, an ice-cream van's chimes (our own eight bars). Then to -14 LUFS with
peaks under -1 dBTP.  Usage: sound.py <plan.json> <takes> <out.wav>"""
import json
import os
import re
import subprocess
import sys

import numpy as np

R = 48000
ROOT = os.path.join(os.path.dirname(__file__), "../../..")
planf, takes, out = sys.argv[1:4]
P = json.load(open(planf))
FPS, BEAT = P["fps"], P["beat"]
N = int(P["frames"] / FPS * R)
M = P["marks"]
rng = np.random.default_rng(49)
main = P["name"] == "trailer"


def load(p):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ar", str(R), "-ac", "2", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, 2).astype(np.float64)


sfx = {}
for f in sorted(os.listdir(f"{ROOT}/assets/sfx")):
    sfx.setdefault(f.split(".")[0], []).append(f"{ROOT}/assets/sfx/{f}")
cache = {}


def sound(name, k=0):
    p = sfx[name][k % len(sfx[name])]
    if p not in cache:
        cache[p] = load(p)
    return cache[p]


bus = {k: np.zeros((N, 2)) for k in ("music", "fx", "made", "engine")}
duck = np.ones(N)


def put(b, x, t, gain=1.0, pan=0.0, rate=1.0, fade=0.0):
    """x at t seconds; rate under 1 is slower and lower."""
    if x.ndim == 1:
        x = np.stack([x, x], 1)
    if abs(rate - 1) > 0.02:
        at = np.arange(0, len(x) - 1, rate)
        x = np.stack([np.interp(at, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)
    i = int(t * R)
    if i < 0:
        x, i = x[-i:], 0
    x = x[: max(0, N - i)]
    if not len(x):
        return
    x = x * gain
    if fade:
        k = min(len(x), int(fade * R))
        x[-k:] *= np.linspace(1, 0, k)[:, None]
    bus[b][i : i + len(x)] += x * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 1.414


def dip(t, depth, back):
    i = int(t * R)
    n = min(int(back * R), N - i)
    if i < 0 or n <= 0:
        return
    duck[i : i + n] = np.minimum(duck[i : i + n], 1 - depth * (1 - np.linspace(0, 1, n)) ** 1.5)


def band(x, a, b):
    X = np.fft.rfft(x, axis=0)
    f = np.fft.rfftfreq(len(x), 1 / R)
    w = 1 / (1 + (a / np.maximum(f, 1e-3)) ** 6) / (1 + (f / b) ** 6)
    return np.fft.irfft(X * (w if x.ndim == 1 else w[:, None]), len(x), axis=0)


def noise(s):
    return rng.standard_normal(int(s * R))


def whoosh(s=0.5, up=True, lo=250, hi=5200):
    """Air going by: noise through a band that sweeps, loudest at its middle."""
    n = int(s * R)
    x, y = noise(s), np.zeros(n)
    t = np.linspace(0, 1, n)
    for k in range(10):
        c = lo * (hi / lo) ** (k / 9)
        at = 0.5 + (0.42 if up else -0.42) * (k / 9 - 0.5)
        y += band(x, c * 0.75, c * 1.35) * np.exp(-(((t - at) / 0.13) ** 2))
    return 0.5 * y / np.abs(y).max()


def riser(s):
    n = int(s * R)
    t = np.linspace(0, 1, n)
    x = noise(s)
    y = sum(band(x, 300 * 1.6**k, 520 * 1.6**k) * np.clip((t - k / 9) * 3, 0, 1) for k in range(7))
    tone = np.sin(2 * np.pi * np.cumsum(70 * 2 ** (t * 2.6)) / R) * 0.5
    y = (y / np.abs(y).max() * 0.6 + tone * 0.35) * t**2.4
    return y


def boom(s=1.6, f0=95, f1=32):
    t = np.arange(int(s * R)) / R
    f = f1 + (f0 - f1) * np.exp(-t * 9)
    return np.sin(2 * np.pi * np.cumsum(f) / R) * np.exp(-t * 3.2) * np.minimum(1, t * 800)


def crackle(s, dens=0.5):
    x = noise(s)
    g = np.repeat(rng.random(int(s * 60) + 1) < dens, R // 60)[: len(x)]
    return np.round(band(x, 500, 9000) * 6) / 6 * g[: len(x)] * 0.22


def crowd(s):
    """Many throats a long way off: a few formants of noise, each breathing by itself."""
    n = int(s * R)
    y = np.zeros((n, 2))
    for c in (0, 1):
        for f in (420, 640, 980, 1500, 2300):
            e = np.interp(np.arange(n), np.linspace(0, n, 14), 0.5 + 0.5 * rng.random(14))
            y[:, c] += band(noise(s), f * 0.82, f * 1.2) * e * (420 / f) ** 0.5
    return y / np.abs(y).max() * 0.5


def chime(notes, beat=0.23):
    """A van's chimes: a small music box, a little out of true."""
    y = np.zeros(int((len(notes) + 6) * beat * R))
    for i, m in enumerate(notes):
        if m is None:
            continue
        f = 440 * 2 ** ((m - 69) / 12) * (1 + 0.003 * np.sin(i))
        t = np.arange(int(1.1 * R)) / R
        x = sum(a * np.sin(2 * np.pi * f * k * t) * np.exp(-t * d) for k, a, d in ((1, 1, 4), (2.756, 0.45, 9), (5.4, 0.2, 16)))
        j = int(i * beat * R)
        y[j : j + len(x)] += x[: len(y) - j]
    return y / np.abs(y).max()


# ── the score
score = load(f"{ROOT}/tools/trailer/audio/score.mp3")
for m in P["music"]:
    x = score[int(m["from"] * R) : int((m["from"] + m["len"]) * R)].copy()
    k = int(0.006 * R)
    x[:k] *= np.linspace(0, 1, k)[:, None]
    x[-k:] *= np.linspace(1, 0, k)[:, None]
    put("music", x, m["at"])
if main:
    # the bomb has the room to itself: what the score does there stays far behind it
    b, z = int(M["bomb"] * BEAT / FPS * R), int(M["act3"] * BEAT / FPS * R)
    k = int(0.25 * R)
    bus["music"][b : b + k] *= np.linspace(1, 0.16, k)[:, None]
    bus["music"][b + k : z] *= 0.16
    # under the roll-call it makes way for the engines, and the first half of the highlights leaves the second somewhere to go
    d, w = int(M["drivers"] * BEAT / FPS * R), int(M["wall"] * BEAT / FPS * R)
    bus["music"][d:w] = bus["music"][d:w] * 0.72 - 0.3 * band(bus["music"][d:w], 180, 900) * 0.72
    h = int((M["act3"] + 16) * BEAT / FPS * R)
    bus["music"][z:h] *= 0.84

# ── what happened in the pictures
FIRE = {"pea": ("pea", 0.2), "gatling": ("gat", 0.3), "plasma": ("plasma", 0.5), "rocket": ("rocket", 0.75), "missile": ("missile", 0.6), "grenade": ("grenade", 0.5), "mine": ("minedrop", 0.7)}
last = {}


def hear(name, t, gain, pan, rate, gap=0.05):
    if t - last.get(name, -9) < gap:
        return
    last[name] = t
    put("fx", sound(name, int(rng.integers(99))), t, gain, pan * 0.7, max(0.3, rate**0.45))


for c in P["cuts"]:
    if not c["take"]:
        continue
    log = json.load(open(f"{takes}/{c['take']}/log.json"))
    vol = c.get("vol", 1) * (0.55 if c.get("quads") else 1)
    first = c["map"][0]
    for e in log["events"]:
        if e["f"] < first or e["f"] > c["map"][-1]:
            continue
        n = next(i for i, m in enumerate(c["map"]) if m >= e["f"])
        t = (c["start"] + n) / FPS
        rate = log["drive"][min(e["f"], len(log["drive"]) - 1)][4]
        far = max(0.15, 1 - e.get("d", 30) / 95) * vol
        k, pan = e["type"], e.get("pan", 0)
        if k == "fire" and e["weapon"] in FIRE:
            hear(FIRE[e["weapon"]][0], t, FIRE[e["weapon"]][1] * far, pan, rate, 0.07)
        elif k == "sonic":
            hear("sonic", t, 1.0 * far, pan, 1)
            put("made", boom(1.4, 120, 40), t, 0.5)
            dip(t, 0.3, 0.6)
        elif k == "explode" and e["kind"] == "car":
            hear("bigboom", t, 1.0 * far, pan, max(rate, 0.35), 0.12)
            if not c.get("quads"):
                put("made", boom(1.3), t, 0.42 * far)
                dip(t, 0.42 * far, 0.5)
        elif k == "explode":
            hear("boom", t, 0.65 * far, pan, rate, 0.12)
        elif k == "crash":
            hear("crash" if e["speed"] > 9 else "bump", t, min(0.9, 0.2 + e["speed"] / 30) * far, pan, rate, 0.1)
        elif k == "land" and e.get("speed", 0) > 5:
            hear("land", t, 0.5 * far, pan, rate, 0.15)
        elif k == "wings":
            hear("wingout" if e.get("open") else "wingin", t, 0.5 * far, pan, rate, 0.2)
        elif k == "hit" and e.get("weapon") != "crash":
            hear("hit", t, 0.3 * far, pan, rate, 0.09)
        elif k == "bounce":
            hear("gbounce", t, 0.35 * far, pan, rate, 0.08)
        elif k in ("boost", "respawn", "wheelOff"):
            hear({"boost": "boost", "respawn": "respawn", "wheelOff": "wheeloff"}[k], t, 0.45 * far, pan, rate, 0.2)
        elif k == "scrape":
            hear("bump", t, 0.2 * far, pan, rate, 0.25)

# ── the cuts themselves
at = lambda b: b * BEAT / FPS
for i, c in enumerate(P["cuts"]):
    t, by = c["start"] / FPS, c.get("by")
    side = {"whipL": 0.5, "whipR": -0.5}.get(by, 0)
    if by in ("whipL", "whipR", "whipU", "whipD"):
        put("made", whoosh(0.42, i % 2 == 0), t - 0.2, 0.34, side)
    elif by == "zoom":
        put("made", whoosh(0.5, True, 180, 7000), t - 0.3, 0.42)
    elif by == "slab":
        put("made", whoosh(0.5, False, 160, 2600), t - 0.25, 0.42, 0.3)
        put("fx", sound("ui_confirm"), t - 0.02, 0.22)
    elif by == "leak":
        put("made", whoosh(0.9, True, 120, 1500), t - 0.5, 0.3)
    elif by == "glitch":
        put("made", crackle(0.16, 0.8), t - 0.04, 0.5)
    elif by == "punch":
        put("fx", sound("ui_select"), t, 0.3)
    elif by == "flash":
        put("made", boom(1.8, 130, 30), t, 0.5)
    for b, n, *_ in c.get("stop") or []:
        s = t + at(b)
        put("made", boom(0.8, 160, 42), s, 0.36)
        put("fx", sound("clank", i), s, 0.35)

# (the drop: the air goes out of it first)
drop = at(M["title"] if main else M["hit"])
put("made", riser(2.6 if main else 1.5), drop - (2.8 if main else 1.6), 0.42)
put("fx", sound("bigboom")[::-1], drop - len(sound("bigboom")) / R - 0.12, 0.3)
put("fx", sound("go"), drop, 0.3)
put("made", crowd(4.2) * np.linspace(1, 0, int(4.2 * R))[:, None] ** 1.3, drop, 0.42)
for k in range(1, 6 if main else 2):
    put("fx", sound("count"), drop - k * 1.0, 0.34 + 0.05 * (5 - k))
end = at(M["end"])
put("made", boom(2.6, 110, 27), end, 0.62)
put("fx", sound("bigboom", 1), end, 0.55, 0, 0.7)
put("made", whoosh(0.6, True), end + 0.12, 0.22, -0.4)
put("made", whoosh(0.6, True), end + 0.32, 0.22, 0.4)
put("made", crowd(3.6) * np.linspace(1, 0, int(3.6 * R))[:, None] ** 1.2, end, 0.4)

if main:
    # a line looking for its signal
    put("made", band(crackle(at(0.9), 0.95), 200, 3800), 0, 0.5)
    tone = np.sin(2 * np.pi * 988 * np.arange(int(at(0.8) * R)) / R)
    put("made", tone, at(0.9), 0.06, fade=0.01)
    put("made", crackle(at(1.3), 0.35), at(1.7), 0.35)
    put("fx", sound("ui_confirm"), at(1.7), 0.5)
    put("made", boom(1.5, 90, 36), at(1.7), 0.35)
    for b in (3, 8, 13):
        put("fx", sound("ui_move"), at(b) + 0.03, 0.5)
    # the roll-call: a click on each name
    for c in P["cuts"]:
        if c["take"] and c["take"].startswith("r_"):
            put("fx", sound("ui_select"), c["start"] / FPS, 0.4)
            put("fx", sound("clank", c["start"]), c["start"] / FPS, 0.22)
    n = at(M["hang"]) - at(M["venues"])
    put("made", crowd(n), at(M["venues"]), 0.075, fade=0.4)
    n = at(M["end"]) - at(M["act3"])
    put("made", crowd(n) * np.linspace(0.6, 1.3, int(n * R))[:, None], at(M["act3"]), 0.12)
    # the wall
    for k in range(20):
        put("fx", sound("ui_move", k), at(M["wall"]) + k * 0.045, 0.28, -0.8 + k * 0.08)
    # the hang: a crowd holding its breath, wind, then the fuse
    h, b, z = at(M["hang"]), at(M["bomb"]), at(M["act3"])
    x = crowd(3.2) * np.linspace(0.5, 1, int(3.2 * R))[:, None]
    put("made", x, h, 0.22, fade=0.5)
    put("made", band(noise(z - b), 2500, 9000) * (0.4 + 0.6 * np.repeat(rng.random(int((z - b) * 50) + 1), R // 50)[: int((z - b) * R)]), b, 0.028)
    t, gap = b, 0.4
    while t < z - 0.03:
        put("made", boom(0.09, 420, 180), t, 0.3)
        put("fx", sound("minebeep"), t, 1.0, 0, 1 + 0.35 * (t - b) / (z - b))
        left = z - t
        gap = 0.4 if left > 1.6 else 0.2 if left > 0.8 else 0.1
        t += gap
    put("made", boom(2.4, 140, 28), z, 0.8)
    put("fx", sound("bigboom", 2), z, 0.9)
    # the van
    back = at(M["back"])
    put("made", crackle(0.3, 0.9), back - 0.14, 0.5)
    tune = [72, 76, 79, 76, 77, 74, 71, None, 72, 76, 79, 84, 83, 79]
    van = next(c for c in P["cuts"] if c["take"] == "z_van")
    log = json.load(open(f"{takes}/z_van/log.json"))
    hit = next(e["f"] for e in log["events"] if e["type"] == "kill")
    die = (van["start"] + next(i for i, m in enumerate(van["map"]) if m >= hit)) / FPS
    x = chime(tune, 0.17)[: int((die - back - 0.1) * R)]
    x = np.tanh(band(x, 700, 3200) * 3.2) * 0.4
    for late, g in ((0, 1), (0.115, 0.3), (0.23, 0.12)):
        put("made", x, back + 0.1 + late, 0.42 * g, 0.3 - late * 3)
    n = int((die - back) * R)
    street = band(noise(n / R + 0.01)[:n], 60, 420) * (0.7 + 0.3 * np.sin(np.arange(n) / R * 1.7))
    put("made", street / np.abs(street).max(), back, 0.1, fade=0.02)
    put("fx", sound("lock"), die - 0.85, 0.4, 0.5)
    k = int(0.62 * R)
    fly = band(noise(0.62), 900, 6000)[:k] * np.linspace(0, 1, k) ** 2.2
    put("made", fly / np.abs(fly).max(), die - 0.62, 0.55, 0.5, fade=0.01)
    sorry = van["start"] / FPS + van["len"] / FPS
    n = int((N / R - sorry - 0.09) * R)
    put("made", crackle(0.1, 1), sorry, 0.5)
    put("made", np.sin(2 * np.pi * 988 * np.arange(n) / R), sorry + 0.08, 0.07, fade=0.02)

eng = load(planf.replace(".json", "-engines.wav"))
bus["engine"][: min(N, len(eng))] += eng[:N]

# ── the desk
G = {"music": 0.62, "fx": 0.8, "made": 0.85, "engine": 0.95}
lvl = lambda x: 20 * np.log10(np.sqrt((x**2).mean()) + 1e-9)
mix = sum(bus[k] * G[k] * (duck[:, None] if k in ("music", "engine") else 1) for k in bus)
print("  bus levels (dBFS rms): " + ", ".join(f"{k} {lvl(bus[k] * G[k]):.1f}" for k in bus))
if P["name"] != "trailer":
    k = int(0.35 * R)
    mix[-k:] *= np.linspace(1, 0, k)[:, None]


def write(x, p):
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f64le", "-ar", str(R), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", p], input=x.astype("<f8").tobytes(), check=True)


def measure(p):
    e = subprocess.run(["ffmpeg", "-i", p, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    s = e[e.rindex("Summary:") :]
    return float(re.search(r"I:\s+(-?[\d.]+)", s)[1]), float(re.search(r"Peak:\s+(-?[\d.]+)", s)[1]), float(re.search(r"LRA:\s+(-?[\d.]+)", s)[1])


tmp = out + ".tmp.wav"
gain = 1.0
for _ in range(4):
    write(mix * gain, tmp)
    # (four times over, so the peaks between samples are held too)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", tmp, "-af", "aresample=192000,alimiter=limit=0.86:attack=3:release=60:level=false,aresample=48000", "-c:a", "pcm_s24le", out], check=True)
    i, pk, lra = measure(out)
    if abs(i + 14) < 0.15:
        break
    gain *= 10 ** ((-14 - i) / 20)
os.remove(tmp)
print(f"  {out}: {i:.1f} LUFS, true peak {pk:.1f} dBTP, range {lra:.1f} LU, limiter fed at {20*np.log10(gain):+.1f} dB")
