#!/usr/bin/env bash
# The announcer's broadcast chain: every line goes through this. Needs ffmpeg (rubberband, afir) and python3 with numpy.
#   tools/announcer/process.sh <booth|pa> in.mp3 out.mp3 [--gap 0.25] [--tempo 1.0] [--tick]
# booth: clean, dry and close: everything in the game. pa: the same voice over the arena's speakers (echo and a hall), an extra.
# out: .wav, .ogg or .mp3. --gap: longest pause kept (s); --tempo: speed with the pitch kept: it smears the consonants, so only where a line won't fit; --tick: radio squelch in / out.
set -euo pipefail
mode="${1:?booth|pa}" src="${2:?in}" out="${3:?out}"
shift 3
gap=0.25 tempo=1.0 tick=0
while [ $# -gt 0 ]; do
  case "$1" in
    --gap) gap="$2"; shift 2 ;;
    --tempo) tempo="$2"; shift 2 ;;
    --tick) tick=1; shift ;;
    *) echo "process.sh: $1?" >&2; exit 1 ;;
  esac
done
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
ff() { ffmpeg -hide_banner -v error -y "$@"; }

python3 "$here/../audio/pace.py" "$src" "$tmp/a.wav" --gap "$gap" --tempo "$tempo" --plain

# The whole band, one gentle compressor and a limiter. The gate only turns breaths and gaps down (14 dB) and lets go slowly, so word
# endings stay. No room, no drive, no low-pass: three short echoes "for a small room" were a comb filter (the owner: "underwatery"),
# and two hard compressors brought up mud and hiss.
clean="aresample=48000,highpass=f=75:p=2"
gate="agate=threshold=-36dB:ratio=3:range=-14dB:attack=2:release=220:knee=6:detection=rms"
tone="equalizer=f=260:t=q:w=0.9:g=-1.5,equalizer=f=3400:t=q:w=0.8:g=1.5"
comp="acompressor=threshold=-19dB:ratio=2.2:attack=15:release=180:knee=8"
case "$mode" in
  booth)
    ff -i "$tmp/a.wav" -af "$clean,$gate,$tone,$comp" "$tmp/b.wav"
    ;;
  pa)
    # horn speakers, one slap off the far stand, a short hall
    ff -f lavfi -i "aevalsrc='(random(0)*2-1)*exp(-4.5*t)|(random(1)*2-1)*exp(-4.5*t)':s=48000:d=1.5" -af "highpass=f=300,lowpass=f=4500" "$tmp/ir.wav"
    ff -i "$tmp/a.wav" -i "$tmp/ir.wav" -filter_complex "[0]$clean,$gate,$tone,$comp,highpass=f=220,lowpass=f=6500,equalizer=f=1800:t=q:w=1:g=3,apad=pad_dur=1.1,aformat=channel_layouts=stereo,asplit=3[d][s][h];[s]adelay=115|140,lowpass=f=3800,volume=-13dB[s1];[h][1]afir=dry=1:wet=1:irnorm=2,adelay=30|38,volume=-2dB[h1];[d][s1][h1]amix=inputs=3:normalize=0:duration=first" "$tmp/b.wav"
    ;;
  *) echo "process.sh: booth or pa" >&2; exit 1 ;;
esac
if [ "$tick" = 1 ]; then
  ff -f lavfi -i "aevalsrc='0.22*(random(0)*2-1)*exp(-22*t)+0.12*sin(2*PI*1750*t)*exp(-45*t)':s=48000:d=0.12" -af "highpass=f=700,lowpass=f=5200" "$tmp/t.wav"
  ff -i "$tmp/t.wav" -i "$tmp/b.wav" -i "$tmp/t.wav" -filter_complex "[0]aformat=channel_layouts=stereo[x];[1]aformat=channel_layouts=stereo[y];[2]aformat=channel_layouts=stereo[z];[x][y][z]concat=n=3:v=0:a=1" "$tmp/c.wav"
  mv "$tmp/c.wav" "$tmp/b.wav"
fi
# loudness last: -16 LUFS, peaks under -1.5 dBTP
n="loudnorm=I=-16:TP=-1.5:LRA=11"
m="$(ffmpeg -hide_banner -i "$tmp/b.wav" -af "$n:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')"
g() { python3 -c 'import json,sys; print(json.loads(sys.argv[1])[sys.argv[2]])' "$m" "$1"; }
case "$out" in
  *.wav) codec=(-c:a pcm_s16le) ;;
  *.ogg) codec=(-c:a libvorbis -q:a 7) ;;
  *) codec=(-b:a 256k) ;;
esac
ff -i "$tmp/b.wav" -af "volume=$(python3 -c "print(-16-float('$(g input_i)'))")dB,alimiter=limit=0.82:attack=3:release=80:level=disabled" -ar 48000 "${codec[@]}" "$out"
