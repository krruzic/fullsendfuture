# arenasound: what each arena sounds like, and the space it puts the cars in

2026-12-29. Sound only, no sim change. How it works, numbers and rebuilding: docs/audio.md "Ambience" and "Space".

## Hooks for others

- **-> stadium2 (crowd)**: the crowd's sound already reacts by itself to what yours does: a kill, two kills in 5 s, a wreck nobody caused, a
  car through `HOOP`, match point, the win. For anything else call `game.sound.crowd("cheer" | "roar" | "groan" | "horn", k 0..1, pos?)`.
  The same call twice within 1 to 3 s is said once, so doubling is harmless. The idle Mexican wave has no sound yet: `crowd("cheer", 0.3, pos)` would do.
- **-> anyone adding a sounding thing** (birds, steam): one line in data/ambience.json, `spots` (a loop at places) or `calls` (now and then). Samples there
  now: steam, fan, generator, neon, fountain, torch, lap, bird, gust.
- **-> anyone adding a bus or moving a level**: ambience is beside the effects, not under them (`ambienceBed` > `ambience`).

## What shipped before this

About 90 one-shots (assets/sfx, ElevenLabs v3), a synth engine per car, five music loops and two stings (Stable Audio 3), the announcer. No ambience and no
reverb anywhere. Split screen is one mix: a sound plays once, at the level of the view that hears it loudest, panned to that view's part of the screen;
engines at 1.25 / sqrt(views). Sources and licences: SOURCES.md.

## What each arena has

| arena | beds | at places | now and then | space / indoors |
|---|---|---|---|---|
| Stadium | murmur, cheering (by how worked up they are), floodlight hum at night | the hoop's buzz | air horns, PA chime | bowl 1.7 s / bunker |
| Tundra | wind with gusts, half as loud at night | generators: station, rig | gust, river ice groaning | open / tunnel |
| Melee | ventilation hush | pool, wall fans | a jet taking off outside, roof ticking | hangar 2.9 s |
| Atomic | reactor hum, pumps | ooze, geiger, tower steam, pump houses | far alarm | open / pump houses |
| Downtown | city by day, quieter city by night | neon at night | siren, elevated train, horns | street, 3 dB more at night / garage |
| Plaza | leaves, birds, city by day; crickets by night | fountain | blackbird by day | open / tunnel, car park |
| Road Kill | highway drone and wind | gas station's buzz | container clanks, train horn | open / slap under both decks |
| Dungeon | low hall drone | torches | drips, the chasm's breath | stone hall 2.7 s |
| HIRISE | fans and tube buzz on the decks; wind and city on the roof | chillers, the lift while it moves | siren, horns | roof / tight concrete slap |

## Sources and licence

ElevenLabs Sound Effects v3 through fal (`elevenlabs/sound-effects/v3`, $0.002 a second, tagged "Commercial use" on its page; ElevenLabs' terms apply:
elevenlabs.io/terms). Prompts: tools/audio/ambience.json. Synthesised in tools/audio/ambience.py, free: floodhum, neon, geiger, lap, drip, tick, pa.
Dropped on the audio model's listen: a PA take with words in it, splashes for drips, bangs for ticks, crunching for ice, a lift that clunked.

## Measured (a four-car CPU battle, after the option levels, before the limiter, dBFS RMS)

- Beds and spots are built at -26 LUFS, one-shots at -20 (loudest 400 ms; the synthesised ones -24). In the mix: ambience -31 to -33, music -19 to -23,
  effects -12 to -16. The Stadium -22 with a groan and a win in it, -17 at the roar. Reverb returns 11 to 14 dB under the effects.
- The limiter takes up to 7 to 10 dB on the biggest moments of a four-car fight. Whether it did before this was not measured.
- An audio model's listen to the Stadium mix: groan, roar and horns heard; the roar still a little under the guns; "muddy" and "clipping" on the
  loudest explosions. The output peaks at -1.2 dBFS (limiter and soft clip), so that is the limiter working, not overs. For the owner's ears.
- Runs: runs/arenasound/ in the main tree (mix.webm, loops.wav: every loop over its seam, shots.wav; the last two are the first takes).
- Not done: a listen to any arena's mix but the Stadium's; the announcer over the ambience; CPU cost; a phone; the pause menu's new row; day and night turning over.
