# mineglow: making a laid mine easier to see

2026-12-29. The owner asked for three variants "of giving the mines more of a light / glow so they're easier to see". He picked
**A** the same day: it is the default on every preset. The rest stay to compare; `current` (PLAIN) is the model as it was. View only. Pictures and clips: `runs/mineglow/` in the main tree (`sheet.jpg` compares all four).

**To compare**: `?mineglow` in the address (with the menus, or on a dev URL), then F9 goes through PLAIN / A / B / C (the name shows for 2.5 s); `?mineglow=a`, `b`,
`c` or `current` starts on one. `*` marks the default. Plenty of mines at once: add `&mineField=1` to a dev URL.

- **A, beacon**: a red lens with a hot middle, its light on the ground (3 m), a halo that keeps a few pixels far off. One slow beat in 2 s,
  up to 4.5 a second as a car comes. Red whoever laid it: danger, nothing to work out.
- **B, ground ring**: an amber line and hazard dashes where a car's middle sets it off (`trigger` + 0.6 m, as `World.updateMines` has it), laid on
  the ground's own shape (12 rays when it lands); breathes slowly, redder as a car comes. Amber: road paint, no player's colour is taken for it.
- **C, marker**: an aerial with a lit tip, a spike of light to 2.9 m, a line sweeping the ground, a spit of sparks. In the owner's colour: whose it is.
- A mine that can't hurt you (yours, a team mate's) is under half as bright and does not pulse; green in A and B, C keeps its colour with a short spike.
- LOW / MOBILE: flat ground, no lens or aerial, dashes, sweep or sparks.

Code: `src/view/fx/mineGlow.ts` (looks, shaders; `MINE_PICK` is the default), `src/view/fx/mines.ts` (pulse, numbers per mine), `src/app/mineglow.ts` (F9);
strengths `GLOW.mine*`. Two draws for all mines plus the lens or aerial; no real lights. PLAIN makes none of it.
A match holds at most `weapons.mine.live` (64, data/tuning.json) mines and the view draws as many: one more and the oldest goes with a fizzle, harmlessly
(`World.layMine`, the one way a mine is laid).
