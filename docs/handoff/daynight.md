# daynight (day and night on eight arenas)

2026-12-27. Code: `src/view/day/`. Sheets and time lapses: runs/daynight/<arena>.jpg / .mp4 (main tree). The Dungeon has
none of it. View only: no simulation file reads the hour (test/day.ts; the world hash is the same under any of them).

## The clock (plan.ts)

- **A day takes 7 minutes** of match time (`DAY_SECS`), in the same proportions as the 10-minute one: dawn 5:00 to 7:15 in 56 s,
  dusk 16:45 to 19:30 in 63 s, the night quicker than the day.
- **CYCLE starts at a random hour** (`startHour(seed)`): uniform over the day's seconds, so slow dawn and dusk come up more often
  than their hours say. The seed is the match's own (`world.spec.seed`): rolled on every visit to the loading card (each
  match, each rematch), by the host online, whose spec every guest builds from. The sim never reads the hour.
- `PLANS[arena].own` is the hour of the designed look. It lays the sun's path and the bake, nothing else: a match may start
  anywhere without a bake. `?hour=own` holds it (arena loops, landing page shots, looks, light2 and perf use it).
- The loading card shows the hour the match opens at (LoadingScreen `hour`): a small clock, DAWN / DAY / DUSK / NIGHT.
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
  are at nothing and the sky lights the place. On the sunlit arenas' own side of the day the moon waits until the designed look
  has faded out (`Base.low`). `S.turn` is 0 at the swap: anything new that has a side must be multiplied by it. The Stadium's towers take the moon's part.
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

## No steps in the light

- test/day.ts goes round a whole day in thirtieths of a second on all eight arenas and fails on a step in any of the light's
  numbers. `tools/daysteps.ts <arena>` does it on the picture (`--see=<second>` shows a step); run it after a shader change.
- Never switch on `sig` or `dyKey.w` (`> 0.5`, `>= 1`): mix. That was Melee's step at 9:59 and one in the kit's glass.
- Reflections taken again fade in over 40 frames (probes.ts `fade`). The probe camera puts the sky back where it was: it left the
  dome moved, which was the clouds' jump on Plaza and Downtown.
- Tundra's snow went faster the longer a match lasted (time x gust): it sums the gust now.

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
- **Bakes: 93 to 125 s an arena, 14 min 40 s for all eight** (full); drafts 40 to 50 s. Moving an arena's own hour, key or
  tilt in plan.ts moves the sun's path: bake it again (test/run.ts says so).

## Left

- The bounce and the sky layers are grey (with one tint an arena): coloured bounce by day is lost, the lamps' is kept.
- Low sun and moon light come from 7 to 14 degrees up at the least, whatever the disc does: endless shadows are no use.
- Road Kill's sun shafts are cut for its designed hour and fade with it; Melee's follow the light.
- Surroundings take sun and moon without shadows on each other.
- The menus' loops, the posters and the landing page still show the pictures from before; they match the start hours.
- Not measured: a real phone, an integrated GPU, 4K.
