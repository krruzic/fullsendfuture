# Audio

Everything you hear, how it is mixed, where it came from and how to remake it. Code: `src/app/sound.ts` (the
`Sound` class the game and the menus talk to), `src/app/audio/` (engine synth, its AudioWorklet, the rpm model).
Numbers: `data/audio.json` (mix, per-sound gains, voice limits, engine profiles, car -> engine, arena -> track) and
`data/music.json` (loop points, written by the build). Assets: `assets/sfx/<id>.<n>.ogg` (variants per id),
`assets/music/<track>.ogg`.

## The mix

```
one-shots / loops ─┐
engine worklet ── engines (trim) ─┐
                                  sfx ──┐
     ambience (own bed, trim) ──────────┤
                         music ─────────┼── mix (trim) ── compressor-limiter (-2 dBFS, 20:1, 2 ms) ── soft clip ── out
                         ui ────────────┘
```

- **Loudness.** Files are normalised by the build: one-shots so their loudest 400 ms is -14 LUFS (momentary),
  loops to -20 dBFS RMS, music to -15 LUFS integrated, everything peak-limited to -2 dBFS before Vorbis. The game
  then sets each sound's level in `data/audio.json` `gain` (explosions 1.0, weapons 0.5-0.8, details 0.45-0.6).
  Measured in the browser after the limiter at the menus' default options (`tools/audio/soundcheck.ts`, 20 s of
  scripted driving and shooting with music): **1 player about -17 dBFS RMS mean, 4 players about -15**, peaks
  under -1 dBFS, the limiter working only on pile-ups (a few dB). That is a console-game level (-16 to -18 LUFS).
- **Volumes.** The options screen sets the `sfx`, `ui` and `music` buses (`src/ui/sfx.ts`: master x effects,
  master x music; squared taper). `Sound.setVolumes({ master, sfx, music })` does the same for anyone else. Until
  the menus run (dev URLs), the buses start at the menus' defaults so a dev match sounds like a real one.
- **Ducking.** A car explosion dips the engines to 60% for about half a second; the music: see "Music". Pause holds the music at 45% and
  silences the world.
- **Voice limits.** 40 sample voices, priority stealing (kill confirm, explosions and pickups beat gunfire); per
  sound caps and minimum gaps in `limits` (gatling 5 at once 30 ms apart, hits 4, booms 4, car booms 3...); the
  continuous sounds are pools that never allocate: 4 engines, 4 squeals, 4 scrapes, 4 winds, 4 rockets in flight.

- **The announcer** (docs/handoff/announcer-system.md; on by default): his own `voice` bus into the mix. `sfx` and `music` pass through a bed each that steps back
  while he talks (`underSfx`, `underMusic`) and is at unity otherwise.

- **Ambience** has its own bus (`ambience`, OPTIONS > AUDIO > AMBIENCE) beside the effects, and steps back under the announcer
  (`underAmbience`). See "Ambience" and "Space".

## Ambience

What an arena sounds like with nobody in it: `src/app/audio/ambience.ts`, every number in `data/ambience.json`, samples in
`assets/amb` (built by `python3 tools/audio/ambience.py`, which also measures them; `--check` only measures). Only in a match,
fetched per arena on its first frame, dropped when another arena's come.

- **Beds**: 28 s stereo loops at -26 LUFS, each played twice at once (the second at 0.94 speed from elsewhere in the file), their
  levels wandering apart every 4 to 10 s. `gust`: darker as it drops. `day` / `night`: level by the hour. `where`: only in the open /
  only indoors, by how many of the views are.
- **Spots**: loops at a place, heard by the view nearest to one. **Calls**: one-shots every so often, anywhere or at a place.
- **The crowd** (`crowd.ts`, Stadium): `energy` 0..1 lifts the cheering bed; a kill is a cheer, two in 5 s or the hoop a roar, a wreck
  nobody caused a groan, the win a roar and air horns; on match point it stays up. Others can call `game.sound.crowd("cheer" |
  "roar" | "groan" | "horn", 0..1, pos?)`: the same twice within a second or three is said once.
- **A dip** of 4 dB round 2.2 kHz in beds and spots leaves room for the announcer's words.

## Space

`src/app/audio/space.ts`: one convolution reverb per arena, a second where part of it is indoors (`zones`: Stadium's bunker,
Tundra's tunnel, Atomic's pump houses, Downtown's garage, Plaza's tunnel and car park, under Road Kill's decks, HIRISE's decks).
The impulse responses are made at the start of the match from the numbers in `spaces`; nothing is downloaded. A sound goes
into the space its source is in; engines go in 4 dB lower (`engineSpace`). Little under 400 Hz comes back. The returns are on
the effects bus, so they follow EFFECTS and the announcer. On phones tails stop at 1.4 s.

