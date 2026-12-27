# boostpads

Owner: the boost pad / boost ramp level designer (2026-12-23). Everything measured is in docs/arenas.md "Boost pads
and boost ramps"; the why in docs/decisions.md (same title). Sheet: `runs/boostpads/sheet.jpg` (main tree).

- 2026-12-23 BOOSTPADS. Audit: Atomic 4 pads, Downtown 2, Road Kill 1; the other six none. Now: Stadium 4 capped
  pads + 2 boost ramps, Melee 2 ramps, Tundra 2, Plaza 1, Road Kill 1 ramp + its pad moved, Dungeon 1, HIRISE 1;
  Atomic and Downtown unchanged (no bake, no loop).

**2026-12-26: the ramp's launch was reworked (docs/handoff/map3-kit.md): it adds speed and never slows a car. The hop
figures, `carry` and the flags below about the drag are the old ramp's.**

## The pieces

- `boostRamp(x, z, yaw, { y, launch, tint })` (src/sim/arenas/kit.ts): the wedge (a `hull` prim, new in arena.ts:
  a convex polyhedron from face loops), its strip on the floor, deco. `launch` (m/s) is the one number per ramp:
  docs/arenas.md has the launch -> distance / apex table. `Surface.Launch` (collide.ts) carries it as the length of
  the triangle's direction; the sim is in src/sim/car.ts (search `launchSides`), tuning in `boost.ramp`.
- `boostPad(x, z, yaw, w, len, y, cap)`: `cap` > 0 = the strip pushes up to that speed only (Stadium, 30 m/s).
- `boostPieces(prims)` reads both back from an arena (tools and tests use it).

## Tools

- `tools/boostramp.ts [--launch=N] [--off] [--cars=..]`: one ramp on a flat floor, every car and speed (`--off`: off
  line and across).
- `tools/boostcheck.ts [arena|all] [--v] [--json]`: every pad and ramp of an arena flown in the sim, the pass / fail
  rules in its header. Run it after moving one.
- `tools/boostbots.ts [arena|all] [secs] [--v]`: what the CPU drivers do with them (launches, landings, self-wrecks
  and where).
- `tools/boostplan.ts` + `python3 tools/boostplan.py`: a height plan with a 20 m grid, pickups and spawns
  (runs/boostpads/plan/), for placing. `tools/boostshots.ts` + `python3 tools/boostsheet.py`: the sheet.
- Tests (test/run.ts): the hop is the same from a crawl / flat out / light / heavy; BOOST PADS off; every arena's
  pads and ramps flat out stay inside the fence; nav has no edge against a pad and a launch edge per ramp.

## Flags

- **The hop is not tiny.** A 3.45 m lip at 30 degrees: the smallest useful launch (14 m/s) is a 20 m hop with the
  car's middle 7 m up; the ones placed are 16-24 m/s (hops of 24-34 m on the flat, apex 8-11 m). If "really small" means a kerb-hop,
  the piece wants a shorter slope (`len`, an option the kit has but no placement uses) rather than less speed.
- **A boost ramp also slows a fast car** (the drag): flat out at 45 m/s you leave at the ramp's 16-24 m/s. That is
  what makes it safe and aimable; it reads as the ramp "catching" the car. `boost.ramp.carry` (0.03) is the share of
  extra speed a fast approach keeps: raise it for "faster in = further" at the price of the landing spread.
- **Plaza's canopy**: the launch lands you on the canopy 30 m from the east wall at 21 m/s. Brake or turn off the
  north edge; throttle held to the end meets the parapet wall (flowcheck reports it as a corner). The repair is no
  longer wing-only: CPU drivers get it 3 of 3. Same for Tundra's arch.
- **Stadium has no uncapped pad.** The boosted inner lap fails as measured (decisions.md). The capped run-up pads
  help a slow car and are neutral for a fast one; a ramp that feeds the roof kicker fails (through the hoop, then
  into the back of the north kicker), so the two ramps go over the bunker's shoulders instead.
- **Road Kill's flyover, northbound, without any pad** still flies a car that arrives above ~40 m/s to the end wall
  (v0 25 m/s 50 m before the kicker lands at z 113-119 and runs into it on the ground; 45 m/s hits it in the air).
  That is the 1.6 m kicker over a 14 m gap on a 75 m span, as before this pass; not changed.
- **Dungeon self-wrecks** (CPU drivers falling into the chasm) move a lot with any geometry: 8 on master, 10 with
  the ramp over the same 4 x 90 s; none within 6 s of a boost launch or beside the ramp. Moving one ruined column
  8 m made it 12-19, so the column stayed where it was.
- CPU drivers in sight of an enemy pursue directly (not on the nav grid) and still cross a pad against its arrows
  (Atomic: 9 of 14 pad contacts in 4 bot-runs). Routes no longer do.
- `MEGA` boost pads: ramps launch at 1.3x (a 40 m hop from a 16); not flown per arena.
- Online: old and new builds desync (sim code and arena data).
