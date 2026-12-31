#!/usr/bin/env python3
"""Builds the shipped audio from the generated candidates (runs/gen/audio, gitignored) and records what was picked.
  python3 tools/audio/build.py [sfx] [music [track ...]]
sfx:   the picked variants (PICKS, best first, from the listening notes in docs/audio.md) -> trimmed (silence off the
       front, a short fade on the tail), loops made seamless (end cross-faded into the start), loudness-normalised
       (one-shots: loudest 400 ms at SFX_PEAK_LUFS; loops: integrated at LOOP_LUFS), peaks limited to -1 dBFS,
       48 kHz mono Vorbis -> assets/sfx/<id>.<n>.ogg.
music: the picked tracks -> bar-accurate loop points (tempo and downbeat from the onsets, the loop end chosen
       where the music matches the loop start, sample-exact by cross-correlation, a 25 ms crossfade baked in before
       the loop end), the tail after the loop end cut, integrated loudness at MUSIC_LUFS, stereo 44.1 kHz Vorbis
       -> assets/music/<name>.ogg, loop points in data/music.json."""
import json, os, subprocess, sys
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from analyze import load, loudness, onset_env  # noqa: E402

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../.."))
GEN = os.path.join(ROOT, "runs/gen/audio")
SFX_PEAK_LUFS = -14.0
LOOP_LUFS = -20.0
MUSIC_LUFS = -15.0
SR = 48000

PICKS = {
    "backfire": [5, 7, 4, 6], "bigboom": [1, 2, 0, 3], "blowoff": [1, 2, 0], "boom": [2, 0, 1, 3], "boost": [2, 0],
    "bump": [1, 0, 2], "clank": [0, 2, 1], "cloak": [0], "count": [0], "crash": [0, 2, 1, 3], "drop": [0],
    "empty": [1, 0], "gat": [0, 1, 2], "gbounce": [2, 1], "go": [0], "grenade": [1, 0, 2], "hit": [1, 0, 3, 2],
    "kill": [0], "land": [2, 0, 1], "lock": [1], "lowhp": [0], "minebeep": [1], "minedrop": [0, 1],
    "missile": [1, 0], "pea": [2, 0], "pickup": [3, 4, 1], "plasma": [0, 2], "powerdown": [0], "repair": [3, 0],
    "respawn": [0, 1], "rocket": [1, 2], "rocketfly": [1], "scrape": [1], "shieldhit": [1, 0], "shieldon": [1],
    "sonic": [0, 1, 2], "squeal": [1, 2], "ui_back": [0, 1], "ui_confirm": [1], "ui_error": [0], "ui_move": [0, 1],
    "ui_select": [0], "wheeloff": [1], "wingin": [0, 1], "wingout": [1],
}
LOOPS = {"rocketfly", "scrape", "squeal"}

# menu sounds shaped after the trim: (pitch x, low-pass Hz, longest ms, loudest-400 ms LUFS). Navigation ticks are
# heard dozens of times a minute, so they're low, round, short and ~9 dB under select / confirm (docs/audio.md).
UI_SHAPE = {
    "ui_move": (0.62, 1600, 70, -23.0),
    "ui_select": (0.8, 3200, 220, -14.0),
    "ui_back": (1.0, 2600, 260, -15.0),
    "ui_error": (1.0, 2600, 300, -15.0),
}

# name: (candidate file, loop start s, loop end s[, fixed (start, end)]) -- the listening notes' loop sections, snapped
# to bars here; a fixed pair skips the search (a seam that reviewed better than the search's pick)
MUSIC = {
    "menu": ("menu.sa3.1.wav", 15.0, 108.0),
    "battle3": ("battle3.sa3.2.wav", 14.0, 104.0),
    "dnb": ("dnb.sa3.2.wav", 17.0, 126.0),
    "dnb2": ("dnb.sa3.0.wav", 18.0, 124.0),
    "electro": ("electro.sa3.1.wav", 27.0, 128.0),
    "electro2": ("electro.sa3.0.wav", 27.0, 128.0),
}
LEAD = 2
STINGS = ["results.sa3.4.wav", "results.sa3.5.wav"]


def max_momentary(a, sr=SR):
    """Loudest 400 ms (K-weighting approximated by a 2nd-order high-pass at 100 Hz plus a +4 dB shelf above 2 kHz)."""
    f = np.fft.rfftfreq(len(a), 1 / sr)
    w = (f / 100) ** 2 / (1 + (f / 100) ** 2)
    w *= np.where(f > 2000, 10 ** (4 / 20), 1.0)
    k = np.fft.irfft(np.fft.rfft(a) * w, len(a))
    n = int(0.4 * sr)
    if len(k) < n:
        k = np.pad(k, (0, n - len(k)))
    c = np.cumsum(np.concatenate([[0], k ** 2]))
    ms = (c[n:] - c[:-n]) / n
    return -0.691 + 10 * np.log10(ms.max() + 1e-12)


