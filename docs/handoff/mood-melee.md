# mood-melee

Owner: the Melee lighting-mood agent (docs/handoff/lighting-mood.md; docs/decisions.md "Melee mood").

- 2026-12-23 MOOD-MELEE: done and merged. The hangar on the night shift. Where things live:
  - **Baked lights**: `python3 tools/meleelights.py` writes the melee block of data/lights.json (edit the script, not
    the 2000 lines of JSON), then `pnpm bake melee [--draft]`. Fourteen of the 25 high-bays are lit (hangar.ts `LIT`:
    a chequer that leaves the pool dark overhead, plus the two over the gantry ends), each three spots = a pool;
    sodium battens under the mezzanines, tungsten at the office doors and windows; cyan lamps in the pool; two show
    spots and a kicker on the jet; the moon and the apron flood come in through a shell of `blockers` (new, opt-in,
    in tools/blender/bake_light.py: black boxes that only cast shadows; here the roof with its skylights, the north
    clerestory, the east door). Move a lamp in the script and its fitting in hangar.ts / meleeDress.ts together.
  - **Grade / fill**: themes.ts melee (steel-blue fill 0.2 is what keeps the shade drivable; lift blue, gain neutral).
    `warmNeutral` (new optional Theme field, arena shader, 0 elsewhere): under warm light a surface gives up its hue,
    otherwise sodium on the teal tiles multiplies out to olive green.
  - **Upper walls and roof steel**: hangar.ts `hangarBake()` (shared with meleeDress.ts): floor bounce only near the
    lit pools and dying with height; truss members carry that light instead of being full-bright.
  - **Light in the air**: src/view/env/meleeAir.ts (moon shafts per skylight / clerestory bay along the bake's moon
    direction, the jet spots' beams, a sheet from the door, beacons as blinking sprites). One draw each, no lights.
  - Review stills: `tools/moodmelee.ts <tag>` (runs/mood/melee/<tag>/, `top` = plan view with the roof hidden),
    `tools/moodmelee.ts sheet before after` -> runs/mood/melee/sheet.jpg.
- Checks: light2 448 spots, 23 under target (33 before the pass), p10 of p10 11, median p10 28; what is left is the
  camera against a mezzanine leg or the container stack. 4 players 1080p: no measurable change (+1 draw a view).
- Flag: the navy and dark-green containers are near black on their shaded sides (albedo, not light: MELEE_TINTS x
  propWear); a material fix, outside this pass. The moon patch from the skylights partly coincides with the door's
  wedge, so on the floor it reads as one cool band rather than two shafts.
