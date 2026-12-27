# daynight (day and night on eight arenas)

2026-12-27. Code: `src/view/day/`. Sheets and time lapses: runs/daynight/<arena>.jpg / .mp4 (main tree). The Dungeon has
none of it. View only: no simulation file reads the hour (test/day.ts; the world hash is the same under any of them).

## The clock (plan.ts)

- **A day takes 10 minutes** of match time: a match of 4 to 6 minutes sees about half of one. Dawn and dusk are slowed
  (5:00 to 7:15 in 80 s, 16:45 to 19:30 in 90 s), the night is quicker than the day (3.5 minutes with its twilight).
- It starts at the arena's own hour, where the picture is the designed one: Stadium, Melee, Tundra, Atomic, HIRISE 3:00
  (sunrise about 1:50 in, day until about 6:00), Plaza 5:18 (its blue hour is now the one before sunrise), Road Kill 6:21
  (its low sun now rises), Downtown 18:00 (sunset, then the night: the one arena that is mostly dark for a match).
- The hour is worked out from `world.time`, so it is the same in every view and on every machine online.
- Rule `daytime` (RULEBOOK > MATCH > TIME OF DAY): CYCLE, DAWN 6:42, DAY 13:00, DUSK 17:33, NIGHT 0:30. `?daytime=night`,
  or `?hour=17.5` for tools; `rb.day.hold = 17.5` in the console.
- Sun and moon go round one circle per arena, twelve hours apart, laid so that it passes through the designed key light.

## The light

- **Layers** (`pnpm bake <arena>`, the same command, one Blender run): `.a` lamps that burn all day and what glows, `.n` lamps
  from dusk, `.d` direction + AO, `.s` a white sky, `.k` the bounce of a white sun from four places on its path. Which lamp
  is which: plan.ts `allDay`. layers.ts mixes them by the hour into the one light map the arena shader always read, a strip a
  frame: nothing is added to that shader's cost, on any preset. The old whole and `.b` maps are gone for these arenas.
- **Key** (state.ts): one live light. Sun, then the glow it leaves, then the moon; they swap at a sun 6 degrees down, where both
  are at nothing and the sky lights the place. The Stadium's towers take the moon's part.
- **Every preset has the live key now**, also LOW, MOBILE and SHADOWS OFF: the still shadow map alone, four comparisons a
  pixel (one on phones), because no light map holds a sun any more. Cars there ask with a ray whether the sun reaches them.
- **Lamps**: `S.lamps` runs 0..1 over some ten seconds round sunset and sunrise. Each lens strikes at its own point of it
  (arenaView.ts `lensHours`), windows go one by one (`dyLamp.y` lowers the share that is lit).
- **Surroundings** (relight.ts): env/kit.ts keeps colour and lamps apart and lights them by the hour. Other dressing shaders are
  wrapped by kind: `userData.day` = lamp, lit, sign, air, look, fade, none. A new additive material counts as a lamp, an
  opaque one as lit; say so if that is wrong. A multiplying decal is left alone.
- **Sky** (sky.ts): scattered light in a small panorama, clouds marched into a map of the sky (40 to 80 strips, one a frame),
  sun, moon and stars per view. All procedural: no fal spend.
- **Reflections** are taken again a piece at a time (probes.ts `ProbeCam`), a full round in 1 to 25 s by preset and arena.
- Levels are in `LOOKS` (state.ts), as levels on the finished picture. `floor` is the extra light in the shade at night.
  `tools/daystate.ts [arena]` prints the numbers by the hour.

## Readability (tools/light2.ts, spots under target; `--hour=H` is new)

| arena    | spots | before | start | 5:36 | 12:30 | 18:18 | 0:30 |
| -------- | ----- | ------ | ----- | ---- | ----- | ----- | ---- |
| stadium  | 496   | 126    | 43    | 62   | 3     | 48    | 101  |
| melee    | 451   | 161    | 21    | 33   | 0     | 22    | 50   |
| tundra   | 554   | 31     | 13    | 27   | 0     | 16    | 20   |
| atomic   | 563   | 2      | 1     | 0    | 0     | 0     | 0    |
| downtown | 419   | 254    | 27    | 14   | 0     | 53    | 13   |
| plaza    | 577   | 404    | 128   | 303  | 7     | 85    | 162  |
| roadkill | 837   | 161    | 65    | 63   | 4     | 67    | 68   |
| hirise   | 477   | 236    | 22    | 14   | 1     | 9     | 36   |

The "start" column was taken with the clock running, so it covers the first minute or so. The 12:30 column and "start" are from
before the last lift of the night levels.

## Cost (this machine, build, 4 players 1920x1080, vsync off, 8 s; before = 2669704)

| arena    | HIGH before | HIGH, from its start | HIGH at 12:30 | textures MB (perf.ts) | light files MB, desktop | phone      |
| -------- | ----------- | -------------------- | ------------- | --------------------- | ----------------------- | ---------- |
| stadium  | 146         | 142                  | 139           | 374 -> 410            | 6.0 -> 10.4             | 2.1 -> 4.5 |
| melee    | 159         | 151                  | 152           | 451 -> 487            | 6.8 -> 11.8             | 2.3 -> 5.2 |
| tundra   | 147         | 140                  | 146           | 290 -> 325            | 6.3 -> 10.9             | 2.2 -> 4.7 |
| atomic   | 155         | 146                  | 145           | 320 -> 356            | 5.1 -> 8.8              | 1.8 -> 3.8 |
| downtown | 147         | 144                  | 147           | 316 -> 352            | 5.1 -> 6.7              | 1.8 -> 3.0 |
| plaza    | 147         | 141                  | 142           | 388 -> 423            | 6.2 -> 10.5             | 2.1 -> 4.6 |
| roadkill | 159         | 148                  | 153           | 301 -> 336            | 6.6 -> 11.0             | 2.3 -> 5.0 |
| hirise   | 150         | 140                  | 142           | 490 -> 525            | 5.8 -> 10.9             | 2.2 -> 4.9 |

- `Renderer.pace` trades resolution for frame rate on HIGH, so part of the cost may show there and not in the fps.
- MEDIUM 211 to 314 fps (was 238 to 344), LOW 337 to 483 (was 379 to 566). MOBILE is paced: no difference seen here.
- Title (Stadium behind it): 37.6 -> 42.3 MB on the wire, phone profile 13.5 -> 15.9. GPU textures as allocated: 680 -> 765 MB,
  phone 159 -> 208.
- Uniforms: 217 at most on HIGH, 167 on LOW / MOBILE (budgets 900, 200); 15 textures at most.
- **Bakes: 93 to 125 s an arena, 14 min 40 s for all eight** (full); drafts 40 to 50 s. Moving an arena's start hour, key or
  tilt in plan.ts moves the sun's path: bake it again (test/run.ts says so).

## Left

- The bounce and the sky layers are grey (with one tint an arena): coloured bounce by day is lost, the lamps' is kept.
- Low sun and moon light come from 7 to 14 degrees up at the least, whatever the disc does: endless shadows are no use.
- Road Kill's sun shafts are cut for its designed hour and fade with it; Melee's follow the light.
- Surroundings take sun and moon without shadows on each other.
- The menus' loops, the posters and the landing page still show the pictures from before; they match the start hours.
- Not measured: a real phone, an integrated GPU, 4K.