## Split screen (decided)

**One combined mix with one listener per view.** Each sound plays once, at the level of the view that hears it
loudest (distance to that view's car, 90 m range), **panned by where it lands on that view's slice of the screen**
(the camera's projection: left of P1's picture = left of P1's quadrant), and low-passed when that view can't see it.
A player's own sounds never drop below a floor, so you hear your own hits and pickups even from across the arena;
"minor" sounds (pickups, empty clicks, low-health beeps, kill confirms, missile lock warnings) play only through
their owner's view. With 2 players stacked top / bottom both views span the full width, so panning is by position
in the picture; with 3-4 the quadrants pan left / right. Per-view mixes (four separate stereo images summed) were
rejected: every sound would play up to four times, phasing and stacking 4x as loud.

- Engines: everyone's engine plays, placed like any sound; your own at `ownEngine`, the others at `otherEngine`,
  all a little quieter as views are added (1.25 / sqrt(views)) so four engines on one output don't wall up.
  Doppler against the nearest other view (x1.5, capped at ±12%).
- Wind and the wing glide are per view (your car's speed), panned to the view's slice.

## Engines

A synth, not samples: one AudioWorklet runs every car's engine (`engineDsp.ts`, ~1% of one core per engine on
the dev box, a silent voice costs nothing). A four-stroke crank at the car's rpm fires each cylinder at its angle;
uneven angles and per-cylinder strength make the cross-plane V8 burble and lumpy-cam idles (which also wobble cycle
to cycle); each firing is a click plus a few ms of noise into a smoothed pressure pulse, a block resonator and an
exhaust-crack resonator, through a pipe comb, an asymmetric saturator driven by load, and a low-pass that opens
with throttle and revs (off throttle it goes dark). Layers on top: intake noise riding the firings, supercharger /
fan whine locked to the crank, a turbo whistle that spools (and a blow-off sample on lift), a turbine layer, overrun
pops after lifting at high revs (plus backfire samples), a torque cut and fast rpm drop at each upshift, a rev
limiter at the redline (in the air with the throttle pinned).

The sim's gears are cosmetic, so `rpm.ts` owns the gearbox feel: rpm climbs through each gear's band and drops at
the upshift, a launch revs at a standstill, airborne revs to the limiter with the throttle (to idle without),
coasting follows road speed without shift jumps.

| profile | car | character |
| --- | --- | --- |
| v8muscle | Brawler | cross-plane V8 burble + blower whine |
| v8hotrod | Inferno | the lumpiest idle, open stacks, the most crackle |
| v8police | Interceptor | smoother, deep V8 |
| monster | Stomper | big blown V8, slow and deep, loud blower |
| v6turbo | Vortex | raspy 8,600 rpm twin-turbo V6, whistle and blow-off |
| v8twinturbo | Hauler | gruff twin-turbo V8, big turbo whoosh |
| i4turbo | Pip | buzzy turbo four + jet-pod hiss |
| boxer | Sandstorm | thrummy air-cooled flat four + cooling fan |
| v6rocket | Freighter | workhorse V6 + rocket roar |
| v12jet | Monarch | silky V12 + jet whine |
| v10formula | Apex | 13,000 rpm V10 scream |
| i6cab | Cabbie | smooth straight six with gear whine |
| hover | Glider | no pistons: turbine whine and jet roar |

`node --experimental-transform-types tools/audio/engines.ts [profile] [--trim]` renders each through a scripted
drive (idle, full-throttle run through the gears, lift-off, a jump on the limiter, braking, a blip) to
`runs/audio/engines/*.wav`, prints peak / loudness / band balance / CPU, and with `--trim` the trim that puts full
throttle at -18 dBFS RMS (paste into `trim`; all profiles are matched). Measured: idle about -32, full throttle -18,
coasting -29 dBFS; band balance close to the generated reference V8 loops (strong 20-500 Hz, 2-6 kHz ~20 dB down).

**Honest status:** blind reviews by an audio LLM call every engine "synthetic" (2-3 / 10 realism); it also called a
real (public-domain) car recording 2 / 10, so take that with salt, but the engines are the first thing to listen
to. Generated constant-rpm loops (ElevenLabs) scored 4-6 / 10 yet revved inside "constant" loops and didn't match
each other; if the synth doesn't convince, the next step is grains from recordings driven by this same rpm model.

## Sound effects

ElevenLabs Sound Effects v3 through fal (`tools/audio/sfx.json` has every prompt), 2-4 takes each, reviewed
take by take by an audio LLM (score, what it actually sounds like, problems), bad takes regenerated (backfires
were near silent, squeals warbled, the first pickups / repairs lacked their chime), the picks listed best first in
`tools/audio/build.py` `PICKS`. Events -> sounds are in `Sound.handle()`:

| event | sound |
| --- | --- |
| weapons | pea, gatling, plasma, rocket, missile (+ lock-on warning in the target's view), grenade (+ bounce), mine drop (+ arming beep), sonic blast, empty click |
| hits | metal hit (by damage), shield deflect, world impacts |
| explosions | rocket/grenade/mine blast, car explosion (ducks music and engines) |
| car | crash (by closing speed) / bump, landing thump (by impact), wall scrape loop (by speed), tyre squeal loop (by wheel slip), wheel ripped off, boost pad, wings out / in, wind and glide |
| engine | synth (above), turbo blow-off and backfires on lift-off |
| game | pickup, repair, shield up, cloak, power-up running out, respawn, kill confirm (killer's view), low-health beep (under 25% hp, faster under 12%) |
| menus | `Sound.ui(name)`: move, change, select, back, confirm, ready, unready, join, leave, count, go, error, open, close. Shaped in the build (`UI_SHAPE`): the move tick is pitched down, low-passed at 1.6 kHz, 60-70 ms, played at about -29 LUFS (centroid ~1-1.6 kHz, was -21 LUFS / 2.4-3.4 kHz / 200 ms), ~10 dB under select (-19, centroid 1.8 kHz, was 7.3 kHz) and confirm (-17) |

## Music

Stable Audio 3 medium through fal (prompts in `tools/audio/music.json`), instrumental: menu (124 bpm big-beat electro-breaks), two results
stings, and the battle pool (`battleMusic` in data/audio.json): dnb (172 bpm), bigbeat (130, fuzz bass guitar), electro (146, dark breaks), battle3
(138, acid techno). Each: two bars, then a bar-accurate loop (tempo and downbeat from onsets, the loop end where band energies 2 s either side
best match the start, sample-exact by cross-correlation, a 25 ms crossfade baked in). docs/handoff/battlemusic.md has how they were chosen.

Which plays: the menus' `music("menu")`; `music(null)` lets the game decide: one of the pool by chance, never the one heard last
(`?music=<name>` pins one). It runs from the opening to the win, goes on lower under the replay, and gives way to the sting at the winner's
picture (at the win itself where there are no scenes). Fetched and decoded only when wanted, dropped when it changes (about 35 MB of PCM).

**Where it stands in the mix.** One gain (`musicBed`, `Sound.stepBack`) steps back for one thing at a time, never two multiplied: 4 dB while the
announcer talks, 4.4 dB for a fifth of a second under a car explosion or a big blow, at most every 2.5 s. Weapon blasts leave it alone. The
effects have a compressor of their own (`holdDb`) before the mix, so a pile-up doesn't pull the music down at the limiter.

## Rebuilding

- Generate (paid, logged in SPEND.md, stops at $8 of audio): `node --experimental-transform-types tools/falaudio.ts
  tools/audio/sfx.json` (or `music.json`); existing outputs are skipped. Raw takes land in `runs/gen/audio/`.
- Review: `tools/audio/analyze.py <files> [--tempo]` (loudness, true peak, bands, silence, tempo);
  `tools/audio/judge.ts <prompt.txt> <files>` (an audio LLM's ears, ~$0.03 a call, logged).
- Build: `python3 tools/audio/build.py [sfx] [music]` -> assets + data/music.json.
- Check live: `node --experimental-transform-types tools/audio/soundcheck.ts --players 4` with the dev server up.

## What to listen for

1. Engines, per car (`?players=1&cars=brawler`, ...): does each read as its class; shifts, lift-off pops, the
   limiter in the air; idle level (maybe too quiet: `gainNow` in engineDsp.ts).
2. Music vs effects at default options (`mix.music`), and the loop seams (menu ~1:52, dnb ~1:32, bigbeat ~1:40,
   electro ~1:22, battle3 ~1:41).
3. Gatling and pea spam in 4 players (limits), explosion ducking depth, low-health beep annoyance.
4. Squeal (the weakest sample): synth it in the worklet if it grates.
