#!/usr/bin/env python3
"""Builds assets/amb (the arenas' ambience, docs/audio.md) from the takes in runs/gen/audio/amb (tools/audio/ambience.json).
  python3 tools/audio/ambience.py [--check]     (--check: only measure what is in assets/amb)
Beds and spots: a dip where the announcer's words are, the end cross-faded into the start, BED_LUFS integrated. One-shots:
trimmed, the loudest 400 ms at SHOT_LUFS. Nothing over PEAK. floodhum, neon, geiger, lap, drip, tick and pa are made here from numbers.
Then every file is decoded again and measured: loudness, true peak, the step over the loop's seam against the steps
inside the file, and the share of its energy in the announcer's band (1-4 kHz)."""
import json, os, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from analyze import load, loudness  # noqa: E402
from build import encode, limit, max_momentary, trim  # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
GEN = os.path.join(ROOT, "runs/gen/audio/amb")
OUT = os.path.join(ROOT, "assets/amb")
TMP = "/tmp/opencode/_amb.wav"
SR = 48000
BED_LUFS, SHOT_LUFS, PEAK = -26.0, -20.0, 0.7
# takes left out (the listening notes in docs/handoff/arenasound.md)
DROP = {"pa.0", "drip.0", "drip.1", "tick.0", "tick.1", "ice.0", "ice.1", "lap.0", "lap.1", "lift.0", "horn.0"}
# only the steadiest stretch of a take (s): the lift starts and ends with a clunk
STEADY = {"lift": 3.4}


def eq(a, lo_cut=35, dip=-4.0):
    """High-pass at lo_cut, a wide dip of `dip` dB round 2.2 kHz (circular: a loop stays one)."""
    f = np.fft.rfftfreq(len(a), 1 / SR)
    g = (f / lo_cut) ** 2 / (1 + (f / lo_cut) ** 2)
    g *= 10 ** (dip * np.exp(-(np.log2(np.maximum(f, 1) / 2200) / 1.0) ** 2) / 20)
    return np.fft.irfft(np.fft.rfft(a, axis=0) * (g[:, None] if a.ndim > 1 else g), len(a), axis=0)


