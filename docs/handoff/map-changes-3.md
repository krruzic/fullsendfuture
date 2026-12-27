# Map changes 3 (queued: starts when the graphics SCENE lane has merged)

The owner's list after two days of play (2026-12-26), in their words where it matters. The theme running through
all of it: **flow**. They want to race round every map at speed without constantly braking or bumping into things.

## Per map

- **Tundra**
  - "There needs to be a tunnel under the huge hill so you can get to the other side, else the map doesn't flow well."
  - "The river is very hard to navigate. I don't know how to fix it; maybe make it wider (fine to make the whole map
    wider to handle it)."
- **Atomic**
  - "Remove the railings."
  - "Make the border wall like a bowl, so you can wall-ride around it."
- **Road Kill**
  - "Remove the railings in some parts of the overpasses so you can fall down off it."
  - "Remove some of the concrete barriers on the ground: ruins map flow."
  - Too many pillars holding up the upper areas: remove a bunch.
- **Melee**
  - "Remove railings."
  - Too many pillars: remove a bunch.
  - "Make it easier to get the repair. I don't know how you're even intended to get it; I never have."
- **Stadium**
  - "Remove the concrete barriers (not the tyre ones) from the inner ring: it ruins map flow."
  - The repair on the hoop: "I get how you're supposed to get it, but because the boost ramp is so weak it seems
    impossible, so maybe just put it in the ring itself."
  - **The hoop's lit band**: "fix its LED thingy, make it look nice; it looks buggy right now." Their screenshot: the
    hoop's inner face wears a streaky orange / blue / white smear (a stretched texture: long motion-blur-like streaks
    running round the ring, broken into misaligned segments at the joints, different on the two visible sides),
    on a black ring with no structure. Make it a designed piece: a proper truss or steel ring with a clean LED band
    (pixel grid or segmented strips, UVs running continuously round the ring, an animated chase in the arena's accent
    colours, flashing when someone goes through), glow from src/view/glow.ts, crisp from the chase cam.
- **Plaza**
  - "The upper plaza is too crowded and saps all speed and is hard to navigate: improve."
- **Dungeon**
  - "There are way too many props to bump into: remove a bunch and make it easy to race around the map without
    constantly braking."
  - Too many pillars: remove a bunch.

## Every map

- **Railings:** "find any (on all maps) railings that have no collision; remove them if it makes sense, add collision
  if that's better, but it has to make sense and not make map flow worse."
- **Boost ramps:** "Make the boost ramp jumps more powerful: they should send you flying and be fun. It's fine if you
  hit a wall." (This reverses the earlier tuning, where the strip set a fixed, modest launch speed and slowed fast
  cars down: docs/handoff/boostpads.md.)
- **Weapons:** "make every map have every weapon."
- **Battering ram pickup:** "make the battering ram have a better glow; you can't see its glow, so it's hard to know
  where it is."

## Notes for whoever does it

- Earlier rules still hold unless this list overrides them: never have to reverse unless you drove into an obvious
  wall (tools/flowcheck.ts), collision hugs what is drawn (tools/hitbox.ts), one item per point of interest
  (docs/handoff/pickups.md: adding every weapon to every map means more spots, so find new points of interest
  rather than stacking), bots still drive it (tools/bots2.ts), every spot reachable (tools/pickups.ts).
- "It's fine if you hit a wall" applies to boost-ramp flights. It does not mean dead ends are fine.
- Geometry changes need a bake per arena (GPU, one at a time through `pnpm bake`) and the arena-select loop
  re-recorded. Real-time shadows, AO and reflections from the graphics lanes must still look right on new geometry.
- Sim data changes: old and new builds desync online.

## How this pass runs (2026-12-26)

- One agent per map (nine), each in its own worktree `map3-<map>`, plus one **kit** agent for the shared pieces:
  the boost ramp's power (src/sim/arenas/kit.ts `boostRamp`, tuning `boost.ramp`), the battering-ram pickup's glow,
  and nothing else. Map agents do not retune the ramp; they place, aim and clear landings for a ramp that now sends
  cars flying (expect roughly double the current distance and height; rebase when `docs/handoff/map3-kit.md` says
  the new ramp has merged, then re-fly your placements with tools/boostcheck.ts).
- Each map agent does, on its own map: the owner's items for that map above; the every-map items (railings without
  collision: remove or make solid; every weapon present: all nine weapon pickups (gatling, plasma, rocket, guided
  missile, sonic, grenade, mine, ram, and whatever else data/weapons.json lists as a pickup) with one item per point
  of interest, so find or make new points of interest rather than stacking; boost ramps re-aimed for the stronger
  launch); then its own flow pass in the owner's spirit: race the map at speed and remove or move what makes you
  brake or bump for no reason (pillars, props, barriers, kerbs, tight gaps), keeping cover and character.
- The owner is tired of ceremony: drive it (the sim tools and your eyes), fix it, move on. Required once at the end
  per map, not after every edit: tools/flowcheck.ts clean, tools/hitbox.ts within tolerance, tools/pickups.ts passes,
  a short tools/bots2.ts run not worse, one full bake (`pnpm bake <map>`: GPU, about a minute, one at a time through
  the queue), the arena-select loop and poster re-recorded, `pnpm check --release`, `finish`.
- The picture now has real-time shadows, AO, reflections and AA (docs/handoff/gfx-scene.md, gfx-image.md): new
  geometry must cast and receive properly (arena prims do by default; check generated models and deco).
- Evidence: ONE before/after sheet per map at runs/map3/<map>/sheet.jpg in the main tree (top-down plan before and
  after with what was removed / added marked, and chase views of each owner item).
- Sim data changes on every map: old and new builds desync online. Don't deploy.
