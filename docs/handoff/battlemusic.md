# battlemusic: battle music you notice, one of four tracks by chance

2026-12-29. The system is in docs/audio.md "Music". Sound only, no sim change: each client picks its own track.

## Why the owner heard none

It played in every case tried (after the opening, in the battle, on a rematch, in WATCH 4 CPU CARS, the commentator on) but was buried: each explosion ducked the
music bus and the announcer ducked its parent, so the two multiplied, down to a fifth of its level; every blast started the duck again; and
pile-ups of effects pulled it down at the final limiter.

| four CPU cars, four views, 40 s | before | after |
|---|---|---|
| music, LUFS | -18.7 | -16.7 |
| effects, LUFS (after: past their own compressor) | -10.7 | -11.7 |
| announcer while he talks, LUFS | -8.6 | -8.5 |
| music against effects, median of 0.4 s | -15.6 dB | -3.9 dB |
| the same, the worst tenth | -28 dB | -9.5 dB |
| loudest effects over the music | 25 dB | 8 dB |
| the deepest the music is ducked | -14 dB | -4 dB |

MUSIC's default is 8 (was 6); a save still at 6 comes up once (`settings.mix`), any other value is left alone. The menu track and the sting are trimmed to stay
within a decibel or so of where they were.

## The tracks

**2026-12-31, the owner's set after listening: dnb, dnb2 (dnb.sa3.0: melodic, bright chords), electro, electro2 (electro.sa3.0: a straight sixteenth-note pulse),
battle3. bigbeat is out.** Seam matches: dnb 0.867, dnb2 0.873, electro 0.767, electro2 0.799, battle3 0.779. What follows is the first set.

- **dnb**: 172 bpm drum and bass, rolling bass, spacious stabs. **bigbeat**: 130 bpm, fuzz bass guitar riff, live drums. **electro**: 146 bpm, dark
  syncopated breaks. **battle3** stays: 138 bpm acid techno, the best of the old ones for punch and room.
- Dropped: battle1 (dense, distorted middle), battle2 (no hook, a quiet first 20 s), battle4 (busy leads where the commentator is).
- Loops are 79 to 97 s, not two minutes: the best seams were there. `electro` has a quieter break of some 15 s near its end.
- **To overrule**: `?music=dnb|dnb2|electro|electro2|battle3` pins a track. runs/battlemusic/ in the main tree: chosen/, candidates/ (19), old/, mix/ (before and
  after). To swap one in: its file and loop range in tools/audio/build.py `MUSIC`, then `python3 tools/audio/build.py music <name>`, and `battleMusic` in data/audio.json.
  Runner-ups: dnb.sa3.5 (more heroic, clipped at the source), bigbeat.sa3.4, electro.sa3.2.

## Licence and spend

Stable Audio 3 Medium, `fal-ai/stable-audio-3/medium/text-to-audio`, $0.0376 a take, still the best Stable Audio found on fal; its page there says "trained on fully licensed data
for safe commercial use". Stability's own community licence for the model is reported as free under $1M a year of revenue: read it before the game earns that.

"battlemusic:" rows: $0.93. **Another $0.98 in "audio:" rows dated 2026-12-29 was a mistake**: `falaudio.ts --only .sa3` also matched December's takes, whose raw files
are not in a fresh worktree, and made 26 of them again. **Use `--dry` first, and a narrow `--only`, in a worktree.** The 26 are in runs/battlemusic/extra-december-prompts/.

## Not checked

An online match, a phone, Safari; the menus' level by ear; the mix over the trailers (they have their own score).
