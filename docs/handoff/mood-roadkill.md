# mood-roadkill

Owner: the Road Kill lighting-mood agent (docs/handoff/lighting-mood.md). Before / after: runs/mood/roadkill/sheet.jpg.

- 2026-12-23 The mood: the last minutes of sunset. Light only (no collision or material change).
  - **Key**: a low golden-orange sun from the east-south-east as the baked directional (data/lights.json roadkill
    `moon`: dir 0.8 / 0.36 / -0.5, about 21 degrees up, strength 40, was 2.2 and invisible). Flyover, viaduct, piers,
    warehouses, containers and lamp posts throw long shadows across the lots; the sun rakes under both decks.
  - **Shade**: violet-blue sky light (bake `sky` #6a74b8 1.15; runtime flat fill cut 0.7 -> 0.18, which was the
    "globally lit" look). The 32 lamps hanging in mid-air over the lots (the old evenness grid) are gone.
  - **Accents**: sodium bulkheads under the viaduct (x1.5; its north half is in shade), wall packs on the shaded east
    and south sides, four new packs over the south wall's flyover ramps (the darkest drivable spot), the alley's
    lamps moved onto the wall so they have fittings; the station's canopy is cool white (#eaf2ff, 30 kW) and reads
    as a white island in the violet.
  - **Air** (src/view/roadkillAir.ts): sun shafts as additive curtains along the sun's bearing from the decks'
    sunward edges, only where a ray to the baked sun is clear (they land on the baked stripes); soft cones under
    bulkheads, street lamps and canopy panels. Phones get half the curtains and no street-lamp cones. Haze toward
    the sun glows (themes.ts `fogSun`, an opt-in uniform pair in the arena shader: zero for every other arena).
  - **Sky / surroundings**: a dusk sky (gold at the sun, peach, violet, dark blue overhead with the first stars)
    instead of the all-red one; a sun disc low over the refinery; bigger flares; env key / sky tints to match.
  - **Grade**: exposure 2.05 -> 1.7 (the bake carries the level now: `exposure` 1.2), saturation 0.86, blue lift.
- Checks: `tools/light2.ts roadkill` 16 of 835 spots under target (2 %; was 11 %), the worst are inside the scaffold
  and on the south ramps' dark asphalt, where shapes still read. 4-player 1080p: 60 fps (frame p90 17 ms).
- `tools/rkshots.ts --split` adds the real 4-player frame and the live frame rate to the stills.
- Flag: sun-facing pale concrete (piers, jersey barriers, ramp walls) sits at the bake's RGBM ceiling (8) and reads
  hot gold; if it is too much, lower `moon.strength` and raise `exposure` together. The flares pulse as sprites only
  (no light on the arena from them: it would need a real-time light). Lamp posts' own lights are in battle.ts (sim),
  untouched.
- fal: $0.
