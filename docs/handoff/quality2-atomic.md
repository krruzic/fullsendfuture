# quality2-atomic

Owner: the ATOMIC agent of quality pass 2 (docs/handoff/quality-pass-2.md). Sheet: runs/quality2/atomic/sheet.jpg
(before | after pairs). Stills: `tools/atomicshots.ts <tag>` (new cameras: pumpIn, pumpFace, pumpBack, tunnel, sumpA,
sumpAir, wallWear, orbit).

- 2026-12-23. **Judged good, left alone**: the shaft (liner, gallery, pool, vapour column), the apex and the four
  bridges, the pads and their kicker routes, the ram pad's ramp, the cooling towers and tank farms in the arena, the
  floor's slabs / decals / paint, the mood (key, sodium ring, green centre, beacons, fog, grade: no light moved except
  the new fixtures below), the sky and moon, and out of bounds: the turbine hall, dome, the three towers, stack,
  switchyard, fence, ring road, the town (looked at from eight bearings over the wall and from the orbit: nothing
  black, floating or placeholder). The mid ring (r 27-60) stays in blue shade between the pads' lamps as the mood pass
  meant it. A brighter moon was tried for the orbit (7.5 -> 10.5) and reverted: no visible gain from above.
- **Layout** (src/sim/arenas/battle.ts `atomicPumpHouse`, `atomicSump`; docs/arenas.md):
  - Pump houses north / south on the bridge ramps' line at r 86: two plant rooms under one roof, a 6.4 m wide, 4.4 m
    clear drive-through with chamfered mouths, roof plant flush to the roof's edges (it collides), pipes over to the
    wall (deco, overhead). The north / south power-up spots moved from the wall (r 100) into the drive-throughs.
  - Sump caps east / west at r 82, 9 degrees off the ramps' line (clear of the kicker run-ups and the spawn lines):
    an octagonal frustum, r 10 -> 3.5, 2.2 m: no face steeper than 19 degrees. Mine / grenade on the crowns.
  - Checks: flowcheck as before (1 pinch, 1 wall-stop at the rim, both old; no trap, spawns clean); hitbox: both
    pieces 0 over (the pump houses' 4 m "pen" is the overhead pipes, like the tank farms'); pickups.ts: every moved
    spot `ground`, 3 / 3; pickupmap: closest pair 30.3 m, spawn to nearest item 32 m; bots2 (120 s x 3 seeds, both
    configs): 7.1 -> 6.2 s stuck / bot-minute, longest 6.9 -> 4.5 s. With the power-ups left at the wall behind the
    houses it was 8.3: the drivers from the east spawns pushed against the kicker's boost pad to get there (they did
    before too, less often: nav knows nothing about boost pads; see Flags).
- **Bloom / trims** (data/textures.json atomic): `trim` top is steel (was the yellow hazard plate), `shared.steel`
  tinted down, the wall-foot strip 0.35 -> 0.26. That was the glow on the pylons' feet and capitals, the wall's cove
  and coping, the towers' kerbs, ramp edge beams. `prop` maps to the cladding (`clad`): the pump houses' walls.
- **Yard wall** (src/view/atomicDress.ts): rust / lime runs under every lamp bracket and from the coping, damp
  patches, rubber where cars ride the cove (thickest by the spawn bays): seeded quads of three new atlas glyphs
  (drip, scuff, skid), multiplied like the stencils. Stencils now lie on the wall's faces (they were on the circle:
  up to 0.6 m off the wall near a face's edge) and read SECTOR A, not A SECTOR. Paint for the new pieces: thresholds,
  lane lines, tyre tracks, PUMP 1 / 2, keep-clear rings and SUMP.
- **Cars** (src/view/arenaLights.ts): the core's pulse and the nearest beacon's sweep on each car, from the theme.
- **Lights** (data/lights.json atomic): a small sodium lamp over each pump house mouth, a flood on the wall at each
  sump cap (fixtures in battle.ts, lenses / haze cone in env/atomic.ts). light2 mood: 12 of 493 spots under target
  (was 7 of 497; worst p10 4, was 5.25): the extra ones look at the wall, whose cove and coping are no longer bright.
- **Arena select**: the orbit starts in the south-east (tools/arenaloops.ts); loop + poster re-recorded.
- fal: $0 (nothing here wanted generated art more than it wanted fixing).
- **Flags**:
  - CPU drivers do not know boost pads: a route against one stalls them (src/sim/nav.ts; every arena). Not touched.
  - Perf not re-measured (eight agents' jobs on the machine): +2 pump houses, 2 mounds, ~230 paint quads, no new
    draw call.
  - The pump houses are kit boxes with cladding; a generated model would look richer and was not tried.
  - The beacon beams are still flat blades from right underneath; the 16-layer limit is full (wall wear is paint,
    not a second wall material).
