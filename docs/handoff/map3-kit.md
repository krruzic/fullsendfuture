# map3-kit

The kit agent of "map changes 3": the boost ramp's power and the weapon pickups' glow.

## 1. Boost ramp: new ramp merged ce0f614

It throws every car hard and never slows one down. Default `launch` 24 (was 16), + 0.2 x the approach speed; a car
that is faster still keeps its own speed.

| approach m/s | 0    | 12   | 25   | 40    | 45     |
| ------------ | ---- | ---- | ---- | ----- | ------ |
| off the lip  | 25.6 | 28   | 30   | 32-37 | 33-40  |
| apex (m)     | 12   | 13.4 | 14.3 | 16-19 | 17-22  |
| lands (m)    | 52   | 61   | 68   | 78-97 | 82-115 |

(old default: 24-25 m and 8 m, whatever the approach.) Light / stock / heavy land on their wheels every time on the
flat, no hit points lost.

For map agents:

- `boostRamp(x, z, yaw, { launch, len, angle, y, tint })`. Strength is `launch`: a stock car from 0 / 25 / 40 m/s lands
  at 28 / 47 / 58 m (16), 39 / 53 / 62 m (20), 52 / 68 / 78 m (24), 67 / 85 / 96 m (28). `len` 4.6 = a lower wedge (2.3 m
  lip), about the same flight.
- **Every placement's own `launch` was dropped: they all fly the default now.** Re-aim yours. The landing depends on
  the approach (30-50 m of spread between a crawl and flat out), so aim at an area, not at a pickup.
- `tools/boostcheck.ts <arena>`: walls are reported ("into a wall 18 of 54"), not failed. It fails on no launch, a roof
  landing, a car that can't right itself, a wreck, leaving the fence.
- Headroom: the car's middle is 12-22 m up. Keep ceilings and gantries out of the first 60 m.
- Bots take a ramp as one launch edge, flown at `launch` + 4 m/s; into a wall, they expect to drop at its foot. If
  that has no floor the ramp has no edge and test/run.ts says so.
- Flat pads: the same push (27 m/s^2, Rush's measured gain; a crawl leaves at 34 m/s). Stadium's cap is 40 m/s, was 30.
- MEGA boost pads: 1.2x the launch (was 1.3x of a far smaller one).
- Sim change: old and new builds desync online.

## 2. Pickup glow

The ram had no glow because its colour was near-black (#20242c) and the beam adds light: nothing was drawn. Now magenta
(#ff2ec0), its stripes lit. All pickups: a halo behind the model (circle = weapon, diamond = power-up), a steady floor ring,
lit edges, blue / red / magenta lifted to the yellow's strength. docs/weapons.md "Finding a pickup"; `tools/pickupglow.ts
[arena ...] --tag=x`. Before / after: `runs/map3/kit/` in the main tree. View only, one more draw call per view.
