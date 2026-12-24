#!/usr/bin/env python3
"""Audio measurements (we can't listen): loudness (EBU R128 via ffmpeg), true peak, tempo, spectrum balance,
fades and silence, for generated candidates and shipped assets.
  python3 tools/audio/analyze.py <files...> [--tempo]"""
import json, re, subprocess, sys
import numpy as np

SR = 44100


def load(path, sr=SR, mono=True):
    cmd = ["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "1" if mono else "2", "-ar", str(sr), "-"]
    a = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, dtype=np.float32)
    return a if mono else a.reshape(-1, 2)


def loudness(path):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    tail = r[r.rfind("Summary:"):]
    g = lambda k: float(re.search(k + r":\s+(-?[\d.]+|-inf)", tail).group(1).replace("-inf", "-99"))
    return {"lufs": g("I"), "lra": g("LRA"), "tp": g("Peak")}


def bands(a, sr=SR):
    spec = np.abs(np.fft.rfft(a[: min(len(a), sr * 60)] * 1.0)) ** 2
    f = np.fft.rfftfreq(min(len(a), sr * 60), 1 / sr)
    tot = spec.sum() + 1e-12
    edges = [(20, 120), (120, 500), (500, 2000), (2000, 6000), (6000, 20000)]
    out = {f"{lo}-{hi}": round(10 * np.log10(spec[(f >= lo) & (f < hi)].sum() / tot + 1e-12), 1) for lo, hi in edges}
    out["centroid"] = int((f * spec).sum() / tot)
    return out


def onset_env(a, sr=SR, hop=512):
    n = len(a) // hop - 2
    frames = np.lib.stride_tricks.sliding_window_view(a, 2048)[::hop][:n] * np.hanning(2048)
    mag = np.log1p(np.abs(np.fft.rfft(frames, axis=1)) * 10)
    flux = np.maximum(0, np.diff(mag, axis=0)).sum(axis=1)
    return flux - np.convolve(flux, np.ones(16) / 16, "same"), sr / hop


def tempo(a, sr=SR):
    env, fr = onset_env(a, sr)
    env = np.maximum(env, 0)
    ac = np.correlate(env, env, "full")[len(env) - 1:]
    lags = np.arange(len(ac)) / fr
    best, bpm = 0, 0
    for b in np.arange(70, 200, 0.25):
        lag = 60 / b * fr
        s = sum(ac[int(round(lag * k))] for k in (1, 2, 4) if int(round(lag * k)) < len(ac))
        s *= 1 + 0.15 * np.exp(-((b - 140) / 60) ** 2)
        if s > best:
            best, bpm = s, b
    return round(bpm, 2)


def describe(path, do_tempo=False):
    a = load(path)
    d = {"file": path, "dur": round(len(a) / SR, 2), **loudness(path)}
    rms = lambda x: 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)
    d["rms_first1s"] = round(rms(a[:SR]), 1)
    d["rms_last1s"] = round(rms(a[-SR:]), 1)
    d["rms"] = round(rms(a), 1)
    d["clip"] = int((np.abs(a) > 0.999).sum())
    win = SR // 10
    seg = np.sqrt(np.mean(a[: len(a) // win * win].reshape(-1, win) ** 2, axis=1))
    d["silent%"] = round(100 * float((seg < 10 ** (-50 / 20)).mean()), 1)
    d.update(bands(a))
    if do_tempo and len(a) > SR * 8:
        d["bpm"] = tempo(a)
    return d


if __name__ == "__main__":
    t = "--tempo" in sys.argv
    for p in [x for x in sys.argv[1:] if not x.startswith("--")]:
        print(json.dumps(describe(p, t), default=float))
