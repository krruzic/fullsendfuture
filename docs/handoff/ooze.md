# ooze (Atomic's leaks)

2026-12-28. The owner: an irregular shape, it sticks to your tyres, glows and tick-damages for a couple of seconds, and it splashes "so it looks real and not like a sticker". Pictures: runs/ooze/ (main tree), made by
`node --experimental-transform-types tools/oozeshots.ts`.

- **Shape**: src/sim/arenas/ooze.ts, `ATOMIC_OOZE`: lobes run together, an edge that wanders, runs along the floor's joints, a drain. The sim's film (a flat ghost patch, `Surface.Ice`) is the body's outline; runs and splashes are
  only drawn. A change there is a change of geometry: bake Atomic again. In an arena with `ooze` all its ice is ooze.
- **What it does**: `World.ooze`, tuning `ooze`: 2 hp every 0.4 s from the first touch until 2 s after the last (a crossing: 6 or 7 ticks). Through `hazard()`: a shield takes it down to its `damageScale`, KNOCKOUTS credits
  whoever knocked the car in. The grip is the old spill's. `oozeUntil` / `oozeAt` are in the net hash.
- **CPU drivers**: nav flag 16, five times the cost, no short cuts through it (`Nav.oozes`); steering straight at an enemy ignores it.
- **View**: src/view/ooze.ts. Pool shader: fx/oozeShader.ts; waves: fx/ripples.ts (a height field on the processor, only where there is liquid, asleep when still). Levels: GLOW.ooze*. Its light on the arena and the cars goes
  through the pickups' eight lights (`ArenaLighting.ooze`).
- **Presets**: `LEVELS` there. HIGH / ULTRA 128 x 128 waves, reflections, bubbles; MEDIUM 72 x 72 and half the drops; LOW / MOBILE no waves, bubbles or reflections (the sky's colours instead), a quarter of the drops.
- **Invisible cars**: no coat, tyre glow, marks, drips or light for the others (as their headlights); the splash in the pool shows, as tyre smoke does.
- Left alone: the coolant at the bottom of the shaft (nobody lives to touch it). The hiss is the turbo's blow-off, pitched up: a sound of its own would be paid audio.