def seam(a, xf):
    """The end faded into the start; the cut is where the two run most alike (a motor's beat goes on over it)."""
    n = int(xf * SR)
    m = a.mean(axis=1) if a.ndim > 1 else a
    k = np.abs(m[: n + SR // 2])
    k = np.convolve(k, np.ones(240) / 240, "same")[::48]
    head = k[: n // 48] - k[: n // 48].mean()
    tail = np.convolve(np.abs(m[-(n + SR // 2):]), np.ones(240) / 240, "same")[::48]
    fit = [np.corrcoef(head, tail[i:i + len(head)])[0, 1] for i in range(len(tail) - len(head))]
    cut = len(a) - (n + SR // 2) + int(np.argmax(fit)) * 48 + n
    a = a[:cut]
    t = np.linspace(0, 1, n)
    if a.ndim > 1:
        t = t[:, None]
    return np.concatenate([a[:n] * np.sqrt(t) + a[-n:] * np.sqrt(1 - t), a[n:-n]])


def lufs(a):
    b = np.tile(a, (max(1, int(np.ceil(6 * SR / len(a)))),) + (1,) * (a.ndim - 1))
    ch = a.shape[1] if a.ndim > 1 else 1
    from subprocess import run
    run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(ch), "-i", "-", "-c:a", "pcm_f32le",
         TMP], input=b.astype(np.float32).tobytes(), check=True)
    return loudness(TMP)["lufs"]


def synth():
    rng = np.random.default_rng(7)
    t = np.arange(6 * SR) / SR
    hum = sum(np.sin(2 * np.pi * 100 * k * t + k) / k ** 1.4 for k in range(1, 12))
    hum *= 1 + 0.08 * np.sin(2 * np.pi * t / 3)
    buzz = sum(np.sin(2 * np.pi * 120 * k * t + k * k) / k ** 0.8 for k in range(1, 26))
    fl = np.interp(t, np.arange(0, 6.01, 0.25), np.append(e := 0.75 + 0.25 * rng.random(24), e[0]))
    tick = np.zeros(16 * SR)
    for at in np.sort(rng.random(90)) * 15.95:
        i, n = int(at * SR), int(0.006 * SR)
        k = np.arange(n) / SR
        tick[i:i + n] += np.sin(2 * np.pi * 2600 * k) * np.exp(-k * 1100) * (0.5 + 0.5 * rng.random())
    # still water at a pool's edge: soft low swashes of noise, each running into the next, round the loop
    n = 14 * SR
    f = np.fft.rfftfreq(n, 1 / SR)
    lap = np.zeros(n)
    for at in np.arange(0, 14, 0.7) + 0.3 * rng.random(20):
        c, w = 320 + 420 * rng.random(), 0.35 + 0.35 * rng.random()
        x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * np.exp(-(np.log2(np.maximum(f, 1) / c) / 0.6) ** 2), n)
        d = np.arange(n) / SR
        lap += np.roll(x / x.std() * np.minimum(1, d / 0.12) ** 2 * np.exp(-d / w * 2), int(at * SR)) * (0.4 + 0.6 * rng.random())
    return {"floodhum": hum, "neon": buzz * fl, "geiger": tick, "lap": lap}


def hall(a, rt, wet, slaps=(), lo=2500, seed=1):
    """`a` in a big room: a decaying noise tail and single echoes [(s, gain)]."""
    n = int(rt * SR)
    ir = np.random.default_rng(seed).standard_normal(n) * np.exp(-6.9 * np.arange(n) / n)
    ir *= np.minimum(1, np.arange(n) / (0.03 * SR))
    ir = np.fft.irfft(np.fft.rfft(ir) / (1 + (np.fft.rfftfreq(n, 1 / SR) / lo) ** 2), n)
    ir *= wet / np.sqrt((ir ** 2).sum())
    ir[0] += 1
    for s, g in slaps:
        ir[int(s * SR)] += g
    m = len(a) + n
    return np.fft.irfft(np.fft.rfft(a, m) * np.fft.rfft(ir, m), m)


def shots():
    """One-shots from numbers: a drop's falling-in note, metal cooling, the PA's three-note chime (no words)."""
    rng = np.random.default_rng(11)
    out = {}
    for v in range(3):
        a = np.zeros(int(1.6 * SR))
        for at in sorted(rng.random(1 + v) * 1.4):
            k = np.arange(int(0.09 * SR)) / SR
            f0 = 700 + 700 * rng.random()
            d = np.sin(2 * np.pi * (f0 * k + f0 * 3.2 * k ** 2)) * np.exp(-k * 55) * np.minimum(1, k / 0.002)
            i = int(at * SR)
            a[i:i + len(d)] += d * (0.5 + 0.5 * rng.random())
        out[f"drip.{v}"] = hall(a, 2.6, 0.55, [(0.11, 0.25), (0.23, 0.14)], 3000, v)
        a = np.zeros(int(1.8 * SR))
        for at in np.cumsum(0.12 + 0.5 * rng.random(2 + v)):
            k = np.arange(int(0.16 * SR)) / SR
            f0 = 900 + 900 * rng.random()
            d = sum(np.sin(2 * np.pi * f0 * r * k) * np.exp(-k * (45 + 30 * r)) / r for r in (1, 2.76, 5.4))
            i = int(at * SR)
            if i + len(d) < len(a):
                a[i:i + len(d)] += d * (0.25 + 0.75 * rng.random())
        out[f"tick.{v}"] = hall(a, 2.8, 0.7, [(0.07, 0.3), (0.16, 0.2)], 2200, 20 + v)
    k = np.arange(int(2.4 * SR)) / SR
    a = np.zeros(len(k))
    for i, f0 in enumerate((659.3, 523.3, 392.0)):
        t = np.maximum(0, k - 0.42 * i)
        a += (np.sin(2 * np.pi * f0 * t) + 0.25 * np.sin(4 * np.pi * f0 * t)) * np.exp(-t * 3.2) * np.minimum(1, t / 0.01)
    f = np.fft.rfftfreq(len(a), 1 / SR)
    a = np.fft.irfft(np.fft.rfft(a) * (f > 350) * (f < 3200), len(a))
    out["pa.0"] = hall(a, 2.4, 0.6, [(0.21, 0.6), (0.39, 0.42), (0.64, 0.3)], 1800, 40)
    return out

def build():
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        os.remove(os.path.join(OUT, f))
    seen = {}
    for j in json.load(open(os.path.join(ROOT, "tools/audio/ambience.json"))):
        name = os.path.basename(j["out"])[:-4]
        if name in DROP or not os.path.exists(os.path.join(ROOT, j["out"])):
            continue
        sid = name.split(".")[0]
        n = seen[sid] = seen.get(sid, -1) + 1
        path, d = os.path.join(OUT, f"{sid}.{n}.ogg"), j["input"]["duration_seconds"]
        if j["input"]["loop"]:
            bed = d >= 30
            a = load(os.path.join(ROOT, j["out"]), SR, mono=not bed).astype(np.float64)
            if sid in STEADY:
                n_ = int(STEADY[sid] * SR)
                crest = lambda i: np.abs(a[i:i + n_]).max() / np.sqrt(np.mean(a[i:i + n_] ** 2))
                i = min(range(0, len(a) - n_, SR // 20), key=crest)
                a = a[i:i + n_]
            a = eq(seam(a, 1.5 if bed else 0.6))
            a *= 10 ** ((BED_LUFS - lufs(a)) / 20)
            encode(limit(a, PEAK).reshape(-1), path, SR, 2 if bed else 1, 3)
        else:
            a = trim(load(os.path.join(ROOT, j["out"]), SR).astype(np.float64))
            fo = min(len(a) // 3, int(0.5 * SR))
            a = eq(a, 45, -2.5)
            a[-fo:] *= np.linspace(1, 0, fo)
            a[:96] *= np.linspace(0, 1, 96)
            a *= 10 ** ((SHOT_LUFS - max_momentary(a)) / 20)
            encode(limit(a, PEAK), path, SR, 1, 4)
    for sid, a in synth().items():
        a = a * 0.2 / np.abs(a).max() if sid == "geiger" else a * 10 ** ((BED_LUFS - lufs(a)) / 20)
        encode(limit(a, PEAK), os.path.join(OUT, f"{sid}.0.ogg"), SR, 1, 3)
    for name, a in shots().items():
        a = a * 10 ** ((SHOT_LUFS - 4 - max_momentary(a)) / 20)
        encode(limit(a, PEAK), os.path.join(OUT, f"{name}.ogg"), SR, 1, 4)


def check():
    loops = {j["out"].split("/")[-1].split(".")[0] for j in json.load(open(os.path.join(ROOT, "tools/audio/ambience.json")))
             if j["input"]["loop"]} | {"floodhum", "neon", "geiger"}
    total = 0
    print(f"{'file':24}{'kB':>5}{'s':>7}{'LUFS':>7}{'peak':>6}{'LRA':>5}{'1-4k':>6}  seam (dB step, percentile; click)")
    for f in sorted(os.listdir(OUT)):
        p = os.path.join(OUT, f)
        a = load(p, SR).astype(np.float64)
        L = loudness(p)
        s = np.abs(np.fft.rfft(a)) ** 2
        fr = np.fft.rfftfreq(len(a), 1 / SR)
        band = 10 * np.log10(s[(fr > 1000) & (fr < 4000)].sum() / s.sum())
        row = f"{f:24}{os.path.getsize(p) // 1024:5}{len(a) / SR:7.2f}{L['lufs']:7.1f}{L['tp']:6.1f}{L['lra']:5.1f}{band:6.1f}"
        total += os.path.getsize(p)
        if f.split(".")[0] in loops:
            # 100 ms levels round the loop: the step over the seam among all the steps; the sample step there too
            h = SR // 10
            e = np.array([np.sqrt(np.mean(np.roll(a, -k)[:h] ** 2)) for k in range(0, len(a) - h, h)])
            d = np.abs(np.diff(20 * np.log10(e + 1e-6)))
            q = lambda x: np.sqrt(np.mean(x ** 2)) + 1e-6
            st = abs(20 * np.log10(q(a[:h]) / q(a[-h:])))
            click = abs(a[0] - a[-1]) / (np.percentile(np.abs(np.diff(a)), 99) + 1e-9)
            row += f"   {st:4.1f} p{int((d < st).mean() * 100):<3} {click:4.2f}"
        print(row)
    print(f"total {total / 1e6:.2f} MB")
    arenas = json.load(open(os.path.join(ROOT, "data/ambience.json")))["arenas"]
    for k, v in arenas.items():
        ids = {x["id"] for g in ("beds", "spots", "calls") for x in v.get(g, [])} | (
            {"cheer", "roar", "groan", "horn"} if v.get("crowd") else set())
        kb = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f.split(".")[0] in ids)
        miss = [i for i in ids if not any(f.split(".")[0] == i for f in os.listdir(OUT))]
        print(f"{k:10}{kb / 1024:6.0f} kB", "MISSING " + ",".join(miss) if miss else "")


if __name__ == "__main__":
    if "--check" not in sys.argv:
        build()
    check()
