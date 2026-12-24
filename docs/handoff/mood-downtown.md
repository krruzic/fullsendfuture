# mood-downtown

Owner: the Downtown lighting-mood agent (docs/handoff/lighting-mood.md; docs/decisions.md "Mood: Downtown").
Before / after: runs/mood/downtown/sheet.jpg (main tree).

- 2026-12-23 The mood: the city just after sunset. Light only; geometry, materials, collision untouched.
  - **Key**: the last sun low from the west (data/lights.json downtown `moon`: dir -0.85, 0.21, 0.42, ember, 4.5),
    the same bearing as the sky's afterglow. It catches the east shop row, the east roofs and the top terrace; the
    30 m west wall shades the bottom street, the square's west half and the west roofs, which sit in blue sky light
    (`sky` #6272cc 4.4).
  - **Shop colour**: `shopSpill` in data/lights.json (tools/bake.ts): the bake adds a spot per shop bay in that
    shop's colour (`colors`, by atlas index), from the fascia out and down, so the rows are runs of colour pools.
    Bays come from `src/view/shopBays.ts` (shopBays / sideSpans moved there, no three.js, so the bake can import
    them; arenaView.ts / downtownFronts.ts re-export). `emit` 1.8: windows and fronts spill more.
  - **Wet street** (data/textures.json downtown `wet`; arenaView.ts `uWet` / `tWet`, off for every other arena and
    on phones): damp patches are darker and smoother, and the floor between the shop walls (x = +-43) mirrors the
    shop standing where the reflected ray meets the wall, in the spill's colour, smeared tall. One small data
    texture, one read on floor pixels. It knows nothing of occluders (garage columns, ramps): at `k` 0.6 nobody sees.
  - **LED wall** (`screen` in data/textures.json; `uScr`): one unshadowed light in the arena shader in front of the
    tower's screen whose colour steps with the ad on screen (mean colours of the six ads, same 5 s hold and wipe as
    downtownFronts.ts makeScreen: change both together). Plus a dim baked spot so cars get some of it.
  - **Lamps**: street lamps sodium (#ffa24a, battle.ts + the lens in downtownDress.ts), bracket lamps down to
    3000 W so the shops carry the pavements, garage tubes cool (#a8dcff 2200); soft cones under all of them
    (downtownDress.ts, env/kit.ts `cones`; not on phones).
  - **Grade / air** (themes.ts downtown): blue fill and lift, warm gain, saturation 0.96, contrast 1.08, exposure
    1.45, violet fog 0.004; the surroundings' haze a little rosier and denser (env/downtown.ts).
- Checks: tools/light2.ts 21 of 422 spots under target (5%; p10 of p10 12, median p10 27): all on the west roofs and
  under the west wall, where the dark thing in view is the shaded brick wall, not the floor. 4 players 1080p: 59 fps
  (vsync), 211 calls.
- tools/dtshots.ts gained `--p4` (a 4-player frame at the spawns).
- Left / flags: the west roofs are the darkest place you can drive (deliberate shade; a lamp on the wall there would
  be the fix if the owner finds them dim); cars don't take the LED wall's changing colour (they read the lightmap);
  the wet mirror ignores occluders; phones get no wet street / cones and were not measured on a device.
- fal: $0.
