# giant: GIANT and TINY cars, and everything that goes by their size

2027-01-02. The owner: "I did giant + rams only and you can phase through people, because it seems the normal car hitboxes are still used, and we need upsized rockets and missiles etc too." He was right: two GIANT cars driven at each other 2 m
off centre went through each other. Now they meet where they are drawn.

## The rule

A car has a size, `T.car.size`: 1, GIANT 1.6, TINY 0.6 (`modes.giantScale / tinyScale`, set in `buildCarTune`). **Every length round a car is multiplied by it, and what the car fires, lays or sets off carries it along** (`size` on rounds, mines,
waves and their events, left out when it is 1; read it with `sizeOf`). Nothing asks "is this GIANT?", so a mode can mix sizes: a test does.

- **Not scaled: damage, the speed of rounds, range, rate of fire.** The arenas do not grow, so these are what keep the time to kill.
- **Push** of a blast, a sonic or a round: times size^1.1 (`blast.sizeExp`). A giant weighs three times as much and is thrown about as a normal car is by a normal weapon.
- **The sonic** is measured so that two cars touching nose to nose read the same in every size (`waveDist`): touching kills. It tumbles giants too now.
- **Hops** that turn a car over (righting, hung on an edge, the sonic's) go by the square root of the size.
- **Pickups:** a giant reaches further, a tiny car as far as a normal one: it should not have to aim for them.
- **Width of a round:** a giant's is wider than a point (`ROUND_R`), a tiny one counts as a point, as a normal one does.
- **Drawing:** one size in force, `setFxSize` (src/view/fx/sprites.ts), for sprites, trails and marks, set for each event, round and car and put back to 1 after. Sounds of guns and blasts: pitch times size^-0.4.

## What was still normal size

- Sim: the spheres cars meet with and their first distance check; the heights of the body's spheres; the reach of the post hull; the radius rounds hit within; mines (trigger, height at rest, room behind the dropper); every blast and the car's share
  of it; the sonic's radius and core; lifts, trains, the avalanche, the ring's fence, lava; spawn height and the room kept at a respawn; the CPU drivers' idea of all of it.
- Drawn: rounds, mines, the sonic's dome, muzzle flashes, casings, trails, explosions, scorch marks, wreck litter, the fit of the shield, boost flame, damage smoke, wing tips, the height of name tags.

## Time to kill

Seconds of fire at a still car of full health, at 10 / 25 / 50 m:

| weapon  | normal               | GIANT               | TINY                 |
| ------- | -------------------- | ------------------- | -------------------- |
| pea     | 2.12 / 2.30 / 2.62   | 2.08 / 2.28 / 2.60  | 2.12 / 2.32 / 2.63   |
| gatling | 0.70 / 0.92 / 1.27   | 0.68 / 0.88 / 1.23  | 0.72 / 0.93 / 1.28   |
| plasma  | 0.08 / 0.25 / 0.50   | 0.07 / 0.22 / 0.48  | 0.10 / 0.25 / 0.52   |
| rocket  | 0.25 / 0.75 / 1.57   | 0.18 / 0.68 / 1.50  | 0.28 / 0.78 / 1.62   |
| missile | 2.12 / 2.38 / 2.83   | 2.10 / 2.37 / 2.82  | 2.13 / 2.40 / 2.85   |
| grenade | 0.72 / 1.10 / 1.72   | 1.25 / 1.03 / 1.63  | 0.77 / 1.70 / 1.80   |
| sonic   | 2.03 / lives / lives | 1.95 / 3.97 / lives | 5.82 / lives / lives |

The grenade's odd ones are its bounces. The sonic's differences are its reach.

CPU matches, ten arenas of 2 minutes, one seed (so a tenth or two either way is noise), kills before and after: normal 167, the same; GIANT 113, 133; TINY 140, 130. Rams only: normal 218, the same; GIANT 59, 91; TINY 154, 115 (its rams reached
as far as a normal car's before). Another 40 minutes in each size: cars with no floor under them for a second: 3 normal, 3 GIANT, 3 TINY, as before.

## Left as it is

- **The CPU drivers' map** keeps 2.2 m clear of walls, too little for a giant: they get stuck more (735 s over those matches, normal 586; TINY 1100). Widening it means a map per size.
- **The ram's 14 m/s** closing speed, the engine's pitch, the chase camera's code (it goes by the car's length and height already).
- **What belongs to the arena:** its mines, meteors, the hot potato's blast, parked cars.
- Old and new builds do not pair in GIANT or TINY. Normal size is bit for bit what it was (`tools/simhash.ts`: 39 of 41 matches, the other two are the GIANT and the TINY one).

Tests: test/giant.ts. Pictures: runs/giant/ (`tools/projshots.ts nose_ | rocket_ | mine_ | sonic_` and `normal | giant | tiny`).
