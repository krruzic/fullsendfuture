# The boost, and the warning for homing shots

Owner, 2026-12-30: "A boost. You get one every 20 s or so ... for boosting after doing a 180, changing course while flying through
the air, or dodging a homing weapon ... a quick short boost that basically gets you going or is enough to change directions in midair."
And "a red border glow warning effect when one is heading for you". Of three ways tried he took C; 2026-12-31: "Yes, boost should be default, I like it."

On in every mode; the rulebook's BOOST (CARS) or `?boost=0` switches it off. On the ground ahead, leaning up to 40 deg to the stick's side; in the air where the stick points, seen from behind the flight (centred: ahead). 23 s to charge.

- Saved rules keep only what was changed from the default, so older ones come up with it on; a leftover `a` / `b` / `c` from the experiment counts as on. Switched off now, it stays off.
- Sim: `src/sim/dash.ts` (the arrow strips have the name boost already), numbers in `data/tuning.json` `dash`. 0.3 s of push for 14 m/s (16 in the air), plus what the
  car rolls the other way. Less the faster it goes that way already, nothing past 78 m/s, and no higher top speed: drag takes it back.
- By build: the wait x (1250 / mass)^0.5, the kick x (1250 / mass)^0.25, so heavy cars get it sooner and light ones get more of it. `car.dashTime` / `car.dashKick` are for a single car (all 1 now).
- Full at the start of a match and with every respawn, so with every life in Last Car Standing too (a match has no rounds). It does not end the respawn shield. A press just before it is ready, or on a boost ramp, waits up to 0.25 s; a boost ramp's own throw is never added to.
- Mines, rams and crashes count its speed like any other. Nothing special in Last Car Standing, Gun Game or the ring.
- Homing: for 0.42 s from the press a homing shot has 12% of its turn rate on that car, then for a second 1.8 x its own (`dash.refind`), and a missile it slipped keeps its lock that long whatever the angle, then takes whoever is ahead of it.
  A car standing side on to a rocket or a missile gets away by pressing 0.65 to 0.3 s before the hit; at 0.8 s and more it is found again, at 0.2 s it has not moved enough. The refinding made that window narrower (it was 1.1 to 0.3 for a rocket).
  A rocket still cannot catch a car crossing its path at 22 m/s or more: that is the rocket, boost or not.
- Off, a car has no charge, none of it runs and commands pack as before: identical to the sim before the boost. `tools/simhash.ts` hashes every arena both ways.
- Pinned to `boost=0`: the trailers' shot lists and the arena select loops (tools/arenaloops.ts), staged or picked by eye on fights without it. Everything else runs the game as it is.
- CPU drivers (`Bot.boost`): dodge (20% + 65% x skill of the shots, worse timed the lower the skill), get going with a free way ahead, turn a flight that ends in a pit.

**Buttons** (the owner's): pads A boost, B slide on the ground and wings in the air, by the phone's own rules (`Context` in `src/app/touchMap.ts`). By position, as
all driving: Switch pads B boost, A slide / wings; GameCube A boost, X slide / wings (its B fires). Saved remaps are brought along (`drivingOnly`). Keyboards keep two keys, boost on C and M. Phones have a BOOST button and a first-battle hint for it.

**The warning** (`src/app/warning.ts`, `src/sim/incoming.ts`, the grade in `src/view/post.ts`): on always. The view's edge glows on the side the shot comes from (bottom: behind), wider, stronger and beating faster as it closes,
never over three beats a second, steady with reduced motion. A sound at the launch and another 0.7 s before the hit. Only for shots that are really on their way: not one that is being outrun, has burnt out or has gone past.

Arenas: CPU drivers boosting at random every 1.5 s, 5 minutes in each arena with each variant: nobody got outside. New places to stand: the stair hut on a Downtown roof, the crates in Melee's corner; both can be driven off. More cars end in
the pits (Atomic, Dungeon) and on Station's tracks.