def limit(a, ceiling=0.79):
    """Soft limiter: anything above the knee bends smoothly toward the ceiling."""
    knee = ceiling * 0.8
    out = a.copy()
    m = np.abs(a) > knee
    over = np.abs(a[m]) - knee
    out[m] = np.sign(a[m]) * (knee + (ceiling - knee) * np.tanh(over / (ceiling - knee)))
    return out


def encode(a, path, sr, channels, q=5):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    raw = a.astype(np.float32).tobytes()
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", str(channels), "-i", "-",
                    "-c:a", "libvorbis", "-q:a", str(q), path], input=raw, check=True)


def trim(a, sr=SR):
    env = np.abs(a)
    above = np.where(env > 10 ** (-45 / 20) * env.max())[0]
    if not len(above):
        return a
    s = max(0, above[0] - int(0.004 * sr))
    e = min(len(a), above[-1] + int(0.03 * sr))
    a = a[s:e].copy()
    fo = min(len(a) // 4, int(0.03 * sr))
    a[-fo:] *= np.linspace(1, 0, fo) ** 2
    fi = min(len(a) // 8, int(0.002 * sr))
    a[:fi] *= np.linspace(0, 1, fi)
    return a


def shape_ui(a, pitch, lp, ms, lufs, sr=SR):
    """Pitch down (resample), 4th-order low-pass (zero phase), a 5 ms attack, cut at `ms` with an exponential tail."""
    n = int(len(a) / pitch)
    a = np.interp(np.arange(n) * pitch, np.arange(len(a)), a)
    f = np.fft.rfftfreq(len(a), 1 / sr)
    a = np.fft.irfft(np.fft.rfft(a) / (1 + (f / lp) ** 4), len(a))
    a = a[: int(ms / 1000 * sr)].copy()
    att = int(0.005 * sr)
    a[:att] *= np.linspace(0, 1, att) ** 2
    t = np.arange(len(a)) / sr
    a *= np.exp(-t / (ms / 1000 / 3)) ** 0.5 * np.clip((ms / 1000 - t) / 0.01, 0, 1)
    return a * 10 ** ((lufs - max_momentary(a)) / 20)


def seamless(a, sr=SR, xf=0.25):
    n = int(xf * sr)
    t = np.linspace(0, 1, n)
    head = a[:n] * np.sqrt(t) + a[-n:] * np.sqrt(1 - t)
    return np.concatenate([head, a[n:-n]])


def build_sfx():
    out = os.path.join(ROOT, "assets/sfx")
    for f in os.listdir(out):
        if f.endswith(".ogg"):
            os.remove(os.path.join(out, f))
    for sid, picks in PICKS.items():
        for n, k in enumerate(picks):
            a = load(os.path.join(GEN, "sfx", f"{sid}.{k}.mp3"), SR).astype(np.float64)
            if sid in LOOPS:
                a = seamless(a)
                rms = np.sqrt(np.mean(a ** 2))
                a *= 10 ** ((LOOP_LUFS + 3) / 20) / (rms + 1e-9)
            elif sid in UI_SHAPE:
                a = shape_ui(trim(a), *UI_SHAPE[sid])
            else:
                a = trim(a)
                a *= 10 ** ((SFX_PEAK_LUFS - max_momentary(a)) / 20)
            a = limit(a)
            encode(a, os.path.join(out, f"{sid}.{n}.ogg"), SR, 1, 7)
        print(sid, len(picks))


def beat_grid(a, sr, bpm_guess):
    """Refined bpm and the time of the first downbeat (s)."""
    env, fr = onset_env(a, sr)
    env = np.maximum(env, 0)
    best = (0, bpm_guess, 0)
    for bpm in np.arange(bpm_guess - 3, bpm_guess + 3, 0.02):
        per = 60 / bpm * fr
        idx = np.arange(0, len(env) / per - 1)
        for ph in np.arange(0, per, 0.5):
            p = (idx * per + ph).astype(int)
            s = env[p].sum()
            if s > best[0]:
                best = (s, bpm, ph / fr)
    _, bpm, phase = best
    beat = 60 / bpm
    # downbeat: the beat-of-four with the most onset energy (kicks and crashes land on the one)
    scores = []
    for k in range(4):
        times = np.arange(phase + k * beat, len(a) / sr - 1, beat * 4)
        scores.append(sum(env[min(len(env) - 1, int(t * fr))] for t in times))
    return bpm, phase + int(np.argmax(scores)) * beat


def build_music(only=()):
    """`only`: these tracks, the rest and the stings left as they are."""
    path = os.path.join(ROOT, "data/music.json")
    meta = {k: v for k, v in json.load(open(path)).items() if k in MUSIC} if only else {}
    for name, (src, ls, le, *fixed) in MUSIC.items():
        if only and name not in only:
            continue
        st = load(os.path.join(GEN, "music", src), 44100, mono=False).astype(np.float64)
        mono = st.mean(axis=1)
        guess = {"menu": 128, "battle3": 137, "dnb": 172, "dnb2": 172, "electro": 146, "electro2": 146}[name]
        from analyze import tempo
        bpm0 = tempo(mono.astype(np.float32), 44100)
        if abs(bpm0 - guess) > 4 and abs(bpm0 * 2 - guess) > 4:
            bpm0 = guess
        bpm, down = beat_grid(mono.astype(np.float32), 44100, bpm0 if abs(bpm0 - guess) <= 4 else bpm0 * 2)
        bar = 240 / bpm
        # the loop: a whole number of bars from a start near the notes' one to an end where the music around the
        # end (2 s either side, band energies per 0.1 s) best matches the music around the start
        feats = band_frames(mono, 44100)
        fps = 10
        def around(t):
            i = int(round(t * fps))
            return feats[i - 20:i + 20]
        best = None
        for sb in range(-8, 9):
            start = down + (round((ls - down) / bar) + sb) * bar
            if start < 2.5:
                continue
            A = around(start)
            for nb in range(16, 200):
                end = start + nb * bar
                if end > len(mono) / 44100 - 2.5:
                    break
                if abs(end - le) > 12 * bar:
                    continue
                B = around(end)
                sim = float(np.mean(np.sum(A * B, axis=1)))
                sim += 0.01 if nb % 8 == 0 else 0
                if best is None or sim > best[0]:
                    best = (sim, end, nb, start)
        start = best[3]
        if fixed:
            start, end = fixed[0]
            best = (best[0], end, round((end - start) / bar), start)
        sim, end, nb, _ = best
        # sample-exact: cross-correlate around the end against the start
        s0, e0 = int(start * 44100), int(end * 44100)
        w, r = 4096, 441
        ref = mono[s0:s0 + w]
        cc = [np.dot(ref, mono[e0 + d:e0 + d + w]) for d in range(-r, r)]
        e0 += int(np.argmax(cc)) - r
        # bake the seam: the last 25 ms before the loop end fade into what precedes the loop start
        xf = int(0.025 * 44100)
        t = np.linspace(0, 1, xf)[:, None]
        st[e0 - xf:e0] = st[e0 - xf:e0] * (1 - t) + st[s0 - xf:s0] * t
        # a battle is on from its first second: only LEAD bars before the loop
        cut = 0 if name == "menu" else max(0, s0 - int(LEAD * bar * 44100))
        st = st[cut:e0 + int(0.05 * 44100)]
        s0, e0 = s0 - cut, e0 - cut
        lufs = loudness_np(st)
        st *= 10 ** ((MUSIC_LUFS - lufs) / 20)
        st = limit(st)
        path = os.path.join(ROOT, "assets/music", f"{name}.ogg")
        encode(st.reshape(-1), path, 44100, 2)
        meta[name] = {"loopStart": round(s0 / 44100, 5), "loopEnd": round(e0 / 44100, 5), "bpm": round(bpm, 2),
                      "bars": nb, "seamMatch": round(float(sim), 3), "source": src}
        print(name, meta[name])
    for n, src in enumerate(() if only else STINGS):
        st = load(os.path.join(GEN, "music", src), 44100, mono=False).astype(np.float64)
        mono = st.mean(axis=1)
        a = trim(mono, 44100)
        s = int(np.argmax(np.abs(mono) > 10 ** (-45 / 20) * np.abs(mono).max()))
        st = st[max(0, s - 100):max(0, s - 100) + len(a)]
        fo = int(0.3 * 44100)
        st[-fo:] *= np.linspace(1, 0, fo)[:, None]
        st *= 10 ** ((MUSIC_LUFS + 2 - loudness_np(st)) / 20)
        encode(limit(st).reshape(-1), os.path.join(ROOT, "assets/music", f"sting.{n}.ogg"), 44100, 2)
    json.dump({"_about": "Loop points (s) per music track, from tools/audio/build.py; bpm and bars for reference.",
               **meta}, open(os.path.join(ROOT, "data/music.json"), "w"), indent=2)


def band_frames(mono, sr):
    """Unit-normalised log band energies (24 log-spaced bands, 0.1 s frames) for matching arrangement."""
    hop = sr // 10
    n = len(mono) // hop
    fr = mono[: n * hop].reshape(n, hop) * np.hanning(hop)
    spec = np.abs(np.fft.rfft(fr, axis=1)) ** 2
    f = np.fft.rfftfreq(hop, 1 / sr)
    edges = np.geomspace(40, 16000, 25)
    bands = np.stack([spec[:, (f >= edges[i]) & (f < edges[i + 1])].sum(axis=1) for i in range(24)], axis=1)
    x = np.log10(bands + 1e-9)
    x -= x.mean(axis=0)
    return x / (np.linalg.norm(x, axis=1, keepdims=True) + 1e-9)


def loudness_np(st):
    """Integrated loudness (LUFS) through ffmpeg's ebur128 on a temp file."""
    tmp = "/tmp/opencode/_lufs.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", "44100", "-ac", "2", "-i", "-", tmp],
                   input=st.astype(np.float32).tobytes(), check=True)
    return loudness(tmp)["lufs"]


if __name__ == "__main__":
    what = sys.argv[1:] or ["sfx", "music"]
    if "sfx" in what:
        build_sfx()
    if "music" in what:
        build_music([w for w in what if w in MUSIC])
