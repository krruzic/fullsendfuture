# Rush 2049 reference: how the real cars behave, and how our tuning maps to it

Clean-room behavioural reference. We measured the N64 game's cars from the outside (their position and orientation
each frame while a script drove them) and fitted our own physics (src/sim/car.ts, data/tuning.json) to the
numbers. **No game code, no recompiled code and nothing extracted from the ROM is in this repository**; only the
measured facts below. The measuring setup lives outside the repo (see "How it was measured").

## Sources

- The owner's ROM, *San Francisco Rush 2049 (USA)*, SHA-1 `3f99351d7bb61656614bdb2aa1a90cfe55d1922c` (read only).
- [n64hub/rush-2049-recomp](https://github.com/n64hub/rush-2049-recomp) (GPL-3.0), cloned read-only to
  `~/Projects/ref/rush-2049-recomp`: its headless driver runs the game with no window; its notes give the car table
  (`0x8014A250`, 0x808 bytes a car), the frame-state word (`0x801174B4`), the race clock (`0x801543CC`) and the
  menu cursors used to reach a race.
- The N64 / Dreamcast manuals and the GameFAQs guides (GreenFlag / superstar64 v3.0, JPlayer's coin FAQ):
  controls, wings, parts, battle weapons and arenas (docs/design.md quotes what we use).

## How it was measured

- `~/Projects/ref/rush-headless`: the recomp's `headless/` build (native, clang, Linux), with a local probe
  (`headless/probe.cpp`, ours, never published) that drives port 1 from a plan file (`until <addr> <mask> <value>`,
  `hold <ms> <buttons> <x> <y>`, `head <ms> <buttons> <deg> <gain>` = hold a heading, `mark`, `log`) and logs the
  first two car blocks every controller read (60 Hz) with the race clock.
- `~/Projects/ref/rush-probe`: the plans (`*.body`, `nav_stunt.inc` = title -> Stunt -> first stunt arena),
  `run.sh`, and the analysis (`rec.py`, `an.py`, `meas.py`). Runs used `--fps 30` (the game's Original rate).
- The stock car, stock parts (the default car on the car select), automatic transmission, in the first Stunt arena
  (a big open floor with arrow strips and a kicker), driven straight from the spawn.

Car block fields found (offsets into a car's 0x808 bytes, floats, game units = **feet**):

| offset | what |
| --- | --- |
| `0x22C/0x230/0x234` | position x, y (up), z |
| `0x2EC..0x30C` | orientation, rows: side (left) `0x2EC`, up `0x2F8`, forward `0x304` |
| `0x48` | speed along the ground (ft/s), = `-0x220` |
| `0x18` | net longitudinal force; acceleration = value / 100 (ft/s^2) |
| `0x238..0x2D0` | eight corner / wheel points (world); wheelbase 7.85 ft (2.39 m), track 5.5 ft (1.68 m) |
| byte `0x731` | 1 while the wings are out |

## What the real game does (stock car)

| measure | Rush 2049 | in metres |
| --- | --- | --- |
| gravity, airborne | 38.8 ft/s^2, constant (no extra float at the apex) | 11.8 m/s^2 (1.2 g) |
| air drag | linear, ~0.012-0.016 /s | tiny: an 8 s flight loses ~10% speed |
| 0 -> 88 ft/s (60 mph) | 1.8 s | 0 -> 26.8 m/s |
| speed after 5.5 s of full throttle | 165 ft/s | 50.3 m/s |
| still accelerating at | 199 ft/s after 10 s (+7 ft/s^2) | 60.7 m/s, +2 m/s^2 |
| net acceleration vs speed | 46 / 41 / 30 / 21 / 16 / 11 / 7 ft/s^2 at 36 / 60 / 87 / 110 / 157 / 170 / 196 ft/s: almost linear in speed | 14 m/s^2 at rest, ~0 near 70 m/s |
| coasting | 1.0 ft/s^2 at 14 ft/s, 6.1 ft/s^2 at 133 ft/s | 0.3 / 1.9 m/s^2 |
| braking (B) | 137.7 -> 0 ft/s in 1.55 s, constant 89 ft/s^2 | 2.8 g, 32 m from 42 m/s |
| B at a standstill | does not reverse (reverse is a separate button) | |
| full lock, steady | lateral acceleration ~78 ft/s^2 at every speed above ~60 ft/s (grip limited), body slip 3.5-4 deg | 23.6 m/s^2 = 2.4 g |
| yaw rate 1.5 s into full lock (throttle held) | 43 deg/s from 51 ft/s; 32 from 110; 27 from 144 | |
| half stick / quarter stick | ~80% / ~12% of the full-lock yaw rate at 110 ft/s | a strongly curved stick |
| braking in a turn | the tail comes round: 176-190 deg/s spin, slip to 70 deg | |
| B + stick from a straight run (bt1-bt8) | yaw by the stop: 28 deg from 65 ft/s (full lock), 71 from 87 (full), 132 from 104 (half), 182 from 129 (full; 90 at 0.75 s, 180 at 1.45 s, 97 ft), 173 / 204 from 152 (0.3 / half stick); peak 60-230 deg/s, slip to ~90 deg; braking stays ~27 m/s^2 through the spin | the brake-turn 180 |
| B + lock 0.4 s, then gas + lock | slip ~20 deg on the brake, 34 deg peak on the gas, gripping again (~2 deg) 0.5 s later | a flick, no held drift |
| B + stick at a standstill | nothing (B doesn't reverse) | |
| airborne rotation | spins keep their rate for seconds (no damping, no levelling) | |
| no wings, off the kicker (j1, j2) | the take-off pitch / roll rates persist to the landing; tumbling landings happen | |
| at rest on the roof (fl1, k1) | after ~3.0-3.4 s the game resets the car: a ~2 m hop, turned upright over ~0.6 s, lowered back at a constant rate, ~1.6 s in all; no input needed | |
| roof landing at ~9.4 m/s (fl1) | no wreck: the car rolls and slides on | |
| wings out, stick centred | **no measurable effect**: same arc, same spin as without wings | |
| wings + stick | an angular acceleration, not a rate: pitch rate grows ~200 deg/s per second while held (48 -> 153 -> 290 deg/s at 0.3 / 0.8 / 1.5 s); up = nose down | 3.4-3.5 rad/s^2 |
| wings, held pitch | slightly longer flights (+8 ft apex, +5% range) | small lift |
| arrow strips | 126 -> 167 ft/s and 169 -> 201 ft/s across one strip (gas held), a constant ~115-130 ft/s^2 for ~0.25-0.3 s: the strip **adds** speed while you are on it (gain ~ accel x strip length / speed; ~14 m strip), no target speed, no push after it | +12.5 m/s at 38, +9.8 at 51 |
| stunt kicker at ~200 ft/s | 8-9.7 s in the air, apex ~225 ft, ~1100-1500 ft range | |

Not measured yet (needs more probe work): each engine / transmission / tyre / frame (the car select's part menus
would have to be scripted), the true top speed (no straight long enough; the extrapolation says ~70 m/s), wing
roll, car-to-car collisions, landings in detail, and battle mode (weapons, projectile speeds, damage): battle needs
two players on the main menu and the weapon structures are not found yet. The FAQ numbers stand in for weapons.

## The chase camera (measured 2026-12-21)

The probe also logged the camera: the scene draw hands its camera's place to the recomp's view hook (the camera block
is 0x24 bytes before that place: a 3 x 3 rotation, then the position, feet), recorded beside the car every frame (plans
`k1` = rest, gas, kicker, wings, a roll, a glide, a crash; `k2` = gas, turns, the C buttons, a handbrake slide, brake;
stock car, first Stunt arena, 30 fps). Measured, in metres from the car's reference point (about ground level):

| | Rush 2049 |
| --- | --- |
| at rest | 4.9 m behind, 2.2 m up, looking ~10 deg down (the car sits low and centred) |
| speed | the boom stretches linearly to 6.1 m by 31 m/s (+0.04 m per m/s), then stays: a fixed lag, no drift back |
| yaw | behind the **direction of travel**, not the nose: in a steady 43 deg/s turn the camera is 3.5 deg off the nose and ~0 off the velocity; in a handbrake slide the car turns 45 deg sideways in view while the camera keeps the travel line |
| roll | never: the camera's right axis stays level through barrel rolls, wings and landings |
| in the air | behind the 3D flight path: climbing off the kicker it drops level with the car (0.2 m up at 6.5 m back), falling it rises (5.9 m up); i.e. the boom follows the full flight-path pitch |
| wings | no special camera; it keeps following the flight path, so a steep dive looks ~40 deg down |
| wrecked | swings round and pulls back to ~9 m behind, 5 m up, and holds there until the respawn, which is a cut |
| look-back | none on the N64 pad: C-down / C-left / C-right do nothing to the camera; C-up cycles camera views (a different preset) |
| reversing | B at a standstill doesn't reverse in Rush, so nothing to measure |

What we keep and what we change (src/view/camera.ts, `camera` in data/tuning.json): the travel-line yaw, the speed
stretch, no roll, the flight-path pitch in the air (55% of it: Rush's full follow puts the camera level with the car
on take-off and looks straight down in dives), the wreck pull-back and the respawn cut. Our boom is a little longer
and higher (6.3 m / 2.8 m for a 4.4 m car) because our field of view is wider and the battle HUD's health bar sits
under the car. The cut was measured in the Stunt arena; in battle, the owner remembers, Rush pans and travels to the
respawn point, and ours does that (src/view/respawnCam.ts). Rush's camera clips walls in tight spots; ours doesn't (docs/decisions.md, Chase camera).

## How it maps to our tuning (data/tuning.json)

| ours | value | from |
| --- | --- | --- |
| `sim.gravity` | 11.8 | measured gravity |
| `sim.airUpScale`, `airApexScale`, `airDownScale` | 1 | no float in Rush; big air comes from speed and ramps |
| `sim.airDrag` | 0.014 /s | measured air drag |
| `car.driveForce`, `topSpeed`, `drivePow` | 18100 N, 100 m/s, 1.0 | net acceleration line (with our drag) |
| `car.airDrag`, `rollResist` | 1.2, 360 N | coasting at 14 and 133 ft/s |
| `car.brakeForce`, `gripLong` | 34000 N, 1.7 | 2.8 g constant braking |
| `car.grip`, `gripFast` | 2.6, 0.8 | 2.4 g at the limit, a little more at low speed |
| `car.steerLow / steerHigh / steerFadeSpeed / steerExpo` | 24 / 10 deg, 36 m/s, 2.2 | yaw rates at full, half, quarter stick |
| `car.peakSlip` | 5 deg | 3.5-4 deg body slip at the limit |
| `car.brakeTurnGrip`, `brakeTurnSpeed` | 0.3, 30 m/s | rear grip under brake x stick^expo x speed: the brake-turn yaw by the stop (bt1-bt8) |
| `car.pivot*`, `car.drift*` | | **ours** (Rush: none): finish a slow brake-turn into a 180 on the spot; hold a drift after a brake-turn / slide (docs/decisions.md, Brake-turns and drifts) |
| `car.forceLift` | 0.8 | ours: Rush brakes at 2.8 g and corners at 2.4 g without stoppies or rollovers |
| `car.wheelX / wheelFront / wheelBack` | 0.84, 1.38, -1.32 | track 1.68 m; our wheelbase is 2.7 m (Rush 2.39) |
| `car.airDamp`, `airLevel` | 0.03, 0 | spins persist in the air |
| `wings.pitchAccel`, `rollAccel` | 3.5 rad/s^2 | measured wing pitch response |
| `wings.level` | 1.2 | **ours** (Rush: 0): neutral wings level the car so you can line up landings |
| `wings.liftG`, `align` | 0.5, 0.6 | **ours** (Rush: ~0): wings glide in battle mode (the game's one difference) |
| `boost.accel`, `time`, `speed` | 27 m/s^2, 0.02 s, 78 (cap) | arrow strips: same gains as Rush's (ours pushes while any wheel is on the pad, a wheelbase longer than the strip) |
| `car.hudSpeedScale` | 1 | HUD mph only: Rush's speedometer is a true unit (MPH / KPH option), our speeds are Rush's |

`pnpm drive` runs the same manoeuvres on our model and prints ours beside these numbers. At the time of writing:

```
speed after 5.5 s of gas        50.06 m/s   (Rush 50.29)
speed after 10 s of gas         62.0        (60.7)
coast decel at 42.8 m/s          1.90 m/s^2 (1.86)
brake 42 m/s -> 0                1.48 s, 31.2 m  (1.55 s, 32.3 m)
yaw 1.5 s into full lock         52 / 33 / 28 deg/s from 15.5 / 33.5 / 43.9 m/s  (43 / 32 / 27)
yaw at half / quarter stick      25.5 / 6.2 deg/s  (27 / 4)
gravity                         11.8 m/s^2  (11.8)
brake + stick, yaw by the stop   28 / 63 / 127 / 211 / 148 / 176 deg  (28 / 71 / 132 / 182 / 173 / 204)
```

```
arrow strip from 38.4 m/s       52.31 m/s as it ends  (Rush 50.90)
arrow strip from 51.5 m/s       61.68                 (61.26)
```

The arrow strips were read again from the straight-line run (s1) when the test arena's jump started throwing cars over
the walls at ~215 HUD mph: our pads pushed toward a 62 m/s target for 0.6 s after the pad (+25-40 m/s), where Rush's
add ~10-12 m/s and stop at the strip's end. Per-car differences (data/cars.json, engine and drag ~ mass^0.65, brakes ~
mass^0.85) were not the cause: every car tops out within 1% and pulls within ~6% of the base car (test/run.ts keeps
them there).

Weapons are still not measured (battle needs two players on the main menu, and the probe drives port 1 only; the
projectile structures are not found). Our weapon numbers are the FAQ's plus the fun pass in docs/decisions.md.

Low-speed full lock turns a bit tighter than Rush (52 vs 43 deg/s); left that way on purpose for small battle
arenas until the owner's playtest says otherwise.
