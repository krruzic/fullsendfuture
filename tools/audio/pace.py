"""Tightens a spoken take: silence off both ends, no gap longer than --gap, a tempo lift with the pitch kept, then loudness
matched to -16 LUFS. Prints words a second (first sound to last, gaps included) when --words is given.
  python3 tools/audio/pace.py in.mp3 out.mp3 [--gap 0.12] [--tempo 1.08] [--words 22]      (numpy, ffmpeg)"""
import argparse, json, re, subprocess
import numpy as np

SR = 44100
HOP = 441


def load(f):
    c = ["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(c, capture_output=True, check=True).stdout, np.float32).copy()


def loud(y, down=32):
    n = len(y) // HOP
    db = 20 * np.log10(np.sqrt((y[: n * HOP].reshape(n, HOP) ** 2).mean(1)) + 1e-7)
    return db > db.max() - down


def seconds(y):
    i = np.flatnonzero(loud(y))
    return (i[-1] + 1 - i[0]) * HOP / SR


def tighten(y, gap):
    on = loud(y, 36)
    i = np.flatnonzero(on)
    a, b = max(0, i[0] - 2), min(len(on), i[-1] + 6)
    keep = int(gap * SR / HOP)
    parts, k = [], a
    while k < b:
        e = k
        while e < b and on[e] == on[k]:
            e += 1
        s = y[k * HOP : e * HOP]
        if not on[k] and e < b and e - k > keep:
            h = keep * HOP // 2
            s = np.concatenate([s[:h], s[-h:]])
        parts.append(s)
        k = e
    f = SR // 250
    out = parts[0]
    for p in parts[1:]:
        r = np.linspace(0, 1, f, dtype=np.float32)
        out = np.concatenate([out[:-f], out[-f:] * (1 - r) + p[:f] * r, p[f:]]) if len(p) > f < len(out) else np.concatenate([out, p])
    return out


def write(y, out, tempo, plain=False):
    raw = ["ffmpeg", "-hide_banner", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-"]
    t = f"rubberband=tempo={tempo}:pitchq=quality," if tempo != 1 else ""
    if plain:
        subprocess.run([*raw, "-v", "error", "-af", t.rstrip(",") or "anull", "-ar", str(SR), "-c:a", "pcm_f32le", out], input=y.tobytes(), check=True)
        return
    ln = "loudnorm=I=-16:TP=-1.5:LRA=20"
    r = subprocess.run([*raw, "-af", f"{t}{ln}:print_format=json", "-f", "null", "-"], input=y.tobytes(), capture_output=True)
    m = json.loads(re.search(rb"\{[^{}]*\}\s*$", r.stderr[: r.stderr.rfind(b"}") + 1]).group())
    k = ":".join(f"measured_{a}={m['input_' + b]}" for a, b in (("I", "i"), ("TP", "tp"), ("LRA", "lra"), ("thresh", "thresh")))
    af = f"{t}{ln}:{k}:offset={m['target_offset']}:linear=true"
    subprocess.run([*raw, "-v", "error", "-af", af, "-ar", str(SR), "-b:a", "160k", out], input=y.tobytes(), check=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("src")
    p.add_argument("out")
    p.add_argument("--gap", type=float, default=0.12)
    p.add_argument("--tempo", type=float, default=1.08)
    p.add_argument("--words", type=int, default=0)
    p.add_argument("--plain", action="store_true", help="a float wav with the level left alone")
    a = p.parse_args()
    y = load(a.src)
    write(tighten(y, a.gap), a.out, a.tempo, a.plain)
    if a.words:
        s = seconds(load(a.out))
        print(f"{a.out.split('/')[-1]:24s} {a.words / seconds(y):.1f} -> {a.words / s:.1f} words/s  ({s:.1f} s)")
