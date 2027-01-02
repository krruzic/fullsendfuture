# The boost, and the warning for homing shots

Owner, 2026-12-30: "A boost. You get one every 20 s or so ... for boosting after doing a 180, changing course while flying through
the air, or dodging a homing weapon ... a quick short boost that basically gets you going or is enough to change directions in midair."
And "a red border glow warning effect when one is heading for you". Of three ways tried he took C; 2026-12-31: "Yes, boost should be default, I like it."

BOOST in the rulebook (CARS): OFF, NORMAL (every preset but CLASSIC), RAPID; on the address `?boost=0`, `?boost=rapid` (or `fast`). On the ground ahead, leaning up to 40 deg to the stick's side; in the air where the stick points, seen from behind the flight (centred: ahead). 23 s to charge.

- **RAPID** (the owner, 2027-01-02: "a setting ... like make it so you get it back really quickly"): 3 s to charge (3.5 for the Apex, 2.6 for the Stomper), still one charge. It charges only with a wheel down (`dash.rapid.airCharge` 0), so one boost a flight as in
  NORMAL. Without that a car with its wings out climbed 350 m in a minute, at 2, 3 and 4 s alike. Scraping a wall does not count as down: that gave flights of 13 s over Station. Flat out it cruises at 71 m/s instead of 68.
  Homing needed no guard. CPU matches, eleven arenas (the ten and the Lodge), three skills: missile hits 77 -> 71% and rocket hits 86 -> 85% with nothing else on the spots; 74 -> 69 and 82 -> 86 (83 rockets: chance) with every weapon.
  Kills a minute 8.5 and 8.5, matches to ten 188 and 186 s. CPU drivers boost 8.5 times a minute (2.3 in NORMAL), on straight runs too, the easy ones later. Boosting at random it is rougher: self-wrecks in Atomic 17 (3), in the Dungeon 16 (6), on Station's tracks 29 (6) in 12 minutes.
  Nobody got outside or up anywhere new in any arena. No preset uses it.
- Saved rules keep only what was changed from the default, so older ones come up with it on, a switch saved as off stays off, and a leftover `a` / `b` / `c` counts as on. Saves from before version 3 that were on CLASSIC get its new boost: off.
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
