"""What a track does, in numbers, for cutting to it: length, loudness, tempo and downbeat (onset comb), and a line per bar of
bass / mid / air levels (dB) with the strongest hits. Usage: python3 tools/trailer/listen.py <files...> [--bpm=150]"""
import subprocess, sys
import numpy as np

R = 48000


def load(p):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", p, "-ar", str(R), "-ac", "2", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, 2)


def onsets(x, hop=240, n=1024):
    """Spectral flux, 200 frames a second."""
    w = np.hanning(n)
    k = (len(x) - n) // hop
    mag = np.array([np.abs(np.fft.rfft(w * x[i * hop : i * hop + n])) for i in range(k)])
    m = np.log1p(20 * mag)
    f = np.maximum(0, m[1:] - m[:-1]).sum(1)
    return np.concatenate([[0], f])


def tempo(f, lo=100, hi=190):
    """(bpm, phase s) of the best comb over the flux."""
    g = f - np.convolve(f, np.ones(100) / 100, "same")
    best = (-1, 0, 0)
    t = np.arange(len(g))
    for bpm in np.arange(lo, hi, 0.25):
        p = 200 * 60 / bpm
        for ph in np.arange(0, p, 1.0):
            at = np.round(np.arange(ph, len(g) - 1, p)).astype(int)
            s = g[at].mean()
            if s > best[0]:
                best = (s, bpm, ph / 200)
    return best


def band(x, a, b):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / R)
    X[(f < a) | (f >= b)] = 0
    return np.fft.irfft(X, len(x))


if __name__ == "__main__":
    want = next((float(a[6:]) for a in sys.argv if a.startswith("--bpm=")), 0)
    for p in [a for a in sys.argv[1:] if not a.startswith("--")]:
        st = load(p)
        x = st.mean(1)
        f = onsets(x)
        s, bpm, ph = tempo(f)
        lufs = subprocess.run(["ffmpeg", "-i", p, "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
        i = [l.strip() for l in lufs.split("\n") if l.strip().startswith(("I:", "Peak:", "LRA:"))]
        print(f"== {p}: {len(x)/R:.2f} s, tempo {bpm:.2f} (phase {ph:.3f} s), {' '.join(i[-3:])}")
        b = want or bpm
        bar = 240 / b
        bs = [band(x, 20, 120), band(x, 300, 3000), band(x, 6000, 20000)]
        db = lambda y: 20 * np.log10(np.sqrt((y**2).mean()) + 1e-6)
        n = int(len(x) / R / bar) + 1
        cells = ["/".join(f"{-db(y[int(k*bar*R):int((k+1)*bar*R)]):.0f}" for y in bs) for k in range(n) if (k + 0.2) * bar * R < len(x)]
        for k in range(0, len(cells), 8):
            print(f"  {k*bar:5.1f}s bar {k:2d}: " + "  ".join(c.rjust(8) for c in cells[k : k + 8]))
        lvl = np.array([db(x[int(t * R) : int((t + 0.1) * R)]) for t in np.arange(0, len(x) / R - 0.1, 0.1)])
        j = [(lvl[k + 1 : k + 4].mean() - lvl[max(0, k - 4) : k].mean(), k / 10) for k in range(4, len(lvl) - 4)]
        top = []
        for d, t in sorted(j, reverse=True):
            if all(abs(t - u) > 1 for _, u in top):
                top.append((d, t))
            if len(top) == 8:
                break
        print("  jumps up:", ", ".join(f"{t:.1f}s +{d:.0f}dB" for d, t in sorted(top, key=lambda z: z[1])))
