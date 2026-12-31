# mineglow: making a laid mine easier to see

2026-12-29. The owner asked for three variants "of giving the mines more of a light / glow so they're easier to see". He picked
**A** the same day: it is the default on every preset. The rest stay to compare; `current` (PLAIN) is the model as it was. View only. Pictures and clips: `runs/mineglow/` in the main tree (`sheet.jpg` compares all four).

**To compare**: `?mineglow` in the address (with the menus, or on a dev URL), then F9 goes through PLAIN / A / B / C (the name shows for 2.5 s); `?mineglow=a`, `b`,
`c` or `current` starts on one. `*` marks the default. Plenty of mines at once: add `&mineField=1` to a dev URL.

- **A, beacon**: a red lens that blinks twice and waits (a beat in 1.6 s, up to 2.4 a second as a car comes), twelve lights round the rim with two
  white-hot heads running round it, their two beams on the ground (3 m). Far off it is a dot over a bar, each a few pixels at least. Red whoever
  laid it: danger, nothing to work out; the painted ring on the shoulder is the owner's colour.
- **B, ground ring**: an amber line and hazard dashes where a car's middle sets it off (`trigger` + 0.6 m, as `World.updateMines` has it), laid on
  the ground's own shape (12 rays when it lands); breathes slowly, redder as a car comes. Amber: road paint, no player's colour is taken for it.
- **C, marker**: an aerial with a lit tip, a spike of light to 2.9 m, a line sweeping the ground, a spit of sparks. In the owner's colour: whose it is.
- A mine that can't hurt you (yours, a team mate's) is under half as bright and does not pulse; green in A and B, C keeps its colour with a short spike.
- LOW / MOBILE: flat ground, no aerial, dashes, sweep or sparks.

Code: `src/view/fx/mineGlow.ts` (looks, shaders; `MINE_PICK` is the default), `src/view/fx/mines.ts` (pulse, numbers per mine), `src/app/mineglow.ts` (F9);
strengths `GLOW.mine*`. Two draws for all mines plus the lens or aerial; no real lights. PLAIN makes none of it.
A match holds at most `weapons.mine.live` (64, data/tuning.json) mines and the view draws as many: one more and the oldest goes with a fizzle, harmlessly
(`World.layMine`, the one way a mine is laid).

## Taller, with a lit rim (2026-12-30)

The owner: some of the yellow and red floor lights now look like mines; mines are too flat and need a light round the rim. Pictures: `runs/mineglow/v2/` (main tree).

- **Shape** (`mines.ts` `stand`): the same model stood up in code: 0.84 m to the top of its lamp, was 0.40; the same width. A foot, a side twice as tall, a proper dome, six horns
  between the spikes, all in the model's own atlas. It lands flat and stands up as the spikes come out; in the dropper and in the air it is as flat as before.
- **Rhythm**: arena lamps are steady, flicker or swell slowly; none blinks twice or runs round. Yours and a team mate's: the rim green and steady, no beams.
- **Collision** is as it was: it goes off for a car whose middle is within 3.0 m, so an enemy's nose is at the spikes at the most. A car it does not go off for (a team mate's, or anyone's in
  the 0.8 s before it is armed) would drive through a tall mine: it folds down to its old height under one. View only.
  GIANT cars reach about a metre into a mine before it goes off, as before: the sim's 0.6 m for the car's body does not grow with `carScale` (not changed; it would be `0.6 * carScale + ...` in `updateMines`).
- **Cost of a mine a view**: 2832 triangles, was 2656; still five draws for all of them. LOW / MOBILE: 2528, was 2082, and five draws, was four (they have the lens and rim now).
- **Still mine-like at 50 m in a still**: Atomic's red beacons (domed, red, pulsing) and Station's red track studs when they flash for a train. In motion the double blink tells them apart.
