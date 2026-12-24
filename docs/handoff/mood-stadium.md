# Lighting mood: Stadium (2026-12-23)

Light only: no geometry, collision or material changed (the lightmap's geometry hash is the same; full GPU bake,
arena-select loop and poster re-recorded). No fal spend. Before / after: `runs/mood/stadium/sheet.jpg` (same cameras,
with a 4-player frame). Looks: `tools/stadiummood.ts <tag> [name=x,y,z,ax,ay,az[,fov] ...] [--t=secs] [--car]`.

## The mood

A big night event under floodlights. Before, the baked sky and the runtime fill did most of the lighting and six
equal towers cancelled each other's shadows.

- **Key**: the two north towers (30 / 330 degrees), hard cool white: a wide wash each plus two narrow beams, so the
  bunker, hoop, decks, ramps and wrecks throw long shadows that cross, and the floor has bright pools (north-east,
  north-west, a doubled one south of the bunker). East / west towers run at a third with one beam on their own side
  (pools by the decks), the south pair is a weak warm fill with a beam each. `data/lights.json` stadium `spots`.
- **Shade** is warm: dim brown sky bounce, the orange foot strip (22 -> 12, so the wall foot is no longer the
  brightest thing), sodium lamps in the deck bays, the bunker and along the wall under the sponsor band.
- **Colour**: the two video screens throw a slow coloured spill (pink, blue, orange, violet; 14 s a colour, the two
  screens a step apart) on the floor's shade, the stands round each screen and the concrete; a row of LED wash
  lights under each screen shows where it comes from (`Theme.show`, themes.ts).
- **Air**: shafts down the floodlight beams and thin coloured ones from the screens' rigs (one additive draw), lit
  haze low in the sky, darker sky with few stars, blue-grey fog.
- **Bowl**: the stands are lit by spill from the same unequal towers (south stands brighter, north in shade under
  the key), cool against the warm concourse; dimmer towers rest part of their lamp banks.
- **Cars**: their key comes from the north towers (`Theme.sunDir`), and each car lays two long soft shadows away
  from the key towers (quads, no shadow map; they stretch with distance from the tower and slide out in the air).
- **Grade**: exposure 1.55 -> 1.0, cool-neutral gain, blue lift.

## Numbers

- `tools/light2.ts`: 2 of 484 spots under target (both on the outer track by the wall at x +-90, z 47: p10 8-9,
  shapes read), median p10 34, median of medians 66.
- Perf, build, 4 players 1080p, vsync off: 423 fps, p90 3.1 ms, 237 calls (polish pass: 390 fps).
- Phones (`?envlite` / coarse pointer): the four key shafts only.

## Shared code touched (additive, off unless a theme asks)

- `themes.ts`: `Theme.sunDir`, `Theme.show` + `showColor()`, `SkyStyle.haze`.
- `arenaView.ts`: `uShowP` / `uShowC` (two unshadowed soft sources; skipped when w = 0).
- `backdrop.ts`: `HAZE` define; `renderer.ts`: the car key's direction from the theme.

## Left / flags

- The car shadows are faint where the floor is already in shade (the outer track away from the pools); they do not
  know about baked shade, so a car inside the bunker's shadow still shows its own.
- The show light has no shadows (it is a soft fill by design) and does not reach the cars' own shading.
- The pickup beams (red / blue / green pillars) are the strongest colour in frame, stronger than the show light.
